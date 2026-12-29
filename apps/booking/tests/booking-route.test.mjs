import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const mocks = {
  'next/server': 'export const NextResponse = { json: (body, options) => Response.json(body, options) };',
  '@/lib/prisma': 'export default new Proxy({}, { get: (_, key) => globalThis.__bookingFixture.db[key] });',
  '@/lib/auth': 'export const requirePermission = async () => globalThis.__bookingFixture.auth;',
  '@/lib/email': 'export const sendBookingConfirmation = async data => globalThis.__bookingFixture.emails.push(data);',
  '@/lib/availability': 'export const buildDateRange = () => ({}); export const lockSessions = async () => {}; export const getSessionAvailability = async () => new Map([[1, {available: 10}]]);',
  '@/lib/dateUtils': 'export const isSessionPastInColombo = () => false;',
};
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (mocks[specifier]) return { url: `fixture:${specifier}`, shortCircuit: true };
    if (specifier === '@/lib/payment-policy.mjs') return { url: new URL('../lib/payment-policy.mjs', import.meta.url).href, shortCircuit: true };
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.startsWith('fixture:')) return { format: 'module', source: mocks[url.slice(8)], shortCircuit: true };
    return next(url, context);
  },
});
const { POST } = await import('../app/api/booking/route.js');
hooks.deregister();

function fixture() {
  const state = { auth: { authorized: false }, payments: [], bookings: [], emails: [] };
  const db = {
    leader: { findFirst: async () => ({ id: 1, name: 'Synthetic Guest', email: 'guest@example.invalid', role: 'USER' }) },
    session: { findMany: async () => [{ id: 1, name: 'Tea', programId: 1, price: 100, specialPrice: null, sessionTypes: [], program: { title: 'Tea', location: { id: 1, name: 'Test' } } }] },
    program: { findUnique: async () => ({ id: 1 }) },
    discountRule: { findMany: async () => [] },
    payment: {
      create: async ({ data }) => { const p = { id: 1, ...data }; state.payments.push(p); return p; },
      update: async () => ({}),
    },
    booking: { create: async ({ data }) => { const b = { id: 1, ...data }; state.bookings.push(b); return b; } },
    bookingItem: { create: async () => ({}) },
  };
  db.$transaction = async fn => fn(db);
  state.db = db;
  globalThis.__bookingFixture = state;
  return state;
}
function payload(payment, overrides = {}) {
  return { leaderId: 1, bookedDate: '2099-01-01', selections: [{ sessionId: 1, seatsRequested: 1 }], payment: { paymentType: 'Full', method: 'Test', ...payment }, ...overrides };
}
async function submit(body) {
  return POST(new Request('https://example.invalid/api/booking', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
}

test('booking API rejects anonymous manual paid claims without creating financial records', async () => {
  const state = fixture();
  const result = await submit(payload({ provider: 'MANUAL', paidAmount: 100, full_payment_price: 1 }));
  assert.equal(result.status, 400); assert.equal(state.payments.length, 0); assert.equal(state.bookings.length, 0);
});
test('booking API uses catalog price and keeps PayHere booking pending despite forged request', async () => {
  const state = fixture();
  const env = {
    PAYHERE_MERCHANT_ID: 'test-merchant', PAYHERE_MERCHANT_SECRET: 'synthetic-only-secret',
    PAYHERE_RETURN_URL: 'https://example.invalid/book/result', PAYHERE_CANCEL_URL: 'https://example.invalid/book/result?status=cancelled',
    PAYHERE_NOTIFY_URL: 'https://example.invalid/api/public/payhere/notify',
  };
  const previous = Object.fromEntries(Object.keys(env).map(k => [k, process.env[k]]));
  Object.assign(process.env, env);
  try {
    const result = await submit(payload({ provider: 'PAYHERE', amount: 1, paidAmount: 1, full_payment_price: 1, currency: 'LKR', orderId: 'forged' }, { status: 'CONFIRMED' }));
    assert.equal(result.status, 200);
    const body = await result.json();
    assert.equal(state.payments[0].amount, 100); assert.equal(state.payments[0].currency, 'USD');
    assert.equal(state.payments[0].status, 'PENDING'); assert.equal(state.bookings[0].status, 'PENDING');
    assert.equal(state.bookings[0].balance, 100); assert.equal(state.bookings[0].amount, 100);
    assert.equal(body.paymentRedirect.params.amount, '100.00');
    assert.notEqual(body.referenceCode, 'forged');
    assert.equal(new URL(body.paymentRedirect.params.return_url).searchParams.get('order_id'), body.referenceCode);
    assert.equal(state.emails[0].paidAmount, 0);
  } finally {
    for (const [key, value] of Object.entries(previous)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
});
test('booking API records online Pay Later as unpaid with server balance', async () => {
  const state = fixture();
  const result = await submit(payload({ provider: 'MANUAL', paymentType: 'Later', paidAmount: 100, full_payment_price: 1 }));
  assert.equal(result.status, 200); assert.equal(state.payments[0].amount, 0); assert.equal(state.payments[0].status, 'PENDING');
  assert.equal(state.bookings[0].balance, 100); assert.equal(state.bookings[0].status, 'PENDING');
});
test('booking API rejects fractional or nonnumeric seats', async () => {
  for (const seatsRequested of [1.5, '1', -1]) {
    const state = fixture();
    const result = await submit(payload({ paymentType: 'Later' }, { selections: [{ sessionId: 1, seatsRequested }] }));
    assert.equal(result.status, 400); assert.equal(state.payments.length, 0);
  }
});
