import { execFileSync } from 'node:child_process';
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  integer,
  json,
  readJson,
  readSql,
  SqlProblem,
  sqlIdentity,
  transaction,
  type SqlUnit,
} from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import { lockActor } from '../accounts/accounts.service';
import { text } from '../catalog/catalog.dto';
import { conceptEvent } from '../conceptOrders/conceptOrders.dto';
import {
  confirmConceptOrder,
  loadConceptOrder,
  saveConceptOrder,
} from '../conceptOrders/conceptOrders.service';
import { paymentDto, paymentProviderConfig, paymentSimulationEnabled } from './payments.dto';
import { lockSepayReceiptById, sumNonRefundPaymentsForRequest } from './payments.repository';
import { postPayment } from './payments.service';
import { applySqlPrintReceipt, sqlPrintPaymentDto } from '../print/printOrders.service';
import {
  calendarDay,
  DAY,
  netRental,
  rentalCharge,
  rentalDto,
  rentalEvent,
} from '../rentals/rentals.dto';
import { confirmRentalOrder, loadRental, saveRental } from '../rentals/rentals.service';
import { confirmYearbookOrder } from '../yearbook/yearbookResources';
import { parseSePayPayload, receiptDto, type BankData } from './sepay.dto';
import {
  bumpOrderVersion,
  countPendingSepayReceipts,
  findFirstDepositPaymentRequest,
  findPaymentRequestWithOrderByReference,
  findPendingSepayReceipts,
  findSepayReceiptById,
  findSepayReceiptStatusById,
  insertOrderEvent,
  insertPrintOrderStatusHistory,
  insertSepayReceipt,
  lockMatchingSepayReceipts,
  lockOrderId,
  lockPaymentRequestWithOrderByReference,
  lockPendingSepayReceiptById,
  lockPrintPaymentByReference,
  lockSandboxSepayReceiptByBankReference,
  lockYearbookOrderByOrderId,
  markRevisionRequestPaid,
  markYearbookOrderCompleted,
  requeueAwaitingExtraAlbum,
  updateSepayReceipt,
} from './sepay.repository';

export { parseSePayPayload };

export function authenticateSePay(
  body: Buffer,
  signature: unknown,
  timestamp: unknown,
  now = Date.now(),
) {
  const config = paymentProviderConfig();
  if (
    typeof signature !== 'string' ||
    !/^sha256=[a-f0-9]{64}$/.test(signature) ||
    typeof timestamp !== 'string' ||
    !/^\d{10}$/.test(timestamp) ||
    Math.abs(now / 1000 - Number(timestamp)) > 300
  )
    throw new SqlProblem(401, 'Invalid SePay signature or timestamp');
  const expected = createHmac('sha256', config.secret)
    .update(timestamp)
    .update('.')
    .update(body)
    .digest();
  if (!timingSafeEqual(expected, Buffer.from(signature.slice(7), 'hex')))
    throw new SqlProblem(401, 'Invalid SePay signature');
}

const referenceFrom = (content: string, code?: string) => {
  const matches = [
    ...new Set(content.toUpperCase().match(/\b(?:YUME|RENT|RENB|CONC|PRIN)[A-F0-9]{16}\b/g) || []),
  ];
  return matches.length === 1 && (!code || code.toUpperCase() === matches[0]) ? matches[0] : null;
};
const payloadHash = (data: BankData) =>
  createHash('sha256').update(JSON.stringify(data)).digest('hex');

function sameReceipt(row: Record<string, any>, data: BankData) {
  return (
    integer(row.amount) === data.amount &&
    row.content === data.content &&
    row.account_number === data.accountNumber &&
    row.gateway === data.gateway &&
    (row.code || '') === data.code &&
    (row.bank_reference || '') === (data.bankReference || '') &&
    +new Date(row.transaction_at) === +data.transactionDate &&
    row.direction === data.direction
  );
}

async function receiptOrder(unit: SqlUnit, reference: string) {
  const canonical = reference.replace(/^RENB/, 'RENT');
  return findPaymentRequestWithOrderByReference(unit, canonical);
}

