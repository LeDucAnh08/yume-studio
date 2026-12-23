import { createHash, randomUUID } from 'node:crypto';
import { Queue } from 'bullmq';
import Redis from 'ioredis';
import { commandKey } from '../../mysql/commands';
import {
  integer,
  json,
  readJson,
  readSql,
  SqlProblem,
  sqlIdentity,
  transaction,
  type SqlUnit,
} from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import { loadUser, userDto } from '../accounts/accounts.service';
import { lockActor } from '../auth/auth.service';
import { albumAccess, executeAlbumCommand, type SyncSaveProgress } from '../albums/albums.service';
import { type AlbumService } from '../albums/albums.dto';
import {
  listDriveFolders,
  parseDriveFolder,
  type DriveScanProgress,
} from '../albums/albumTransport';
import { text } from '../catalog/catalog.dto';
import { jobsHealthDto, operationDto } from './jobs.dto';
import {
  claimOperationForExecution,
  completeOperationLease,
  ensureJobRuntimeRow,
  failOrRetryOperation,
  findActiveOperationByOrder,
  findAlbumFolderUrls,
  findAlbumVersionForUpdate,
  findJobRuntime,
  findLatestOperationByOrderId,
  findOperationByCommandKeyForUpdate,
  findOperationWithServiceById,
  findPendingOrStaleOperations,
  insertBackgroundOperation,
  markOperationFailedFromQueue,
  renewOperationLease,
  updateRunningOperationMessage,
} from './jobs.repository';

/** Tạo thông điệp tiến độ quét Google Drive theo số thư mục và số ảnh tìm thấy. */
function formatScanningMessage({ foldersDone, foldersTotal, photosFound }: DriveScanProgress) {
  return foldersTotal > 1
    ? `Đang quét Google Drive · ${foldersDone}/${foldersTotal} thư mục · ${photosFound} ảnh`
    : `Đang quét Google Drive · ${photosFound} ảnh`;
}

/** Tạo thông điệp tiến độ lưu ảnh vào album kèm tỷ lệ phần trăm hoàn thành. */
function formatSavingMessage({ photosDone, photosTotal }: SyncSaveProgress) {
  const percent =
    photosTotal > 0 ? Math.min(100, Math.round((photosDone / photosTotal) * 100)) : 100;
  return `Đang lưu ảnh vào album · ${photosDone}/${photosTotal} ảnh (${percent}%)`;
}

/** Đọc và validate cấu hình BACKGROUND_JOBS_MODE, namespace theo DB fingerprint và REDIS_URL. */
export function sqlJobConfig() {
  const mode = process.env.BACKGROUND_JOBS_MODE || 'legacy';
  if (!['legacy', 'bullmq'].includes(mode)) throw new Error('Invalid BACKGROUND_JOBS_MODE');
  const namespace = 'studio:mysql:' + sqlIdentity().fingerprint;
  if (mode === 'legacy') return { mode: 'legacy' as const, namespace };
  let redis: URL;
  try {
    redis = new URL(process.env.REDIS_URL || '');
  } catch {
    throw new Error('MySQL jobs require Redis configuration');
  }
  if (
    !['redis:', 'rediss:'].includes(redis.protocol) ||
    redis.search ||
    redis.hash ||
    (redis.pathname && !/^\/\d{1,2}$/.test(redis.pathname)) ||
    (process.env.NODE_ENV !== 'production' &&
      !['localhost', '127.0.0.1', '[::1]'].includes(redis.hostname))
  )
    throw new Error('Invalid local Redis configuration');
  return { mode: 'bullmq' as const, namespace, url: redis.toString() };
}

let workerInstance: string | undefined;
/** Gán hoặc xóa workerInstance hiện tại để kiểm tra quyền xử lý (fencing) với job_runtime. */
export const setSqlWorkerInstance = (value: string | undefined) => {
  workerInstance = value;
};

/** Kiểm tra mode, namespace và worker_id giữa process hiện tại với job_runtime (lỗi 503 nếu lệch hoặc bị fence). */
export async function assertSqlRuntime(unit?: SqlUnit) {
  const check = async (u: SqlUnit) => {
    const config = sqlJobConfig(),
      row = await findJobRuntime(u, !!unit);
    if (!row || row.mode !== config.mode || row.namespace !== config.namespace)
      throw new SqlProblem(503, 'API và worker chưa cùng chế độ/database MySQL.');
    if (workerInstance && row.worker_id !== workerInstance)
      throw new SqlProblem(503, 'Worker đã mất quyền xử lý.', 'WORKER_FENCED');
    return row;
  };
  return unit ? check(unit) : readSql(check);
}

