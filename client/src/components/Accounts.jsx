import { useEffect, useState } from 'react';
import { LoaderCircle, RotateCcw, TriangleAlert } from 'lucide-react';
import { api } from '../api/client.js';
import { PLAN_LIMITS as LIMITS } from './planLimits.js';

export default function Accounts() {
  const [accounts, setAccounts] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [pending, setPending] = useState(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');

  const load = () => {
    setLoadError('');
    api.accounts().then(setAccounts).catch((err) => setLoadError(err.message));
  };
  useEffect(load, []);

  async function update(account, role) {
    setPending(account.id);
    setError('');
    setSaved('');
    try {
      const updated = await api.setRole(account.id, role);
      setAccounts((rows) => rows.map((row) => (row.id === updated.id ? updated : row)));
      setSaved(`${updated.email} is now ${updated.role}.`);
    } catch (err) {
      setError(`Could not change ${account.email}: ${err.message}`);
    } finally {
      setPending(null);
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Accounts</h1>
          <p>Standard accounts get {LIMITS.standard} videos, Premium gets {LIMITS.premium}. Admins have no limit.</p>
        </div>
      </div>

      {error && <p role="alert" className="notice notice-error accounts-notice"><TriangleAlert size={15} aria-hidden="true" />{error}</p>}
      <p role="status" className="sr-only">{saved}</p>

      {loadError && (
        <div className="panel state" role="alert">
          <TriangleAlert size={24} aria-hidden="true" />
          <h2>Accounts could not be loaded</h2>
          <p>{loadError}</p>
          <button className="btn" onClick={load}><RotateCcw size={14} aria-hidden="true" /> Try again</button>
        </div>
      )}

      {!accounts && !loadError && (
        <div className="panel state" role="status">
          <LoaderCircle size={22} className="spin" aria-hidden="true" />
          <p>Loading accounts…</p>
        </div>
      )}

      {accounts && (
        <section className="panel accounts">
          {/* A real table on wide screens; each row restacks as a card on a phone. */}
          <table>
            <thead>
              <tr><th scope="col">Email</th><th scope="col">Videos used</th><th scope="col">Role</th></tr>
            </thead>
            <tbody>
              {accounts.map((account) => (
                <tr key={account.id}>
                  <th scope="row" data-label="Email">{account.email}</th>
                  <td data-label="Videos used">
                    <span className="mono">
                      {account.videosUsed}{account.videoLimit !== null && ` / ${account.videoLimit}`}
                    </span>
                  </td>
                  <td data-label="Role">
                    {account.role === 'admin' ? <span className="badge badge-accent">Admin</span> : (
                      <span className="field accounts-role">
                        <select aria-label={`Role for ${account.email}`} value={account.role}
                          disabled={pending !== null}
                          onChange={(event) => update(account, event.target.value)}>
                          <option value="standard">Standard</option>
                          <option value="premium">Premium</option>
                        </select>
                        {pending === account.id && <LoaderCircle size={14} className="spin" aria-hidden="true" />}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {saved && <p className="accounts-saved hint" aria-hidden="true">{saved}</p>}
        </section>
      )}
    </>
  );
}
