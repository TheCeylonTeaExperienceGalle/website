import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolvePaymentTerms } from '../lib/payment-policy.mjs';
import { applyNotification, verifyNotification } from '../lib/payhere-notification.mjs';

const config = { merchantId: 'test-merchant', merchantSecret: 'synthetic-test-secret' };
const md5 = s => createHash('md5').update(s).digest('hex').toUpperCase();
function notification(changes = {}) {
  const p = { merchant_id: config.merchantId, order_id: 'TEST-ORDER', payhere_amount: '40.00', payhere_currency: 'USD', status_code: '2', payment_id: 'TEST-PAYMENT', ...changes };
  p.md5sig = md5(`${p.merchant_id}${p.order_id}${p.payhere_amount}${p.payhere_currency}${p.status_code}${md5(config.merchantSecret)}`);
  return p;
}
function database(overrides = {}) {
  const payment = { id: 1, provider: 'PAYHERE', amount: 40, currency: 'USD', status: 'PENDING', bookings: [{ id: 2, amount: 100, balance: 100, status: 'PENDING' }], ...overrides };
  const writes = [];
  const tx = { $queryRaw: async () => [], payment: {
    findUnique: async () => payment,
    update: async ({ data }) => { writes.push(data); Object.assign(payment, data); },
  }, booking: { update: async ({ data }) => { writes.push(data); Object.assign(payment.bookings[0], data); } } };
  return { $transaction: fn => fn(tx), payment, writes };
}
test('public cannot claim manual full or partial payments', () => {
  for (const paymentType of ['Full', 'Partial']) assert.throws(() => resolvePaymentTerms({ provider: 'MANUAL', paymentType, amount: 1 }, 100));
});
test('public pay later ignores claimed paid amount, price and currency', () => {
  assert.deepEqual(resolvePaymentTerms({ paymentType: 'Later', full_payment_price: 1, paidAmount: 100, currency: 'LKR' }, 100), { totalPrice: 100, paidAmount: 0, balance: 100, currency: 'USD' });
});
test('PayHere full charge uses server total and remains fully outstanding', () => {
  assert.deepEqual(resolvePaymentTerms({ provider: 'PAYHERE', paymentType: 'Full', full_payment_price: 1, paidAmount: 1, amount: 1 }, 100), { totalPrice: 100, paidAmount: 100, balance: 100, currency: 'USD' });
});
test('partial charge validates finite positive bounded amount', () => {
  for (const amount of [NaN, Infinity, -1, 0, 101, 'bad', 0.001]) assert.throws(() => resolvePaymentTerms({ provider: 'PAYHERE', paymentType: 'Partial', amount }, 100));
  assert.equal(resolvePaymentTerms({ provider: 'PAYHERE', paymentType: 'Partial', amount: 40, paidAmount: 1 }, 100).paidAmount, 40);
});
test('authorized staff can record manual receipt but cannot change server total', () => {
  assert.deepEqual(resolvePaymentTerms({ provider: 'MANUAL', paymentType: 'Partial', paidAmount: 40, full_payment_price: 1 }, 100, true), { totalPrice: 100, paidAmount: 40, balance: 60, currency: 'USD' });
});
test('invalid callback signature, merchant, status, amount and missing configuration fail closed', () => {
  assert.equal(verifyNotification(notification(), {}), 500);
  for (const changes of [{ merchant_id: 'wrong' }, { status_code: '2junk' }, { payhere_amount: 'NaN' }]) assert.equal(verifyNotification(notification(changes), config), 400);
  assert.equal(verifyNotification({ ...notification(), md5sig: 'x'.repeat(32) }, config), 400);
  assert.equal(verifyNotification({ ...notification(), payhere_amount: '1.00' }, config), 400);
});
test('signed callback must match stored amount and currency', async () => {
  for (const changes of [{ payhere_amount: '1.00' }, { payhere_currency: 'LKR' }]) {
    const db = database(); assert.equal(await applyNotification(db, notification(changes), config), 400); assert.equal(db.writes.length, 0);
  }
});
test('successful callback settles partial balance and duplicate is idempotent', async () => {
  const db = database(); assert.equal(await applyNotification(db, notification(), config), 200);
  assert.equal(db.payment.status, 'SUCCESS'); assert.equal(db.payment.bookings[0].balance, 60); assert.equal(db.payment.bookings[0].status, 'CONFIRMED');
  await applyNotification(db, notification(), config); assert.equal(db.writes.length, 2);
});
test('delayed failure and pending cannot undo success; chargeback is terminal', async () => {
  const db = database({ status: 'SUCCESS' });
  for (const status_code of ['0', '-1', '-2']) await applyNotification(db, notification({ status_code }), config);
  assert.equal(db.writes.length, 0);
  await applyNotification(db, notification({ status_code: '-3' }), config);
  assert.equal(db.payment.status, 'FAILED'); assert.equal(db.payment.bookings[0].balance, 100);
  await applyNotification(db, notification(), config); assert.equal(db.payment.status, 'FAILED');
});
test('cancelled reservation is never resurrected by callback', async () => {
  const db = database({ bookings: [{ id: 2, amount: 100, status: 'CANCELLED' }] });
  await applyNotification(db, notification(), config); assert.equal(db.payment.bookings[0].status, 'CANCELLED');
});
test('browser return page cannot mutate payment or trust query status', async () => {
  const page = await readFile(new URL('../app/(booking)/book/result/page.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(page, /updateDevStatus|prisma\.(payment|booking)\.update/);
  assert.match(page, /resolveCopy\(status\)/);
});
