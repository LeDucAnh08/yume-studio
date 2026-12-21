import { digest } from '../../mysql/commands';
import { integer, readJson, SqlProblem, type SqlUnit } from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import { packageDto, text } from '../catalog/catalog.dto';
import { rentalPeriod, rentalPolicy } from '../rentals/rentals.dto';
import { rentalLines } from '../rentals/rentals.service';
import { readAgreement } from '../yearbook/yearbook.service';
import { isOperator } from './salePolicy';
import {
  findActiveConceptById,
  findActivePhotographerById,
  findOrderSummaryById,
  findProposalRevisionsWithSender,
  findUserNameById,
  findYearbookPackageById,
} from './saleProposals.repository';

/** Tính hash chuẩn hóa (sort key theo quy tắc MySQL JSON) cho summary để đối chiếu khi tạo đơn. */
export function saleSummaryFingerprint(value: unknown) {
  // MySQL JSON canonicalizes object key order; array order remains significant.
  const sort = (entry: any): any =>
    Array.isArray(entry)
      ? entry.map(sort)
      : entry && typeof entry === 'object'
        ? Object.fromEntries(
            Object.keys(entry)
              .sort()
              .map((key) => [key, sort(entry[key])]),
          )
        : entry;
  return digest(sort(JSON.parse(JSON.stringify(value))));
}

/** Kiểm tra dữ liệu và tính toán tóm tắt chi phí, điều khoản cho yêu cầu đặt hộ theo từng dịch vụ. */
export async function saleSummary(unit: SqlUnit, service: string, input: any) {
  text(input.contactName, service === 'rental' ? 120 : 100);
  const phone = text(input.phone, 25);
  if (!/^(?:0|\+84)[1-9]\d{8}$/.test(phone.replace(/[ ().-]/g, '')))
    throw new SqlProblem(400, 'Nhập số điện thoại hợp lệ.');
  const start = new Date(input.startAt || input.receiveDate);
  if (service !== 'rental' && (!Number.isFinite(+start) || start <= new Date()))
    throw new SqlProblem(400, 'Chọn thời gian trong tương lai.');
  const base = {
    contactName: input.contactName,
    phone: input.phone,
    note: input.note || input.brief || '',
    startAt: input.startAt || input.receiveDate,
    endAt: input.endAt || input.returnDate || null,
  };
  if (service === 'yearbook') {
    const id = await unit.resolve('yearbook_packages', input.packageId, ['packages']);
    const pkg = await findYearbookPackageById(unit, id);
    if (!pkg) throw new SqlProblem(400, 'Gói chụp không còn khả dụng.');
    const agreement = readAgreement(
      input.packageAgreement,
      await packageDto(unit, pkg),
      integer(input.members, 'Sĩ số', 1, 1000),
      start,
      new Date(input.endAt),
    );
    if (!agreement) throw new SqlProblem(400, 'Kiểm tra và đồng ý thông tin gói trước khi gửi.');
    const total = integer(pkg.price_per_member) * integer(input.members, 'Sĩ số', 1, 1000);
    return {
      ...base,
      name: pkg.name,
      total,
      deposit: agreement.depositRequired,
      terms: agreement.terms,
      editingTerms: agreement.editingTerms,
      packageUpdatedAt: pkg.updated_at,
      className: input.className,
      school: input.school,
      members: input.members,
      duration: pkg.duration,
      depositPercent: pkg.deposit_percent,
      holdHours: pkg.deposit_hold_hours,
    };
  }
  if (service === 'concept') {
    const id = await unit.resolve('concepts', input.packageId, [
      'conceptdetails',
      'concept_details',
      'concepts',
    ]);
    const pkg = await findActiveConceptById(unit, id);
    if (!pkg || pkg.version !== input.packageVersion)
      throw new SqlProblem(409, 'Concept đã thay đổi. Vui lòng chọn lại trước khi gửi.');
    const photoId = await unit.resolve('users', input.photographerId, ['users']);
    const photo = await findActivePhotographerById(unit, photoId);
    if (!photo) throw new SqlProblem(409, 'Thợ chụp không còn hoạt động.');
    const total = integer(pkg.price);
    return {
      ...base,
      name: pkg.name,
      total,
      deposit: Math.ceil(total * 0.3),
      version: pkg.version,
      duration: pkg.duration_minutes,
      people: input.people,
      photographer: photo.name || photo.username,
      retouchQuota: pkg.retouch_quota,
      extraPhotoPrice: integer(pkg.extra_photo_price),
      costumeCount: pkg.costume_count,
      preparation: pkg.preparation,
      wardrobeGuidance: pkg.wardrobe_guidance,
    };
  }
  const days = rentalPeriod(input.receiveDate, input.returnDate).rentalDays;
  const lines = (await rentalLines(unit, input.lines)).map(
    ({ name, size, quantity, unitPrice }) => ({ name, size, quantity, unitPrice }),
  );
  const total = lines.reduce((sum, line) => sum + line.unitPrice * line.quantity * days, 0);
  return {
    ...base,
    name: 'Thuê trang phục',
    total,
    deposit: Math.ceil(total * 0.3),
    days,
    lines,
    policy: rentalPolicy(),
  };
}

/** Chuyển đổi yêu cầu đặt hộ, các revision và preview summary (cho Admin/Sale) sang DTO. */
export async function proposalDto(unit: SqlUnit, row: any, user: SqlActor) {
  const client = await findUserNameById(unit, row.client_id);
  const revisions = await findProposalRevisionsWithSender(unit, row.id);
  const current = revisions.find((r) => r.version === row.version);
  let previewSummary = current ? readJson<Record<string, any>>(current.summary, {}) : undefined;
  let previewError: string | undefined;
  if (isOperator(user) && !current && row.status !== 'confirmed') {
    try {
      previewSummary = await saleSummary(unit, row.service_type, readJson(row.payload, {}));
    } catch (error) {
      if (!(error instanceof SqlProblem)) throw error;
      previewError = error.message;
    }
  }
  const order = current?.order_id ? await findOrderSummaryById(unit, current.order_id) : null;
  const orderId = order
    ? await unit.external(
        'orders',
        order.id,
        row.service_type === 'yearbook'
          ? 'bookings'
          : row.service_type === 'concept'
            ? 'conceptorders'
            : 'rentalorders',
      )
    : null;
  return {
    _id: String(row.id),
    serviceType: row.service_type,
    clientId: await unit.external('users', row.client_id, 'users'),
    clientName: client?.name || client?.username || '',
    version: row.version,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(isOperator(user)
      ? {
          payload: readJson(row.payload, {}),
          editorState: readJson(row.editor_state, null),
          previewSummary,
          previewError,
          previewFingerprint: previewSummary ? saleSummaryFingerprint(previewSummary) : null,
        }
      : {}),
    revisions: revisions.map((r) => ({
      version: r.version,
      payload: readJson(r.payload, {}),
      summary: readJson(r.summary, {}),
      sentBy: r.sender_name || r.sender_username,
      sentAt: r.sent_at,
      respondedAt: r.responded_at,
      responseNote: r.response_note,
    })),
    orderPath: orderId
      ? row.service_type === 'yearbook'
        ? `/account/bookings/${orderId}`
        : row.service_type === 'concept'
          ? `/account/concept-orders/${orderId}?payment=deposit`
          : `/account/rentals/${orderId}?payment=deposit`
      : null,
  };
}
