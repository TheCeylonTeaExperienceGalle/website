import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { createPrismaClient } from '../lib/create-client.mjs';
import { applyNotification } from '../lib/payhere-notification.mjs';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_ci')) throw new Error('Use a dedicated TEST_DATABASE_URL with a database name ending in _ci');
const first = createPrismaClient(url);
const second = createPrismaClient(url);
const config = { merchantId: 'test-merchant', merchantSecret: 'synthetic-only-secret' };
const md5 = s => createHash('md5').update(s).digest('hex').toUpperCase();
const suffix = randomUUID();
let leader;
let payment;
function notification(status_code = '2') {
  const p = { merchant_id: config.merchantId, order_id: payment.orderId, payhere_amount: '40.00', payhere_currency: 'USD', status_code, payment_id: `test-${suffix}` };
  p.md5sig = md5(`${p.merchant_id}${p.order_id}${p.payhere_amount}${p.payhere_currency}${p.status_code}${md5(config.merchantSecret)}`);
  return p;
}

test('PostgreSQL callbacks serialize, update atomically and preserve partial balances', async () => {
  try {
    leader = await first.leader.create({ data: { name: 'Synthetic payment test', email: `${suffix}@example.invalid` } });
    payment = await first.payment.create({ data: {
      provider: 'PAYHERE', amount: 40, currency: 'USD', orderId: `test-${suffix}`,
      bookings: { create: { leaderId: leader.id, bookedDate: new Date('2099-01-01'), amount: 100, balance: 100, status: 'PENDING', paymentType: 'Partial' } },
    } });
    // Two independent connections exercise the database row lock, not a mock mutex.
    const outcomes = await Promise.all([
      applyNotification(first, notification(), config),
      applyNotification(second, notification('0'), config),
      applyNotification(second, notification(), config),
    ]);
    assert.deepEqual(outcomes, [200, 200, 200]);
    let saved = await first.payment.findUnique({ where: { id: payment.id }, include: { bookings: true } });
    assert.equal(saved.status, 'SUCCESS');
    assert.equal(saved.bookings[0].status, 'CONFIRMED');
    assert.equal(saved.bookings[0].balance, 60);
    // Throw after the payment write to prove booking failure rolls back the whole callback.
    const failing = { $transaction: fn => first.$transaction(tx => fn({
      $queryRaw: tx.$queryRaw.bind(tx), payment: tx.payment,
      booking: { update: async () => { throw new Error('Synthetic booking write failure'); } },
    })) };
    await assert.rejects(applyNotification(failing, notification('-3'), config), /Synthetic booking write failure/);
    saved = await first.payment.findUnique({ where: { id: payment.id }, include: { bookings: true } });
    assert.equal(saved.status, 'SUCCESS'); assert.equal(saved.bookings[0].balance, 60);
    await applyNotification(second, notification('-3'), config);
    await applyNotification(first, notification(), config);
    saved = await first.payment.findUnique({ where: { id: payment.id }, include: { bookings: true } });
    assert.equal(saved.status, 'FAILED'); assert.equal(saved.bookings[0].balance, 100);
  } finally {
    if (leader) await first.leader.delete({ where: { id: leader.id } });
    if (payment) await first.payment.delete({ where: { id: payment.id } });
    await Promise.all([first.$disconnect(), second.$disconnect()]);
  }
});
