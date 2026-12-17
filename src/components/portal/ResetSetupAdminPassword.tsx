'use client';

import {useRef, useState, type FormEvent} from 'react';
import {Eye, EyeOff, KeyRound} from 'lucide-react';
import {checkSessionResponse} from './auth-client';
import styles from './PeopleManagement.module.css';

type Props = {employeeId: string; busy: boolean; setBusy: (busy: boolean) => void};

export default function ResetSetupAdminPassword({employeeId, busy, setBusy}: Props) {
  const [expanded, setExpanded] = useState(false);
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const trigger = useRef<HTMLButtonElement>(null);

  function closeReset() {
    setExpanded(false);
    setVisible(false);
    setError('');
    requestAnimationFrame(() => trigger.current?.focus());
  }

  async function savePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const newPassword = values.get('newPassword');
    const confirmPassword = values.get('confirmPassword');
    if (newPassword !== confirmPassword) {
      setError('The passwords do not match.');
      (form.elements.namedItem('confirmPassword') as HTMLInputElement).focus();
      return;
    }
    setBusy(true);
    setVisible(false);
    setError('');
    try {
      const response = await fetch('/api/admin', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        cache: 'no-store',
        body: JSON.stringify({action:'resetSetupAdminPassword', employeeId, newPassword, confirmPassword}),
      });
      checkSessionResponse(response);
      const result = await response.json();
      if (!response.ok || result.ok !== true) throw new Error(result.error || 'Unable to reset the password.');
      form.reset();
      closeReset();
      if (result.signInRequired) {
        window.location.replace('/login?reason=password-reset');
      } else {
        setMessage('Local Admin password reset successfully.');
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to reset the password.');
    } finally {
      setBusy(false);
    }
  }

  return <div className={styles.passwordReset}>
    {expanded ? <form onSubmit={savePassword}>
      <h3>Reset local Admin password</h3>
      <p className="hint">Use 12–200 characters. Saving signs this account out of all sessions.</p>
      <div className="field">
        <label htmlFor="setup-admin-new-password">New password</label>
        <div className={styles.passwordInput}>
          <input id="setup-admin-new-password" name="newPassword" type={visible ? 'text' : 'password'}
            minLength={12} maxLength={200} autoComplete="new-password" autoFocus required disabled={busy}
            onChange={() => setError('')}/>
          <button type="button" className="icon-button" aria-label={visible ? 'Hide new password' : 'Show new password'}
            disabled={busy} onClick={() => setVisible(!visible)}>
            {visible ? <EyeOff size={18} aria-hidden="true"/> : <Eye size={18} aria-hidden="true"/>}
          </button>
        </div>
      </div>
      <label className="field"><span>Confirm new password</span>
        <input type="password" name="confirmPassword" minLength={12} maxLength={200} autoComplete="new-password"
          required disabled={busy} onChange={() => setError('')}/>
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="actions">
        <button type="button" className="secondary" disabled={busy} onClick={closeReset}>Cancel</button>
        <button type="submit" className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save password'}</button>
      </div>
    </form> : <>
      <button ref={trigger} type="button" className="secondary" disabled={busy}
        onClick={() => {setMessage(''); setExpanded(true);}}>
        <KeyRound size={16} aria-hidden="true"/> Reset password
      </button>
      {message && <p role="status" className={styles.resetSuccess}>{message}</p>}
    </>}
  </div>;
}
