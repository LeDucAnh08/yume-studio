const assert = require('node:assert/strict');
const { test } = require('node:test');

const {
  collectableLimit,
  computeCashRoundingSurplus,
  roundUpThousand,
} = require('../src/modules/payments/payments.dto');
const {
  rentalCashRoundingSurplus,
  rentalFinancials,
  rentalSettledCharge,
} = require('../src/modules/rentals/rentals.dto');
const { yearbookCashRoundingSurplus } = require('../src/modules/yearbook/yearbook.dto');

test('cash and other manual methods round collectable ceiling up to 1000 while bank_transfer stays exact', () => {
  assert.equal(roundUpThousand(0), 0);
  assert.equal(roundUpThousand(240774), 241000);
  assert.equal(roundUpThousand(241000), 241000);
  assert.equal(roundUpThousand(500), 1000);

  assert.equal(collectableLimit(240774, 'cash'), 241000);
  assert.equal(collectableLimit(240774, 'other'), 241000);
  assert.equal(collectableLimit(240774, 'bank_transfer'), 240774);
  assert.equal(collectableLimit(0, 'cash'), 0);
});

test('rental cash rounding surplus clears refundDue, allows handover, and preserves legacy security deposit refunds', () => {
  const roundedOrder = {
    status: 'confirmed',
    autoCheckout: true,
    quote: { fee: 345000, deposit: 103500, depositKind: 'advance', acceptedAt: new Date('2026-12-01') },
    payments: [
      { kind: 'deposit', amount: 103500, method: 'bank_transfer', at: new Date('2026-12-11') },
      { kind: 'balance', amount: 726, method: 'cash', at: new Date('2026-12-24T01:00:00Z') },
      { kind: 'balance', amount: 241000, method: 'cash', at: new Date('2026-12-24T02:00:00Z') },
    ],
  };
  assert.equal(rentalCashRoundingSurplus(roundedOrder, 345000), 226);
  assert.equal(rentalSettledCharge(roundedOrder), true);
  assert.deepEqual(rentalFinancials(roundedOrder), {
    netReceived: 345226,
    payable: 345000,
    due: 0,
    refundDue: 0,
  });

  const legacyDepositOrder = {
    status: 'returned',
    autoCheckout: false,
    returnedAt: new Date('2026-12-24T03:00:00Z'),
    quote: { fee: 100, deposit: 50, depositKind: 'security', acceptedAt: new Date('2026-12-01') },
    settlement: { total: 100, acceptedAt: new Date('2026-12-24T04:00:00Z') },
    payments: [
      { kind: 'deposit', amount: 50, method: 'cash', at: new Date('2026-12-11') },
      { kind: 'balance', amount: 100, method: 'cash', at: new Date('2026-12-12') },
    ],
  };
  assert.equal(rentalCashRoundingSurplus(legacyDepositOrder, 100), 0);
  assert.deepEqual(rentalFinancials(legacyDepositOrder), {
    netReceived: 150,
    payable: 100,
    due: 0,
    refundDue: 50,
  });

  const overpaidBankOrder = {
    status: 'confirmed',
    autoCheckout: true,
    quote: { fee: 345000, deposit: 103500, depositKind: 'advance', acceptedAt: new Date('2026-12-01') },
    payments: [
      { kind: 'deposit', amount: 103500, method: 'bank_transfer', at: new Date('2026-12-11') },
      { kind: 'balance', amount: 242000, method: 'bank_transfer', at: new Date('2026-12-24') },
    ],
  };
  assert.equal(rentalSettledCharge(overpaidBankOrder), false);
  assert.equal(rentalFinancials(overpaidBankOrder).refundDue, 500);
});

