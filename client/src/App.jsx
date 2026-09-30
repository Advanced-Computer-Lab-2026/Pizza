import { useEffect, useState } from 'react';
import { api } from './api';
import './App.css';

const displayStatus = value => ({
  ReadyForReview: 'Ready for student review', ChangeRequestPending: 'Change request pending',
  PendingApproval: 'Pending approval', AwaitingPaymentChoice: 'Awaiting payment choice',
  ReadyToProcess: 'Ready to process', ScheduleAssigned: 'Schedule assigned',
  SwapRequestOpen: 'Swap request open', SwapCompleted: 'Swap completed',
  SwapWithdrawn: 'Swap withdrawn', SwapExpired: 'Swap expired',
}[value] || value);

function App() {
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [tab, setTab] = useState('profile');
  const [notifications, setNotifications] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    let active = true;
    api('/me').then(data => { if (active) setProfile(data.profile); })
      .catch(err => { if (active && err.status !== 401) setError(err.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  function handleError(err) {
    if (err.status === 401) {
      setProfile(null);
      setNotifications([]);
      setMode('login');
      setPassword('');
    }
    setError(err.message);
  }
  async function loadNotifications(cursor) {
    const data = await api('/notifications' + (cursor ? '?before=' + encodeURIComponent(cursor) : ''));
    setNotifications(current => cursor ? [...current, ...data.notifications] : data.notifications);
    setNextCursor(data.nextCursor);
    setUnread(data.unreadCount);
  }
  async function login(event) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      const data = await api('/auth/login', { method: 'POST', body: { email, password } });
      setProfile(data.user); setPassword(''); setTab('profile');
      const details = await api('/me');
      setProfile(details.profile);
      await loadNotifications();
    } catch (err) { handleError(err); } finally { setBusy(false); }
  }
  async function requestCode(event) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      const data = await api('/auth/password-reset/request', { method: 'POST', body: { email } });
      setNotice(data.message); setMode('reset'); setCode(''); setPassword(''); setConfirm('');
    } catch (err) { handleError(err); } finally { setBusy(false); }
  }
  async function resetPassword(event) {
    event.preventDefault(); setError(''); setNotice('');
    if (password !== confirm) { setError('The passwords do not match.'); return; }
    setBusy(true);
    try {
      const data = await api('/auth/password-reset/confirm', { method: 'POST', body: { email, code, password } });
      setMode('login'); setNotice(data.message); setPassword(''); setConfirm(''); setCode('');
    } catch (err) { handleError(err); } finally { setBusy(false); }
  }
  async function logout() {
    setBusy(true); setError('');
    try {
      await api('/auth/logout', { method: 'POST' });
      setProfile(null); setNotifications([]); setUnread(0); setPassword('');
      setMode('login'); setNotice('You have been logged out.');
    } catch (err) { handleError(err); } finally { setBusy(false); }
  }
  async function refreshNotifications(cursor) {
    setBusy(true); setError('');
    try { await loadNotifications(cursor); } catch (err) { handleError(err); } finally { setBusy(false); }
  }
  async function markRead(id) {
    setBusy(true); setError('');
    try {
      const data = await api('/notifications/' + id + '/read', { method: 'PATCH' });
      setNotifications(current => current.map(item => item._id === id ? data.notification : item));
      setUnread(current => Math.max(0, current - 1));
    } catch (err) { handleError(err); } finally { setBusy(false); }
  }
  function switchMode(value) {
    setMode(value); setError(''); setNotice(''); setPassword(''); setConfirm(''); setCode('');
  }

  if (loading) return <main className="loading" role="status">Opening your account…</main>;

  return <div className="portal">
    <header className="topbar"><a className="brand" href="/"><span className="brand-mark">GUC</span><span>Student & advising portal</span></a>
      {profile && <button className="secondary" disabled={busy} onClick={logout}>Log out</button>}
    </header>
    {!profile ? <main className="auth-layout">
      <section className="welcome"><p className="eyebrow">YOUR UNIVERSITY ACCOUNT</p><h1>A clear view of<br />what comes next.</h1>
        <p>Access your profile and keep up with updates from your university.</p>
        <div className="welcome-note"><span>01 — 05</span><p>One account for students, advisors,<br />coordinators and administrators.</p></div>
      </section>
      <section className="auth-card" aria-labelledby="auth-title">
        <p className="eyebrow">WELCOME TO GUC</p>
        <h2 id="auth-title">{mode === 'login' ? 'Log in to your account' : mode === 'forgot' ? 'Reset your password' : 'Enter your reset code'}</h2>
        <p className="muted">{mode === 'login' ? 'Use the GUC credentials provided by your university.' : mode === 'forgot' ? 'We will send a one-time code to your GUC email.' : 'The code expires after 10 minutes. Choose a new password below.'}</p>
        {error && <p className="alert error" role="alert">{error}</p>}
        {notice && <p className="alert success" role="status">{notice}</p>}
        <form onSubmit={mode === 'login' ? login : mode === 'forgot' ? requestCode : resetPassword}>
          <label htmlFor="email">GUC email</label>
          <input id="email" name="email" type="email" autoComplete="username" maxLength={254} required value={email} disabled={busy} onChange={e => setEmail(e.target.value)} placeholder="name@student.guc.edu.eg" />
          {mode === 'reset' && <><label htmlFor="code">One-time code</label><input id="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} disabled={busy} onChange={e => setCode(e.target.value)} placeholder="6-digit code" /></>}
          {mode !== 'forgot' && <><label htmlFor="password">{mode === 'reset' ? 'New password' : 'Password'}</label><input id="password" name="password" type="password" autoComplete={mode === 'reset' ? 'new-password' : 'current-password'} minLength={mode === 'reset' ? 12 : 1} maxLength={128} required value={password} disabled={busy} onChange={e => setPassword(e.target.value)} /></>}
          {mode === 'reset' && <><p className="field-hint">Use 12–128 characters.</p><label htmlFor="confirm">Confirm new password</label><input id="confirm" type="password" autoComplete="new-password" minLength={12} maxLength={128} required disabled={busy} value={confirm} onChange={e => setConfirm(e.target.value)} /></>}
          <button className="primary" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Log in' : mode === 'forgot' ? 'Send reset code' : 'Save new password'}</button>
        </form>
        <button className="text-button" disabled={busy} onClick={() => switchMode(mode === 'login' ? 'forgot' : 'login')}>{mode === 'login' ? 'Forgot your password?' : 'Back to login'}</button>
        {mode === 'reset' && <button className="text-button" disabled={busy} onClick={requestCode}>Resend code</button>}
        <p className="account-note">Accounts are provided by the university. Only active accounts can log in.</p>
      </section>
    </main> : <main className="account-layout">
      <aside><p className="eyebrow">MY ACCOUNT</p><button className={tab === 'profile' ? 'nav active' : 'nav'} onClick={() => { setTab('profile'); setError(''); }}>My profile</button>
        <button className={tab === 'notifications' ? 'nav active' : 'nav'} disabled={busy} onClick={() => { setTab('notifications'); refreshNotifications(); }}>Notifications {unread > 0 && <span className="badge">{unread}</span>}</button></aside>
      <section className="account-content">
        <p className="eyebrow">{profile.role}</p><h1>{tab === 'profile' ? 'My profile' : 'Notifications'}</h1>
        <p className="muted">{tab === 'profile' ? 'Your university account and academic information.' : 'Updates for your account, all in one place.'}</p>
        {error && <p className="alert error" role="alert">{error}</p>}
        {tab === 'profile' ? <section className="profile-card"><div className="profile-heading"><div className="avatar">{profile.fullName?.split(' ').map(part => part[0]).slice(0, 2).join('')}</div><div><h2>{profile.fullName}</h2><p className="muted">{profile.student ? profile.student.studentType + ' student' : profile.role}</p></div></div>
          <dl className="details"><div><dt>Full name</dt><dd>{profile.fullName}</dd></div><div><dt>GUC email</dt><dd>{profile.email}</dd></div><div><dt>Role</dt><dd>{profile.role}</dd></div>
            {profile.student && <><div><dt>Student ID</dt><dd>{profile.student.studentId}</dd></div><div><dt>Student type</dt><dd>{profile.student.studentType}</dd></div><div><dt>Major</dt><dd>{profile.student.major}</dd></div><div><dt>Current semester</dt><dd>{profile.student.currentSemester}</dd></div><div><dt>Academic standing</dt><dd>{profile.student.academicStanding}</dd></div><div><dt>Assigned advisor</dt><dd>{profile.student.assignedAdvisor ? <>{profile.student.assignedAdvisor.fullName}<br /><a href={'mailto:' + profile.student.assignedAdvisor.email}>{profile.student.assignedAdvisor.email}</a></> : 'Not assigned'}</dd></div><div><dt>Schedule status</dt><dd>{displayStatus(profile.student.scheduleStatus)}</dd></div></>}
          </dl></section> : <section className="notification-section" aria-busy={busy}>
          <div className="list-heading"><span>{unread} unread</span><button className="secondary" disabled={busy} onClick={() => refreshNotifications()}>Refresh</button></div>
          {!notifications.length && <div className="empty"><h2>{busy ? 'Loading updates…' : 'You are all caught up'}</h2><p>Your in-app notifications will appear here.</p></div>}
          <ul className="notification-list">{notifications.map(item => <li key={item._id} className={item.isRead ? '' : 'unread'}><div><div className="notification-title"><h2>{item.title || 'University update'}</h2><span>{item.isRead ? 'Read' : 'Unread'}</span></div><p>{item.message}</p><time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString()}</time></div>{!item.isRead && <button className="secondary" disabled={busy} onClick={() => markRead(item._id)}>Mark as read</button>}</li>)}</ul>
          {nextCursor && <button className="secondary" disabled={busy} onClick={() => refreshNotifications(nextCursor)}>Load older notifications</button>}
        </section>}
      </section>
    </main>}
    <footer>German University in Cairo <span>Student & advising portal</span></footer>
  </div>;
}
export default App;