/** Đảm bảo bản ghi runtime tồn tại và hợp lệ khi khởi động hệ thống tác vụ nền. */
export async function initializeSqlRuntime() {
  const config = sqlJobConfig();
  await transaction(async (unit) => {
    await ensureJobRuntimeRow(unit, config.mode, config.namespace);
    await assertSqlRuntime(unit);
  });
}

/** Khởi tạo kết nối Redis cho API hoặc worker BullMQ theo cấu hình hiện hành. */
export function sqlRedis(worker = false) {
  const config = sqlJobConfig();
  if (config.mode !== 'bullmq') throw new Error('BullMQ is disabled');
  const connection = new Redis(config.url, {
    maxRetriesPerRequest: worker ? null : 1,
    enableOfflineQueue: worker,
    connectTimeout: 2000,
    commandTimeout: worker ? undefined : 3000,
    retryStrategy: (n) => Math.min(250 * n, 3000),
  });
  connection.on('error', () => console.error('[MySQL jobs] Redis unavailable'));
  return connection;
}

const queues = new Map<string, Queue>();
let connection: Redis | undefined;

/** Lấy hoặc khởi tạo BullMQ Queue instance (album-sync, maintenance, email) với retry và prefix theo namespace. */
export function sqlQueue(name: 'album-sync' | 'maintenance' | 'email') {
  const config = sqlJobConfig();
  if (config.mode !== 'bullmq') throw new Error('BullMQ is disabled');
  if (!queues.has(name)) {
    connection ||= sqlRedis();
    const queue = new Queue(name, {
      connection,
      prefix: config.namespace,
      defaultJobOptions: {
        attempts: 5,
        backoff: { type: 'exponential', delay: 10000 },
        removeOnComplete: { age: 86400, count: 1000 },
        removeOnFail: { age: 604800, count: 2000 },
      },
    });
    queue.on('error', () => console.error('[MySQL jobs] Queue unavailable'));
    queues.set(name, queue);
  }
  return queues.get(name)!;
}

/** Đóng tất cả các queue BullMQ đang mở và ngắt kết nối Redis dùng chung. */
export async function closeSqlQueues() {
  await Promise.allSettled([...queues.values()].map((queue) => queue.close()));
  queues.clear();
  connection?.disconnect();
  connection = undefined;
}

/** Kiểm tra quyền staff (role 1, 3) trên album đơn hàng và chặn lỗi 409 nếu đơn concept chưa chụp xong. */
async function operationAccess(
  unit: SqlUnit,
  service: AlbumService,
  id: string,
  user: SqlActor,
  write = false,
) {
  const access = await albumAccess(unit, service, id, user, write);
  if (!access.staff || !user.roles.some((role) => [1, 3].includes(role)))
    throw new SqlProblem(404, 'Không tìm thấy tác vụ đồng bộ.');
  if (service === 'concept' && !['shot', 'completed'].includes(access.order.status))
    throw new SqlProblem(409, 'Buổi chụp chưa hoàn tất.');
  return access;
}

