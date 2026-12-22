import { readJson, type SqlUnit } from '../../mysql/database';

/** Resolve external ID thợ và lấy bản ghi photographer_profiles join users (hỗ trợ lock FOR UPDATE). */
export async function profileRow(unit: SqlUnit, owner: string, lock = false) {
  const id = await unit.resolve('users', owner, ['users']);
  return unit.one(
    'SELECT p.*,u.username,u.name,u.is_active,u.role_id FROM photographer_profiles p JOIN users u ON u.id=p.photographer_id WHERE p.photographer_id=?' +
      (lock ? ' FOR UPDATE' : ''),
    [id],
  );
}

/** Lấy bản ghi photographer_profiles join users (name, username) theo profileId. */
export async function findProfileByIdWithUser(unit: SqlUnit, profileId: string) {
  return unit.one(
    'SELECT p.*,u.name,u.username FROM photographer_profiles p JOIN users u ON u.id=p.photographer_id WHERE p.id=?',
    [profileId],
  );
}

/** Lock (FOR UPDATE) bản ghi photographer_profiles join users (is_active, role_id) theo profileId. */
export async function findProfileWithUserForUpdate(unit: SqlUnit, profileId: string) {
  return unit.one(
    'SELECT p.*,u.is_active,u.role_id FROM photographer_profiles p JOIN users u ON u.id=p.photographer_id WHERE p.id=? FOR UPDATE',
    [profileId],
  );
}

/** Lấy danh sách concept (deleted_at IS NULL) đã phân công cho profileId từ concepts và photographer_concepts. */
export async function findAssignedConceptRows(unit: SqlUnit, profileId: string) {
  return unit.rows(
    'SELECT c.id,c.name,c.active FROM concepts c JOIN photographer_concepts pc ON pc.concept_id=c.id WHERE pc.profile_id=? AND c.deleted_at IS NULL ORDER BY c.id',
    [profileId],
  );
}

/** Lấy bản ghi photographer_profile_contents theo ID. */
export async function findProfileContentById(unit: SqlUnit, id: string) {
  return unit.one('SELECT * FROM photographer_profile_contents WHERE id=?', [id]);
}

/** Lấy danh sách ảnh trong bảng photographer_portfolio_images theo content_id, sắp xếp theo position và id. */
export async function findPortfolioImagesByContentId(unit: SqlUnit, contentId: string) {
  return unit.rows(
    'SELECT * FROM photographer_portfolio_images WHERE content_id=? ORDER BY position,id',
    [contentId],
  );
}

/** Tập hợp toàn bộ URL ảnh (portraitUrl, coverUrl, ảnh portfolio) được tham chiếu trong photographer_profile_contents và photographer_portfolio_images của hồ sơ. */
export async function allReferencedMedia(unit: SqlUnit, profileId: string) {
  const rows = await unit.rows(
    'SELECT id,content FROM photographer_profile_contents WHERE profile_id=?',
    [profileId],
  );
  const result = new Set<string>();
  for (const row of rows) {
    const content = readJson<Record<string, any>>(row.content, {});
    for (const value of [content.portraitUrl, content.coverUrl]) if (value) result.add(value);
  }
  const images = await unit.rows<{ url: string }>(
    'SELECT i.url FROM photographer_portfolio_images i JOIN photographer_profile_contents c ON c.id=i.content_id WHERE c.profile_id=?',
    [profileId],
  );
  for (const image of images) result.add(image.url);
  return result;
}

/** Lock (FOR UPDATE) và kiểm tra user đang hoạt động với role_id=3 trong bảng users. */
export async function findActivePhotographerUserForUpdate(unit: SqlUnit, userId: string) {
  return unit.one('SELECT id FROM users WHERE id=? AND role_id=3 AND is_active=1 FOR UPDATE', [
    userId,
  ]);
}

/** Thêm mới bản ghi photographer_profiles cho photographer_id với published=false. */
export async function insertPhotographerProfile(unit: SqlUnit, photographerId: string) {
  return unit.insert('photographer_profiles', {
    photographer_id: photographerId,
    published: false,
    created_at: new Date(),
    updated_at: new Date(),
  });
}