async function markReview(unit: SqlUnit, receipt: any, reason: string, orderId?: string) {
  await updateSepayReceipt(unit, String(receipt.id), {
    status: receipt.direction === 'out' ? 'ignored' : 'review',
    reason,
    order_id: orderId || receipt.order_id || null,
    updated_at: new Date(),
  });
}

async function applyRental(
  unit: SqlUnit,
  receipt: any,
  request: any,
  reference: string,
  override = false,
) {
  const order = await loadRental(unit, String(request.order_id), undefined, true),
    config = paymentProviderConfig(),
    balance = reference.startsWith('RENB'),
    now = new Date(),
    amount = integer(receipt.amount),
    before = netRental(order);
  let reason = '';
  if (!order.autoCheckout) reason = 'Không tìm thấy đơn thuê tự động.';
  else if (
    receipt.mode !== request.mode ||
    receipt.account_number !== request.account_number ||
    receipt.gateway !== request.bank_gateway ||
    request.bank_code !== config.bankCode
  )
    reason = 'Không khớp cấu hình ngân hàng của đơn thuê.';
  else if (
    +new Date(receipt.transaction_at) < +new Date(request.created_at) - 1000 ||
    +new Date(receipt.transaction_at) > +now + 300000
  )
    reason = 'Thời điểm giao dịch không khớp đơn thuê.';
  else if (
    balance &&
    !override &&
    (order.quote?.depositKind !== 'advance' ||
      order.status !== 'confirmed' ||
      order.checkedOutAt ||
      ['requested', 'proposed'].includes(order.change?.status) ||
      order.reservationIssue?.startsWith('Cần xử lý giao hàng: ') ||
      order.reservationIssue?.startsWith('Thanh toán phần còn lại cần đối soát: ') ||
      before < order.quote.deposit)
  )
    reason = 'Đơn chưa đủ điều kiện thu phần tiền thuê còn lại. Studio cần đối soát.';
  else if (
    balance &&
    !override &&
    +new Date(receipt.transaction_at) >= +calendarDay(order.quote.returnDate) + DAY
  )
    reason = 'Tiền thuê về sau hạn thanh toán. Studio cần đối soát.';
  else if (balance && !override && amount > rentalCharge(order.quote) - before)
    reason = 'Số tiền vượt phần tiền thuê còn thiếu. Studio cần đối soát.';
  else if (
    (!balance || override) &&
    ![
      'awaiting_deposit',
      'expired',
      'payment_review',
      ...(override ? ['confirmed', 'cancelled'] : []),
    ].includes(order.status)
  )
    reason = 'Đơn không còn chờ cọc. Studio cần đối soát khoản tiền thêm.';
  else if (!balance && !override && amount > order.quote.deposit - before)
    reason = 'Số tiền vượt cọc còn thiếu. Studio cần đối soát khoản tiền thêm.';
  if (reason) {
    order.reservationIssue = order.reservationIssue?.startsWith('Cần xử lý giao hàng: ')
      ? order.reservationIssue
      : order.status === 'confirmed' && order.quote.depositKind === 'advance'
        ? 'Thanh toán phần còn lại cần đối soát: ' + reason
        : reason;
    order.version++;
    await saveRental(unit, order);
    await markReview(unit, receipt, reason, order._sqlId);
    return false;
  }
  if (order.status === 'awaiting_deposit' && +new Date(order.reservation?.expiresAt) <= +now) {
    order.status = 'expired';
    order.reservation.status = 'expired';
  }
  const wasExpired = ['expired', 'payment_review'].includes(order.status),
    kind = balance || before >= order.quote.deposit ? 'balance' : 'deposit';
  await updateSepayReceipt(unit, String(receipt.id), { order_id: order._sqlId });
  const requestId =
    kind === 'deposit' && request.status === 'pending' && amount <= integer(request.amount) - before
      ? String(request.id)
      : undefined;
  const posted = await postPayment(unit, {
    orderId: order._sqlId,
    kind,
    amount,
    method: 'bank_transfer',
    reference: receipt.bank_reference || receipt.provider_transaction_id,
    source: 'sepay',
    requestId,
    receiptId: String(receipt.id),
    receivedAt: receipt.transaction_at,
  });
  order.payments.push({
    _id: posted.id,
    kind,
    amount,
    method: 'bank_transfer',
    reference: receipt.bank_reference || receipt.provider_transaction_id,
    at: receipt.transaction_at,
  });
  order.paymentLockedAt = order.paymentLockedAt || now;
  await confirmRentalOrder(unit, order);
  if (order.status === 'confirmed' && !order.reservationIssue?.startsWith('Cần xử lý giao hàng: '))
    order.reservationIssue = undefined;
  if (wasExpired && order.status !== 'confirmed') {
    order.status = 'payment_review';
    order.reservationIssue =
      order.reservationIssue ||
      'Tiền về sau hạn, chưa đủ cọc để kiểm tra giữ lại hàng. Studio cần đối soát hoàn tiền.';
  }
  order.version++;
  rentalEvent(order, 'payment.sepay', `Đã ghi nhận ${amount.toLocaleString('vi-VN')} đ qua SePay.`);
  await saveRental(unit, order);
  return true;
}

