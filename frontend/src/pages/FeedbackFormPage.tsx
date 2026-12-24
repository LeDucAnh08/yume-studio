import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Film,
  Image as ImageIcon,
  Lightbulb,
  MessageCircle,
  Phone,
  School,
} from 'lucide-react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { validatePhone, normalizePhone, validateText } from '@/utils/customerValidation';
import { useForm } from 'react-hook-form';
import axios from 'axios';
import Logo from '../components/atoms/Logo';
import { Spinner } from '@/components/ui';
import { CustomerButton } from '@/components/customer/CustomerButton';
import { CustomerFeedbackSection } from '@/components/customer/CustomerFeedbackSection';
import {
  CustomerFormField,
  CustomerInput,
  CustomerTextarea,
} from '@/components/customer/CustomerFields';
import { CustomerRatingInput } from '@/components/customer/CustomerRatingInput';
import { CustomerSurface } from '@/components/customer/CustomerSurface';
import '../styles/customer-forms.css';
import { feedbackService } from '../services/feedbackService';

const api = axios.create({ baseURL: import.meta.env.VITE_API_URL || '/api' });
api.interceptors?.request?.use?.((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers = config.headers || {};
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

interface ClassInfo {
  _id: string;
  className: string;
  school?: string;
}

interface FormValues {
  customer: string;
  phone: string;
  targetType: 'studio' | 'package' | 'concept';
  targetName: string;
  rating: number;
  comment: string;
  imageUrl: string;
  crewRating: number;
  crewDescription: string;
  albumRating: number;
  albumDescription: string;
  content: string;
  suggestion: string;
}

type Status = 'idle' | 'loading' | 'success' | 'error';

const FeedbackFormPage = () => {
  const { customer: paramCustomerId } = useParams<{ customer: string }>();
  const location = useLocation();
  const [fixedClass, setFixedClass] = useState<ClassInfo | null>(null);
  const [searchParams] = useSearchParams();
  const access = searchParams.get('access') ?? '';
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [authRequired, setAuthRequired] = useState(false);
  const [submitStatus, setSubmitStatus] = useState<Status>('idle');
  const [submitError, setSubmitError] = useState('');
  const submitBarRef = useRef<HTMLDivElement>(null);
  const [submitBarHeight, setSubmitBarHeight] = useState(0);
  const [uploadingImage, setUploadingImage] = useState(false);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    defaultValues: {
      customer: paramCustomerId || '',
      phone: '',
      targetType: 'studio',
      targetName: '',
      rating: 0,
      comment: '',
      imageUrl: '',
      crewRating: 0,
      crewDescription: '',
      albumRating: 0,
      albumDescription: '',
      content: '',
      suggestion: '',
    },
  });

  const crewRating = watch('crewRating');
  const albumRating = watch('albumRating');
  const crewDescription = watch('crewDescription');
  const albumDescription = watch('albumDescription');
  const rating = watch('rating');
  const imageUrl = watch('imageUrl');

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        if (paramCustomerId) {
          const { data } = await api.get<{ data: ClassInfo }>(
            `/public/customers/${paramCustomerId}`,
            { params: { access } },
          );
          if (!cancelled) {
            setFixedClass(data.data);
            setValue('customer', data.data._id);
          }
        }
      } catch (err) {
        if (!cancelled) {
          const status = (err as { response?: { status?: number } })?.response?.status;
          setAuthRequired(status === 401);
          setLoadError(true);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [paramCustomerId, setValue, access]);

  const uploadImage = async (file: File | undefined) => {
    if (!file) return;
    setUploadingImage(true);
    setSubmitError('');
    try {
      const url = await feedbackService.uploadImage(file);
      setValue('imageUrl', url, { shouldValidate: true });
    } catch (error) {
      setSubmitError(
        (error as { response?: { data?: { message?: string } } }).response?.data?.message ||
          'Không tải được ảnh feedback.',
      );
      setSubmitStatus('error');
    } finally {
      setUploadingImage(false);
    }
  };

  const onSubmit = async (data: FormValues) => {
    setSubmitStatus('loading');
    try {
      await api.post('/public/feedback', {
        customer: data.customer || undefined,
        access: data.customer ? access : undefined,
        phone: normalizePhone(data.phone) || undefined,
        targetType: data.targetType,
        targetName: data.targetName.trim() || undefined,
        rating: data.rating || undefined,
        comment: data.comment.trim() || undefined,
        imageUrl: data.imageUrl || undefined,
        crewFeedback:
          data.crewRating > 0
            ? {
                rating: Number(data.crewRating),
                description: data.crewDescription.trim(),
              }
            : undefined,
        albumFeedback:
          data.albumRating > 0
            ? {
                rating: Number(data.albumRating),
                description: data.albumDescription.trim(),
              }
            : undefined,
        content: data.content || undefined,
        suggestion: data.suggestion || undefined,
      });
      setSubmitStatus('success');
      reset({
        customer: paramCustomerId || '',
        phone: '',
        targetType: 'studio',
        targetName: '',
        rating: 0,
        comment: '',
        imageUrl: '',
        crewRating: 0,
        crewDescription: '',
        albumRating: 0,
        albumDescription: '',
        content: '',
        suggestion: '',
      });
    } catch (error) {
      setSubmitError(
        (error as { response?: { data?: { message?: string } } }).response?.data?.message ||
          'Chưa gửi được phản hồi. Vui lòng kiểm tra kết nối và thử lại.',
      );
      setSubmitStatus('error');
    }
  };

  useEffect(() => {
    const bar = submitBarRef.current;
    if (!bar) return;
    const measure = () => setSubmitBarHeight(bar.getBoundingClientRect().height);
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(measure);
      observer.observe(bar);
      return () => observer.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [loading, loadError, submitStatus]);

  if (loading) {
    return (
      <div className="customer-standalone-form">
        <div
          className="customer-form-loading"
          role="status"
          aria-label="Đang tải biểu mẫu phản hồi"
        >
          <Spinner />
        </div>
      </div>
    );
  }

  if (loadError) {
    const returnTo = encodeURIComponent(`${location.pathname}${location.search}`);
    return (
      <div className="customer-standalone-form">
        <CustomerSurface className="customer-form-state customer-form-error" role="alert">
          <AlertCircle className="customer-form-state__icon" aria-hidden="true" />
          <h1 className="customer-page-title">
            {authRequired ? 'Vui lòng đăng nhập để mở form feedback' : 'Không tìm thấy thông tin'}
          </h1>
          <p className="customer-form-copy">
            {authRequired
              ? 'Phiên đăng nhập đã hết hạn hoặc bạn chưa đăng nhập.'
              : 'Link có thể không còn hợp lệ'}
          </p>
          {authRequired && (
            <Link to={`/login?returnTo=${returnTo}`} className="mt-4 inline-block underline">
              Đăng nhập ngay
            </Link>
          )}
        </CustomerSurface>
      </div>
    );
  }

  if (submitStatus === 'success') {
    return (
      <div className="customer-standalone-form">
        <CustomerSurface className="customer-form-state" role="status">
          <div className="customer-feedback-success-logo">
            <Logo size={80} appearance="customer" />
          </div>
          <h1 className="customer-page-title">Cảm ơn bạn rất nhiều!</h1>
          <p className="customer-copy">
            Phản hồi của bạn đã được ghi nhận. Chúng tôi sẽ dùng ý kiến này để phục vụ bạn tốt hơn
            trong tương lai.
          </p>
          <CustomerButton fullWidth onClick={() => setSubmitStatus('idle')}>
            Gửi phản hồi khác
          </CustomerButton>
        </CustomerSurface>
      </div>
    );
  }

  const totalSteps = 4;
  const completionCount =
    (crewRating > 0 ? 1 : 0) +
    (albumRating > 0 ? 1 : 0) +
    (crewDescription.trim().length > 0 ? 1 : 0) +
    (albumDescription.trim().length > 0 ? 1 : 0);
  const progress = Math.round((completionCount / totalSteps) * 100);

  return (
    <div className="customer-feedback-page" style={{ paddingBottom: submitBarHeight }}>
      <header className="customer-feedback-header">
        <div className="customer-feedback-header__inner">
          <div className="customer-feedback-logo">
            <Logo size={36} appearance="customer" />
          </div>
          <div className="customer-form-header">
            <p className="customer-form-title">Yume Studio</p>
            <p className="customer-caption">Đánh giá trải nghiệm của bạn</p>
          </div>
          <div className="customer-feedback-progress">
            <div
              className="customer-feedback-progress__track"
              role="progressbar"
              aria-label="Các mục phản hồi đã hoàn thành"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress}
            >
              <div className="customer-feedback-progress__fill" style={{ width: `${progress}%` }} />
            </div>
            <span className="customer-caption">{progress}%</span>
          </div>
        </div>
      </header>

      <div className="customer-standalone-form customer-form-stack">
        <div className="customer-form-header">
          <h1 className="customer-page-title">
            {fixedClass ? fixedClass.className : 'Gửi phản hồi'}
          </h1>
          {fixedClass?.school ? (
            <p className="customer-form-meta">
              <School aria-hidden="true" />
              <span>{fixedClass.school}</span>
            </p>
          ) : (
            <p className="customer-copy">Ý kiến của bạn giúp studio phục vụ tốt hơn</p>
          )}
        </div>

        <form
          noValidate
          data-validated-by="react-hook-form"
          id="customer-feedback-form"
          onSubmit={handleSubmit(onSubmit, (fieldErrors) => {
            const target = fieldErrors.crewRating
              ? document.querySelector<HTMLInputElement>('#feedback-crew-rating input')
              : fieldErrors.crewDescription
                ? document.getElementById('crew-description')
                : fieldErrors.albumRating
                  ? document.querySelector<HTMLInputElement>('#feedback-album-rating input')
                  : fieldErrors.albumDescription
                    ? document.getElementById('album-description')
                    : fieldErrors.phone
                      ? document.getElementById('feedback-phone')
                      : fieldErrors.content
                        ? document.getElementById('feedback-content')
                        : document.getElementById('feedback-suggestion');
            target?.focus();
            target?.scrollIntoView?.({ block: 'center' });
          })}
          className="customer-form-stack"
        >
          {fixedClass && <input type="hidden" {...register('customer')} />}

          <CustomerFeedbackSection
            icon={ImageIcon}
            title="Feedback tổng quát"
            description="Đánh giá cả Studio hoặc gói dịch vụ"
            required
          >
            <CustomerFormField label="Đánh giá cho" htmlFor="feedback-target">
              <select
                id="feedback-target"
                className="customer-form-select"
                {...register('targetType')}
              >
                <option value="studio">Studio Yume</option>
                <option value="package">Gói chụp kỷ yếu</option>
                <option value="concept">Gói Concept</option>
              </select>
            </CustomerFormField>
            <CustomerFormField label="Tên gói/dịch vụ" htmlFor="feedback-target-name">
              <CustomerInput
                id="feedback-target-name"
                maxLength={255}
                placeholder="Ví dụ: Cặp đôi, Gói Kỷ yếu trọn gói..."
                {...register('targetName')}
              />
            </CustomerFormField>
            <CustomerRatingInput
              id="feedback-overall-rating"
              aria-label="Đánh giá tổng thể"
              required
              value={rating}
              onChange={(v) => setValue('rating', v, { shouldValidate: true })}
            />
            <CustomerFormField label="Cảm nhận tổng quát" htmlFor="feedback-comment">
              <CustomerTextarea
                id="feedback-comment"
                maxLength={4000}
                rows={3}
                placeholder="Chia sẻ trải nghiệm của bạn..."
                {...register('comment')}
              />
            </CustomerFormField>
            <CustomerFormField label="Ảnh feedback / ảnh chụp màn hình" htmlFor="feedback-image">
              <input
                id="feedback-image"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={uploadingImage}
                onChange={(event) => void uploadImage(event.target.files?.[0])}
              />
            </CustomerFormField>
            {uploadingImage && <p className="customer-caption">Đang tải ảnh feedback...</p>}
            {imageUrl && (
              <img
                src={imageUrl}
                alt="Ảnh feedback đã tải"
                className="max-h-72 w-full rounded-lg object-contain"
              />
            )}
          </CustomerFeedbackSection>

          {/* Crew rating */}
          <CustomerFeedbackSection
            icon={Film}
            title="Ekip chụp ảnh"
            description="Thái độ, sự chuyên nghiệp và kỹ năng"
            required
          >
            <input
              type="hidden"
              {...register('crewRating', {
                min: { value: 1, message: 'Vui lòng chọn từ 1 đến 5 sao cho ekip.' },
                max: { value: 5, message: 'Đánh giá tối đa 5 sao.' },
              })}
            />
            <CustomerRatingInput
              id="feedback-crew-rating"
              aria-label="Đánh giá ekip chụp ảnh"
              required
              value={crewRating}
              error={errors.crewRating?.message}
              onChange={(v) => setValue('crewRating', v, { shouldValidate: true })}
            />
            <CustomerFormField
              label="Nhận xét về ekip"
              htmlFor="crew-description"
              error={errors.crewDescription?.message}
              required
            >
              <CustomerTextarea
                id="crew-description"
                required
                maxLength={2000}
                rows={2}
                placeholder="Chia sẻ thêm về ekip…"
                {...register('crewDescription', {
                  validate: (value) => validateText(value, 'Nhận xét về ekip', 2000) || true,
                })}
              />
            </CustomerFormField>
          </CustomerFeedbackSection>

          {/* Album rating */}
          <CustomerFeedbackSection
            icon={ImageIcon}
            title="Album ảnh"
            description="Chất lượng, bố cục và màu sắc"
            required
          >
            <input
              type="hidden"
              {...register('albumRating', {
                min: { value: 1, message: 'Vui lòng chọn từ 1 đến 5 sao cho album.' },
                max: { value: 5, message: 'Đánh giá tối đa 5 sao.' },
              })}
            />
            <CustomerRatingInput
              id="feedback-album-rating"
              aria-label="Đánh giá album ảnh"
              required
              value={albumRating}
              error={errors.albumRating?.message}
              onChange={(v) => setValue('albumRating', v, { shouldValidate: true })}
            />
            <CustomerFormField
              label="Nhận xét về album"
              htmlFor="album-description"
              error={errors.albumDescription?.message}
              required
            >
              <CustomerTextarea
                id="album-description"
                required
                maxLength={2000}
                rows={2}
                placeholder="Chia sẻ thêm về album…"
                {...register('albumDescription', {
                  validate: (value) => validateText(value, 'Nhận xét về album', 2000) || true,
                })}
              />
            </CustomerFormField>
          </CustomerFeedbackSection>

          {/* General feedback */}
          <CustomerFeedbackSection
            icon={MessageCircle}
            title="Cảm nhận chung"
            description="Trải nghiệm tổng thể của bạn"
          >
            <CustomerFormField
              label="Cảm nhận của bạn"
              htmlFor="feedback-content"
              error={errors.content?.message}
            >
              <CustomerTextarea
                id="feedback-content"
                rows={3}
                placeholder="Hãy chia sẻ cảm nhận của bạn…"
                maxLength={4000}
                {...register('content', {
                  maxLength: { value: 4000, message: 'Cảm nhận tối đa 4.000 ký tự.' },
                })}
              />
            </CustomerFormField>
          </CustomerFeedbackSection>

          {/* Suggestion */}
          <CustomerFeedbackSection
            icon={Lightbulb}
            title="Đề xuất cải thiện"
            description="Studio có thể làm gì tốt hơn?"
          >
            <CustomerFormField
              label="Đề xuất của bạn"
              htmlFor="feedback-suggestion"
              error={errors.suggestion?.message}
            >
              <CustomerTextarea
                id="feedback-suggestion"
                rows={3}
                placeholder="Góp ý để studio phục vụ bạn tốt hơn…"
                maxLength={4000}
                {...register('suggestion', {
                  maxLength: { value: 4000, message: 'Đề xuất tối đa 4.000 ký tự.' },
                })}
              />
            </CustomerFormField>
          </CustomerFeedbackSection>

          {/* Phone */}
          <CustomerFeedbackSection icon={Phone} title="Số điện thoại" description="Tuỳ chọn">
            <CustomerFormField
              label="Số điện thoại liên hệ"
              htmlFor="feedback-phone"
              error={errors.phone?.message}
              hint="Phản hồi hoàn toàn ẩn danh trừ khi bạn để lại SĐT"
            >
              <CustomerInput
                id="feedback-phone"
                type="tel"
                placeholder="Để chúng tôi có thể liên hệ lại nếu cần"
                maxLength={25}
                {...register('phone', { validate: (value) => validatePhone(value, false) || true })}
              />
            </CustomerFormField>
          </CustomerFeedbackSection>

          {submitStatus === 'error' && (
            <div className="customer-form-error customer-form-meta" role="alert">
              <AlertCircle aria-hidden="true" />
              <span>{submitError}</span>
            </div>
          )}
        </form>
      </div>

      {/* Sticky submit bar */}
      <div className="customer-feedback-submit" ref={submitBarRef}>
        <div className="customer-feedback-submit__inner">
          <div>
            <p className="customer-form-copy" role="status">
              {completionCount === totalSteps ? (
                <span className="customer-form-meta">
                  <CheckCircle2 aria-hidden="true" />
                  <span>Sẵn sàng gửi</span>
                </span>
              ) : (
                `Hoàn thành ${completionCount}/${totalSteps} mục bắt buộc`
              )}
            </p>
          </div>
          <CustomerButton type="submit" form="customer-feedback-form" disabled={isSubmitting}>
            {isSubmitting ? 'Đang gửi…' : 'Gửi phản hồi'}
          </CustomerButton>
        </div>
      </div>
    </div>
  );
};

export default FeedbackFormPage;
