import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paymentReturnRequest, checkoutAddress, confirmationTitle } from '../src/paymentSettlement.js';
test('Stripe return opens only a valid request ID and never asserts payment success', () => {
  assert.equal(paymentReturnRequest('?payment_request=111111111111111111111111&success=true'), '111111111111111111111111');
  assert.equal(paymentReturnRequest('?payment_request=another-student&paid=1'), '');
  assert.equal(paymentReturnRequest(''), '');
});
test('Checkout redirects are restricted to HTTPS Stripe hosted checkout', () => {
  assert.equal(checkoutAddress('https://checkout.stripe.com/c/pay/test'), 'https://checkout.stripe.com/c/pay/test');
  for (const value of ['javascript:alert(1)', 'http://checkout.stripe.com', 'https://checkout.stripe.com.attacker.test', 'https://bad@checkout.stripe.com', undefined]) assert.equal(checkoutAddress(value), null);
});
test('A deferred confirmation is never titled a paid receipt', () => {
  assert.equal(confirmationTitle({ kind: 'DeferredConfirmation' }), 'Deferred-payment confirmation');
  assert.equal(confirmationTitle({ kind: 'PaidReceipt' }), 'Payment receipt');
});