async function applyReceipt(unit: SqlUnit, receipt: any) {
  const config = paymentProviderConfig(),
    reference = referenceFrom(receipt.content, receipt.code),
    now = new Date();
  if (receipt.direction === 'out') {
    await markReview(unit, receipt, 'Giao dịch tiền ra');
    return;
  }
  if (receipt.has_conflict || !reference) {
    await markReview(unit, receipt, 'Mã thanh toán không khớp hoặc dữ liệu đang có xung đột.');
    return;
  }
  if (reference.startsWith('PRIN')) {
    await applySqlPrintReceipt(unit, receipt, reference);
    return;
  }
  const request = await receiptOrder(unit, reference);
  if (!request) {
    await markReview(unit, receipt, 'Không tìm thấy yêu cầu thu.');
    return;
  }
  const orderId = String(request.order_id);
  await lockOrderId(unit, orderId);
  if (receipt.order_id && String(receipt.order_id) !== orderId) {
    await markReview(unit, receipt, 'Giao dịch đã khớp một đơn khác.');
    return;
  }
  if (
    receipt.mode !== config.mode ||
    receipt.account_number !== config.accountNumber ||
    receipt.gateway !== config.bankGateway
  ) {
    await markReview(
      unit,
      receipt,
      'Giao dịch ngân hàng không khớp môi trường/tài khoản/ngân hàng.',
      orderId,
    );
    return;
  }
  if (request.service_type === 'rental') {
    await applyRental(unit, receipt, request, reference);
    return;
  }
  let reason = '';
  if (
    receipt.mode !== request.mode ||
    request.bank_code !== config.bankCode ||
    receipt.account_number !== config.accountNumber ||
    receipt.gateway !== request.bank_gateway
  )
    reason = 'Sai cấu hình tài khoản/ngân hàng.';
  else if (request.status !== 'pending') reason = 'Yêu cầu thu không còn hiệu lực.';
  else if (
    !request.expires_at ||
    +new Date(request.expires_at) <= +now ||
    +new Date(receipt.transaction_at) >= +new Date(request.expires_at) ||
    +new Date(receipt.transaction_at) < +new Date(request.created_at) - 1000 ||
    +new Date(receipt.transaction_at) > +now + 300000
  )
    reason = 'Tiền đến ngoài thời hạn thanh toán.';
  const received = await sumNonRefundPaymentsForRequest(unit, request.id);
  if (!reason && integer(receipt.amount) > integer(request.amount) - integer(received!.amount))
    reason = 'Số tiền vượt khoản còn thiếu.';
  let concept: any, yearbook: any;
  if (request.service_type === 'concept') {
    concept = await loadConceptOrder(unit, orderId, undefined, true);
    if (['expired', 'cancelled', 'completed'].includes(concept.status))
      reason = reason || 'Đơn không còn hiệu lực.';
  } else {
    yearbook = await lockYearbookOrderByOrderId(unit, orderId);
    if (request.kind === 'balance') {
      if (
        !yearbook ||
        yearbook.intake_status !== 'approved' ||
        ![
          'confirmed',
          'shooting',
          'editing',
          'delivered',
          'revision_requested',
          'accepted',
        ].includes(yearbook.lifecycle)
      )
        reason = reason || 'Đơn chưa sẵn sàng hoặc đã hoàn tất thanh toán phần còn lại.';
    } else if (
      !yearbook ||
      yearbook.intake_status !== 'approved' ||
      !yearbook.agreement_snapshot ||
      yearbook.lifecycle !== 'awaiting_deposit' ||
      yearbook.package_reservation_status !== 'held' ||
      !yearbook.package_reservation_expires_at ||
      +new Date(yearbook.package_reservation_expires_at) <= +now ||
      +new Date(receipt.transaction_at) >= +new Date(yearbook.package_reservation_expires_at)
    )
      reason = reason || 'Đơn đã hủy, đã thanh toán hoặc không còn chờ cọc.';
  }
  if (reason) {
    await markReview(unit, receipt, reason, orderId);
    return;
  }
  await updateSepayReceipt(unit, String(receipt.id), { order_id: orderId });
  await postPayment(unit, {
    orderId,
    kind: request.kind,
    amount: integer(receipt.amount),
    source: 'sepay',
    requestId: String(request.id),
    receiptId: String(receipt.id),
    reference: receipt.bank_reference || receipt.provider_transaction_id,
    receivedAt: receipt.transaction_at,
  });
  const complete = integer(received!.amount) + integer(receipt.amount) === integer(request.amount);
  if (concept) {
    if (complete && request.kind === 'deposit') await confirmConceptOrder(unit, concept);
    if (complete && request.kind === 'extra') await requeueAwaitingExtraAlbum(unit, orderId);
    if (complete && request.kind === 'revision')
      await markRevisionRequestPaid(unit, orderId, request.id);
    concept.version++;
    conceptEvent(
      concept,
      'payment',
      complete && request.kind === 'deposit'
        ? 'Đã nhận đủ cọc; lịch đã xác nhận.'
        : `Đã nhận ${receipt.amount} đ cho khoản thu.`,
    );
    await saveConceptOrder(unit, concept);
  } else {
    if (request.kind === 'balance') {
      if (complete && yearbook.lifecycle === 'accepted') {
        await markYearbookOrderCompleted(unit, orderId);
      }
      await bumpOrderVersion(unit, orderId);
      await insertOrderEvent(unit, {
        order_id: orderId,
        source: 'workflow',
        action: 'payment.sepay',
        message: complete
          ? 'Đã nhận đủ số tiền còn lại qua SePay.'
          : `Đã nhận ${receipt.amount} đ thanh toán phần còn lại qua SePay.`,
        audience: 'client',
        occurred_at: now,
      });
    } else {
      if (complete) await confirmYearbookOrder(unit, orderId);
      await bumpOrderVersion(unit, orderId);
      await insertOrderEvent(unit, {
        order_id: orderId,
        source: 'workflow',
        action: 'payment.sepay',
        message: complete
          ? 'Đã nhận đủ tiền cọc — lịch đã được xác nhận.'
          : `Đã nhận ${receipt.amount} đ tiền cọc qua SePay.`,
        audience: 'client',
        occurred_at: now,
      });
    }
  }
}

