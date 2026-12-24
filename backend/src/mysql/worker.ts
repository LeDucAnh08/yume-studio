import { Worker, DelayedError, type Job } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { initializeSql, closeSql, readSql, transaction, entityId, SqlProblem } from './database';
import {
  sqlJobConfig,
  sqlRedis,
  sqlQueue,
  assertSqlRuntime,
  dispatchSqlOperations,
  executeSqlAlbumOperation,
  closeSqlQueues,
  setSqlWorkerInstance,
} from '../modules/jobs/jobs.service';
import { expireConceptOrdersSql } from '../modules/conceptOrders/conceptOrders.service';
import { expireRentalOrdersSql } from '../modules/rentals/rentals.service';
import { expireYearbookBookings } from '../modules/yearbook/yearbook.service';
import { cleanupSqlDeliveryPhotos } from '../modules/albums/deliveries.service';
import { expireSqlPrintOrders } from '../modules/print/printOrders.service';
import {
  dispatchSqlEmails,
  enqueueCustomerReminders,
  enqueueYearbookPhotographerReminders,
  processSqlEmail,
  sqlEmailConfig,
} from '../modules/notifications/email.service';

/** Chạy chu kỳ hết hạn đơn (kỷ yếu, concept, thuê đồ, in ấn), nhắc lịch thợ kỷ yếu, nhắc lịch chụp & thuê đồ cho khách hàng, dọn ảnh bàn giao cũ và gửi `email_outbox` ở chế độ `legacy`. */
export async function sqlMaintenance() {
  await assertSqlRuntime();
  await expireYearbookBookings(new Date());
  await expireConceptOrdersSql();
  await expireRentalOrdersSql();
  await expireSqlPrintOrders();
  await cleanupSqlDeliveryPhotos();
  await enqueueYearbookPhotographerReminders();
  await enqueueCustomerReminders();
  if (sqlJobConfig().mode === 'legacy') await dispatchSqlEmails();
}
/** Xử lý một job đồng bộ album trên BullMQ và hoãn lại nếu tác vụ vẫn đang bận hoặc chờ thử lại. */
export async function processSqlAlbumJob(job: Job, token?: string) {
  const config = sqlJobConfig();
  if (job.data?.schemaVersion !== 2 || job.data.namespace !== config.namespace)
    throw new Error('SQL job schema or namespace mismatch');
  const id = entityId(job.data.operationId),
    result = await executeSqlAlbumOperation(id);
  if (result === 'idle') {
    const row = await readSql((unit) =>
      unit.one(
        'SELECT status,locked_until,next_attempt_at FROM background_operations WHERE id=? AND namespace=?',
        [id, config.namespace],
      ),
    );
    if (row && ['pending', 'running'].includes(row.status)) {
      const next = row.status === 'running' ? row.locked_until : row.next_attempt_at;
      await job.moveToDelayed(Math.max(Date.now() + 2000, +new Date(next || 0)), token);
      throw new DelayedError();
    }
  }
}
/** Khởi chạy tiến trình worker BullMQ cho MySQL để xử lý email, đồng bộ album và bảo trì định kỳ. */
export async function runSqlWorker() {
  process.env.PROCESS_ROLE = 'worker';
  const identity = await initializeSql();
  if (process.env.MYSQL_PRIMARY_FINGERPRINT !== identity.fingerprint)
    throw new Error('Worker MySQL fingerprint does not match configured target');
  const config = sqlJobConfig();
  if (config.mode !== 'bullmq') throw new Error('MySQL worker requires BullMQ mode');
  await assertSqlRuntime();
  sqlEmailConfig();
  const instance = randomUUID();
  await transaction(async (unit) => {
    const runtime = await assertSqlRuntime(unit);
    if (
      runtime.worker_id &&
      !runtime.worker_stopped_at &&
      runtime.worker_heartbeat_at &&
      Date.now() - +new Date(runtime.worker_heartbeat_at) < 30000
    )
      throw new Error('A MySQL worker already owns this runtime');
    await unit.execute(
      'UPDATE job_runtime SET worker_id=?,worker_pid=NULL,worker_heartbeat_at=UTC_TIMESTAMP(3),worker_stopped_at=NULL,stop_worker_id=NULL,updated_at=UTC_TIMESTAMP(3) WHERE id=?',
      [instance, 'background-jobs'],
    );
  });
  setSqlWorkerInstance(instance);
  await sqlQueue('maintenance').upsertJobScheduler(
    'mysql-expiry-v2',
    { every: 60000 },
    { name: 'expiry-scan', data: { schemaVersion: 2, namespace: config.namespace } },
  );
  const connection = sqlRedis(true),
    workers = [
      new Worker(
        'email',
        async (job, token) => {
          if (job.data?.schemaVersion !== 2 || job.data.namespace !== config.namespace)
            throw new Error('SQL email payload mismatch');
          const id = entityId(job.data.emailId);
          await processSqlEmail(id);
          const row = await readSql((unit) =>
            unit.one('SELECT status,locked_until,next_attempt_at FROM email_outbox WHERE id=?', [
              id,
            ]),
          );
          if (row && ['pending', 'sending'].includes(row.status) && sqlEmailConfig()) {
            const next = row.status === 'sending' ? row.locked_until : row.next_attempt_at;
            await job.moveToDelayed(Math.max(Date.now() + 2000, +new Date(next || 0)), token);
            throw new DelayedError();
          }
        },
        { connection, prefix: config.namespace, concurrency: 1 },
      ),
      new Worker('album-sync', processSqlAlbumJob, {
        connection,
        prefix: config.namespace,
        concurrency: 1,
        lockDuration: 120000,
      }),
      new Worker(
        'maintenance',
        async (job) => {
          if (job.data?.schemaVersion !== 2 || job.data.namespace !== config.namespace)
            throw new Error('SQL maintenance payload mismatch');
          await sqlMaintenance();
        },
        { connection, prefix: config.namespace, concurrency: 1 },
      ),
    ];
  for (const worker of workers) {
    worker.on('error', () => console.error('[MySQL jobs] Worker unavailable'));
    worker.on('failed', () => console.error('[MySQL jobs] Job failed; durable state retained'));
  }
  let stopping = false,
    running = false;
  const tick = async () => {
    if (stopping || running) return;
    running = true;
    try {
      const runtime = await assertSqlRuntime();
      if (runtime.stop_worker_id === instance) {
        void shutdown();
        return;
      }
      await transaction((unit) =>
        unit.execute(
          'UPDATE job_runtime SET worker_pid=?,worker_heartbeat_at=UTC_TIMESTAMP(3),updated_at=UTC_TIMESTAMP(3) WHERE id=? AND mode=? AND namespace=? AND worker_id=?',
          [process.pid, 'background-jobs', 'bullmq', config.namespace, instance],
        ),
      );
      await dispatchSqlOperations();
      await dispatchSqlEmails();
    } catch (error) {
      if (error instanceof SqlProblem && error.code === 'WORKER_FENCED') {
        void shutdown();
        return;
      }
      console.error('[MySQL jobs] Dispatcher unavailable; durable work retained');
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => void tick(), 5000);
  async function shutdown() {
    if (stopping) return;
    stopping = true;
    clearInterval(timer);
    // Finish the dispatcher before closing its pool/queues; otherwise it can
    // recreate a connection after close and keep the process alive.
    while (running) await new Promise((resolve) => setTimeout(resolve, 25));
    await Promise.allSettled(workers.map((worker) => worker.close()));
    connection.disconnect();
    await closeSqlQueues();
    await transaction((unit) =>
      unit.execute(
        'UPDATE job_runtime SET worker_stopped_at=UTC_TIMESTAMP(3) WHERE id=? AND worker_id=?',
        ['background-jobs', instance],
      ),
    );
    await closeSql();
    setSqlWorkerInstance(undefined);
    if (process.connected) process.disconnect();
  }
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
  process.on('message', (message) => {
    if (message === 'shutdown') void shutdown();
  });
  await tick();
  if (stopping) return { shutdown };
  console.log('[MySQL jobs] Worker ready');
  return { shutdown };
}
