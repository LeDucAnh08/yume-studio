import { readJson, type SqlUnit } from '../../mysql/database';

export async function profileRow(unit: SqlUnit, owner: string, lock = false) {
  const id = await unit.resolve('users', owner, ['users']);
  return unit.one(
    'SELECT p.*,u.username,u.name,u.is_active,u.role_id FROM photographer_profiles p JOIN users u ON u.id=p.photographer_id WHERE p.photographer_id=?' +
      (lock ? ' FOR UPDATE' : ''),
    [id],
  );
}

export async function findProfileByIdWithUser(unit: SqlUnit, profileId: string) {
  return unit.one(
    'SELECT p.*,u.name,u.username FROM photographer_profiles p JOIN users u ON u.id=p.photographer_id WHERE p.id=?',
    [profileId],
  );
}

export async function findProfileWithUserForUpdate(unit: SqlUnit, profileId: string) {
  return unit.one(
    'SELECT p.*,u.is_active,u.role_id FROM photographer_profiles p JOIN users u ON u.id=p.photographer_id WHERE p.id=? FOR UPDATE',
    [profileId],
  );
}

export async function findAssignedConceptRows(unit: SqlUnit, profileId: string) {
  return unit.rows(
    'SELECT c.id,c.name,c.active FROM concepts c JOIN photographer_concepts pc ON pc.concept_id=c.id WHERE pc.profile_id=? AND c.deleted_at IS NULL ORDER BY c.id',
    [profileId],
  );
}

export async function findProfileContentById(unit: SqlUnit, id: string) {
  return unit.one('SELECT * FROM photographer_profile_contents WHERE id=?', [id]);
}

export async function findPortfolioImagesByContentId(unit: SqlUnit, contentId: string) {
  return unit.rows(
    'SELECT * FROM photographer_portfolio_images WHERE content_id=? ORDER BY position,id',
    [contentId],
  );
}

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

export async function findActivePhotographerUserForUpdate(unit: SqlUnit, userId: string) {
  return unit.one('SELECT id FROM users WHERE id=? AND role_id=3 AND is_active=1 FOR UPDATE', [
    userId,
  ]);
}

export async function insertPhotographerProfile(unit: SqlUnit, photographerId: string) {
  return unit.insert('photographer_profiles', {
    photographer_id: photographerId,
    published: false,
    created_at: new Date(),
    updated_at: new Date(),
  });
}

export async function findProfileContentVersions(unit: SqlUnit, profileId: string) {
  return unit.rows(
    'SELECT id,state,revision,submitted_at,reviewed_at,review_note FROM photographer_profile_contents WHERE profile_id=? ORDER BY revision DESC,id DESC',
    [profileId],
  );
}

export async function findPendingReviewContent(unit: SqlUnit, profileId: string) {
  return unit.one(
    "SELECT id FROM photographer_profile_contents WHERE profile_id=? AND state='pending_review'",
    [profileId],
  );
}

export async function findDraftContentForUpdate(unit: SqlUnit, profileId: string) {
  return unit.one(
    "SELECT id,revision FROM photographer_profile_contents WHERE profile_id=? AND state='draft' FOR UPDATE",
    [profileId],
  );
}

export async function findNextContentRevision(unit: SqlUnit, profileId: string) {
  return unit.one(
    'SELECT COALESCE(MAX(revision),-1)+1 AS revision FROM photographer_profile_contents WHERE profile_id=?',
    [profileId],
  );
}

export async function insertProfileContent(unit: SqlUnit, row: Record<string, unknown>) {
  return unit.insert('photographer_profile_contents', row);
}

export async function updateProfileContent(
  unit: SqlUnit,
  id: string,
  row: Record<string, unknown>,
) {
  return unit.update('photographer_profile_contents', 'id', id, row);
}

export async function deletePortfolioImagesByContentId(unit: SqlUnit, contentId: string) {
  return unit.execute('DELETE FROM photographer_portfolio_images WHERE content_id=?', [contentId]);
}

export async function insertPortfolioImage(unit: SqlUnit, row: Record<string, unknown>) {
  return unit.insert('photographer_portfolio_images', row);
}

export async function resolveConceptId(unit: SqlUnit, extId: string) {
  return unit.resolve('concepts', extId, ['concepts']);
}

export async function updatePhotographerProfile(
  unit: SqlUnit,
  id: string,
  row: Record<string, unknown>,
) {
  return unit.update('photographer_profiles', 'id', id, row);
}

export async function resolveUserId(unit: SqlUnit, rawId: string) {
  return unit.resolve('users', rawId, ['users']);
}

export async function findPhotographerUser(unit: SqlUnit, photographerSqlId: string, lock = false) {
  return unit.one(
    `SELECT id,role_id FROM users WHERE id=? AND role_id=3${lock ? ' FOR UPDATE' : ''}`,
    [photographerSqlId],
  );
}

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

export async function findAllActiveConcepts(unit: SqlUnit) {
  return unit.rows(
    'SELECT id,name,active FROM concepts WHERE deleted_at IS NULL ORDER BY active DESC,name,id',
  );
}

export async function findAssignedConceptIdRows(unit: SqlUnit, profileId: string) {
  return unit.rows(
    'SELECT pc.concept_id FROM photographer_concepts pc JOIN concepts c ON c.id=pc.concept_id WHERE pc.profile_id=? AND c.deleted_at IS NULL',
    [profileId],
  );
}

export async function findNonDeletedConceptById(unit: SqlUnit, sqlConceptId: string) {
  return unit.one('SELECT id FROM concepts WHERE id=? AND deleted_at IS NULL', [sqlConceptId]);
}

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

export async function resolveReviewContentId(unit: SqlUnit, reviewId: string) {
  return unit.resolve('photographer_profile_contents', reviewId);
}

export async function findContentProfileId(unit: SqlUnit, contentId: string) {
  return unit.one('SELECT profile_id FROM photographer_profile_contents WHERE id=?', [contentId]);
}

export async function findProfilePhotographerId(unit: SqlUnit, profileId: string) {
  return unit.one('SELECT photographer_id FROM photographer_profiles WHERE id=?', [profileId]);
}