export async function processSePayReceipt(value: string) {
  try {
    await transaction(async (unit) => {
      const id = await unit.resolve('sepay_receipts', value, ['sepayreceipts']),
        receipt = await lockSepayReceiptById(unit, id);
      if (receipt?.status === 'pending') await applyReceipt(unit, receipt);
    }, true);
  } catch (error) {
    if (!(error instanceof SqlProblem) || error.status >= 500) throw error;
    await transaction(async (unit) => {
      const id = await unit.resolve('sepay_receipts', value, ['sepayreceipts']),
        receipt = await lockPendingSepayReceiptById(unit, id);
      if (!receipt) return;
      const reference = referenceFrom(receipt.content, receipt.code),
        request = reference ? await receiptOrder(unit, reference) : null;
      await markReview(
        unit,
        receipt,
        error.message,
        request ? String(request.order_id) : undefined,
      );
    }, true);
  }
}

export async function ingestSePayPayload(input: unknown) {
  const data = parseSePayPayload(input),
    config = paymentProviderConfig(),
    hash = payloadHash(data);
  const id = await transaction(async (unit) => {
    const rows = await lockMatchingSepayReceipts(
      unit,
      config.mode,
      data.providerTransactionId,
      data.gateway,
      data.accountNumber,
      data.bankReference,
    );
    if (rows.length) {
      for (const prior of rows)
        if (rows.length > 1 || !sameReceipt(prior, data)) {
          const conflicts = readJson<any[]>(prior.conflicts, []);
          if (!conflicts.some((c) => c.payloadHash === hash))
            conflicts.push({ ...data, payloadHash: hash });
          await updateSepayReceipt(unit, String(prior.id), {
            has_conflict: true,
            reason: 'Mã giao dịch ngân hàng trùng nhưng có dữ liệu khác; cần đối soát.',
            status: prior.status === 'pending' ? 'review' : prior.status,
            conflicts: json(conflicts),
            updated_at: new Date(),
          });
        }
      return String(
        rows.find((row) => row.provider_transaction_id === data.providerTransactionId)?.id ||
          rows[0].id,
      );
    }
    const reference = referenceFrom(data.content, data.code),
      now = new Date();
    return insertSepayReceipt(unit, {
      mode: config.mode,
      provider_transaction_id: data.providerTransactionId,
      bank_reference: data.bankReference || null,
      gateway: data.gateway,
      account_number: data.accountNumber,
      content: data.content,
      code: data.code || null,
      amount: data.amount,
      direction: data.direction,
      transaction_at: data.transactionDate,
      status: reference || data.direction === 'out' ? 'pending' : 'review',
      reason: reference ? null : 'Mã trong nội dung và mã SePay không khớp hoặc không hợp lệ',
      has_conflict: false,
      payload_hash: hash,
      created_at: now,
      updated_at: now,
    });
  }, true);
  await processSePayReceipt(id);
  return id;
}

