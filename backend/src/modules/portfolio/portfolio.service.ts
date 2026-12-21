import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import {
  integer,
  json,
  readSql,
  SqlProblem,
  transaction,
  type SqlUnit,
} from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import { authenticate, lockActor } from '../auth/auth.service';
import { text } from '../catalog/catalog.dto';
import {
  assignedConcepts,
  contentImages,
  contentRow,
  limits,
  photographerConceptsDto,
  portfolioReviewDetailDto,
  portfolioReviewListItemDto,
  portfolioState,
  publicPortfolio,
  sections,
} from './portfolio.dto';
import {
  allReferencedMedia,
  countPortfolioReviews,
  deletePortfolioImagesByContentId,
  findActivePhotographerUserForUpdate,
  findContentProfileId,
  findDraftContentForUpdate,
  findNextContentRevision,
  findNonDeletedConceptById,
  findPendingReviewContent,
  findPhotographerUser,
  findPortfolioReviewRows,
  findProfileIdByPhotographerId,
  findProfilePhotographerId,
  findProfileWithUserForUpdate,
  insertPhotographerProfile,
  insertPortfolioImage,
  insertProfileContent,
  profileRow,
  replacePhotographerConcepts,
  resolveConceptId,
  resolveReviewContentId,
  resolveUserId,
  updatePhotographerProfile,
  updateProfileContent,
} from './portfolio.repository';

export { contentImages, portfolioState, publicPortfolio };

/** Trả về đường dẫn thư mục lưu trữ tệp ảnh portfolio. */
const directory = () =>
  path.resolve(
    process.env.PORTFOLIO_UPLOAD_DIR || path.join(__dirname, '../../../../.data/portfolio-media'),
  );
/** Tạo đường dẫn API truy cập tệp ảnh portfolio của thợ. */
const mediaUrl = (owner: string, file: string) =>
  `/api/photographers/${owner}/portfolio-media/${file}`;
/** Kiểm tra tên tệp ảnh WebP có đúng định dạng UUID hay không. */
const fileName = (file: string) => /^[a-f0-9-]{36}\.webp$/.test(file);

/** Kiểm tra user thợ chụp ảnh đang hoạt động (throw 403 nếu không), tạo bản ghi photographer_profiles nếu chưa có và trả về dòng đã lock FOR UPDATE. */
async function ensureProfile(unit: SqlUnit, owner: SqlActor) {
  const user = await findActivePhotographerUserForUpdate(unit, owner.sqlId);
  if (!user) throw new SqlProblem(403, 'Tài khoản thợ không hoạt động.');
  const existing = await profileRow(unit, owner._id, true);
  if (existing) return existing;
  await insertPhotographerProfile(unit, owner.sqlId);
  return (await profileRow(unit, owner._id, true))!;
}

/** Kiểm tra hợp lệ nội dung văn bản, các mục hồ sơ và danh sách ảnh tác phẩm. */
function validateContent(input: any, concepts: { _id: string }[], allowed: Set<string>) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new SqlProblem(400, 'Nội dung hồ sơ không hợp lệ.');
  const content: Record<string, any> = {};
  for (const [field, max] of Object.entries(limits))
    content[field] = text(input[field] ?? '', max, false);
  for (const field of ['portraitUrl', 'coverUrl']) {
    const value = input[field] || '';
    if (typeof value !== 'string' || (value && !allowed.has(value)))
      throw new SqlProblem(400, 'Ảnh không thuộc hồ sơ của bạn.');
    content[field] = value;
  }
  for (const [field, max] of Object.entries(sections)) {
    const rows = input[field] ?? [];
    if (!Array.isArray(rows) || rows.length > max)
      throw new SqlProblem(400, 'Quá nhiều mục trong hồ sơ.');
    content[field] = rows.map((row: any) => ({
      title: text(row?.title, 120),
      description: text(row?.description ?? '', 600, false),
    }));
  }
  if (!Array.isArray(input.portfolio) || input.portfolio.length > 100)
    throw new SqlProblem(400, 'Tối đa 100 ảnh tác phẩm.');
  const images = input.portfolio.map((image: any) => {
    if (
      typeof image?.concept !== 'string' ||
      !concepts.some((concept) => concept._id === image.concept)
    )
      throw new SqlProblem(400, 'Ảnh phải thuộc concept được studio phân công.');
    if (typeof image.url !== 'string' || !allowed.has(image.url))
      throw new SqlProblem(400, 'Ảnh không thuộc hồ sơ của bạn.');
    return {
      concept: image.concept,
      url: image.url,
      caption: text(image.caption ?? '', 200, false),
      permitted: image.permitted === true,
    };
  });
  return { content, images };
}