/** Lấy các revision nội dung trong bảng photographer_profile_contents theo profile_id, sắp xếp mới nhất trước. */
export async function findProfileContentVersions(unit: SqlUnit, profileId: string) {
  return unit.rows(
    'SELECT id,state,revision,submitted_at,reviewed_at,review_note FROM photographer_profile_contents WHERE profile_id=? ORDER BY revision DESC,id DESC',
    [profileId],
  );
}

/** Tìm bản ghi đang ở trạng thái pending_review trong photographer_profile_contents theo profile_id. */
export async function findPendingReviewContent(unit: SqlUnit, profileId: string) {
  return unit.one(
    "SELECT id FROM photographer_profile_contents WHERE profile_id=? AND state='pending_review'",
    [profileId],
  );
}

/** Lock (FOR UPDATE) bản ghi state='draft' trong photographer_profile_contents theo profile_id. */
export async function findDraftContentForUpdate(unit: SqlUnit, profileId: string) {
  return unit.one(
    "SELECT id,revision FROM photographer_profile_contents WHERE profile_id=? AND state='draft' FOR UPDATE",
    [profileId],
  );
}

/** Tính số revision kế tiếp (MAX(revision)+1) trong photographer_profile_contents theo profile_id. */
export async function findNextContentRevision(unit: SqlUnit, profileId: string) {
  return unit.one(
    'SELECT COALESCE(MAX(revision),-1)+1 AS revision FROM photographer_profile_contents WHERE profile_id=?',
    [profileId],
  );
}

/** Thêm mới bản ghi vào bảng photographer_profile_contents. */
export async function insertProfileContent(unit: SqlUnit, row: Record<string, unknown>) {
  return unit.insert('photographer_profile_contents', row);
}

/** Cập nhật bản ghi trong bảng photographer_profile_contents theo ID. */
export async function updateProfileContent(
  unit: SqlUnit,
  id: string,
  row: Record<string, unknown>,
) {
  return unit.update('photographer_profile_contents', 'id', id, row);
}

/** Xóa toàn bộ bản ghi trong photographer_portfolio_images theo content_id. */
export async function deletePortfolioImagesByContentId(unit: SqlUnit, contentId: string) {
  return unit.execute('DELETE FROM photographer_portfolio_images WHERE content_id=?', [contentId]);
}

/** Thêm mới bản ghi ảnh vào bảng photographer_portfolio_images. */
export async function insertPortfolioImage(unit: SqlUnit, row: Record<string, unknown>) {
  return unit.insert('photographer_portfolio_images', row);
}

/** Resolve external ID của concept sang SQL ID trong bảng concepts. */
export async function resolveConceptId(unit: SqlUnit, extId: string) {
  return unit.resolve('concepts', extId, ['concepts']);
}

/** Cập nhật bản ghi trong bảng photographer_profiles theo ID. */
export async function updatePhotographerProfile(
  unit: SqlUnit,
  id: string,
  row: Record<string, unknown>,
) {
  return unit.update('photographer_profiles', 'id', id, row);
}

/** Resolve external ID của user sang SQL ID trong bảng users. */
export async function resolveUserId(unit: SqlUnit, rawId: string) {
  return unit.resolve('users', rawId, ['users']);
}

/** Tìm user có role_id=3 trong bảng users theo ID (hỗ trợ lock FOR UPDATE). */
export async function findPhotographerUser(unit: SqlUnit, photographerSqlId: string, lock = false) {
  return unit.one(
    `SELECT id,role_id FROM users WHERE id=? AND role_id=3${lock ? ' FOR UPDATE' : ''}`,
    [photographerSqlId],
  );
}

