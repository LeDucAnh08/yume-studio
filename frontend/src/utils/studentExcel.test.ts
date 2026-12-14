import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { createStudentExcelTemplate, readStudentExcel } from './studentExcel';

function fileFromBuffer(buffer: ExcelJS.Buffer) {
  const file = new File([buffer], 'hoc-sinh.xlsx');
  // jsdom File lacks arrayBuffer; return the real workbook bytes as the browser does.
  Object.defineProperty(file, 'arrayBuffer', { value: async () => buffer });
  return file;
}

async function excelFile(rows: unknown[][]) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Danh sách');
  rows.forEach((row) => sheet.addRow(row));
  const buffer = await workbook.xlsx.writeBuffer();
  return fileFromBuffer(buffer);
}

describe('student Excel import', () => {
  it('maps reordered Vietnamese headers, blank rows, numeric phones and decimal measurements', async () => {
    const file = await excelFile([
      ['Danh sách lớp 12A1'],
      ['STT', 'Size áo', 'Họ và tên', 'Chiều cao (cm)', 'SĐT', 'Cân nặng (kg)', 'Size quần'],
      [1, 'M', 'Nguyễn An', '165,5', 912345678, 52, '28'],
      [],
      [2, 'L', 'Trần Bình', 170, '0901234567', 60, 'M'],
    ]);
    expect(await readStudentExcel(file)).toEqual([
      {
        name: 'Nguyễn An',
        phone: '0912345678',
        height: '165.5',
        weight: '52',
        pantsSize: '28',
        shirtSize: 'M',
        notes: '',
      },
      {
        name: 'Trần Bình',
        phone: '0901234567',
        height: '170',
        weight: '60',
        pantsSize: 'M',
        shirtSize: 'L',
        notes: '',
      },
    ]);
  });

  it('retains incomplete or invalid values so the table can show validation errors', async () => {
    const file = await excelFile([
      ['Ho ten', 'Chieu cao', 'So dien thoai'],
      ['', '300', 'sai'],
      ['Cùng tên'],
      ['Cùng tên'],
    ]);
    const students = await readStudentExcel(file);
    expect(students).toHaveLength(3);
    expect(students[0]).toMatchObject({ name: '', height: '300', phone: 'sai' });
    expect(students[1].name).toBe(students[2].name);
  });

  it('rejects unsupported, corrupt, oversized, empty and ambiguous workbooks', async () => {
    await expect(readStudentExcel(new File(['test'], 'old.xls'))).rejects.toThrow('.xlsx');
    await expect(
      readStudentExcel(new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'large.xlsx')),
    ).rejects.toThrow('5 MB');
    await expect(readStudentExcel(new File(['test'], 'broken.xlsx'))).rejects.toThrow(
      'Không đọc được',
    );
    await expect(readStudentExcel(await excelFile([['Tên khác'], ['An']]))).rejects.toThrow(
      'Họ tên',
    );
    await expect(readStudentExcel(await excelFile([['Họ tên']]))).rejects.toThrow(
      'Không tìm thấy dữ liệu',
    );
    await expect(
      readStudentExcel(
        await excelFile([
          ['Họ tên', 'Ho ten'],
          ['An', 'Bình'],
        ]),
      ),
    ).rejects.toThrow('bị lặp');
    await expect(
      readStudentExcel(await excelFile([['Họ tên'], [{ formula: '1+1', result: 2 }]])),
    ).rejects.toThrow('công thức');
    await expect(
      readStudentExcel(
        await excelFile([['Họ tên'], ...Array.from({ length: 1001 }, () => ['An'])]),
      ),
    ).rejects.toThrow('1.000');
  });

  it('creates a matching template that keeps phone numbers as text', async () => {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await createStudentExcelTemplate());
    const sheet = workbook.worksheets[0];
    expect(sheet.getRow(1).values).toEqual([
      undefined,
      'STT',
      'Họ tên',
      'Số điện thoại',
      'Chiều cao (cm)',
      'Cân nặng (kg)',
      'Size quần',
      'Size áo',
    ]);
    expect(sheet.getColumn(3).numFmt).toBe('@');
    sheet.addRow([1, 'Nguyễn An', '0901234567', 165, 50, '28', 'M']);
    const file = fileFromBuffer(await workbook.xlsx.writeBuffer());
    expect((await readStudentExcel(file))[0]).toMatchObject({
      name: 'Nguyễn An',
      phone: '0901234567',
    });
  });
});
