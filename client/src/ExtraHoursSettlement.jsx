import LoadingIndicator from './ui/LoadingIndicator';
import { useEffect, useRef, useState } from 'react';
import { api, apiDownload, saveFile } from './api';
import ActionButton from './ui/ActionButton';
import { askToConfirm } from './ui/feedback';
import { egp } from './extraHoursRequest';
import { checkoutAddress, confirmationTitle } from './paymentSettlement';

export default function ExtraHoursSettlement({ requestId, requestStatus, onChanged, onError, onBusyChange }) {
  const [result, setResult] = useState(null);
  const [revision, setRevision] = useState(0);
  const [choice, setChoice] = useState('');
  const [method, setMethod] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [showDocument, setShowDocument] = useState(false);
  const attemptKey = useRef(crypto.randomUUID());
  const key = `${requestId}:${revision}`;
  const base = `/schedules/extra-hours-requests/${encodeURIComponent(requestId)}/settlement`;
  useEffect(() => {
    let active = true;
    api(base).then(data => { if (active) setResult({ key, data }); }).catch(err => {
      if (active) { setResult({ key, error: err.message }); if (err.status === 401) onError?.(err); }
    });
    return () => { active = false; };
  }, [base, key, onError]);
  const view = result?.key === key ? result.data : null;
  useEffect(() => {
    if (view?.status && view.status !== requestStatus) onChanged?.();
  }, [view?.status, requestStatus, onChanged]);
  async function act(action) {
    if (busy || !view) return;
    if (action !== 'Download') {
      const message = action === 'Deferred' ? `Confirm ${egp(view.amount)} as outstanding on ${view.installment?.label || 'your next university installment'}? This activates the approved hours without charging your wallet or card.`
        : action === 'Wallet' ? `Pay the full ${egp(view.amount)} from your wallet? Split payment is unavailable.`
          : action === 'Cancel' ? 'Cancel the open Stripe checkout? Its status will be verified before another settlement method becomes available.'
            : `Continue to Stripe TEST Checkout for ${egp(view.amount)}? Enter only Stripe test card details on Stripe’s page.`;
      if (!await askToConfirm(message, { title: action === 'Deferred' ? 'Confirm next-installment deferral' : action === 'Cancel' ? 'Cancel checkout' : 'Confirm payment' })) return;
    }
    setBusy(action); onBusyChange?.(true); setError('');
    try {
      if (action === 'Download') {
        saveFile(await apiDownload(`${base}/document`, { type: 'text/html', filename: `${view.receipt.kind === 'PaidReceipt' ? 'payment-receipt' : 'deferral-confirmation'}.html` }));
      } else if (action === 'Cancel') {
        await api(`/schedules/extra-hours-requests/${encodeURIComponent(requestId)}/checkout/cancel`, { method: 'POST', body: {} });
        setRevision(value => value + 1); onChanged?.();
      } else {
        if (action === 'Gateway' && view.canRetry) attemptKey.current = crypto.randomUUID();
        const response = await api(base, { method: 'POST', body: { method: action, ...(action === 'Gateway' ? { attemptKey: attemptKey.current } : {}) } });
        if (action === 'Gateway' && response.payment?.status === 'Pending') {
          const address = checkoutAddress(response.payment.checkoutUrl);
          if (!address) throw new Error('Checkout is not ready. Refresh the status and resume this same attempt.');
          window.location.assign(address);
        } else { setRevision(value => value + 1); onChanged?.(); }
      }
    } catch (err) {
      setError(err.message);
      if (err.status === 401) onError?.(err);
      setRevision(value => value + 1); // Never infer success from a lost response.
    } finally { setBusy(''); onBusyChange?.(false); }
  }
  const receipt = view?.receipt;
  return <section className="extra-hours-settlement" aria-labelledby={`settlement-${requestId}`} aria-busy={Boolean(busy) || result?.key !== key}>
    <div className="schedule-heading"><h4 id={`settlement-${requestId}`}>Payment and settlement</h4>
      <ActionButton type="button" className="secondary" disabled={Boolean(busy) || result?.key !== key} onClick={() => setRevision(value => value + 1)}>Refresh payment status</ActionButton></div>
    {error && <p className="alert error" role="alert">{error}</p>}
    {result?.key !== key && <LoadingIndicator label="Checking payment status" />}
    {result?.key === key && result.error && <p className="alert error" role="alert">{result.error} <ActionButton type="button" className="secondary" onClick={() => setRevision(value => value + 1)}>Retry status check</ActionButton></p>}
    {view?.gatewayNotice && <p className="alert info" role="status">{view.gatewayNotice}</p>}
    {view?.canChoose && <>
      <p className="extra-hours-estimate">Approved amount: <strong>{egp(view.amount)}</strong> · Wallet: <strong>{view.wallet ? egp(view.wallet.balance) : 'Not configured'}</strong></p>
      <p className="muted">Choose an option, then confirm. Until confirmation, this request remains Awaiting Payment Choice and the additional hours are inactive.</p>
      {view.canRetry && <p className="alert info" role="status">The previous gateway attempt failed or was cancelled. You can retry Stripe Checkout or choose another option.</p>}
      <fieldset disabled={Boolean(busy)} className="settlement-choices"><legend>Settlement choice</legend>
        <label><input type="radio" name={`choice-${requestId}`} checked={choice === 'Now'} onChange={() => setChoice('Now')}/><span>Pay now<small>Pay the full amount using your wallet or Stripe test Checkout.</small></span></label>
        <label><input type="radio" name={`choice-${requestId}`} checked={choice === 'Deferred'} onChange={() => setChoice('Deferred')}/><span>Add to next university installment<small>Creates an outstanding charge and activates the approved hours after confirmation.</small></span></label>
      </fieldset>
      {choice === 'Now' && <fieldset disabled={Boolean(busy)} className="settlement-choices"><legend>Payment method</legend>
        <label><input type="radio" name={`method-${requestId}`} checked={method === 'Wallet'} onChange={() => setMethod('Wallet')}/><span>University wallet<small>{view.walletSufficient ? 'Sufficient balance for the full amount.' : 'Insufficient balance or wallet unavailable. Split payment is not supported.'}</small></span></label>
        <label><input type="radio" name={`method-${requestId}`} checked={method === 'Gateway'} disabled={!view.gatewayConfigured} onChange={() => setMethod('Gateway')}/><span>Stripe test Checkout<small>{view.gatewayConfigured ? 'Card entry happens securely on Stripe’s hosted page. Test cards only.' : 'Stripe test Checkout has not been configured by administration.'}</small></span></label>
      </fieldset>}
      {choice === 'Deferred' && <div className="extra-hours-policy"><strong>{view.installment?.label}</strong><p>Reference: {view.installment?.reference}<br/>Amount due: {egp(view.amount)}<br/>Due date: {view.installment?.dueDate ? new Date(view.installment.dueDate).toLocaleDateString() : 'To be scheduled by the university'}</p></div>}
      <div className="draft-actions"><ActionButton type="button" className="primary" disabled={Boolean(busy) || !choice || (choice === 'Now' && (!method || (method === 'Wallet' && !view.walletSufficient) || (method === 'Gateway' && !view.gatewayConfigured)))}
        onClick={() => act(choice === 'Deferred' ? 'Deferred' : method)}>{busy ? 'Confirming…' : choice === 'Deferred' ? 'Confirm installment deferral' : method === 'Wallet' ? 'Pay from wallet' : view.canRetry ? 'Retry Stripe Checkout' : 'Continue to payment'}</ActionButton></div>
    </>}
    {view?.activePayment && <div className="extra-hours-policy" role="status"><strong>Gateway payment is not yet confirmed</strong>
      <p>Payment reference: {view.activePayment.reference}. Resume this checkout or cancel it before choosing another method. Your hours remain inactive until Stripe confirms payment.</p>
      <div className="draft-actions"><ActionButton type="button" className="primary" disabled={Boolean(busy) || !view.gatewayConfigured} onClick={() => act('Gateway')}>Resume Stripe Checkout</ActionButton>
        <ActionButton type="button" className="secondary" disabled={Boolean(busy) || !view.gatewayConfigured} onClick={() => act('Cancel')}>Cancel checkout</ActionButton></div>
    </div>}
    {receipt && <section className="settlement-confirmation" aria-label={confirmationTitle(receipt)}>
      <h4>{confirmationTitle(receipt)}</h4>
      <p className={`alert ${receipt.paid ? '' : 'info'}`} role="status">{receipt.paid ? 'Payment confirmed. The approved hours and courses are now active.' : 'Outstanding on the next university installment. This confirmation is not a paid receipt. The approved hours and courses are now active.'}</p>
      <p className="extra-hours-estimate">{receipt.paid ? 'Amount paid' : 'Amount due'}: <strong>{egp(receipt.amount)}</strong></p>
      <div className="draft-actions"><ActionButton type="button" className="secondary" disabled={Boolean(busy)} onClick={() => setShowDocument(value => !value)}>{showDocument ? 'Hide confirmation details' : 'View confirmation details'}</ActionButton>
        <ActionButton type="button" className="primary" disabled={Boolean(busy)} loading={busy === 'Download'} onClick={() => act('Download')}>{receipt.paid ? 'Download payment receipt' : 'Download deferral confirmation'}</ActionButton></div>
      {showDocument && <dl className="details">
        <div><dt>Student</dt><dd>{receipt.studentName} · {receipt.studentId}</dd></div><div><dt>Reference</dt><dd>{receipt.reference}</dd></div>
        <div><dt>Method</dt><dd>{receipt.method}</dd></div><div><dt>{receipt.paid ? 'Paid on' : 'Confirmed on'}</dt><dd>{new Date(receipt.date).toLocaleString()}</dd></div>
        {receipt.paid ? <div><dt>Transaction reference</dt><dd>{receipt.transactionReference}</dd></div> : <>
          <div><dt>Related installment</dt><dd>{receipt.installmentLabel}<small>{receipt.installmentReference}</small></dd></div>
          <div><dt>Outstanding amount due</dt><dd>{egp(receipt.amountDue)}</dd></div></>}
      </dl>}
    </section>}
    {view && !view.canChoose && !view.activePayment && !receipt && <p className="muted">This request is not available for another settlement. Refresh its status or contact administration.</p>}
    {!!view?.attempts?.length && <details className="payment-attempts"><summary>Payment attempts</summary><ul>{view.attempts.map(attempt => <li key={attempt.id}><strong>{attempt.status}</strong> · {egp(attempt.amount)} · {attempt.reference}{attempt.failureReason && <small>{attempt.failureReason}</small>}</li>)}</ul></details>}
  </section>;
}
