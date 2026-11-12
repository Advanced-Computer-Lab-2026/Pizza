export function paymentReturnRequest(search = window.location.search) {
  const id = new URLSearchParams(search).get('payment_request');
  return /^[a-f\d]{24}$/i.test(id || '') ? id : '';
}
export function checkoutAddress(value) {
  try { const url = new URL(value); return url.protocol === 'https:' && url.hostname === 'checkout.stripe.com' && !url.username && !url.password ? url.href : null; }
  catch { return null; }
}
export function confirmationTitle(receipt) { return receipt?.kind === 'DeferredConfirmation' ? 'Deferred-payment confirmation' : 'Payment receipt'; }