const journalDirectory = () => {
  const isolated =
    process.env.NODE_ENV === 'test' &&
    process.env.MYSQL_WEBHOOK_TEST_ISOLATION === 'true' &&
    ['127.0.0.1', 'localhost'].includes(process.env.MYSQL_HOST || '') &&
    /^studio_mysql_test_[a-f0-9]{16}$/.test(process.env.MYSQL_DATABASE || '');
  return path.resolve(
    __dirname,
    '../../../../.workflow-tools',
    isolated ? 'mysql-test-journal/' + process.env.MYSQL_DATABASE : 'mysql-webhook-journal',
  );
};
let journalReady: Promise<void> | undefined;
async function prepareJournal() {
  if (!journalReady)
    journalReady = (async () => {
      const directory = journalDirectory();
      await fs.mkdir(directory, { recursive: true, mode: 0o700 });
      if (process.platform === 'win32') {
        const user = execFileSync('whoami.exe', [], { encoding: 'utf8', windowsHide: true }).trim();
        execFileSync('icacls.exe', [directory, '/inheritance:r', '/grant:r', `${user}:(OI)(CI)F`], {
          windowsHide: true,
          stdio: 'ignore',
        });
      }
    })();
  return journalReady;
}

export async function journalWebhook(body: Buffer, signature: string, timestamp: string) {
  authenticateSePay(body, signature, timestamp);
  const payload = JSON.parse(body.toString('utf8'));
  parseSePayPayload(payload);
  await prepareJournal();
  const config = paymentProviderConfig(),
    record = {
      version: 1,
      body: body.toString('base64'),
      signature,
      timestamp,
      acceptedAt: new Date().toISOString(),
      mode: config.mode,
      target: sqlIdentity().fingerprint,
    },
    hash = createHash('sha256').update(body).digest('hex'),
    destination = path.join(journalDirectory(), hash + '.json');
  try {
    await fs.access(destination);
    return hash;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  const temporary = path.join(journalDirectory(), hash + '.' + randomUUID() + '.tmp'),
    integrity = createHmac('sha256', config.secret).update(JSON.stringify(record)).digest('hex'),
    file = await fs.open(temporary, 'wx', 0o600);
  try {
    await file.writeFile(JSON.stringify({ ...record, integrity }) + '\n', 'utf8');
    await file.sync();
  } finally {
    await file.close();
  }
  try {
    await fs.link(temporary, destination);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  } finally {
    await fs.unlink(temporary);
  }
  return hash;
}

export async function replayWebhookJournal() {
  await prepareJournal();
  const config = paymentProviderConfig();
  let count = 0;
  for (const name of await fs.readdir(journalDirectory())) {
    if (!/^[a-f0-9]{64}\.json$/.test(name)) continue;
    const filename = path.join(journalDirectory(), name);
    try {
      await fs.access(filename + '.done');
      continue;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    const { integrity, ...record } = JSON.parse(await fs.readFile(filename, 'utf8')),
      expected = createHmac('sha256', config.secret).update(JSON.stringify(record)).digest('hex');
    if (
      typeof integrity !== 'string' ||
      !/^[a-f0-9]{64}$/.test(integrity) ||
      !timingSafeEqual(Buffer.from(integrity, 'hex'), Buffer.from(expected, 'hex')) ||
      record.version !== 1 ||
      record.mode !== config.mode ||
      record.target !== sqlIdentity().fingerprint
    )
      throw new SqlProblem(503, 'Nhật ký webhook không khớp chữ ký hoặc database đích.');
    const body = Buffer.from(record.body, 'base64');
    if (createHash('sha256').update(body).digest('hex') + '.json' !== name)
      throw new SqlProblem(503, 'Nhật ký webhook không khớp nội dung.');
    authenticateSePay(body, record.signature, record.timestamp, +new Date(record.acceptedAt));
    const id = await ingestSePayPayload(JSON.parse(body.toString('utf8'))),
      done = await fs.open(filename + '.done', 'wx', 0o600);
    try {
      await done.writeFile(
        JSON.stringify({ receiptId: id, processedAt: new Date().toISOString() }) + '\n',
      );
      await done.sync();
    } finally {
      await done.close();
    }
    count++;
  }
  return count;
}

export async function simulateSandboxPayment(
  currentActor: SqlActor,
  reference: unknown,
  key: string | undefined,
) {
  if (
    typeof reference !== 'string' ||
    !/^(?:RENT|RENB|YUME|CONC|PRIN)[A-F0-9]{16}$/.test(reference) ||
    !key ||
    !/^[a-zA-Z0-9_-]{8,128}$/.test(key)
  )
    throw new SqlProblem(400, 'Mã thanh toán hoặc khóa gửi không hợp lệ.');
  return transaction(async (unit) => {
    if (!paymentSimulationEnabled()) throw new SqlProblem(404, 'Không có chức năng này.');
    const by = await lockActor(unit, currentActor, [1, 6]),
      print = reference.startsWith('PRIN'),
      request = print
        ? await lockPrintPaymentByReference(unit, reference)
        : await lockPaymentRequestWithOrderByReference(unit, reference.replace(/^RENB/, 'RENT'));
    if (!request || (by.roles.includes(6) && String(request.client_id) !== by.sqlId))
      throw new SqlProblem(404, 'Không tìm thấy thanh toán thử của bạn.');
    const hash = createHash('sha256')
        .update(`${sqlIdentity().fingerprint}:${by.sqlId}:${reference}:${key}`)
        .digest('hex'),
      bankReference = 'LOCAL-UI-' + hash.slice(0, 40),
      prior = await lockSandboxSepayReceiptByBankReference(unit, bankReference);
    if (prior) return { status: prior.status };
    let payment;
    if (print) payment = await sqlPrintPaymentDto(unit, request);
    else if (request.service_type === 'rental') {
      const order = await loadRental(unit, String(request.order_id), by, true),
        dto = await rentalDto(unit, order, by);
      payment = reference.startsWith('RENB') ? dto.balancePayment : dto.depositPayment;
    } else {
      const received = await sumNonRefundPaymentsForRequest(unit, request.id);
      payment = paymentDto(request, integer(received!.amount));
    }
    if (!payment || payment.status !== 'pending' || payment.amount <= 0)
      throw new SqlProblem(409, 'Phiên thanh toán không còn hiệu lực. Hãy tải lại hồ sơ.');
    const config = paymentProviderConfig(),
      now = new Date(),
      id = await insertSepayReceipt(unit, {
        mode: 'sandbox',
        provider_transaction_id: bankReference,
        bank_reference: bankReference,
        gateway: config.bankGateway,
        account_number: config.accountNumber,
        content: reference,
        code: reference,
        amount: payment.amount,
        direction: 'in',
        transaction_at: now,
        status: 'pending',
        has_conflict: false,
        payload_hash: hash,
        created_at: now,
        updated_at: now,
      }),
      receipt = await findSepayReceiptById(unit, id);
    await applyReceipt(unit, receipt);
    const saved = await findSepayReceiptStatusById(unit, id);
    if (saved?.status !== 'applied')
      throw new SqlProblem(409, saved?.reason || 'Đơn chưa đủ điều kiện thanh toán.');
    if (print)
      await insertPrintOrderStatusHistory(unit, {
        print_order_id: request.print_order_id,
        old_status: 'paid',
        new_status: 'paid',
        updated_by: by.sqlId,
        updated_by_name: by.name || by.username,
        note: `Giả lập thanh toán development — không chuyển tiền thật (${bankReference}).`,
        tracking_code: '',
        at: now,
      });
    else
      await insertOrderEvent(unit, {
        order_id: request.order_id,
        actor_id: by.sqlId,
        source: 'workflow',
        action: 'payment.simulate',
        message: `Giả lập thanh toán development — không chuyển tiền thật (${bankReference}).`,
        audience: 'client',
        occurred_at: now,
      });
    return { status: saved.status };
  }, true);
}

export async function listPendingSePayReceipts(page: number, limit: number) {
  return readSql(async (unit) => {
    const rows = await findPendingSepayReceipts(unit, page, limit),
      total = await countPendingSepayReceipts(unit);
    return {
      data: await Promise.all(rows.map((row) => receiptDto(unit, row))),
      total: integer(total!.count),
    };
  });
}

export async function resolveRentalSePayReceipt(
  by: SqlActor,
  receiptId: string,
  rentalId: unknown,
  rawNote: unknown,
) {
  const note = text(rawNote, 1000);
  await transaction(async (unit) => {
    await lockActor(unit, by, [1]);
    const id = await unit.resolve('sepay_receipts', receiptId, ['sepayreceipts']),
      orderId = await unit.resolve('orders', rentalId, ['rentalorders']),
      receipt = await lockSepayReceiptById(unit, id);
    if (
      !receipt ||
      receipt.direction !== 'in' ||
      receipt.has_conflict ||
      (receipt.order_id && String(receipt.order_id) !== orderId)
    )
      throw new SqlProblem(409, 'Giao dịch không đủ điều kiện đối soát đơn thuê.');
    if (receipt.status === 'applied') return;
    if (receipt.status !== 'review')
      throw new SqlProblem(409, 'Giao dịch chưa ở trạng thái cần đối soát.');
    const config = paymentProviderConfig();
    if (
      receipt.mode !== config.mode ||
      receipt.account_number !== config.accountNumber ||
      receipt.gateway !== config.bankGateway
    )
      throw new SqlProblem(409, 'Giao dịch không khớp cấu hình ngân hàng.');
    const request = await findFirstDepositPaymentRequest(unit, orderId);
    if (!request) throw new SqlProblem(409, 'Đơn thuê không có mã thanh toán.');
    const codes = [
      ...new Set<string>(
        (receipt.content || '').toUpperCase().match(/\b(?:YUME|CONC|RENT|RENB)[A-F0-9]{16}\b/g) ||
          [],
      ),
    ];
    if (
      codes.length &&
      (codes.length !== 1 || codes[0].replace(/^RENB/, 'RENT') !== request.reference)
    )
      throw new SqlProblem(409, 'Không chuyển tiền đã khớp mã khác sang đơn này.');
    if (!(await applyRental(unit, receipt, request, codes[0] || request.reference, true)))
      throw new SqlProblem(409, 'Chưa thể đối soát giao dịch.');
    await updateSepayReceipt(unit, id, {
      resolved_by: by.sqlId,
      resolution_note: note,
      resolved_at: new Date(),
    });
  }, true);
}