/** Kiểm tra hồ sơ đã có ảnh đại diện để đủ điều kiện gửi duyệt hoặc công khai. */
function publishable(content: Record<string, any>) {
  if (!content.portraitUrl)
    throw new SqlProblem(400, 'Vui lòng tải lên ảnh đại diện trước khi gửi duyệt.');
}

/** Xóa các tệp ảnh mới tải lên nhưng không còn được tham chiếu trong cơ sở dữ liệu. */
async function cleanupUploads(owner: string, urls: string[]) {
  let referenced: Set<string>;
  try {
    referenced = await readSql(async (unit) => {
      const profile = await profileRow(unit, owner);
      return profile ? allReferencedMedia(unit, profile.id) : new Set<string>();
    });
  } catch {
    return;
  }
  for (const url of urls) {
    const file = url.split('/').pop()!;
    if (fileName(file) && url === mediaUrl(owner, file) && !referenced.has(url))
      await unlink(path.join(directory(), owner, file)).catch(() => undefined);
  }
}

/** Xác thực quyền xem ảnh công khai hoặc nội bộ và trả về đường dẫn tệp ảnh trên đĩa. */
export async function resolvePortfolioMediaFile(
  ownerParamId: string,
  file: string,
  authHeader?: string,
) {
  if (!fileName(file)) throw new SqlProblem(404, 'Không tìm thấy ảnh.');
  const found = await readSql(async (unit) => {
    const profile = await profileRow(unit, ownerParamId);
    if (!profile) return null;
    const owner = await unit.external('users', profile.photographer_id, 'users');
    const url = mediaUrl(owner, file);
    try {
      const visible = await publicPortfolio(unit, owner);
      if (contentImages(visible).includes(url)) return { owner, public: true };
    } catch (error) {
      if (!(error instanceof SqlProblem) || error.status !== 404) throw error;
    }
    return {
      owner,
      public: false,
      profileId: profile.id,
      photographerId: profile.photographer_id,
      url,
    };
  });
  if (!found) throw new SqlProblem(404, 'Không tìm thấy ảnh.');
  if (!found.public) {
    let user: SqlActor;
    try {
      user = await authenticate(authHeader);
    } catch (error) {
      if (error instanceof SqlProblem && error.status === 401)
        throw new SqlProblem(404, 'Không tìm thấy ảnh.');
      throw error;
    }
    if (
      !user.roles.some((role) => [1].includes(role)) &&
      (user.sqlId !== found.photographerId || !user.roles.includes(3))
    )
      throw new SqlProblem(404, 'Không tìm thấy ảnh.');
    if (!(await readSql((unit) => allReferencedMedia(unit, found.profileId!))).has(found.url!))
      throw new SqlProblem(404, 'Không tìm thấy ảnh.');
  }
  return path.join(directory(), found.owner, file);
}

/** Tạo hồ sơ nếu chưa có và trả về trạng thái portfolio của thợ hiện tại. */
export async function getOwnPortfolio(user: SqlActor) {
  await transaction((unit) => ensureProfile(unit, user));
  return readSql((unit) => portfolioState(unit, user._id));
}

/** Lấy thông tin portfolio công khai của thợ chụp ảnh theo ID. */
export async function getPublicPortfolioById(ownerId: string) {
  return readSql((unit) => publicPortfolio(unit, ownerId));
}

