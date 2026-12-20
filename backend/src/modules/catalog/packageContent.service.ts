import { json, readJson, readSql, SqlProblem, transaction } from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import type { PackageImage } from '../../types/packageContent';
import { readPackageContent } from '../../utils/packageContentInput';
import { lockActor } from '../accounts/accounts.service';
import { packageDto } from './catalog';
import { deletePackageImages, storePackageImage } from './packageMedia';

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
      const id = await unit.resolve('yearbook_packages', packageId, ['packages']);
      const row = await unit.one('SELECT * FROM yearbook_packages WHERE id=?', [id]);
      if (!row) throw new SqlProblem(404, 'Gói dịch vụ không còn tồn tại.');
      if (row.details_version !== parsed.version)
        throw new SqlProblem(409, 'Nội dung đã thay đổi. Hãy tải lại trước khi lưu.');
      return { id, gallery: readJson<Record<string, any>>(row.details, {}).gallery || [] };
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
      const row = await unit.one('SELECT * FROM yearbook_packages WHERE id=? FOR UPDATE', [
        previous.id,
      ]);
      if (!row || row.details_version !== parsed.version)
        throw new SqlProblem(409, 'Nội dung đã thay đổi. Hãy tải lại trước khi lưu.');
      await unit.update('yearbook_packages', 'id', previous.id, {
        details: json({ ...parsed.details, gallery }),
        details_version: parsed.version + 1,
        updated_at: new Date(),
      });
      return packageDto(
        unit,
        (await unit.one('SELECT * FROM yearbook_packages WHERE id=?', [previous.id]))!,
      );
    });
  } catch (error) {
    if (!(error instanceof SqlProblem && error.code === 'COMMIT_UNKNOWN'))
      await deletePackageImages(stored.map((image) => image.id));
    throw error;
  }
}
