import ExcelJS from 'exceljs';
import { createStudentDraft, type BookingStudentDraft } from '../services/bookingDraft';

export const studentExcelColumns = [
  { key: 'name', label: 'Họ tên', aliases: ['ho ten', 'ho va ten'] },
  { key: 'phone', label: 'Số điện thoại', aliases: ['so dien thoai', 'sdt', 'dien thoai'] },
  { key: 'height', label: 'Chiều cao (cm)', aliases: ['chieu cao cm', 'chieu cao'] },
  { key: 'weight', label: 'Cân nặng (kg)', aliases: ['can nang kg', 'can nang'] },
  { key: 'pantsSize', label: 'Size quần', aliases: ['size quan', 'co quan'] },
  { key: 'shirtSize', label: 'Size áo', aliases: ['size ao', 'co ao'] },
] as const;

const normalizeHeader = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export async function readStudentExcel(file: File): Promise<BookingStudentDraft[]> {
  if (!/\.xlsx$/i.test(file.name)) {
    throw new Error('Vui lòng chọn file Excel .xlsx. Với file .xls, hãy lưu lại thành .xlsx.');
  }
  if (file.size > 5 * 1024 * 1024) throw new Error('File Excel tối đa 5 MB.');
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(await file.arrayBuffer());
  } catch {
    throw new Error('Không đọc được file Excel. Vui lòng kiểm tra file hoặc dùng file mẫu.');
  }
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new Error('File Excel chưa có trang tính.');
  const columns = new Map<keyof BookingStudentDraft, number>();
  let headerRow = 0;
  for (let index = 1; index <= Math.min(sheet.rowCount, 20); index++) {
    columns.clear();
    sheet.getRow(index).eachCell((cell, column) => {
      const header = normalizeHeader(cell.text);
      const field = studentExcelColumns.find(({ aliases }) =>
        aliases.some((alias) => alias === header),
      );
      if (field) {
        if (columns.has(field.key))
          throw new Error(`Cột “${field.label}” bị lặp trong file Excel.`);
        columns.set(field.key, column);
      }
    });
    if (columns.has('name')) {
      headerRow = index;
      break;
    }
  }
  if (!headerRow) throw new Error('Không tìm thấy cột “Họ tên”. Vui lòng dùng file mẫu.');
  const students: BookingStudentDraft[] = [];
  sheet.eachRow((row, index) => {
    if (index <= headerRow) return;
    const student = createStudentDraft();
    for (const [key, column] of columns) {
      const cell = row.getCell(column);
      if (
        cell.value &&
        typeof cell.value === 'object' &&
        ('formula' in cell.value || 'sharedFormula' in cell.value || 'error' in cell.value)
      ) {
        throw new Error(
          `Dòng ${index}: vui lòng thay công thức hoặc ô lỗi bằng giá trị trước khi nhập.`,
        );
      }
      let value = cell.text.trim();
      // Excel can discard the leading zero when a Vietnamese phone is stored as a number.
      if (key === 'phone' && typeof cell.value === 'number' && /^[1-9]\d{8}$/.test(value)) {
        value = `0${value}`;
      }
      if (key === 'height' || key === 'weight') value = value.replace(',', '.');
      student[key] = value;
    }
    if (!Object.values(student).some(Boolean)) return;
    students.push(student);
    if (students.length > 1000) throw new Error('Mỗi lần chỉ nhập tối đa 1.000 học sinh.');
  });
  if (!students.length) throw new Error('Không tìm thấy dữ liệu học sinh trong file Excel.');
  return students;
}

export async function createStudentExcelTemplate() {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Học sinh');
  sheet.columns = [
    { header: 'STT', key: 'index', width: 8 },
    ...studentExcelColumns.map(({ key, label }) => ({
      header: label,
      key,
      width: key === 'name' ? 30 : 22,
    })),
  ];
  sheet.getRow(1).font = { bold: true };
  sheet.getColumn('phone').numFmt = '@';
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  return workbook.xlsx.writeBuffer();
}
