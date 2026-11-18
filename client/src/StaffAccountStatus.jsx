import { useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import { askToConfirm, showToast } from './ui/feedback';

export default function StaffAccountStatus({ accountId, onChange, onSessionError }) {
  const [email, setEmail] = useState('');
  const [account, setAccount] = useState(null);
  const [busy, setBusy] = useState(false);

  function report(error) {
    if (error.status === 401) onSessionError(error);
    else showToast(error.message, 'error');
  }

  async function findAccount(event) {
    event.preventDefault();
    const address = email.trim().toLowerCase();
    if (!address.endsWith('@guc.edu.eg')) {
      showToast('Enter an existing staff email ending in @guc.edu.eg.', 'error');
      return;
    }
    setBusy(true);
    setAccount(null);
    try {
      const data = await api(`/advisors/lookup?email=${encodeURIComponent(address)}`);
      if (data.existsInDb) setAccount(data.user);
      else showToast('No staff account matches that email.', 'error');
    } catch (error) { report(error); }
    finally { setBusy(false); }
  }

  async function updateStatus() {
    if (!account || account.id === accountId || busy) return;
    const activate = account.accountStatus !== 'Active';
    const action = activate ? 'Activate account' : 'Deactivate account';
    if (!await askToConfirm(activate ? `Restore portal access for ${account.fullName}?`
      : `Block portal access for ${account.fullName}? Their academic and activity records will be kept.`,
    { title: action, confirmLabel: action, destructive: !activate })) return;
    setBusy(true);
    const accountStatus = activate ? 'Active' : 'Inactive';
    try {
      await api(`/users/${encodeURIComponent(account.id)}/status`, { method: 'PATCH', body: { accountStatus } });
      setAccount({ ...account, accountStatus });
      onChange();
    } catch (error) {
      if (error.status === 401) onSessionError(error);
    } finally { setBusy(false); }
  }

  return <section className="staff-account-card" aria-labelledby="staff-account-heading" aria-busy={busy}>
    <h2 id="staff-account-heading">Staff account access</h2>
    <p className="muted">Look up an existing staff account by GUC email to manage its sign-in access.</p>
    <form className="staff-account-form" onSubmit={findAccount}>
      <div><label htmlFor="staff-account-email">Staff GUC email</label><input id="staff-account-email" type="email" required value={email}
        onChange={event => { setEmail(event.target.value); setAccount(null); }} disabled={busy} /></div>
      <ActionButton className="secondary" disabled={busy}>{busy ? 'Please wait…' : 'Find account'}</ActionButton>
    </form>
    {account && <div className="staff-account-result">
      <div><strong>{account.fullName}</strong><p>{account.email} · {account.role} · {account.accountStatus}</p></div>
      {account.id === accountId ? <p className="muted">You’re signed in with this account.</p> :
        <ActionButton type="button" className={account.accountStatus === 'Active' ? 'danger' : 'secondary'} onClick={updateStatus} disabled={busy}>
          {account.accountStatus === 'Active' ? 'Deactivate account' : 'Activate account'}
        </ActionButton>}
    </div>}
  </section>;
}
