import { createHash, timingSafeEqual } from 'node:crypto';
const md5 = value => createHash('md5').update(value).digest('hex').toUpperCase();

export function verifyNotification(payload, config) {
  if (!config.merchantId || !config.merchantSecret) return 500;
  for (const key of ['merchant_id', 'order_id', 'payhere_amount', 'payhere_currency', 'status_code', 'md5sig']) {
    if (typeof payload[key] !== 'string' || !payload[key]) return 400;
  }
  if (payload.merchant_id !== config.merchantId || !/^(2|0|-1|-2|-3)$/.test(payload.status_code) ||
      !/^\d+\.\d{2}$/.test(payload.payhere_amount) || !/^[A-Fa-f0-9]{32}$/.test(payload.md5sig)) return 400;
  const signature = md5(`${payload.merchant_id}${payload.order_id}${payload.payhere_amount}${payload.payhere_currency}${payload.status_code}${md5(config.merchantSecret)}`);
  return timingSafeEqual(Buffer.from(signature), Buffer.from(payload.md5sig.toUpperCase())) ? 200 : 400;
}

export async function applyNotification(db, payload, config) {
  const verified = verifyNotification(payload, config);
  if (verified !== 200) return verified;
  return db.$transaction(async tx => {
    // Serialize duplicate and out-of-order callbacks before reading status.
    await tx.$queryRaw`SELECT id FROM payments WHERE "orderId" = ${payload.order_id} FOR UPDATE`;
    const payment = await tx.payment.findUnique({ where: { orderId: payload.order_id }, include: { bookings: true } });
    if (!payment || payment.provider !== 'PAYHERE' || payment.deletedAt) return 404;
    if (Number(payload.payhere_amount).toFixed(2) !== Number(payment.amount).toFixed(2) || payload.payhere_currency !== payment.currency) return 400;
    // Success cannot be undone by a delayed pending/failure, but chargebacks (-3) are terminal.
    if (payment.payhereStatusCode === -3 || (payment.status === 'SUCCESS' && payload.status_code !== '-3')) return 200;
    if (payload.status_code === '0' && payment.status !== 'PENDING') return 200;
    if (payload.status_code === '2' && !payload.payment_id) return 400;
    const status = ({ '2': 'SUCCESS', '0': 'PENDING', '-1': 'CANCELED', '-2': 'FAILED', '-3': 'FAILED' })[payload.status_code];
    await tx.payment.update({ where: { id: payment.id }, data: {
      status, payherePaymentId: payload.payment_id || payment.payherePaymentId,
      payhereStatusCode: Number(payload.status_code), payhereMd5Sig: payload.md5sig,
      method: payload.method || payment.method, payhereStatusMsg: payload.status_message || null,
    } });
    for (const booking of payment.bookings) {
      const balance = Math.max(0, Math.round((booking.amount - (status === 'SUCCESS' ? payment.amount : 0)) * 100) / 100);
      // Never resurrect a reservation explicitly cancelled by staff.
      await tx.booking.update({ where: { id: booking.id }, data: {
        balance,
        status: booking.status === 'CANCELLED' ? 'CANCELLED' : status === 'SUCCESS' ? 'CONFIRMED' : status === 'PENDING' ? 'PENDING' : 'CANCELLED',
      } });
    }
    return 200;
  });
}
