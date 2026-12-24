import { externalAliases, type SqlUnit } from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import {
  findYearbookSchedule,
  replaceScheduleCostumeReservations,
  resolveCostumeTypeIds,
  yearbookEvent,
  yearbookRoster,
  type YearbookRow,
} from './yearbook.repository';

export type CostumeAllocationItemDto = {
  costumeId: string;
  costumeName: string;
  typeName: string;
  size: string;
  needed: number;
  available: number;
  allocated: number;
  shortage: number;
};

export type CostumeAllocationPlanDto = {
  shootDate: string | null;
  totalNeeded: number;
  totalAllocated: number;
  totalShortage: number;
  shortageResolved: boolean;
  shortageResolvedAt?: string;
  items: CostumeAllocationItemDto[];
};

type InternalPlanItem = CostumeAllocationItemDto & { sqlCostumeId: string };

const ACTIVE_ALLOCATION_LIFECYCLES = new Set([
  'confirmed',
  'shooting',
  'editing',
  'delivered',
  'revision_requested',
  'accepted',
  'completed',
]);

function isFemaleOriented(name: string, typeName: string) {
  const s = `${name} ${typeName}`.toLowerCase();
  return s.includes('áo dài') || s.includes('váy') || s.includes('nữ');
}

function isMaleOriented(name: string, typeName: string) {
  const s = `${name} ${typeName}`.toLowerCase();
  return s.includes('vest') || s.includes('âu phục') || s.includes('nam');
}

function normalizeSize(raw?: string | null, gender?: string | null) {
  const cleaned = String(raw || '')
    .trim()
    .toUpperCase();
  if (cleaned) return cleaned;
  return gender === 'female' ? 'M' : 'L';
}

function toIsoDate(value: unknown): string | null {
  if (!value) return null;
  const d = new Date(value as string | number | Date);
  if (Number.isNaN(+d)) return null;
  // Convert to VN calendar date (+07:00)
  return new Date(+d + 7 * 3600000).toISOString().slice(0, 10);
}

