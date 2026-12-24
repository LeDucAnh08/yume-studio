import express from 'express';
import cors from 'cors';
import { accountsRoutes } from '../modules/accounts/accounts.routes';
import { authRoutes } from '../modules/auth/auth.routes';
import { catalogRoutes } from '../modules/catalog/catalog.routes';
import { portfolioRoutes } from '../modules/portfolio/portfolio.routes';
import {
  conceptOrderRoutes,
  conceptDiscoveryRoutes,
} from '../modules/conceptOrders/conceptOrders.routes';
import { rentalRoutes } from '../modules/rentals/rentals.routes';
import { yearbookRoutes } from '../modules/yearbook/yearbook.routes';
import { albumRoutes, sharedAlbumRoutes } from '../modules/albums/albums.routes';
import { deliveryRoutes } from '../modules/albums/deliveries.routes';
import { staffRoutes } from '../modules/staff/staff.routes';
import { analyticsRoutes } from '../modules/analytics/analytics.routes';
import { shootFeedRoutes } from '../modules/shootFeed/shootFeed.routes';
import { publicRoutes, availabilityRoutes } from '../modules/public/public.routes';
import { packageContentRoutes } from '../modules/catalog/packageContent.routes';
import { feedbackRoutes } from '../modules/feedback/feedback.routes';
import { saleProposalRoutes } from '../modules/sale/saleProposals.routes';
import { paymentRoutes } from '../modules/payments/sepay.routes';
import { backgroundRoutes, queuedAlbumRoutes } from '../modules/jobs/jobs.routes';
import { sqlError } from './http';
import { conceptMediaDirectory, packageMediaDirectory } from '../modules/catalog/packageMedia';
import { printCatalogMediaDirectory } from '../modules/print/printStorage';
import { feedbackMediaDirectory } from '../modules/feedback/feedbackMedia';
import { sqlPrintCatalogRoutes } from '../modules/print/printCatalog.routes';
import { sqlPrintOrderRoutes } from '../modules/print/printOrders.routes';

/** Khởi tạo Express app với security header, maintenance guard, static media, các route API và middleware lỗi `sqlError`. */
export function createSqlApp() {
  const app = express();
  app.disable('x-powered-by');
  if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1);
  const origins = process.env.CORS_ORIGIN;
  app.use(
    cors(
      origins
        ? { origin: origins.split(',').map((value) => value.trim()), credentials: true }
        : process.env.NODE_ENV === 'production'
          ? { origin: false }
          : undefined,
    ),
  );
  app.use((_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    });
    next();
  });
  app.use('/api/payments', paymentRoutes());
  app.use(express.json({ limit: '3mb' }));
  app.use(
    '/api/media/packages',
    express.static(packageMediaDirectory(), {
      dotfiles: 'deny',
      index: false,
      maxAge: '1y',
      immutable: true,
    }),
  );
  app.use(
    '/api/media/concepts',
    express.static(conceptMediaDirectory(), {
      dotfiles: 'deny',
      index: false,
      maxAge: '1y',
      immutable: true,
    }),
  );
  app.use(
    '/api/media/print-catalog',
    express.static(printCatalogMediaDirectory(), {
      dotfiles: 'deny',
      index: false,
      maxAge: '1y',
      immutable: true,
    }),
  );
  app.use(
    '/api/media/feedback',
    express.static(feedbackMediaDirectory(), {
      dotfiles: 'deny',
      index: false,
      maxAge: '1y',
      immutable: true,
    }),
  );
  const accounts = accountsRoutes(),
    catalog = catalogRoutes(),
    yearbook = yearbookRoutes(),
    staff = staffRoutes(),
    analytics = analyticsRoutes();
  app.use('/api/auth', authRoutes());
  app.use('/api/users', accounts.users);
  app.use('/api/roles', accounts.roles);
  app.use('/api/sales/order-proposals', saleProposalRoutes());
  app.use('/api/photographers', portfolioRoutes());
  app.use('/api/photographers', availabilityRoutes());
  app.use('/api/concepts', conceptDiscoveryRoutes());
  app.use('/api/concepts', catalog.concepts);
  for (const [base, service] of [
    ['/api/bookings', 'yearbook'],
    ['/api/concept-orders', 'concept'],
  ] as const) {
    app.use(base + '/:id/album', queuedAlbumRoutes(service));
    app.use(base + '/:id/album', albumRoutes(service));
    app.use(base + '/:id/delivery', deliveryRoutes(service));
  }
  app.use('/api/public/albums/:publicId', sharedAlbumRoutes('yearbook'));
  app.use('/api/public/concept-albums/:publicId', sharedAlbumRoutes('concept'));
  app.use('/api/workflows', shootFeedRoutes());
  app.use('/api/workflows', yearbook.workflows);
  app.use('/api/bookings', yearbook.bookings);
  app.use('/api/public/member-intake', yearbook.memberIntake);
  app.use('/api/concept-orders', conceptOrderRoutes());
  app.use('/api/rentals', rentalRoutes());
  app.use('/api/public', publicRoutes());
  app.use('/api/customers', staff.customers);
  app.use('/api/students', staff.students);
  app.use('/api/schedules', staff.schedules);
  app.use('/api/categories', staff.categories);
  app.use('/api/transactions', staff.transactions);
  app.use('/api/packages', packageContentRoutes());
  app.use('/api/packages', catalog.packages);
  app.use('/api/costumes', catalog.costumes);
  app.use('/api/costume-types', catalog.types);
  app.use('/api/dashboard', analytics.dashboard);
  app.use('/api/reports', analytics.reports);
  app.use('/api/feedbacks', feedbackRoutes());
  app.use('/api/background-jobs', backgroundRoutes());
  app.use('/api/print-catalog', sqlPrintCatalogRoutes());
  app.use('/api/print-orders', sqlPrintOrderRoutes());
  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
  app.use(sqlError);
  return app;
}
