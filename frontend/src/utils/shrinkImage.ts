export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_SIDE = 1920;

/**
 * Thu nhỏ ảnh quá nặng ngay trên trình duyệt (cạnh dài tối đa 1920 px, giống bước xử lý ở server)
 * để vừa giới hạn tải lên. Ném lỗi nếu không đọc được ảnh hoặc sau khi nén vẫn quá nặng.
 */
export async function shrinkImage(file: File): Promise<File> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('Không đọc được ảnh. Hãy chọn tệp JPEG, PNG hoặc WebP hợp lệ.');
  }
  try {
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Trình duyệt không hỗ trợ thu nhỏ ảnh.');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const type = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp';
    for (const quality of [0.85, 0.7, 0.55]) {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, type, quality),
      );
      if (blob && blob.size <= MAX_UPLOAD_BYTES) {
        const extension = blob.type === 'image/jpeg' ? 'jpg' : 'webp';
        return new File([blob], file.name.replace(/\.[^.]+$/, '') + `.${extension}`, {
          type: blob.type,
        });
      }
    }
    throw new Error('Ảnh vẫn quá nặng sau khi thu nhỏ. Hãy chọn ảnh khác.');
  } finally {
    bitmap.close();
  }
}
