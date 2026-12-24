import { externalAliases, type SqlUnit } from '../../mysql/database';

export type YearbookDeadlineRow = {
  order_id: string | number;
  class_name: string | null;
  contact_name: string | null;
  shoot_at: Date | string | null;
  updated_at: Date | string | null;
};

export type ConceptDeadlineRow = {
  order_id: string | number;
  contact_name: string | null;
  start_at: Date | string | null;
  end_at: Date | string | null;
};

export type RentalDeadlineRow = {
  order_id: string | number;
  contact_name: string | null;
  status: string;
  receive_date: Date | string | null;
  return_date: Date | string | null;
};

export type PrintDeadlineRow = {
  id: string | number;
  order_code: string;
  status: string;
  estimated_delivery_at: Date | string | null;
  confirmed_at: Date | string | null;
  created_at: Date | string;
};

/** Truy vấn các đơn chụp kỉ yếu đã chốt lịch (confirmed) để kiểm tra hạn chụp. */
export async function findYearbookDeadlineOrders(unit: SqlUnit): Promise<YearbookDeadlineRow[]> {
  return unit.rows<YearbookDeadlineRow>(
    `SELECT y.order_id, y.class_name, o.contact_name,
            COALESCE(s.start_at, s.shoot_date, y.requested_start_at) AS shoot_at,
            COALESCE(y.workflow_updated_at, o.updated_at) AS updated_at
     FROM yearbook_orders y
     JOIN orders o ON o.id = y.order_id
     LEFT JOIN schedules s ON s.order_id = y.order_id
     WHERE y.intake_status = 'approved'
       AND y.lifecycle = 'confirmed'
       AND COALESCE(s.start_at, s.shoot_date, y.requested_start_at) IS NOT NULL
     ORDER BY shoot_at ASC
     LIMIT 50`,
  );
}

/** Truy vấn các đơn chụp concept đã xác nhận (confirmed) để kiểm tra hạn chụp. */
export async function findConceptDeadlineOrders(unit: SqlUnit): Promise<ConceptDeadlineRow[]> {
  return unit.rows<ConceptDeadlineRow>(
    `SELECT c.order_id, o.contact_name, c.start_at, c.end_at
     FROM concept_orders c
     JOIN orders o ON o.id = c.order_id
     WHERE c.status = 'confirmed'
       AND c.start_at IS NOT NULL
     ORDER BY c.start_at ASC
     LIMIT 50`,
  );
}

/** Truy vấn các đơn thuê trang phục chờ giao hoặc đang thuê để kiểm tra hạn giao/trả đồ. */
export async function findRentalDeadlineOrders(unit: SqlUnit): Promise<RentalDeadlineRow[]> {
  return unit.rows<RentalDeadlineRow>(
    `SELECT r.order_id, o.contact_name, r.status,
            COALESCE(q.receive_date, r.requested_receive_date) AS receive_date,
            COALESCE(q.return_date, r.requested_return_date) AS return_date
     FROM rental_orders r
     JOIN orders o ON o.id = r.order_id
     LEFT JOIN quotes q ON q.order_id = r.order_id AND q.is_current = 1
     WHERE r.status IN ('confirmed', 'checked_out', 'handed_over')
     ORDER BY COALESCE(q.receive_date, r.requested_receive_date) ASC
     LIMIT 50`,
  );
}

/** Truy vấn các đơn in ảnh đang xử lý để kiểm tra hạn giao dự kiến. */
export async function findPrintDeadlineOrders(unit: SqlUnit): Promise<PrintDeadlineRow[]> {
  return unit.rows<PrintDeadlineRow>(
    `SELECT p.id, p.order_code, p.status, s.estimated_delivery_at, p.confirmed_at, p.created_at
     FROM print_orders p
     LEFT JOIN print_shipping_information s ON s.print_order_id = p.id
     WHERE p.status IN ('confirmed', 'printing', 'framing', 'ready_for_pickup', 'shipping')
     ORDER BY COALESCE(s.estimated_delivery_at, p.confirmed_at, p.created_at) ASC
     LIMIT 50`,
  );
}

/** Lấy bản đồ external ID cho danh sách đơn hàng theo collection tương ứng. */
export async function findDeadlineExternalIds(
  unit: SqlUnit,
  ids: string[],
  collection: 'bookings' | 'conceptorders' | 'rentalorders',
): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  return externalAliases(unit, 'orders', ids, collection);
}
