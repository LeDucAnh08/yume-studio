import { json, readSql, SqlProblem, transaction } from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import type { PackageImage } from '../../types/packageContent';
import { readPackageContent } from '../../utils/packageContentInput';
import { lockActor } from '../auth/auth.service';
import { extractPackageGallery, packageContentDto } from './packageContent.dto';
import {
  findPackageForContent,
  findPackageForContentUpdate,
  resolvePackageContentId,
  updatePackageContentDetails,
} from './packageContent.repository';
import { deletePackageImages, storePackageImage } from './packageMedia';

/** Validate payload, lưu ảnh upload, kiểm tra details_version (optimistic locking) và cập nhật details trong transaction (tự xóa ảnh mới nếu lỗi). */
export async function updatePackageContent(
  user: SqlActor,
  packageId: string,
  rawContent: unknown,
  files: Express.Multer.File[],
) {
  let parsed: ReturnType<typeof readPackageContent>;
  try {
    parsed = readPackageContent(JSON.parse(String(rawContent)), files.length);
  } catch (error) {
    throw new SqlProblem(
      400,
      error instanceof SyntaxError ? 'Nội dung JSON không hợp lệ.' : (error as Error).message,
    );
  }

  const stored: PackageImage[] = [];
  try {
    const previous = await readSql(async (unit) => {
      const id = await resolvePackageContentId(unit, packageId);
      const row = await findPackageForContent(unit, id);
      if (!row) throw new SqlProblem(404, 'Gói dịch vụ không còn tồn tại.');
      if (row.details_version !== parsed.version)
        throw new SqlProblem(409, 'Nội dung đã thay đổi. Hãy tải lại trước khi lưu.');
      return { id, gallery: extractPackageGallery(row) };
    });

    if (
      parsed.details.gallery.some(
        (image) => image.id && !previous.gallery.some((old: PackageImage) => old.id === image.id),
      )
    )
      throw new SqlProblem(400, 'Ảnh không thuộc gói dịch vụ này.');

    for (const file of files) {
      try {
        stored.push(await storePackageImage(file));
      } catch (error) {
        throw new SqlProblem(400, (error as Error).message);
      }
    }

    const gallery = parsed.details.gallery.map((image) => ({
      ...(image.id
        ? previous.gallery.find((old: PackageImage) => old.id === image.id)
        : stored[image.uploadIndex!]),
      alt: image.alt,
      caption: image.caption,
    }));

    return await transaction(async (unit) => {
      await lockActor(unit, user, [1]);
      const row = await findPackageForContentUpdate(unit, previous.id);
      if (!row || row.details_version !== parsed.version)
        throw new SqlProblem(409, 'Nội dung đã thay đổi. Hãy tải lại trước khi lưu.');
      await updatePackageContentDetails(
        unit,
        previous.id,
        json({ ...parsed.details, gallery }),
        parsed.version + 1,
      );
      return packageContentDto(unit, (await findPackageForContent(unit, previous.id))!);
    });
  } catch (error) {
    if (!(error instanceof SqlProblem && error.code === 'COMMIT_UNKNOWN'))
      await deletePackageImages(stored.map((image) => image.id));
    throw error;
  }
}
