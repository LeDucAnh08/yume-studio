import { useRef } from 'react';
import { Download, Printer } from 'lucide-react';
import { Button } from '@/components/ui';
import type { ClassContractData, Customer } from '@/types';

const money = (v: number) => `${Math.round(Number(v || 0)).toLocaleString('vi-VN')} đ`;

const EXTRA_COSTUME_PRICES = [
  ['1', 'ÁO DÀI', '600.000 đ', '210.000 đ', '', '', '', '', ''],
  ['2', 'VEST ĐEN 1 CÚC', '750.000 đ', '450.000 đ', '', '90.000 đ', '', '', ''],
  ['3', 'VEST ĐEN 6 CÚC', '900.000 đ', '450.000 đ', '', '', '', '', ''],
  ['4', 'VEST MÀU', '1.350.000 đ', '750.000 đ', '', '', '', '', ''],
  ['5', 'VEST CONCEPT', '1.050.000 đ', '450.000 đ', '360.000 đ', '90.000 đ', '', '', ''],
  [
    '6',
    'CONCEPT THANH XUÂN',
    '300.000 đ',
    '450.000 đ',
    '360.000 đ',
    '90.000 đ',
    '90.000 đ',
    '',
    '',
  ],
  ['7', 'VÁY DẠ HỘI', '', '', '2.100.000 đ', '', '', '', ''],
  ['8', 'VÁY CONCEPT', '', '', '900.000 đ', '', '', '', ''],
  ['10', 'CỬ NHÂN', '400.000 đ', '', '', '', '', '70.000 đ', '50.000 đ'],
  ['11', 'ÁO SƠ MI CÁC LOẠI', '300.000 đ', '', '', '', '', '', ''],
];

const RENTAL_COSTUME_PRICES = [
  ['1', 'ÁO DÀI', '100.000 đ', '35.000 đ', '', '', '', '', ''],
  ['2', 'VEST ĐEN 1 CÚC', '125.000 đ', '75.000 đ', '', '15.000 đ', '', '', ''],
  ['3', 'VEST ĐEN 6 CÚC', '150.000 đ', '75.000 đ', '', '', '', '', ''],
  ['4', 'VEST MÀU', '225.000 đ', '125.000 đ', '', '', '', '', ''],
  ['5', 'VEST CONCEPT', '175.000 đ', '75.000 đ', '60.000 đ', '15.000 đ', '', '', ''],
  ['6', 'CONCEPT THANH XUÂN', '50.000 đ', '75.000 đ', '60.000 đ', '15.000 đ', '15.000 đ', '', ''],
  ['7', 'VÁY DẠ HỘI', '', '', '350.000 đ', '', '', '', ''],
  ['8', 'VÁY CONCEPT', '', '', '150.000 đ', '', '', '', ''],
  ['10', 'CỬ NHÂN', '70.000 đ', '', '', '', '', '12.000 đ', '10.000 đ'],
  ['11', 'ÁO SƠ MI CÁC LOẠI', '50.000 đ', '', '', '', '', '', ''],
];

