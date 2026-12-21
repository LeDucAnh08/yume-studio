import { readJson, SqlProblem, type SqlUnit } from '../../mysql/database';
import {
  findAllActiveConcepts,
  findAssignedConceptIdRows,
  findAssignedConceptRows,
  findPortfolioImagesByContentId,
  findProfileByIdWithUser,
  findProfileContentById,
  findProfileContentVersions,
  findProfileIdByPhotographerId,
  profileRow,
} from './portfolio.repository';

export const limits = {
  bio: 2000,
  title: 120,
  tagline: 180,
  story: 4000,
  specialty: 300,
  style: 600,
  guidance: 600,
  philosophy: 1500,
};
export const sections = { approach: 4, audience: 4, milestones: 6 };

/** Trích xuất toàn bộ URL ảnh đại diện, ảnh bìa và ảnh tác phẩm từ nội dung portfolio. */
export function contentImages(content: Record<string, any>) {
  return [
    content.portraitUrl,
    content.coverUrl,
    ...(content.portfolio || []).map((image: any) => image.url),
  ].filter(Boolean) as string[];
}

/** Lấy danh sách DTO các concept đã phân công cho hồ sơ thợ chụp ảnh. */
export async function assignedConcepts(unit: SqlUnit, profileId: string) {
  const rows = await findAssignedConceptRows(unit, profileId);
  return Promise.all(
    rows.map(async (row) => ({
      _id: await unit.external('concepts', row.id, 'concepts'),
      sqlId: row.id,
      name: row.name,
      active: !!row.active,
    })),
  );
}

/** Tải bản ghi nội dung portfolio kèm danh sách ảnh tác phẩm và giá trị mặc định. */
export async function contentRow(
  unit: SqlUnit,
  id: string,
): Promise<(Record<string, any> & { content: Record<string, any> }) | null> {
  const row = await findProfileContentById(unit, id);
  if (!row) return null;
  const content = readJson<Record<string, any>>(row.content, {});
  const images = await findPortfolioImagesByContentId(unit, row.id);
  content.portfolio = await Promise.all(
    images.map(async (image) => ({
      concept: await unit.external('concepts', image.concept_id, 'concepts'),
      url: image.url,
      caption: image.caption || '',
      permitted: !!image.permitted,
    })),
  );
  for (const field of Object.keys(limits)) content[field] ??= '';
  for (const field of Object.keys(sections)) content[field] ??= [];
  content.portraitUrl ??= '';
  content.coverUrl ??= '';
  return { ...row, content };
}

/** Tổng hợp trạng thái nháp, chờ duyệt và bản công khai hiện tại của portfolio thợ. */
export async function portfolioState(unit: SqlUnit, owner: string) {
  const profile = await profileRow(unit, owner);
  if (!profile) throw new SqlProblem(404, 'Chưa có hồ sơ thợ.');
  const versions = await findProfileContentVersions(unit, profile.id);
  const draft = versions.find((row) => row.state === 'draft'),
    pending = versions.find((row) => row.state === 'pending_review');
  const latestReview = versions.find((row) => ['approved', 'rejected'].includes(row.state));
  const chosen =
    draft ||
    pending ||
    (latestReview?.state === 'rejected' ? latestReview : null) ||
    versions.find((row) => String(row.id) === String(profile.published_content_id)) ||
    versions[0];
  const contents = chosen ? await contentRow(unit, chosen.id) : null;
  const concepts = await assignedConcepts(unit, profile.id);
  return {
    photographer: await unit.external('users', profile.photographer_id, 'users'),
    name: profile.name || profile.username,
    concepts: concepts.map(({ sqlId: _id, ...value }) => value),
    content:
      contents?.content ||
      Object.fromEntries([
        ...Object.keys(limits).map((key) => [key, '']),
        ...Object.keys(sections).map((key) => [key, []]),
        ['portraitUrl', ''],
        ['coverUrl', ''],
        ['portfolio', []],
      ]),
    revision: profile.revision,
    published: !!profile.published,
    hasDraft: !!draft,
    publishedRevision: profile.published_revision,
    reviewStatus: pending ? 'pending_review' : latestReview?.state || 'draft',
    pendingContentId: pending ? String(pending.id) : null,
    pendingRevision: pending?.revision ?? null,
    reviewNote: latestReview?.review_note || '',
    reviewedAt: latestReview?.reviewed_at || null,
  };
}