/** Validate payload, kiểm tra idempotency (command_key) và version album để tạo background operation đồng bộ mới. */
export async function submitSqlAlbumOperation(
  service: AlbumService,
  id: string,
  user: SqlActor,
  command: string,
  input: any,
  key: string,
) {
  commandKey(key);
  const config = sqlJobConfig();
  if (config.mode !== 'bullmq') throw new SqlProblem(409, 'Xử lý nền chưa được bật.');
  if (
    !['configure', 'sync', 'delivery-sync'].includes(command) ||
    (service === 'concept' && command !== 'sync') ||
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((k) => !['expectedVersion', 'title', 'limit', 'folders'].includes(k))
  )
    throw new SqlProblem(400, 'Thao tác đồng bộ không hợp lệ.');
  const payload: Record<string, any> = {
    expectedVersion: integer(input.expectedVersion, 'Phiên bản', 0),
  };
  if (input.title !== undefined) payload.title = text(input.title, 160);
  if (command === 'configure') {
    payload.title = text(input.title, 160);
    payload.limit = integer(input.limit, 'Giới hạn chọn', 0, 10000);
  }
  if (service === 'concept' || command !== 'sync') {
    if (!Array.isArray(input.folders) || !input.folders.length || input.folders.length > 10)
      throw new SqlProblem(400, 'Thêm từ 1 đến 10 thư mục.');
    const parsed = input.folders.map(parseDriveFolder);
    if (new Set(parsed.map((folder: any) => folder.id)).size !== parsed.length)
      throw new SqlProblem(400, 'Thư mục bị trùng.');
    payload.folders = input.folders.map((folder: string) => folder.trim());
  }
  return transaction(async (unit) => {
    await assertSqlRuntime(unit);
    const fresh = await lockActor(unit, user, [1, 3]),
      access = await operationAccess(unit, service, id, fresh, true);
    const external = await unit.external(
      'orders',
      access.orderId,
      service === 'yearbook' ? 'bookings' : 'conceptorders',
    );
    const fingerprint = createHash('sha256')
      .update(JSON.stringify([service, external, command, payload]))
      .digest('hex');
    const previous = await findOperationByCommandKeyForUpdate(unit, fresh.sqlId, key);
    if (previous) {
      if (previous.fingerprint !== fingerprint)
        throw new SqlProblem(409, 'Mã gửi đã dùng cho nội dung khác.');
      return operationDto(unit, previous);
    }
    const album = await findAlbumVersionForUpdate(unit, access.orderId);
    if ((album?.version || 0) !== payload.expectedVersion)
      throw new SqlProblem(409, 'Album đã thay đổi. Tải lại trước khi đồng bộ.');
    if (await findActiveOperationByOrder(unit, access.orderId))
      throw new SqlProblem(409, 'Album đang có yêu cầu đồng bộ khác.');
    const now = new Date(),
      row = {
        order_id: access.orderId,
        actor_id: fresh.sqlId,
        command_key: key,
        fingerprint,
        command,
        payload: json(payload),
        namespace: config.namespace,
        status: 'pending',
        attempts: 0,
        active: true,
        next_attempt_at: now,
        created_at: now,
        updated_at: now,
      };
    const operationId = await insertBackgroundOperation(unit, row);
    return operationDto(unit, { id: operationId, ...row });
  }, true);
}

/** Quét các operation pending hoặc hết hạn lease trong DB để đẩy job vào queue album-sync và đồng bộ job failed. */
export async function dispatchSqlOperations() {
  await assertSqlRuntime();
  const config = sqlJobConfig();
  if (config.mode !== 'bullmq') return;
  const rows = await readSql((unit) => findPendingOrStaleOperations(unit, config.namespace));
  const queue = sqlQueue('album-sync');
  for (const row of rows) {
    const jobId = 'mysql-album-' + row.id,
      existing = await queue.getJob(jobId);
    if (existing) {
      const state = await existing.getState();
      if (state === 'failed') {
        await transaction((unit) =>
          markOperationFailedFromQueue(unit, row.id, row.status, row.lease_token),
        );
        continue;
      }
      if (!['completed', 'unknown'].includes(state)) continue;
      await existing.remove();
    }
    await queue.add(
      'album-sync',
      { schemaVersion: 2, namespace: config.namespace, operationId: String(row.id) },
      { jobId },
    );
  }
}