/** Tính toán bảng phân bổ trang phục tự động theo gói chụp và danh sách học sinh, kèm đối chiếu tồn kho & thiếu hụt. */
export async function computeYearbookCostumePlan(
  unit: SqlUnit,
  row: YearbookRow,
  members: Array<Record<string, any>>,
  schedule: YearbookRow | null,
  events: Array<Record<string, any>>,
): Promise<{ dto: CostumeAllocationPlanDto; internal: InternalPlanItem[] } | null> {
  const packageTypeInputs = row.packageSnapshot?.costumeIds || [];
  if (
    !packageTypeInputs.length ||
    !members.length ||
    !ACTIVE_ALLOCATION_LIFECYCLES.has(String(row.lifecycle || ''))
  ) {
    return null;
  }

  const typeIds = await resolveCostumeTypeIds(unit, packageTypeInputs);
  if (!typeIds.length) return null;

  const costumes = await unit.rows<{
    id: string | number;
    name: string;
    costume_type_id: string | number;
    type_name: string | null;
  }>(
    `SELECT c.id, c.name, c.costume_type_id, t.name AS type_name
     FROM costumes c
     LEFT JOIN costume_types t ON t.id = c.costume_type_id
     WHERE c.costume_type_id IN (${typeIds.map(() => '?').join(',')})
       AND c.item_kind = 'clothing'
     ORDER BY c.costume_type_id, c.id`,
    typeIds,
  );
  if (!costumes.length) return null;

  const costumeSqlIds = costumes.map((c) => String(c.id));
  const externalMap = await externalAliases(unit, 'costumes', costumeSqlIds, 'costumes');
  const externalToSql = new Map<string, string>();
  for (const [sqlId, extId] of externalMap.entries()) {
    externalToSql.set(extId, sqlId);
    externalToSql.set(sqlId, sqlId);
  }

  // Load good inventory for all candidate costumes in 1 batch query
  const invRows = await unit.rows<{
    costume_id: string | number;
    size: string;
    quantity: string | number;
  }>(
    `SELECT costume_id, size, COALESCE(SUM(quantity), 0) AS quantity
     FROM costume_inventory
     WHERE costume_id IN (${costumeSqlIds.map(() => '?').join(',')})
       AND \`condition\` = 'good'
     GROUP BY costume_id, size`,
    costumeSqlIds,
  );
  const stockByKey = new Map<string, number>();
  const totalStockByCostume = new Map<string, number>();
  for (const r of invRows) {
    const cid = String(r.costume_id);
    const sz = String(r.size || '')
      .trim()
      .toUpperCase();
    const qty = Number(r.quantity || 0);
    stockByKey.set(`${cid}:${sz}`, (stockByKey.get(`${cid}:${sz}`) || 0) + qty);
    totalStockByCostume.set(cid, (totalStockByCostume.get(cid) || 0) + qty);
  }

  // Group costumes by costume_type_id, sorted by highest total stock first
  const byType = new Map<string, typeof costumes>();
  for (const c of costumes) {
    const tid = String(c.costume_type_id);
    const list = byType.get(tid) || [];
    list.push(c);
    byType.set(tid, list);
  }
  for (const list of byType.values()) {
    list.sort(
      (a, b) =>
        (totalStockByCostume.get(String(b.id)) || 0) - (totalStockByCostume.get(String(a.id)) || 0),
    );
  }

  const costumeById = new Map(costumes.map((c) => [String(c.id), c]));

  // Aggregate demand from roster members
  const demand = new Map<string, { sqlCostumeId: string; size: string; needed: number }>();
  const addDemand = (sqlCostumeId: string, size: string) => {
    const key = `${sqlCostumeId}:${size}`;
    const entry = demand.get(key) || { sqlCostumeId, size, needed: 0 };
    entry.needed += 1;
    demand.set(key, entry);
  };

  for (const member of members) {
    const explicitTypes = new Set<string>();
    const sizesArr = Array.isArray(member.costumeSizes) ? member.costumeSizes : [];
    for (const sel of sizesArr) {
      const sqlCid = externalToSql.get(String(sel?.costumeId || ''));
      const sz = String(sel?.size || '')
        .trim()
        .toUpperCase();
      if (sqlCid && sz && costumeById.has(sqlCid)) {
        const c = costumeById.get(sqlCid)!;
        explicitTypes.add(String(c.costume_type_id));
        addDemand(sqlCid, sz);
      }
    }

    const fallbackSize = normalizeSize(member.shirtSize, member.gender);
    for (const tid of typeIds) {
      if (explicitTypes.has(String(tid))) continue;
      const candidates = byType.get(String(tid));
      if (!candidates?.length) continue;
      // Skip clearly opposite-gender costume types (e.g. Áo dài for male, Vest nam for female)
      const first = candidates[0];
      const typeName = first.type_name || '';
      if (member.gender === 'male' && candidates.every((c) => isFemaleOriented(c.name, typeName))) {
        continue;
      }
      if (member.gender === 'female' && candidates.every((c) => isMaleOriented(c.name, typeName))) {
        continue;
      }
      const chosen =
        candidates.find((c) => (stockByKey.get(`${c.id}:${fallbackSize}`) || 0) > 0) ||
        candidates[0];
      addDemand(String(chosen.id), fallbackSize);
    }
  }

  const shootDate = toIsoDate(schedule?.shoot_date || row.requested_start_at);

  // Load active holds from other orders on shootDate in 1 batch query
  const usedByKey = new Map<string, number>();
  if (shootDate) {
    const holds = await unit.rows<{
      costume_id: string | number;
      size: string;
      quantity: string | number;
    }>(
      `SELECT r.costume_id, r.size, COALESCE(SUM(r.quantity), 0) AS quantity
       FROM costume_reservations r
       WHERE r.costume_id IN (${costumeSqlIds.map(() => '?').join(',')})
         AND (r.order_id IS NULL OR r.order_id <> ?)
         AND r.receive_date <= ?
         AND r.return_date >= ?
         AND (r.status IN ('approved', 'confirmed')
              OR (r.status IN ('temporary', 'held') AND r.expires_at > UTC_TIMESTAMP(3)))
       GROUP BY r.costume_id, r.size`,
      [...costumeSqlIds, row.id, shootDate, shootDate],
    );
    for (const h of holds) {
      const key = `${h.costume_id}:${String(h.size || '')
        .trim()
        .toUpperCase()}`;
      usedByKey.set(key, (usedByKey.get(key) || 0) + Number(h.quantity || 0));
    }
  }

  const internal: InternalPlanItem[] = [];
  let totalNeeded = 0;
  let totalAllocated = 0;
  let totalShortage = 0;

  for (const item of demand.values()) {
    const c = costumeById.get(item.sqlCostumeId)!;
    const key = `${item.sqlCostumeId}:${item.size}`;
    const good = stockByKey.get(key) || 0;
    const used = usedByKey.get(key) || 0;
    const available = Math.max(0, good - used);
    const allocated = Math.min(item.needed, available);
    const shortage = Math.max(0, item.needed - available);
    totalNeeded += item.needed;
    totalAllocated += allocated;
    totalShortage += shortage;
    internal.push({
      sqlCostumeId: item.sqlCostumeId,
      costumeId: externalMap.get(item.sqlCostumeId) || item.sqlCostumeId,
      costumeName: c.name,
      typeName: c.type_name || '',
      size: item.size,
      needed: item.needed,
      available,
      allocated,
      shortage,
    });
  }

  internal.sort(
    (a, b) =>
      b.shortage - a.shortage ||
      a.typeName.localeCompare(b.typeName, 'vi') ||
      a.costumeName.localeCompare(b.costumeName, 'vi') ||
      a.size.localeCompare(b.size),
  );

  // Check whether Admin has already clicked "Đã chuẩn bị đồ thiếu" after latest roster/schedule change
  const resolvedEvent = [...events]
    .reverse()
    .find((e) => e.action === 'costumes.shortage.resolved');
  const latestMutationEvent = [...events]
    .reverse()
    .find((e) =>
      [
        'members.replace',
        'members.update',
        'members.bulk',
        'resources.confirm',
        'resources.costumes',
      ].includes(String(e.action || '')),
    );
  const shortageResolved = Boolean(
    resolvedEvent &&
    (!latestMutationEvent ||
      +new Date(resolvedEvent.occurred_at) >= +new Date(latestMutationEvent.occurred_at)),
  );

  return {
    dto: {
      shootDate,
      totalNeeded,
      totalAllocated,
      totalShortage,
      shortageResolved,
      shortageResolvedAt:
        shortageResolved && resolvedEvent?.occurred_at
          ? new Date(resolvedEvent.occurred_at).toISOString()
          : undefined,
      items: internal.map(({ sqlCostumeId: _sql, ...rest }) => rest),
    },
    internal,
  };
}

