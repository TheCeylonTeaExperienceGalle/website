// Only authenticated booking writers may record money received manually.
export function resolvePaymentTerms(payment, serverTotal, canRecordManual = false) {
  const total = Math.round(serverTotal * 100) / 100;
  if (!Number.isFinite(total) || total < 0) throw new Error('Invalid booking total');
  const provider = String(payment.provider || 'MANUAL').toUpperCase();
  if (!canRecordManual && provider === 'MANUAL' && payment.paymentType !== 'Later') {
    throw new Error('Online payments must use PayHere; manual payments require staff permission');
  }
  if (provider === 'PAYHERE' && payment.paymentType === 'Later') {
    throw new Error('PayHere requires an amount to collect');
  }
  let amount = payment.paymentType === 'Later' ? 0 : total;
  if (payment.paymentType === 'Partial') {
    amount = Number(canRecordManual ? (payment.paidAmount ?? payment.amount) : payment.amount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > total) throw new Error('Invalid partial payment amount');
    amount = Math.round(amount * 100) / 100;
    if (amount <= 0) throw new Error('Invalid partial payment amount');
  } else if (canRecordManual && provider === 'MANUAL' && payment.paymentType !== 'Later' && payment.paidAmount != null) {
    amount = Number(payment.paidAmount);
    if (!Number.isFinite(amount) || amount < 0 || amount > total) throw new Error('Invalid paid amount');
    amount = Math.round(amount * 100) / 100;
  }
  const settled = provider === 'MANUAL' && canRecordManual;
  return {
    totalPrice: total,
    paidAmount: amount, // For PayHere this is the expected charge, not money received.
    balance: Math.round((total - (settled ? amount : 0)) * 100) / 100,
    currency: 'USD', // All session prices are denominated in USD; no client-side FX.
  };
}