/** Claim lease, gia hạn định kỳ và thực thi lệnh đồng bộ album từ Drive kèm xử lý retry theo backoff. */
export async function executeSqlAlbumOperation(
  value: string,
  suppliedSource?: Awaited<ReturnType<typeof listDriveFolders>>,
) {
  await assertSqlRuntime();
  const token = randomUUID(),
    config = sqlJobConfig();
  const row = await transaction((unit) =>
    claimOperationForExecution(unit, value, config.namespace, token),
  );
  if (!row) return 'idle';
  const timer = setInterval(
    () =>
      void transaction((unit) => renewOperationLease(unit, row.id, token)).catch(() =>
        console.error('[MySQL jobs] Lease renewal unavailable'),
      ),
    30000,
  );
  timer.unref();
  let lastPhase = '',
    lastSentAt = 0,
    stopped = false,
    pendingWrite: Promise<void> = Promise.resolve();
  const reportProgress = (phase: string, message: string, force = false) => {
    if (stopped) return;
    const now = Date.now();
    if (!force && phase === lastPhase && now - lastSentAt < 800) return;
    lastPhase = phase;
    lastSentAt = now;
    pendingWrite = pendingWrite
      .then(() =>
        stopped
          ? undefined
          : readSql((unit) => updateRunningOperationMessage(unit, row.id, token, message)).then(
              () => undefined,
            ),
      )
      .catch(() => {});
  };
  const flushProgress = async () => {
    stopped = true;
    await pendingWrite;
  };
  try {
    if (row.attempts > 5)
      throw new SqlProblem(409, 'Tác vụ đã vượt số lần thử. Vui lòng gửi yêu cầu mới.');
    const user = await readSql(async (unit) => {
      const source = await loadUser(unit, String(row.actor_id));
      if (!source?.is_active) throw new SqlProblem(403, 'Tài khoản không còn hoạt động.');
      return userDto(unit, source);
    });
    const payload = readJson<Record<string, any>>(row.payload, {});
    let source = suppliedSource;
    await readSql((unit) => operationAccess(unit, row.service_type, String(row.order_id), user));
    if (!source) {
      let folders = payload.folders;
      if (!folders) {
        folders = await readSql((unit) => findAlbumFolderUrls(unit, row.order_id));
      }
      source = await listDriveFolders(folders, (info) =>
        reportProgress('scanning', formatScanningMessage(info)),
      );
    }
    await executeAlbumCommand(
      row.service_type,
      String(row.order_id),
      user,
      row.command,
      payload,
      row.command_key,
      source,
      async (unit) => {
        await flushProgress();
        await assertSqlRuntime(unit);
        if (!(await completeOperationLease(unit, row.id, config.namespace, token)))
          throw new SqlProblem(409, 'Tác vụ đã mất quyền xử lý.');
      },
      undefined,
      (info) =>
        reportProgress(
          'saving',
          formatSavingMessage(info),
          info.photosDone === 0 || info.photosDone === info.photosTotal,
        ),
    );
    return 'done';
  } catch (error) {
    await flushProgress();
    if (error instanceof SqlProblem && error.code === 'COMMIT_UNKNOWN') throw error;
    const terminal = (error instanceof SqlProblem && error.status < 500) || row.attempts >= 5;
    await transaction((unit) =>
      failOrRetryOperation(
        unit,
        row.id,
        token,
        terminal,
        error instanceof SqlProblem ? error.message : 'Chưa thể đồng bộ. Tác vụ sẽ tự thử lại.',
        new Date(Date.now() + Math.min(600000, 10000 * 2 ** row.attempts)),
      ),
    );
    if (!terminal) throw new Error('SQL album operation will retry');
    return 'done';
  } finally {
    clearInterval(timer);
  }
}

/** Kiểm tra quyền truy cập và trả về background operation mới nhất của đơn hàng (yearbook hoặc concept). */
export async function getLatestBackgroundOperation(
  user: SqlActor,
  service: string,
  orderId: string,
) {
  if (!['yearbook', 'concept'].includes(service))
    throw new SqlProblem(400, 'Dịch vụ không hợp lệ.');
  return readSql(async (unit) => {
    const access = await operationAccess(unit, service as AlbumService, orderId, user),
      row = await findLatestOperationByOrderId(unit, access.orderId);
    return row ? operationDto(unit, row) : null;
  });
}

/** Lấy chi tiết một background operation theo ID sau khi kiểm tra tồn tại (404) và quyền truy cập. */
export async function getBackgroundOperationById(user: SqlActor, operationId: string) {
  return readSql(async (unit) => {
    const row = await findOperationWithServiceById(unit, operationId);
    if (!row) throw new SqlProblem(404, 'Không tìm thấy tác vụ.');
    await operationAccess(unit, row.service_type, String(row.order_id), user);
    return operationDto(unit, row);
  });
}

/** Assert runtime và thống kê số lượng job theo trạng thái (waiting, active, delayed, failed) của các queue BullMQ. */
export async function getBackgroundJobsHealth() {
  const runtime = await assertSqlRuntime(),
    config = sqlJobConfig(),
    counts = [];
  if (config.mode === 'bullmq')
    for (const name of ['email', 'maintenance', 'album-sync'] as const)
      counts.push({
        name,
        counts: await sqlQueue(name).getJobCounts('waiting', 'active', 'delayed', 'failed'),
      });
  return jobsHealthDto(config.mode, runtime.worker_heartbeat_at, counts);
}
