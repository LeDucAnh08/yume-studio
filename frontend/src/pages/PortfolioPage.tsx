import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Camera, Check, GraduationCap, Printer, Shirt } from 'lucide-react';
import { portfolioImages } from '../assets/images/portfolio-images';
import Logo from '../components/atoms/Logo';
import PublicSiteLayout from '../components/Layout/PublicSiteLayout';
import { customerService } from '../services/customerService';
import { clientPortalEnabled } from '../config/features';
import { useAuth } from '../context/AuthContext';
import { CustomerButton } from '../components/customer/CustomerButton';
import { CustomerSurface } from '../components/customer/CustomerSurface';
import { CustomerImage } from '../components/customer/CustomerImage';
import '../styles/customer-portfolio.css';
import { feedbackService } from '../services/feedbackService';
import type { FeedbackResponse } from '../types';

const AboutImage = [
  portfolioImages.tnv03816,
  portfolioImages.tnv05927,
  portfolioImages.tnv07899,
  portfolioImages.tnv00817,
  portfolioImages.tnv06047,
  portfolioImages.hdz07441,
  portfolioImages.pbi00061,
  portfolioImages.may01381,
  portfolioImages.pbi01583,
  portfolioImages.pbi01850,
  portfolioImages.tnv00451,
  portfolioImages.tnv06242,
];
export default function PortfolioPage() {
  const { isAuthenticated } = useAuth();
  const [counts, setCounts] = useState({ classes: '—', schools: '—' });
  const [publishedFeedback, setPublishedFeedback] = useState<FeedbackResponse[]>([]);
  useEffect(() => {
    let active = true;
    customerService
      .portfolioStats()
      .then((stats) => {
        if (active)
          setCounts({
            classes: `${stats.classes}+`,
            schools: `${stats.schools}+`,
          });
      })
      .catch(() => {
        if (active) setCounts({ classes: '—', schools: '—' });
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    let active = true;
    feedbackService
      .published()
      .then((items) => {
        if (active) setPublishedFeedback(items);
      })
      .catch(() => {
        if (active) setPublishedFeedback([]);
      });
    return () => {
      active = false;
    };
  }, []);
  const stats = [
    { num: counts.classes, label: 'Lớp đã đồng hành' },
    { num: counts.schools, label: 'Trường đối tác' },
    { num: '50K+', label: 'Khung hình đã chụp' },
    { num: '4 dịch vụ', label: 'Chụp · Concept · Đồ · In ảnh' },
  ];
  const services = [
    {
      to: '/booking/start?source=portfolio',
      badge: 'Lớp 12 · Sinh viên',
      title: '1. Chụp ảnh kỷ yếu trọn gói',
      text: 'Đồng hành cùng cả lớp từ khâu tư vấn concept, chốt lịch chụp, phân công ekip đến quản lý danh sách học sinh, chọn ảnh và bàn giao album online.',
      points: [
        'Nhiều gói chụp & quay video kỷ yếu theo sĩ số lớp',
        'Quản lý danh sách thành viên, số đo & phản hồi album trực tuyến',
        'Kèm quyền lợi ưu đãi ảnh in tặng theo gói đã chốt',
      ],
      cta: 'Xem gói kỷ yếu',
      guestHint: 'Xem gói & báo giá sau khi đăng nhập',
      guestCta: 'Đăng nhập xem gói',
      icon: GraduationCap,
    },
    {
      to: '/concepts',
      badge: 'Cá nhân · Nhóm bạn',
      title: '2. Chụp ảnh Concept',
      text: 'Đặt buổi chụp theo từng phong cách có sẵn với khung giờ rõ ràng, thợ chụp riêng và quy trình duyệt ảnh tiện lợi.',
      points: [
        'Đặt trước tối thiểu 3 ngày, chọn khung giờ trống từ 09:00–19:00',
        'Gộp chọn thêm trang phục đi kèm ngay trong đơn chụp',
        'Xem ảnh gốc, chọn ảnh chỉnh sửa và nhận bàn giao theo phiên bản',
      ],
      cta: 'Khám phá concept',
      guestHint: 'Khám phá thư viện concept',
      guestCta: 'Đăng nhập xem concept',
      icon: Camera,
    },
    {
      to: '/costumes',
      badge: 'Thuê lẻ · Thuê nhóm',
      title: '3. Thuê trang phục & phụ kiện',
      text: 'Kho áo dài, vest, đồng phục kỷ yếu, váy concept và phụ kiện đa dạng. Kiểm tra tồn kho thực tế theo đúng ngày nhận – trả và size cần thuê.',
      points: [
        'Lọc theo danh mục quần áo/phụ kiện và size còn trống theo ngày',
        'Tự động giữ đồ & xác nhận đơn khi hoàn tất khoản cọc 30%',
        'Theo dõi lịch nhận – trả đồ và hỗ trợ gia hạn ngày thuê online',
      ],
      cta: 'Xem kho trang phục',
      guestHint: 'Xem kho đồ & giá thuê theo ngày',
      guestCta: 'Đăng nhập xem kho đồ',
      icon: Shirt,
    },
    {
      to: '/print-orders/new',
      badge: 'Album Yume · Ảnh cá nhân',
      title: '4. In ảnh & đóng khung',
      text: 'Đặt in trực tiếp từ album đã chụp tại Yume hoặc tải ảnh của bạn lên. Tùy chọn kích thước, chất liệu giấy, khung, kính và theo dõi gia công – giao hàng.',
      points: [
        'Báo giá tức thì theo từng kích thước, chất liệu, khung và số lượng',
        'Áp dụng tự động suất ảnh tặng nếu có từ đơn chụp kỷ yếu / concept',
        'Nhận tại studio hoặc giao tận nơi có mã vận đơn theo dõi',
      ],
      cta: 'Đặt in ảnh',
      guestHint: 'Tạo đơn in & tính giá tự động',
      guestCta: 'Đăng nhập đặt in ảnh',
      icon: Printer,
    },
  ];
  const processSteps = [
    {
      step: 'BƯỚC 01',
      title: 'Đăng ký / Đăng nhập',
      text: 'Tạo tài khoản miễn phí để mở khóa bảng giá, thư viện concept và kho trang phục theo ngày.',
    },
    {
      step: 'BƯỚC 02',
      title: 'Chọn dịch vụ & gửi yêu cầu',
      text: 'Đặt chụp kỷ yếu, chọn slot concept, thuê đồ hoặc tạo đơn in ảnh với báo giá rõ ràng.',
    },
    {
      step: 'BƯỚC 03',
      title: 'Xác nhận & thanh toán QR',
      text: 'Theo dõi trạng thái đơn, nhận thông báo email và thanh toán cọc qua chuyển khoản QR.',
    },
    {
      step: 'BƯỚC 04',
      title: 'Nhận ảnh & thành phẩm',
      text: 'Duyệt ảnh gốc, yêu cầu chỉnh sửa và tải album chất lượng cao hoặc đặt in ngay trên đơn.',
    },
  ];
  useEffect(() => {
    if (window.location.hash === '#about') document.getElementById('about')?.scrollIntoView?.();
  }, []);
  return (
    <PublicSiteLayout source="portfolio">
      <div className="customer-portfolio">
        <section id="top" className="customer-portfolio__band">
          <div className="customer-portfolio__container customer-portfolio__hero">
            <div className="customer-portfolio__hero-copy">
              <p className="customer-portfolio__eyebrow">
                Studio chụp ảnh, trang phục &amp; in ấn trọn gói
              </p>
              <h1 className="customer-page-title customer-portfolio__title">
                Lưu giữ thanh xuân
                <br />
                qua từng khung hình
              </h1>
              <p className="customer-portfolio__copy">
                Từ buổi chụp kỷ yếu cả lớp, bộ ảnh concept cá nhân &amp; nhóm, thuê trang phục – phụ
                kiện đến in ảnh đóng khung. Mọi lịch trình, báo giá và bàn giao album đều được quản
                lý minh bạch trên cùng một tài khoản.
              </p>
              <div className="customer-portfolio__pills" aria-label="Các dịch vụ của Yume Studio">
                {['Chụp kỷ yếu', 'Chụp concept', 'Thuê trang phục', 'In ảnh & khung'].map(
                  (label, index) => (
                    <span
                      key={label}
                      className={`customer-portfolio__pill${index === 0 ? ' customer-portfolio__pill--accent' : ''}`}
                    >
                      {label}
                    </span>
                  ),
                )}
              </div>
              <div className="customer-portfolio__actions">
                {isAuthenticated && clientPortalEnabled && (
                  <CustomerButton asChild>
                    <Link to="/booking/start?source=portfolio">Đặt lịch</Link>
                  </CustomerButton>
                )}

                {isAuthenticated ? (
                  <CustomerButton asChild variant="secondary">
                    <Link to="/costumes">Tra cứu trang phục</Link>
                  </CustomerButton>
                ) : (
                  <>
                    <CustomerButton asChild>
                      <Link to="/login">Đăng nhập để đặt lịch</Link>
                    </CustomerButton>
                    <CustomerButton
                      type="button"
                      variant="secondary"
                      onClick={() =>
                        document.getElementById('services')?.scrollIntoView({ behavior: 'smooth' })
                      }
                    >
                      Xem 4 dịch vụ của Yume
                    </CustomerButton>
                  </>
                )}
              </div>
            </div>
            <div className="customer-portfolio__hero-images">
              {[portfolioImages.tnv00817, portfolioImages.tnv00048, portfolioImages.tnv07899].map(
                (image, index) => (
                  <CustomerImage
                    key={image.original.file}
                    {...image}
                    className="customer-portfolio__hero-image"
                    alt={index === 0 ? 'Ảnh kỷ yếu cùng Yume Studio' : ''}
                    priority={index === 0}
                    sizes={
                      index === 0
                        ? '(min-width: 1280px) 341px, (min-width: 1128px) calc((100vw - 112px) * 0.291667), (min-width: 744px) calc((100vw - 56px) * 0.583333), calc((100vw - 40px) * 0.583333)'
                        : '(min-width: 1280px) 243px, (min-width: 1128px) calc((100vw - 112px) * 0.208333), (min-width: 744px) calc((100vw - 56px) * 0.416667), calc((100vw - 40px) * 0.416667)'
                    }
                  />
                ),
              )}
            </div>
            <div className="customer-portfolio__stats">
              {stats.map((stat) => (
                <div key={stat.label} className="customer-portfolio__stat">
                  <strong>{stat.num}</strong>
                  <span>{stat.label}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="services" className="customer-portfolio__band customer-portfolio__band--soft">
          <div className="customer-portfolio__container">
            <div className="customer-portfolio__intro">
              <p className="customer-portfolio__eyebrow customer-portfolio__eyebrow--accent">
                Dịch vụ tại Yume Studio
              </p>
              <h2 className="customer-portfolio__heading">
                Bốn dịch vụ chính cho mọi nhu cầu hình ảnh
              </h2>
              <p className="customer-portfolio__copy">
                Tìm hiểu nhanh phạm vi từng dịch vụ. Đăng nhập tài khoản để xem bảng giá chi tiết,
                kiểm tra lịch trống và đặt trực tuyến.
              </p>
            </div>
            <div className="customer-portfolio__grid customer-portfolio__grid--services-2x2">
              {services.map((item) => {
                const Icon = item.icon;
                return (
                  <CustomerSurface
                    as="article"
                    key={item.to}
                    className="customer-portfolio__service-card"
                  >
                    <div>
                      <div className="customer-portfolio__service-head">
                        <span className="customer-portfolio__service-icon-box" aria-hidden="true">
                          <Icon size={20} strokeWidth={1.75} />
                        </span>
                        <span className="customer-portfolio__service-badge">{item.badge}</span>
                      </div>
                      <h3 className="customer-portfolio__card-title">{item.title}</h3>
                      <p className="customer-portfolio__card-copy">{item.text}</p>
                      <ul className="customer-portfolio__service-list">
                        {item.points.map((point) => (
                          <li key={point}>
                            <Check size={15} strokeWidth={2} aria-hidden="true" />
                            <span>{point}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div className="customer-portfolio__service-foot">
                      <span className="customer-portfolio__caption">
                        {isAuthenticated ? item.badge : item.guestHint}
                      </span>
                      <CustomerButton
                        asChild
                        variant="text"
                        className="customer-portfolio__service-link"
                      >
                        <Link to={isAuthenticated ? item.to : '/login'}>
                          {isAuthenticated ? item.cta : item.guestCta}{' '}
                          <ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />
                        </Link>
                      </CustomerButton>
                    </div>
                  </CustomerSurface>
                );
              })}
            </div>
          </div>
        </section>

        <section id="process" className="customer-portfolio__band">
          <div className="customer-portfolio__container">
            <div className="customer-portfolio__intro">
              <p className="customer-portfolio__eyebrow">Quy trình trải nghiệm</p>
              <h2 className="customer-portfolio__heading">
                Đặt dịch vụ minh bạch chỉ trong 4 bước
              </h2>
            </div>
            <div className="customer-portfolio__grid customer-portfolio__grid--process">
              {processSteps.map((item) => (
                <CustomerSurface
                  as="article"
                  key={item.step}
                  className="customer-portfolio__step-card"
                >
                  <p className="customer-portfolio__step-label">{item.step}</p>
                  <h3 className="customer-portfolio__card-title">{item.title}</h3>
                  <p className="customer-portfolio__card-copy">{item.text}</p>
                </CustomerSurface>
              ))}
            </div>
          </div>
        </section>

        <section id="about" className="customer-portfolio__band">
          <div className="customer-portfolio__container customer-portfolio__split">
            <div>
              <p className="customer-portfolio__eyebrow">Về Yume Studio</p>
              <h2 className="customer-portfolio__heading">Mỗi bộ ảnh là một câu chuyện</h2>
              <p className="customer-portfolio__copy">
                Yume kể lại tuổi 18 qua ánh sáng, màu sắc và những khoảnh khắc tự nhiên. Để mỗi buổi
                chụp kỉ yếu trở thành một ngày cả lớp cùng nhớ.
              </p>
              <p className="customer-portfolio__copy">
                Hơn 5 năm đồng hành cùng các lớp và sinh viên trên khắp cả nước, chúng tôi tự hào là
                studio được nhiều trường lựa chọn nhờ sự chỉn chu trong từng tiểu tiết.
              </p>
              <ul className="customer-portfolio__features">
                {[
                  'Ekip 5–8 người, tận tâm trong từng buổi chụp',
                  'Concept đa dạng, cập nhật xu hướng mới mỗi mùa',
                  'Trả ảnh đúng hẹn, chỉnh sửa theo yêu cầu',
                  'Hệ thống quản lý lịch & trang phục online minh bạch',
                ].map((item) => (
                  <li key={item}>
                    <Check size={16} strokeWidth={1.5} aria-hidden="true" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <div className="customer-portfolio__about-mosaic">
                {AboutImage.map((image) => (
                  <CustomerImage
                    key={image.original.file}
                    {...image}
                    alt=""
                    sizes="(min-width: 1280px) 143px, (min-width: 1128px) calc((100vw - 136px) / 8), (min-width: 744px) calc((100vw - 120px) / 8), calc((100vw - 56px) / 3)"
                  />
                ))}
              </div>
              <div className="customer-portfolio__about-facts">
                <div className="customer-portfolio__about-logo" aria-hidden="true">
                  <Logo size={48} />
                </div>
                <div className="customer-portfolio__about-caption">
                  <span>Khách hàng hài lòng · 98%</span>
                  <span>Hàng trăm lớp đã chọn</span>
                </div>
              </div>
            </div>
          </div>
        </section>
        <section className="customer-portfolio__band customer-portfolio__band--soft">
          <div className="customer-portfolio__container">
            <div className="customer-portfolio__intro">
              <p className="customer-portfolio__eyebrow">Cảm nhận khách hàng</p>
              <h2 className="customer-portfolio__heading">Lớp đã chụp cùng Yume nói gì?</h2>
            </div>
            <div className="customer-portfolio__grid customer-portfolio__grid--reviews">
              {publishedFeedback.map((review) => (
                <CustomerSurface
                  key={review._id}
                  as="article"
                  className="customer-portfolio__testimonial"
                >
                  <p
                    className="customer-portfolio__stars"
                    role="img"
                    aria-label={(review.rating || 5) + ' trên 5 sao'}
                  >
                    {'★'.repeat(review.rating || 5)}
                  </p>
                  {review.imageUrl && (
                    <img
                      src={review.imageUrl}
                      alt="Ảnh feedback của khách hàng"
                      className="mb-3 max-h-64 w-full rounded-lg object-cover"
                    />
                  )}
                  <blockquote>
                    “{review.comment || review.content || review.suggestion || 'Khách hàng hài lòng.'}”
                  </blockquote>
                  <p>
                    <strong>
                      {review.targetName ||
                        (review.customer
                          ? `${review.customer.className}${review.customer.school ? ` – ${review.customer.school}` : ''}`
                          : 'Khách hàng Yume')}
                    </strong>
                    <br />
                    <span className="customer-portfolio__caption">
                      {review.targetType === 'studio'
                        ? 'Đánh giá Studio'
                        : review.targetType === 'concept'
                          ? 'Đánh giá Concept'
                          : 'Đánh giá Gói dịch vụ'}
                    </span>
                  </p>
                </CustomerSurface>
              ))}
            </div>
          </div>
        </section>

        {isAuthenticated ? (
          <section className="customer-portfolio__band">
            <div className="customer-portfolio__container customer-portfolio__intro">
              <h2 className="customer-portfolio__heading">Chia sẻ cảm nhận với Yume</h2>
              <CustomerButton asChild variant="secondary">
                <Link to="/feedback">Gửi phản hồi</Link>
              </CustomerButton>
            </div>
          </section>
        ) : (
          <section className="customer-portfolio__band">
            <div className="customer-portfolio__container customer-portfolio__intro">
              <h2 className="customer-portfolio__heading">
                Sẵn sàng khám phá gói chụp &amp; đặt lịch?
              </h2>
              <p className="customer-portfolio__copy">
                Đăng nhập hoặc tạo tài khoản khách hàng để xem bảng giá chi tiết, kho trang phục
                theo ngày và theo dõi toàn bộ đơn hàng của bạn tại Yume Studio.
              </p>
              <div className="customer-portfolio__actions customer-portfolio__actions--center">
                <CustomerButton asChild>
                  <Link to="/login">Đăng nhập để bắt đầu</Link>
                </CustomerButton>
              </div>
            </div>
          </section>
        )}
      </div>
    </PublicSiteLayout>
  );
}