/** Lấy id từ bảng photographer_profiles theo photographer_id (hỗ trợ lock FOR UPDATE). */
export async function findProfileIdByPhotographerId(
  unit: SqlUnit,
  photographerSqlId: string,
  lock = false,
) {
  return unit.one(
    `SELECT id FROM photographer_profiles WHERE photographer_id=?${lock ? ' FOR UPDATE' : ''}`,
    [photographerSqlId],
  );
}

/** Lấy danh sách tất cả concept (deleted_at IS NULL) từ bảng concepts. */
export async function findAllActiveConcepts(unit: SqlUnit) {
  return unit.rows(
    'SELECT id,name,active FROM concepts WHERE deleted_at IS NULL ORDER BY active DESC,name,id',
  );
}

/** Lấy danh sách ID concept chưa bị xóa đã phân công cho hồ sơ thợ. */
export async function findAssignedConceptIdRows(unit: SqlUnit, profileId: string) {
  return unit.rows(
    'SELECT pc.concept_id FROM photographer_concepts pc JOIN concepts c ON c.id=pc.concept_id WHERE pc.profile_id=? AND c.deleted_at IS NULL',
    [profileId],
  );
}

/** Tìm concept theo ID (deleted_at IS NULL) trong bảng concepts. */
export async function findNonDeletedConceptById(unit: SqlUnit, sqlConceptId: string) {
  return unit.one('SELECT id FROM concepts WHERE id=? AND deleted_at IS NULL', [sqlConceptId]);
}

/** Xóa toàn bộ và ghi lại danh sách concept phân công trong bảng photographer_concepts theo profile_id. */
export async function replacePhotographerConcepts(
  unit: SqlUnit,
  profileId: string,
  conceptSqlIds: string[],
) {
  await unit.execute('DELETE FROM photographer_concepts WHERE profile_id=?', [profileId]);
  for (const conceptSqlId of [...new Set(conceptSqlIds)]) {
    await unit.execute('INSERT INTO photographer_concepts(profile_id,concept_id) VALUES (?,?)', [
      profileId,
      conceptSqlId,
    ]);
  }
}

/** Truy vấn phân trang các bản gửi duyệt trong photographer_profile_contents join photographer_profiles và users theo state và photographer_id. */
export async function findPortfolioReviewRows(
  unit: SqlUnit,
  status: string,
  photographer: string | null,
  limit: number,
  offset: number,
) {
  return unit.rows(
    'SELECT c.id,c.profile_id,c.revision,c.state,c.submitted_at,c.reviewed_at,c.review_note,p.photographer_id,u.name,u.username FROM photographer_profile_contents c JOIN photographer_profiles p ON p.id=c.profile_id JOIN users u ON u.id=p.photographer_id WHERE c.state=? AND (? IS NULL OR p.photographer_id=?) ORDER BY c.submitted_at,c.id LIMIT ? OFFSET ?',
    [status, photographer, photographer, limit, offset],
  );
}

/** Đếm tổng số bản ghi photographer_profile_contents khớp state và photographer_id. */
export async function countPortfolioReviews(
  unit: SqlUnit,
  status: string,
  photographer: string | null,
) {
  return unit.one(
    'SELECT COUNT(*) AS total FROM photographer_profile_contents c JOIN photographer_profiles p ON p.id=c.profile_id WHERE c.state=? AND (? IS NULL OR p.photographer_id=?)',
    [status, photographer, photographer],
  );
}

/** Resolve external ID bản gửi duyệt sang SQL ID trong bảng photographer_profile_contents. */
export async function resolveReviewContentId(unit: SqlUnit, reviewId: string) {
  return unit.resolve('photographer_profile_contents', reviewId);
}

/** Lấy profile_id từ bảng photographer_profile_contents theo ID. */
export async function findContentProfileId(unit: SqlUnit, contentId: string) {
  return unit.one('SELECT profile_id FROM photographer_profile_contents WHERE id=?', [contentId]);
}

/** Lấy photographer_id từ bảng photographer_profiles theo ID. */
export async function findProfilePhotographerId(unit: SqlUnit, profileId: string) {
  return unit.one('SELECT photographer_id FROM photographer_profiles WHERE id=?', [profileId]);
}
