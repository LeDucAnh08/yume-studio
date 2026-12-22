import type { RequestHandler } from 'express';

/** Kiểm tra biến môi trường feature flag có đang bật không (mặc định true trừ khi là 'false'). */
const isEnabled = (value: string | undefined): boolean => value?.toLowerCase() !== 'false';

/** Middleware chặn truy cập client portal (trả 503) khi CLIENT_PORTAL_ENABLED=false. */
export const requireClientPortal: RequestHandler = (_req, res, next) => {
  if (!isEnabled(process.env.CLIENT_PORTAL_ENABLED)) {
    res.status(503).json({
      success: false,
      message: 'Cổng khách hàng đang tạm ngưng. Vui lòng liên hệ studio.',
      data: null,
    });
    return;
  }
  next();
};