/** Tạo DTO hồ sơ portfolio công khai đã duyệt kèm các concept và ảnh hợp lệ. */
export async function publicPortfolio(unit: SqlUnit, owner: string) {
  const profile = await profileRow(unit, owner);
  if (
    !profile ||
    !profile.published ||
    !profile.is_active ||
    profile.role_id !== 3 ||
    !profile.published_content_id
  )
    throw new SqlProblem(404, 'Không tìm thấy hồ sơ.');
  const contents = await contentRow(unit, profile.published_content_id);
  if (
    !contents ||
    String(contents.profile_id) !== String(profile.id) ||
    !['approved', 'legacy_published'].includes(contents.state) ||
    contents.revision !== profile.published_revision
  )
    throw new SqlProblem(404, 'Không tìm thấy hồ sơ.');
  const concepts = (await assignedConcepts(unit, profile.id))
    .filter((value) => value.active)
    .map(({ sqlId: _id, ...value }) => value);
  return {
    ...contents.content,
    _id: await unit.external('users', profile.photographer_id, 'users'),
    name: profile.name || profile.username,
    concepts,
    portfolio: contents.content.portfolio.filter(
      (image: any) => image.permitted && concepts.some((concept) => concept._id === image.concept),
    ),
  };
}

/** Tạo DTO danh sách toàn bộ concept và các concept đã phân công cho thợ. */
export async function photographerConceptsDto(unit: SqlUnit, photographerSqlId: string) {
  const profile = await findProfileIdByPhotographerId(unit, photographerSqlId);
  const allConcepts = await findAllActiveConcepts(unit);
  const assignedRows = profile ? await findAssignedConceptIdRows(unit, profile.id) : [];
  const assignedSet = new Set(assignedRows.map((r) => String(r.concept_id)));
  const concepts = await Promise.all(
    allConcepts.map(async (row) => ({
      _id: await unit.external('concepts', row.id, 'concepts'),
      name: row.name,
      active: !!row.active,
      assigned: assignedSet.has(String(row.id)),
    })),
  );
  return {
    photographer: await unit.external('users', photographerSqlId, 'users'),
    assignedConceptIds: concepts.filter((c) => c.assigned).map((c) => c._id),
    concepts: concepts.map(({ assigned: _assigned, ...rest }) => rest),
  };
}

/** Chuyển đổi bản ghi gửi duyệt portfolio sang DTO hiển thị trong danh sách. */
export async function portfolioReviewListItemDto(unit: SqlUnit, row: Record<string, any>) {
  return {
    _id: String(row.id),
    photographer: await unit.external('users', row.photographer_id, 'users'),
    name: row.name || row.username,
    revision: row.revision,
    state: row.state,
    submittedAt: row.submitted_at,
    reviewedAt: row.reviewed_at,
    reviewNote: row.review_note || '',
  };
}

/** Chuyển đổi nội dung bản gửi duyệt portfolio sang DTO chi tiết kèm thông tin thợ. */
export async function portfolioReviewDetailDto(
  unit: SqlUnit,
  content: Record<string, any> & { content: Record<string, any> },
) {
  const profile = await findProfileByIdWithUser(unit, content.profile_id);
  if (!profile) throw new SqlProblem(404, 'Không tìm thấy hồ sơ.');
  const concepts = await assignedConcepts(unit, profile.id);
  return {
    _id: String(content.id),
    photographer: await unit.external('users', profile.photographer_id, 'users'),
    name: profile.name || profile.username,
    concepts: concepts.map(({ sqlId: _id, ...value }) => value),
    content: content.content,
    revision: content.revision,
    state: content.state,
    submittedAt: content.submitted_at,
    reviewedAt: content.reviewed_at,
    reviewNote: content.review_note || '',
  };
}