/** Resize/lưu ảnh WebP, kiểm tra optimistic locking (revision) và lưu nháp hoặc gửi duyệt revision mới cho portfolio của thợ. */
export async function saveOwnPortfolio(
  user: SqlActor,
  submit: boolean,
  rawContent: string,
  images: Express.Multer.File[],
) {
  let body: any;
  try {
    body = JSON.parse(rawContent);
  } catch {
    throw new SqlProblem(400, 'Nội dung hồ sơ không hợp lệ.');
  }
  const expected = integer(body?.revision, 'Phiên bản hồ sơ'),
    created: string[] = [];
  try {
    for (const file of images) {
      let buffer: Buffer;
      try {
        const image = sharp(file.buffer, { limitInputPixels: 24000000, animated: false });
        const meta = await image.metadata();
        if (!['jpeg', 'png', 'webp'].includes(meta.format || '') || (meta.pages || 1) > 1)
          throw new Error('Unsupported');
        buffer = await image
          .rotate()
          .resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 82 })
          .toBuffer();
      } catch {
        throw new SqlProblem(400, 'Chỉ nhận ảnh JPEG, PNG, WebP tĩnh, tối đa 24 megapixel.');
      }
      const name = randomUUID() + '.webp';
      await mkdir(path.join(directory(), user._id), { recursive: true });
      await writeFile(path.join(directory(), user._id, name), buffer, { flag: 'wx' });
      created.push(mediaUrl(user._id, name));
    }
    const resolve = (url: any) => {
      if (typeof url === 'string' && url.startsWith('upload:')) {
        const index = Number(url.slice(7));
        if (!Number.isInteger(index) || !created[index])
          throw new SqlProblem(400, 'Ảnh upload không hợp lệ.');
        return created[index];
      }
      return url;
    };
    const input = body.content;
    if (!input || typeof input !== 'object')
      throw new SqlProblem(400, 'Nội dung hồ sơ không hợp lệ.');
    const payload = {
      ...input,
      portraitUrl: resolve(input.portraitUrl),
      coverUrl: resolve(input.coverUrl),
      portfolio: Array.isArray(input.portfolio)
        ? input.portfolio.map((image: any) => ({ ...image, url: resolve(image?.url) }))
        : input.portfolio,
    };
    await transaction(async (unit) => {
      const profile = await ensureProfile(unit, user);
      if (!profile.is_active || profile.role_id !== 3)
        throw new SqlProblem(403, 'Tài khoản thợ không hoạt động.');
      if (profile.revision !== expected)
        throw new SqlProblem(409, 'Hồ sơ đã thay đổi. Hãy tải lại.');
      if (submit && (await findPendingReviewContent(unit, profile.id)))
        throw new SqlProblem(409, 'Bạn đang có một bản chờ duyệt.');
      const concepts = await assignedConcepts(unit, profile.id),
        allowed = await allReferencedMedia(unit, profile.id);
      created.forEach((url) => allowed.add(url));
      const data = validateContent(payload, concepts, allowed);
      if (submit) publishable(data.content);
      const draft = await findDraftContentForUpdate(unit, profile.id);
      const revision =
        draft?.revision ?? Number((await findNextContentRevision(unit, profile.id))!.revision);
      const row = {
        content: json(data.content),
        state: submit ? 'pending_review' : 'draft',
        submitted_by: submit ? user.sqlId : null,
        submitted_at: submit ? new Date() : null,
        updated_at: new Date(),
      };
      const id =
        draft?.id ||
        (await insertProfileContent(unit, {
          profile_id: profile.id,
          revision,
          ...row,
          created_at: new Date(),
        }));
      if (draft) {
        await updateProfileContent(unit, id, row);
        await deletePortfolioImagesByContentId(unit, id);
      }
      for (const [position, image] of data.images.entries())
        await insertPortfolioImage(unit, {
          content_id: id,
          concept_id: await resolveConceptId(unit, image.concept),
          url: image.url,
          caption: image.caption,
          permitted: image.permitted,
          position,
        });
      await updatePhotographerProfile(unit, profile.id, {
        revision: profile.revision + 1,
        updated_at: new Date(),
      });
    });
    await cleanupUploads(user._id, created);
    return readSql((unit) => portfolioState(unit, user._id));
  } catch (error) {
    if (!(error instanceof SqlProblem && error.code === 'COMMIT_UNKNOWN'))
      await cleanupUploads(user._id, created);
    throw error;
  }
}

/** Kiểm tra tài khoản thợ và trả về DTO các concept được phân công. */
async function loadPhotographerConcepts(unit: SqlUnit, rawId: string) {
  const photographerSqlId = await resolveUserId(unit, rawId);
  const person = await findPhotographerUser(unit, photographerSqlId);
  if (!person) throw new SqlProblem(404, 'Không tìm thấy tài khoản thợ chụp ảnh.');
  return photographerConceptsDto(unit, photographerSqlId);
}

/** Lấy DTO danh sách các concept chưa bị xóa và danh sách ID concept đã phân công cho thợ chụp ảnh. */
export async function getPhotographerConcepts(photographerId: string) {
  return readSql((unit) => loadPhotographerConcepts(unit, photographerId));
}