export function ClassContractDocument({
  customer,
  contract,
}: {
  customer: Customer;
  contract: ClassContractData;
}) {
  const docRef = useRef<HTMLDivElement>(null);

  const signed = contract.signedDate ? new Date(contract.signedDate) : new Date();
  const signedDay = String(signed.getDate()).padStart(2, '0');
  const signedMonth = String(signed.getMonth() + 1).padStart(2, '0');
  const signedYear = signed.getFullYear();

  const shootDateStr = contract.shootDate
    ? new Date(contract.shootDate).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
    : 'Thỏa thuận theo lịch lớp';

  const depositDate = contract.depositDate ? new Date(contract.depositDate) : signed;
  const depDay = String(depositDate.getDate()).padStart(2, '0');
  const depMonth = String(depositDate.getMonth() + 1).padStart(2, '0');
  const depYear = depositDate.getFullYear();

  const handlePrint = () => {
    if (!docRef.current) return;
    const win = window.open('', '_blank', 'width=960,height=900');
    if (!win) {
      window.print();
      return;
    }
    win.document.write(`<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <title>Hợp đồng - ${customer.className} ${customer.school || ''}</title>
  <style>
    @page { size: A4; margin: 18mm 20mm; }
    body { font-family: "Times New Roman", Times, serif; font-size: 13pt; line-height: 1.45; color: #111; background: #fff; }
    h1,h2,h3,p,ul,ol,table { margin-top: 0; }
    .center { text-align: center; }
    .bold { font-weight: bold; }
    .italic { font-style: italic; }
    table { width: 100%; border-collapse: collapse; margin: 10px 0 14px; font-size: 11.5pt; }
    th, td { border: 1px solid #333; padding: 6px 8px; vertical-align: middle; }
    th { background: #e8eff7; font-weight: bold; text-align: center; }
    .num { text-align: right; }
    .sig-table td { height: 110px; vertical-align: top; text-align: center; padding-top: 8px; }
    ul { padding-left: 22px; }
    li { margin-bottom: 4px; }
    .page-break { page-break-before: always; }
  </style>
</head>
<body>${docRef.current.innerHTML}</body>
</html>`);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 250);
  };

  const handleDownloadWord = () => {
    if (!docRef.current) return;
    const html = `<!doctype html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word">
<head><meta charset="utf-8" />
<style>
  body { font-family: "Times New Roman", serif; font-size: 13pt; line-height: 1.45; color: #111; }
  table { width: 100%; border-collapse: collapse; margin: 10px 0; font-size: 11.5pt; }
  th, td { border: 1px solid #333; padding: 5px 8px; }
  th { background: #e8eff7; font-weight: bold; text-align: center; }
  .center { text-align: center; }
  .bold { font-weight: bold; }
  .italic { font-style: italic; }
</style>
</head>
<body>${docRef.current.innerHTML}</body>
</html>`;
    const blob = new Blob([html], { type: 'application/msword;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Hop-dong-${customer.className}-${customer.school || 'YumeStudio'}.doc`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3 print:hidden">
        <div className="text-sm text-muted-foreground">
          Số hợp đồng: <strong>{contract.contractNumber}</strong> · Tạo lúc{' '}
          {new Date(contract.createdAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={handleDownloadWord}>
            <Download size={14} /> Tải file Word (.doc)
          </Button>
          <Button size="sm" onClick={handlePrint}>
            <Printer size={14} /> In / Lưu PDF
          </Button>
        </div>
      </div>

      <div
        ref={docRef}
        className="mx-auto max-w-[800px] rounded-lg border bg-white p-8 text-[#111] shadow-sm"
        style={{
          fontFamily: '"Times New Roman", Times, serif',
          fontSize: '15px',
          lineHeight: 1.55,
        }}
      >
        <div className="center text-center">
          <p className="font-bold text-base">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</p>
          <p className="font-bold">Độc lập – Tự do – Hạnh Phúc</p>
          <p className="my-1">--------------------------------</p>
          <p className="mt-3 text-lg font-bold">HỢP ĐỒNG DỊCH VỤ CHỤP ẢNH KỶ YẾU</p>
          <p className="mb-3">( Số {contract.contractNumber} )</p>
        </div>

        <ul className="list-disc pl-6 italic space-y-1 mb-3">
          <li>Căn cứ Bộ luật Dân sự số 91/2015/QH13 nước CHXHCN Việt Nam;</li>
          <li>Căn cứ Luật Thương mại Số: 36/2005/QH11 nước CHXHCN Việt Nam;</li>
          <li>
            Căn cứ các nghị định, quy định và văn bản hướng dẫn thi hành trong lĩnh vực kinh doanh,
            thương mại dịch vụ;
          </li>
        </ul>

        <p className="mb-2">
          <strong>Hôm nay</strong>, ngày {signedDay} tháng {signedMonth} năm {signedYear}, tại :{' '}
          {contract.partyB.companyName}
        </p>
        <p className="mb-3">Chúng tôi gồm có:</p>

        <p className="font-bold mb-1">BÊN SỬ DỤNG DỊCH VỤ CHỤP ẢNH KỶ YẾU (Sau đây gọi là bên A)</p>
        <div className="space-y-1 mb-3">
          <p>Tên Lớp: {customer.className}</p>
          <p>Tên Trường: {customer.school || '—'}</p>
          <p>Địa chỉ: {customer.contactAddress}</p>
          <p>Đại diện lớp: {customer.contactName}</p>
          <p>Điện thoại liên hệ: {customer.contactPhone}</p>
        </div>

        <p className="font-bold mb-1">
          BÊN CUNG CẤP DỊCH VỤ CHỤP ẢNH KỶ YẾU (Sau đây gọi là bên B)
        </p>
        <div className="space-y-1 mb-3">
          <p>
            Đơn vị : <strong>{contract.partyB.companyName}</strong>
          </p>
          <p>
            Địa chỉ: <strong>{contract.partyB.address}</strong>
          </p>
          <p>
            Đại diện ký hợp đồng: <strong>{contract.partyB.representative}</strong>, Chức vụ:{' '}
            <strong>{contract.partyB.role}</strong>
          </p>
          <p>
            Số CCCD: <strong>{contract.partyB.cccd}</strong>
          </p>
          <p>
            Điện thoại liên hệ: <strong>{contract.partyB.phone}</strong>
          </p>
          <p className="mt-2">
            Tất cả các thông tin trên do hai bên cung cấp và hai bên hoàn toàn tự chịu trách nhiệm
            trong hợp đồng
          </p>
        </div>

        <h2 className="text-center font-bold text-base my-4">ĐIỀU 1 . NỘI DUNG VÀ PHÍ DỊCH VỤ</h2>
        <ul className="list-disc pl-6 space-y-1 mb-3">
          <li>
            Tổng số người sử dụng gói chụp là: <strong>{contract.total}</strong>, trong đó có:{' '}
            <strong>
              {contract.totalMale} Nam, {contract.totalFemale} Nữ
            </strong>
          </li>
          <li>
            Chi phí gói chụp (<strong>{contract.packageName}</strong>) là:{' '}
            <strong>{money(contract.pricePerMember)} / bạn</strong>
          </li>
          <li>Thời gian chụp: {shootDateStr}</li>
          <li>Địa điểm chụp: {contract.location || customer.contactAddress || '—'}</li>
        </ul>

        <table className="w-full border-collapse border border-gray-800 text-sm mb-4">
          <thead>
            <tr className="bg-[#dce6f2]">
              <th className="border border-gray-800 p-2 text-center">
                Nội dung thông tin gói chụp
              </th>
              <th className="border border-gray-800 p-2 text-center w-44">Ghi chú</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="border border-gray-800 p-2">Thời lượng chụp.</td>
              <td className="border border-gray-800 p-2">{contract.durationLabel}</td>
            </tr>
            <tr>
              <td className="border border-gray-800 p-2">Trang phục cử nhân + bằng cho mỗi bạn.</td>
              <td className="border border-gray-800 p-2">{contract.total} bộ</td>
            </tr>
            <tr>
              <td className="border border-gray-800 p-2">Trang phục áo dài (Nữ).</td>
              <td className="border border-gray-800 p-2">{contract.totalFemale} bộ</td>
            </tr>
            <tr>
              <td className="border border-gray-800 p-2">Trang phục áo vest (Nam).</td>
              <td className="border border-gray-800 p-2">{contract.totalMale} bộ</td>
            </tr>
            <tr>
              <td className="border border-gray-800 p-2">Trang phục concept.</td>
              <td className="border border-gray-800 p-2">
                {contract.costumeSummary?.length
                  ? `${contract.total} bộ (${contract.costumeSummary.join(', ')})`
                  : `${contract.total} bộ`}
              </td>
            </tr>
            <tr>
              <td className="border border-gray-800 p-2">Ekip thợ được đào tạo chuyên nghiệp.</td>
              <td className="border border-gray-800 p-2">
                <div>{contract.photographerCount} thợ chụp</div>
                <div>{contract.videographerCount} thợ quay</div>
              </td>
            </tr>
            <tr>
              <td className="border border-gray-800 p-2">{contract.editingScopeLabel}.</td>
              <td className="border border-gray-800 p-2">
                Trả file tối đa {contract.deliveryDays || 14} ngày
              </td>
            </tr>
            <tr>
              <td className="border border-gray-800 p-2">Khuyến mãi & ảnh in theo gói chụp</td>
              <td className="border border-gray-800 p-2">
                {contract.printGiftSummary || 'Theo quy định gói chụp'}
              </td>
            </tr>
            <tr>
              <td className="border border-gray-800 p-2">Sash kèm theo cử nhân.</td>
              <td className="border border-gray-800 p-2">{contract.total} chiếc</td>
            </tr>
            <tr>
              <td className="border border-gray-800 p-2">Giấy màu gấp máy bay.</td>
              <td className="border border-gray-800 p-2">Đủ theo số lượng lớp.</td>
            </tr>
          </tbody>
        </table>

        <ul className="list-disc pl-6 font-bold mb-2">
          <li>CÁC DỊCH VỤ SỬ DỤNG THÊM</li>
        </ul>
        <table className="w-full border-collapse border border-gray-800 text-sm mb-4">
          <thead>
            <tr className="bg-[#dce6f2]">
              <th className="border border-gray-800 p-2">Chi phí dịch vụ sử dụng ngoài</th>
              <th className="border border-gray-800 p-2">Số lượng</th>
              <th className="border border-gray-800 p-2">Đơn giá</th>
              <th className="border border-gray-800 p-2">Thành tiền</th>
              <th className="border border-gray-800 p-2">Ghi chú</th>
            </tr>
          </thead>
          <tbody>
            {contract.extraServices.map((item, idx) => (
              <tr key={idx}>
                <td className="border border-gray-800 p-2">{item.name}</td>
                <td className="border border-gray-800 p-2 text-center">{item.quantity}</td>
                <td className="border border-gray-800 p-2 text-right">{money(item.unitPrice)}</td>
                <td className="border border-gray-800 p-2 text-right">{money(item.total)}</td>
                <td className="border border-gray-800 p-2">{item.note || ''}</td>
              </tr>
            ))}
            <tr>
              <td className="border border-gray-800 p-2 text-center font-bold">Tổng cộng</td>
              <td className="border border-gray-800 p-2" />
              <td className="border border-gray-800 p-2" />
              <td className="border border-gray-800 p-2 text-right font-bold">
                {money(contract.extraServicesTotal)}
              </td>
              <td className="border border-gray-800 p-2" />
            </tr>
          </tbody>
        </table>

        <h2 className="text-center font-bold text-base my-4">ĐIỀU 2: THANH TOÁN HỢP ĐỒNG</h2>
        <table className="w-full border-collapse border border-gray-800 text-sm mb-2">
          <thead>
            <tr className="bg-[#dce6f2]">
              <th className="border border-gray-800 p-2">Tên</th>
              <th className="border border-gray-800 p-2">Số lượng</th>
              <th className="border border-gray-800 p-2">Đơn giá</th>
              <th className="border border-gray-800 p-2">Thành tiền</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="border border-gray-800 p-2">Chi phí chụp theo gói chụp</td>
              <td className="border border-gray-800 p-2 text-center">{contract.total}</td>
              <td className="border border-gray-800 p-2 text-right">
                {money(contract.pricePerMember)}
              </td>
              <td className="border border-gray-800 p-2 text-right">
                {money(contract.packageSubtotal)}
              </td>
            </tr>
            <tr>
              <td className="border border-gray-800 p-2">Chi phí dịch vụ sử dụng thêm</td>
              <td className="border border-gray-800 p-2 text-center">
                {contract.extraServices.reduce((s, i) => s + i.quantity, 0)}
              </td>
              <td className="border border-gray-800 p-2" />
              <td className="border border-gray-800 p-2 text-right">
                {money(contract.extraServicesTotal)}
              </td>
            </tr>
            <tr>
              <td colSpan={3} className="border border-gray-800 p-2 text-center font-bold">
                Tổng
              </td>
              <td className="border border-gray-800 p-2 text-right font-bold">
                {money(contract.totalAmount)}
              </td>
            </tr>
          </tbody>
        </table>
        <p className="mb-3">
          Tổng số tiền viết bằng chữ: <strong>{contract.totalAmountInWords}</strong>
        </p>

        <p className="font-bold mb-1">THANH TOÁN THÀNH 2 ĐỢT NHƯ SAU :</p>
        <ul className="list-disc pl-6 space-y-1 mb-3">
          <li>
            Đợt 1: Bên A đặt cọc trước cho Bên B: <strong>{money(contract.depositAmount)}</strong>
            <ul className="list-disc pl-6 mt-1">
              <li>
                Hình thức thanh toán: {contract.depositMethodText} vào ngày {depDay} tháng{' '}
                {depMonth} năm {depYear}
              </li>
            </ul>
          </li>
          <li>
            Đợt 2: Bên A thanh toán cho Bên B còn số tiền:{' '}
            <strong>{money(contract.remainingAmount)}</strong>
          </li>
        </ul>

        <p className="font-bold mb-1">PHƯƠNG THỨC THANH TOÁN:</p>
        <ul className="list-disc pl-6 italic space-y-1 mb-4">
          <li>
            Tiền mặt: Thanh toán toàn bộ số tiền theo hợp đồng và các khoản phụ thu khác (nếu có)
            ngay sau khi kết thúc buổi chụp
          </li>
          <li>
            Chuyển khoản: Thanh toán toàn bộ số tiền theo hợp đồng và các khoản phụ thu khác (nếu
            có) ngay sau khi kết thúc buổi chụp
          </li>
          <li>
            Thanh toán theo phương thức chuyển khoản vào tài khoản giao dịch:
            <ul className="list-disc pl-6 not-italic mt-1">
              <li>
                Chủ tài khoản: <strong>{contract.partyB.bankAccountName}</strong>
              </li>
              <li>
                Số tài khoản: <strong>{contract.partyB.bankAccountNumber}</strong>
              </li>
              <li>
                Ngân hàng: <strong>{contract.partyB.bankName}</strong>
              </li>
            </ul>
          </li>
          <li className="not-italic">
            Trong trường hợp Bên A thanh toán chậm tiền hợp đồng phải thông báo và được sự đồng ý
            của Bên B
          </li>
        </ul>

        <h2 className="text-center font-bold text-base my-4">
          ĐIỀU 3: QUYỀN LỢI VÀ NGHĨA VỤ CỦA BÊN A
        </h2>
        <div className="space-y-2 mb-4">
          <p className="font-bold">1. Bên A có quyền:</p>
          <ol className="list-[lower-alpha] pl-8 space-y-1">
            <li>
              Yêu cầu Bên B thực hiện dịch vụ chụp ảnh, quay phim đã thỏa thuận với tinh thần nhiệt
              tình, trách nhiệm và đảm bảo sản phẩm cho Bên A theo hợp đồng;
            </li>
            <li>
              Bên A có thể thay đổi điều khoản trong hợp đồng về số lượng người sử dụng dịch vụ và
              gói dịch vụ nhưng phải báo trước cho Bên B trước 4 ngày và phải chịu một nửa khoản
              tiền nếu Bên A thay đổi làm giảm giá trị hợp đồng. Sau 4 ngày, bên A phải thanh toán
              đủ số tiền theo hợp đồng ban đầu nếu giảm sĩ số.
            </li>
            <li>
              Mỗi thành viên trong lớp của Bên A được chọn ảnh để in trong vòng 7 ngày kể từ ngày
              được nhận ảnh chỉnh sửa.
            </li>
          </ol>
          <p className="font-bold">2. Bên A có nghĩa vụ:</p>
          <ol className="list-[lower-alpha] pl-8 space-y-1">
            <li>Hợp tác với Bên B để có được sản phẩm tốt nhất;</li>
            <li>
              Thanh toán chi phí những địa điểm chụp kỷ yếu có thu phí (Ưu tiên những địa điểm đẹp
              phù hợp miễn phí);
            </li>
            <li>Thanh toán hợp đồng và các khoản phụ thu khác theo Điều 2 Hợp đồng này;</li>
            <li>
              Hoàn trả quần áo thuê sau 1,5 ngày, tính từ ngày kết thúc buổi chụp. Nếu không hoàn
              trả sau 1,5 ngày Bên A phải thanh toán thêm chi phí thuê đồ của các ngày tiếp theo:
              50% chi phí của ngày thứ hai và 100% chi phí kể từ ngày thứ ba;
            </li>
            <li>Phải bảo quản, giữ gìn, không được làm hư hại, thất thoát phụ kiện chụp ảnh.</li>
            <li>Thanh toán chi phí ship đồ lượt về (đối với lớp ngoại thành Hà Nội).</li>
          </ol>
        </div>

        <h2 className="text-center font-bold text-base my-4">
          ĐIỀU 4: QUYỀN LỢI VÀ NGHĨA VỤ CỦA BÊN B
        </h2>
        <div className="space-y-2 mb-4">
          <p className="font-bold">1. Bên B có quyền:</p>
          <ol className="list-[lower-alpha] pl-8 space-y-1">
            <li>
              Yêu cầu Bên A cung cấp đầy đủ về thông tin về ý tưởng, concept, địa điểm chụp ảnh;
            </li>
            <li>Yêu cầu Bên A thanh toán thù lao và chi phí theo hợp đồng đã thỏa thuận;</li>
            <li>
              Yêu cầu Bên A thanh toán thù lao và chi phí và bồi thường những thiệt hại thực tế xảy
              ra cho bên B nếu Bên A thay đổi, chấm dứt hợp đồng cũng như làm mất mát, hư tổn với
              tài sản của bên B.
            </li>
          </ol>
          <p className="font-bold">2. Bên B có nghĩa vụ:</p>
          <ol className="list-[lower-alpha] pl-8 space-y-1">
            <li>Cung cấp đầy đủ dịch vụ bao gồm trong gói chụp;</li>
            <li>Tôn trọng những ý tưởng góp ý của bên A trong thời gian thực hiện bộ ảnh;</li>
            <li>
              Không ngừng sáng tạo về ý tưởng của mình kết hợp với ý tưởng của bên A mong muốn;
            </li>
            <li>Tiến hành buổi chụp đúng thời gian và địa điểm được nêu ra;</li>
            <li>
              Trả toàn bộ file ảnh đã chỉnh sửa trong vòng 7 tới 14 ngày và video trong vòng 7 tới
              14 ngày kể từ khi Bên A đã thanh toán toàn bộ số tiền của hợp đồng, file được lưu trữ
              chất lượng đảm bảo hoàn toàn trên Google Drive với quyền cho tải về (tối đa 1 năm)
            </li>
            <li>Trả ảnh in trong vòng 15 ngày kể từ ngày Bên A chọn ảnh gửi lại cho Bên B.</li>
          </ol>
        </div>

        <h2 className="text-center font-bold text-base my-4">ĐIỀU 5: TRÁCH NHIỆM CỦA CÁC BÊN</h2>
        <div className="space-y-2 mb-4">
          <p className="font-bold">1. Bên A:</p>
          <ul className="list-disc pl-8 space-y-1">
            <li>
              Trường hợp bên A làm mất hoặc hư hại áo cử nhân/phụ kiện thì bên A phải có trách nhiệm
              đền cho bên B với khoản mục phí được gắn kèm vào cuối hợp đồng.
            </li>
            <li>
              Trường hợp Bên A trả chậm tiền mà không báo cho bên B và chưa được sự đồng ý của bên B
              thì bên A sẽ phải chịu bồi thường cho bên B với giá trị 10% hợp đồng.
            </li>
          </ul>
          <p className="font-bold">2. Bên B:</p>
          <ul className="list-disc pl-8 space-y-1">
            <li>Bên B sẽ gửi trang phục lên trước 1-2 ngày</li>
            <li>
              Đảm bảo cung cấp toàn bộ trang phục theo thoả thuận, đảm bảo đúng mẫu, Size của các
              thành viên lớp và bên B chịu toàn bộ chi phí đổi trả một lần nếu như trang phục chưa
              vừa.
            </li>
            <li>Đảm bảo lưu file ảnh của lớp tối thiểu 1 năm.</li>
            <li>
              Đảm bảo các sản phẩm cung cấp tại Điều 1 chất lượng theo yêu cầu của bên A. Đảm bảo
              sản phẩm đúng yêu cầu của bên A, nếu không sẽ chịu toàn bộ chi phí làm lại, thời gian
              do 2 bên thoả thuận phương án.
            </li>
            <li>
              Trường hợp Bên B trả chậm sản phẩm mà chưa được sự đồng ý của bên A thì bên B sẽ phải
              bồi thường 10% giá trị hợp đồng
            </li>
          </ul>
        </div>

        <h2 className="text-center font-bold text-base my-4">ĐIỀU 6: ĐIỀU KHOẢN CHUNG</h2>
        <ol className="list-decimal pl-6 space-y-1 mb-5">
          <li>
            Hai bên cam kết thực hiện đúng các thoả thuận trong hợp đồng, những điều khoản không có
            trong hợp đồng được thực hiện theo các luật viện dẫn trong Hợp đồng này và các văn bản
            hướng dẫn của các luật đó;
          </li>
          <li>
            Nếu phát sinh tranh chấp về hợp đồng, các bên sẽ tiến hành thương lượng, thoả thuận. Nếu
            không thoả thuận được, một trong các bên có quyền khởi kiện theo quy định của pháp luật;
          </li>
          <li>
            Hợp đồng có chữ ký của hai bên và được lập thành 02 bản, các bản có nội dung và giá trị
            pháp lý như nhau, mỗi bên giữ 01 bản;
          </li>
          <li>
            Các dịch vụ bổ sung chưa bao gồm trong gói chụp sẽ tính thêm đối với những thành viên có
            nhu cầu
          </li>
          <li>Hợp đồng có hiệu lực kể từ ngày ký.</li>
          <li>Mọi dịch vụ nếu quý khách không sử dụng sẽ không được khấu trừ.</li>
        </ol>

        <table className="sig-table w-full border-collapse border border-gray-800 mb-6">
          <thead>
            <tr>
              <th className="border border-gray-800 p-2 w-1/2 text-center font-bold">
                ĐẠI DIỆN BÊN A
              </th>
              <th className="border border-gray-800 p-2 w-1/2 text-center font-bold">
                ĐẠI DIỆN BÊN B
              </th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="border border-gray-800 h-28 align-bottom p-3 text-center italic">
                (Ký, ghi rõ họ tên)
              </td>
              <td className="border border-gray-800 h-28 align-bottom p-3 text-center italic">
                (Ký, ghi rõ họ tên)
              </td>
            </tr>
          </tbody>
        </table>

        <h3 className="text-center font-bold text-sm mt-6 mb-2">BẢNG GIÁ TRANG PHỤC PHÁT SINH</h3>
        <table className="w-full border-collapse border border-gray-800 text-xs mb-5">
          <thead>
            <tr className="bg-[#dce6f2]">
              {['STT', 'DANH MỤC', 'ÁO', 'QUẦN', 'VÁY', 'CAVAT', 'NƠ', 'MŨ', 'BẰNG'].map((h) => (
                <th key={h} className="border border-gray-800 p-1.5 text-center">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {EXTRA_COSTUME_PRICES.map((row) => (
              <tr key={row[0]}>
                {row.map((cell, i) => (
                  <td
                    key={i}
                    className={`border border-gray-800 p-1.5 ${
                      i === 0 ? 'text-center' : i > 1 ? 'text-right' : ''
                    }`}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>

        <h3 className="text-center font-bold text-sm mt-4 mb-2">BẢNG GIÁ THUÊ TRANG PHỤC</h3>
        <table className="w-full border-collapse border border-gray-800 text-xs">
          <thead>
            <tr className="bg-[#dce6f2]">
              {['STT', 'DANH MỤC', 'ÁO', 'QUẦN', 'VÁY', 'CAVAT', 'NƠ', 'MŨ', 'BẰNG'].map((h) => (
                <th key={h} className="border border-gray-800 p-1.5 text-center">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {RENTAL_COSTUME_PRICES.map((row) => (
              <tr key={row[0]}>
                {row.map((cell, i) => (
                  <td
                    key={i}
                    className={`border border-gray-800 p-1.5 ${
                      i === 0 ? 'text-center' : i > 1 ? 'text-right' : ''
                    }`}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
