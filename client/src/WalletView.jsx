import { useEffect, useState } from 'react';
import LoadingIndicator from './ui/LoadingIndicator';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import { api } from './api';
import FinancialRecords from './FinancialRecords';
import './AdvisingRequests.css';
import './WalletView.css';

function money(amount, currency) {
  if (!Number.isFinite(amount)) return 'Unavailable';
  return `${amount.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
}

function dateLabel(value) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString('en-GB') : 'Unavailable';
}

const walletSections = [
  { value: 'wallet', label: 'My wallet', icon: 'wallet' },
  { value: 'records', label: 'Extra-hours financial records', icon: 'clock' },
];

export default function WalletView({ onError }) {
  const [section, setSection] = useState('wallet');
  const [opened, setOpened] = useState(['wallet']);
  const [request, setRequest] = useState({ cursor: null, revision: 0 });
  const [result, setResult] = useState(null);
  const key = `${request.revision}:${request.cursor || ''}`;

  function openSection(value) {
    setSection(value);
    setOpened(current => (current.includes(value) ? current : [...current, value]));
  }

  useEffect(() => {
    let active = true;
    api('/wallet/me' + (request.cursor ? '?cursor=' + encodeURIComponent(request.cursor) : ''))
      .then(data => {
        if (!active) return;
        setResult(current => ({
          key,
          data: {
            ...data,
            transactions: request.cursor
              ? [...(current?.data?.transactions || []), ...data.transactions]
              : data.transactions,
          },
          error: '',
        }));
      })
      .catch(err => {
        if (!active) return;
        setResult(current => ({ key, data: request.cursor ? current?.data : null, error: err.message }));
        if (err.status === 401) onError?.(err);
      });
    return () => { active = false; };
  }, [key, request.cursor, onError]);

  const loading = result?.key !== key;
  const data = request.cursor || !loading ? result?.data : null;
  const currency = data?.wallet?.currency || 'EGP';
  const transactions = data?.transactions || [];
  const totalCredits = transactions.filter(t => t.type === 'Credit').reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
  const totalDebits = transactions.filter(t => t.type !== 'Credit').reduce((sum, t) => sum + (Number(t.amount) || 0), 0);

  return <section className="wallet-hub staff-advising-requests" aria-label="Wallet and financial records">
    <div className="advising-request-switch wallet-hub-switch" role="group" aria-label="Wallet sections">
      {walletSections.map(item => <button
        key={item.value}
        type="button"
        className="advising-request-choice"
        data-wallet-tab={item.value}
        aria-pressed={section === item.value}
        onClick={() => openSection(item.value)}
      >
        <span className="advising-request-choice-icon"><Icon name={item.icon} size={18} /></span>
        <span>{item.label}</span>
      </button>)}
    </div>

    {opened.map(value => <div key={value} className="wallet-hub-panel" hidden={section !== value}>
      {value === 'wallet' ? <section className="wallet-modern" aria-label="My wallet" aria-busy={loading}>
        {loading && !data && <LoadingIndicator label="Loading wallet" />}
        {!loading && result?.error && <p className="alert error" role="alert">{result.error}</p>}
        {data && (!data.wallet ? <p className="empty" role="status">{data.message}</p> : <>
          <header className="wallet-balance-hero">
            <div className="wallet-balance-copy">
              <span className="wallet-eyebrow"><Icon name="wallet" size={14} />Available balance</span>
              <p className="wallet-balance-amount">{money(data.wallet.balance, currency)}</p>
            </div>
            <ActionButton type="button" className="secondary wallet-refresh-btn" disabled={loading} onClick={() =>
              setRequest(current => ({ cursor: null, revision: current.revision + 1 }))}>
              <Icon name="refresh" size={14} />Refresh
            </ActionButton>
          </header>

          <div className="wallet-kpi-row">
            <div className="wallet-kpi-card wallet-kpi-card--credit">
              <span className="wallet-kpi-icon"><Icon name="plus" size={18} /></span>
              <div>
                <strong>+{money(totalCredits, currency)}</strong>
                <span>Credits shown</span>
              </div>
            </div>
            <div className="wallet-kpi-card wallet-kpi-card--debit">
              <span className="wallet-kpi-icon"><Icon name="swap" size={18} /></span>
              <div>
                <strong>−{money(totalDebits, currency)}</strong>
                <span>Debits shown</span>
              </div>
            </div>
            <div className="wallet-kpi-card wallet-kpi-card--count">
              <span className="wallet-kpi-icon"><Icon name="clock" size={18} /></span>
              <div>
                <strong>{transactions.length}</strong>
                <span>Transactions</span>
              </div>
            </div>
          </div>

          <section className="wallet-history-card" aria-label="Wallet transaction history">
            {!transactions.length ? <p className="empty">No wallet transactions yet.</p> :
              <div className="wallet-history-scroll" tabIndex={0} role="region" aria-label="Wallet transaction history">
                <table className="wallet-history-table">
                  <thead><tr>
                    <th scope="col">Date</th>
                    <th scope="col">Type</th>
                    <th scope="col">Description</th>
                    <th scope="col">Amount</th>
                    <th scope="col">Related request or payment</th>
                    <th scope="col">Resulting balance</th>
                  </tr></thead>
                  <tbody>{transactions.map(item => <tr key={item.id}>
                    <td><time dateTime={item.createdAt}>{dateLabel(item.createdAt)}</time></td>
                    <td><span className={`wallet-type-pill ${item.type === 'Credit' ? 'is-credit' : 'is-debit'}`}>
                      {item.type === 'Credit' ? 'Credit' : 'Debit'}
                    </span></td>
                    <td>{item.description || (item.type === 'Credit' ? 'Wallet credit' : 'Wallet debit')}</td>
                    <td className={item.type === 'Credit' ? 'wallet-credit' : 'wallet-debit'}>
                      {item.type === 'Credit' ? '+' : '−'}{money(item.amount, currency)}
                    </td>
                    <td className="wallet-reference">
                      {item.relatedRequest && <p>Request: {item.relatedRequest.type || 'Request'} · {item.relatedRequest.status}<br /><span>{item.relatedRequest.id}</span></p>}
                      {item.relatedPayment && <p>Payment: {item.relatedPayment.reference || item.relatedPayment.id}<br />
                        {item.relatedPayment.method} · {item.relatedPayment.status}</p>}
                      {!item.relatedRequest && !item.relatedPayment && '—'}
                    </td>
                    <td><strong>{money(item.balanceAfter, currency)}</strong></td>
                  </tr>)}</tbody>
                </table>
              </div>}
            {data.nextCursor && <div className="wallet-more-row">
              <ActionButton type="button" className="secondary" disabled={loading} onClick={() =>
                setRequest(current => ({ cursor: data.nextCursor, revision: current.revision + 1 }))}>
                Load older transactions
              </ActionButton>
            </div>}
          </section>
        </>)}
      </section> : <FinancialRecords role="Student" />}
    </div>)}
  </section>;
}