/** Cập nhật danh sách concept phân công cho thợ chụp ảnh trong transaction. */
export async function updatePhotographerConcepts(
  currentActor: SqlActor,
  photographerId: string,
  rawIds: unknown,
) {
  if (!Array.isArray(rawIds) || rawIds.length > 100 || rawIds.some((v) => typeof v !== 'string'))
    throw new SqlProblem(400, 'Danh sách concept phân công không hợp lệ.');
  const uniqueInputIds = [...new Set(rawIds.map((v) => v.trim()).filter(Boolean))];
  return transaction(async (unit) => {
    await lockActor(unit, currentActor, [1]);
    const photographerSqlId = await resolveUserId(unit, photographerId);
    const person = await findPhotographerUser(unit, photographerSqlId, true);
    if (!person) throw new SqlProblem(404, 'Không tìm thấy tài khoản thợ chụp ảnh.');
    let profile = await findProfileIdByPhotographerId(unit, photographerSqlId, true);
    if (!profile) {
      const newId = await insertPhotographerProfile(unit, photographerSqlId);
      profile = { id: newId };
    }
    const resolvedConceptIds: string[] = [];
    for (const extId of uniqueInputIds) {
      const sqlConceptId = await resolveConceptId(unit, extId);
      const foundConcept = await findNonDeletedConceptById(unit, sqlConceptId);
      if (!foundConcept) throw new SqlProblem(400, 'Có concept không tồn tại hoặc đã bị xóa.');
      resolvedConceptIds.push(String(sqlConceptId));
    }
    await replacePhotographerConcepts(unit, profile.id, resolvedConceptIds);
    return loadPhotographerConcepts(unit, photographerId);
  }, true);
}

/** Lấy danh sách phân trang các bản gửi duyệt portfolio theo trạng thái và thợ. */
export async function listPortfolioReviews(query: Record<string, any>) {
  const page = integer(query.page ?? 1, 'Trang', 1, 100000),
    limit = integer(query.limit ?? 20, 'Số bản ghi', 1, 50),
    status = query.status ?? 'pending_review';
  if (!['pending_review', 'approved', 'rejected'].includes(String(status)))
    throw new SqlProblem(400, 'Trạng thái duyệt không hợp lệ.');
  const result = await readSql(async (unit) => {
    const photographer = query.photographer ? await resolveUserId(unit, query.photographer) : null;
    const rows = await findPortfolioReviewRows(
      unit,
      status,
      photographer,
      limit,
      (page - 1) * limit,
    );
    const total = (await countPortfolioReviews(unit, status, photographer))!.total;
    return {
      rows: await Promise.all(rows.map((row) => portfolioReviewListItemDto(unit, row))),
      total,
    };
  });
  return { rows: result.rows, pagination: { total: result.total, page, limit } };
}

/** Lấy chi tiết một bản gửi duyệt portfolio theo ID. */
export async function getPortfolioReviewDetail(reviewId: string) {
  return readSql(async (unit) => {
    const content = await contentRow(unit, await resolveReviewContentId(unit, reviewId));
    if (!content) throw new SqlProblem(404, 'Không tìm thấy bản gửi.');
    return portfolioReviewDetailDto(unit, content);
  });
}

/** Phê duyệt hoặc từ chối bản gửi portfolio và cập nhật bản công khai nếu được duyệt. */
export async function reviewPortfolioSubmission(
  currentActor: SqlActor,
  decision: 'approve' | 'reject',
  reviewId: string,
  body: Record<string, any>,
) {
  const note = text(body.reviewNote ?? '', 1000, decision === 'reject');
  const owner = await transaction(async (unit) => {
    const id = await resolveReviewContentId(unit, reviewId),
      initial = await findContentProfileId(unit, id);
    if (!initial) throw new SqlProblem(404, 'Không tìm thấy bản gửi.');
    const owner = await findProfilePhotographerId(unit, initial.profile_id);
    if (!owner) throw new SqlProblem(404, 'Không tìm thấy hồ sơ.');
    await lockActor(unit, currentActor, [1], [owner.photographer_id]);
    const profile = await findProfileWithUserForUpdate(unit, initial.profile_id);
    const content = await contentRow(unit, id);
    if (!profile || !profile.is_active || profile.role_id !== 3)
      throw new SqlProblem(409, 'Tài khoản thợ không còn hoạt động.');
    if (
      !content ||
      content.state !== 'pending_review' ||
      content.revision !== integer(body.expectedRevision, 'Phiên bản nội dung')
    )
      throw new SqlProblem(409, 'Bản gửi đã được xử lý hoặc thay đổi.');
    if (decision === 'approve') publishable(content.content);
    await updateProfileContent(unit, id, {
      state: decision === 'approve' ? 'approved' : 'rejected',
      reviewed_by: currentActor.sqlId,
      reviewed_at: new Date(),
      review_note: note || null,
      updated_at: new Date(),
    });
    await updatePhotographerProfile(unit, profile.id, {
      revision: profile.revision + 1,
      ...(decision === 'approve'
        ? { published: true, published_content_id: id, published_revision: content.revision }
        : {}),
      updated_at: new Date(),
    });
    return unit.external('users', profile.photographer_id, 'users');
  });
  return readSql((unit) => portfolioState(unit, owner));
}