/** Tự động giữ/phân bổ các trang phục khả dụng trong kho cho đơn kỷ yếu đã chốt lịch và ghi nhật ký nếu thiếu kho. */
export async function autoAllocatePackageCostumes(
  unit: SqlUnit,
  row: YearbookRow,
  user?: SqlActor,
) {
  if (row.lifecycle !== 'confirmed' || !row.packageSnapshot?.costumeIds?.length) return;
  const schedule = await findYearbookSchedule(unit, row.id);
  if (!schedule) return;
  const members = await yearbookRoster(unit, row);
  if (!members.length) return;

  const computed = await computeYearbookCostumePlan(unit, row, members, schedule, []);
  if (!computed || !computed.dto.shootDate) return;

  const reservations = computed.internal
    .filter((item) => item.allocated > 0)
    .map((item) => ({
      costumeId: item.sqlCostumeId,
      size: item.size,
      quantity: item.allocated,
      receiveDate: computed.dto.shootDate!,
      returnDate: computed.dto.shootDate!,
    }));

  await replaceScheduleCostumeReservations(unit, row.id, String(schedule.id), reservations);

  const message =
    computed.dto.totalShortage > 0
      ? `Tự động phân bổ trang phục theo gói: giữ được ${computed.dto.totalAllocated}/${computed.dto.totalNeeded} bộ từ kho, còn thiếu ${computed.dto.totalShortage} bộ cần thuê ngoài.`
      : `Tự động phân bổ đủ ${computed.dto.totalAllocated}/${computed.dto.totalNeeded} bộ trang phục theo gói từ kho.`;
  await yearbookEvent(unit, row, 'costumes.auto_allocated', message, 'admin', user);
}