test('settlement surcharge consumes prior rounding surplus and cancelled orders refund full collected net', () => {
  const afterSurcharge = {
    status: 'returned',
    autoCheckout: true,
    returnedAt: new Date('2026-12-24T03:00:00Z'),
    quote: { fee: 345000, deposit: 103500, depositKind: 'advance', acceptedAt: new Date('2026-12-01') },
    settlement: { total: 345500, acceptedAt: new Date('2026-12-24T04:00:00Z') },
    payments: [
      { kind: 'deposit', amount: 104226, method: 'bank_transfer', at: new Date('2026-12-11') },
      { kind: 'balance', amount: 241000, method: 'cash', at: new Date('2026-12-12') },
      { kind: 'balance', amount: 1000, method: 'cash', at: new Date('2026-12-24T05:00:00Z') },
    ],
  };
  assert.equal(rentalCashRoundingSurplus(afterSurcharge, 345500), 726);
  assert.equal(rentalFinancials(afterSurcharge).refundDue, 0);

  const cancelledOrder = {
    ...afterSurcharge,
    status: 'cancelled',
    change: { finalFee: 0 },
  };
  assert.equal(rentalCashRoundingSurplus(cancelledOrder, 0), 0);
  assert.equal(rentalFinancials(cancelledOrder).refundDue, 346226);

  const baseStepTarget = computeCashRoundingSurplus(
    [{ kind: 'balance', amount: 1000, method: 'cash' }],
    () => 500,
    500,
  );
  assert.equal(baseStepTarget, 500);
});

test('yearbookCashRoundingSurplus keeps genuine refund after downward quote revision', () => {
  const reducedQuoteSurplus = yearbookCashRoundingSurplus({
    entries: [
      { kind: 'balance', amount: 500000, method: 'cash', receivedAt: new Date('2026-12-10T10:00:00Z') },
    ],
    quoteHistory: [{ total: 500000, proposedAt: new Date('2026-12-01T10:00:00Z') }],
    quote: { total: 499500, proposedAt: new Date('2026-12-15T10:00:00Z') },
    payable: 499500,
    cancelledOrExpired: false,
  });
  assert.equal(reducedQuoteSurplus, 0);

  const roundedYearbookSurplus = yearbookCashRoundingSurplus({
    entries: [
      { kind: 'deposit', amount: 104226, method: 'bank_transfer', receivedAt: new Date('2026-12-10') },
      { kind: 'balance', amount: 241000, method: 'cash', receivedAt: new Date('2026-12-12') },
    ],
    quoteHistory: [],
    quote: { total: 345000, proposedAt: new Date('2026-12-01') },
    payable: 345000,
    cancelledOrExpired: false,
  });
  assert.equal(roundedYearbookSurplus, 226);
});

test('overdue rental cancellation retains deposit as finalFee and refunds only excess over deposit', () => {
  const depositOnlyCancelled = {
    status: 'cancelled',
    autoCheckout: true,
    quote: { fee: 300000, deposit: 90000, depositKind: 'advance', acceptedAt: new Date('2026-11-01') },
    change: { kind: 'cancel', status: 'applied', finalFee: 90000 },
    payments: [{ kind: 'deposit', amount: 90000, method: 'bank_transfer', at: new Date('2026-11-01') }],
  };
  assert.deepEqual(rentalFinancials(depositOnlyCancelled), {
    netReceived: 90000,
    payable: 90000,
    due: 0,
    refundDue: 0,
  });

  const fullyPaidOverdueCancelled = {
    status: 'cancelled',
    autoCheckout: true,
    quote: { fee: 300000, deposit: 90000, depositKind: 'advance', acceptedAt: new Date('2026-11-01') },
    change: { kind: 'cancel', status: 'applied', finalFee: 90000 },
    payments: [
      { kind: 'deposit', amount: 90000, method: 'bank_transfer', at: new Date('2026-11-01') },
      { kind: 'balance', amount: 210000, method: 'cash', at: new Date('2026-11-02') },
    ],
  };
  assert.deepEqual(rentalFinancials(fullyPaidOverdueCancelled), {
    netReceived: 300000,
    payable: 90000,
    due: 0,
    refundDue: 210000,
  });
});
