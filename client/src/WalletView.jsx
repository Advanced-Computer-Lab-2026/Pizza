import LoadingIndicator from './ui/LoadingIndicator';
import ActionButton from './ui/ActionButton';
import { useEffect, useState } from 'react';
import { api } from './api';
import './WalletView.css';

function money(amount, currency) {
  if (!Number.isFinite(amount)) return 'Unavailable';
  return `${amount.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
}

function dateLabel(value) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString('en-GB') : 'Unavailable';
}

export default function WalletView({ onError }) {
  const [request, setRequest] = useState({ cursor: null, revision: 0 });
  const [result, setResult] = useState(null);
  const key = `${request.revision}:${request.cursor || ''}`;

  useEffect(() => {
    let active = true;
    api('/wallet/me' + (request.cursor ? '?cursor=' + encodeURIComponent(request.cursor) : ''))
      .then(data => {
        if (!active) return;
        setResult(current => ({ key, data: { ...data, transactions: request.cursor
          ? [...(current?.data?.transactions || []), ...data.transactions] : data.transactions }, error: '' }));
      }).catch(err => {
        if (!active) return;
        setResult(current => ({ key, data: request.cursor ? current?.data : null, error: err.message }));
        if (err.status === 401) onError(err);
      });
    return () => { active = false; };
  }, [key, request.cursor, onError]);

  const loading = result?.key !== key;
  const data = request.cursor || !loading ? result?.data : null;
  const currency = data?.wallet?.currency || 'EGP';
  return <section className="wallet-view" aria-label="My wallet" aria-busy={loading}>
    <div className="list-heading"><h2>Wallet balance</h2>
      <ActionButton type="button" className="secondary" disabled={loading} onClick={() =>
        setRequest(current => ({ cursor: null, revision: current.revision + 1 }))}>Refresh</ActionButton>
    </div>
    {loading && <LoadingIndicator label="Loading wallet" />}
    {!loading && result?.error && <p className="alert error" role="alert">{result.error}</p>}
    {data && (!data.wallet ? <p className="empty" role="status">{data.message}</p> : <>
      <p className="wallet-balance">{money(data.wallet.balance, currency)}</p>
      <h2>Transaction history</h2>
      <p className="muted">Newest first. Credits add to your wallet; debits reduce it. Dates and times use your device’s local time.</p>
      {!data.transactions.length ? <p className="empty">No wallet transactions yet.</p> :
        <div className="wallet-history-scroll" tabIndex={0} role="region" aria-label="Wallet transaction history">
          <table><caption>Refund credits and payment debits</caption>
            <thead><tr><th scope="col">Date</th><th scope="col">Type</th><th scope="col">Description</th>
              <th scope="col">Amount</th><th scope="col">Related request or payment</th><th scope="col">Resulting balance</th></tr></thead>
            <tbody>{data.transactions.map(item => <tr key={item.id}>
              <td><time dateTime={item.createdAt}>{dateLabel(item.createdAt)}</time></td>
              <td>{item.type === 'Credit' ? 'Credit' : 'Debit'}</td>
              <td>{item.description || (item.type === 'Credit' ? 'Wallet credit' : 'Wallet debit')}</td>
              <td className={item.type === 'Credit' ? 'wallet-credit' : 'wallet-debit'}>
                {item.type === 'Credit' ? '+' : '−'}{money(item.amount, currency)}</td>
              <td className="wallet-reference">
                {item.relatedRequest && <p>Request: {item.relatedRequest.type || 'Request'} · {item.relatedRequest.status}<br /><span>{item.relatedRequest.id}</span></p>}
                {item.relatedPayment && <p>Payment: {item.relatedPayment.reference || item.relatedPayment.id}<br />
                  {item.relatedPayment.method} · {item.relatedPayment.status}</p>}
                {!item.relatedRequest && !item.relatedPayment && 'No related reference available'}
              </td>
              <td>{money(item.balanceAfter, currency)}</td>
            </tr>)}</tbody>
          </table>
        </div>}
      {data.nextCursor && <ActionButton type="button" className="secondary" disabled={loading} onClick={() =>
        setRequest(current => ({ cursor: data.nextCursor, revision: current.revision + 1 }))}>Load older transactions</ActionButton>}
    </>)}
  </section>;
}
