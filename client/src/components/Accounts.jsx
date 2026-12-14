import { useEffect, useState } from 'react';
import { api } from '../api/client.js';

export default function Accounts() {
  const [accounts, setAccounts] = useState(null);
  const [pending, setPending] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.accounts().then(setAccounts).catch((err) => setError(err.message));
  }, []);

  async function update(account, role) {
    setPending(account.id);
    setError('');
    try {
      const saved = await api.setRole(account.id, role);
      setAccounts((rows) => rows.map((row) => row.id === saved.id ? saved : row));
    } catch (err) {
      setError(err.message);
    } finally {
      setPending(null);
    }
  }

  return (
    <section className="card accounts">
      <h2>Manage accounts</h2>
      {error && <p role="alert" className="error-box">{error}</p>}
      {!accounts && !error && <p role="status">Loading accounts…</p>}
      {accounts && (
        <table>
          <thead><tr><th scope="col">Email</th><th scope="col">Videos used</th><th scope="col">Role</th></tr></thead>
          <tbody>
            {accounts.map((account) => (
              <tr key={account.id}>
                <td>{account.email}</td>
                <td>{account.videosUsed}</td>
                <td>{account.role === 'admin' ? 'Admin' : (
                  <select aria-label={`Role for ${account.email}`} value={account.role} disabled={pending !== null}
                    onChange={(event) => update(account, event.target.value)}>
                    <option value="standard">Standard</option>
                    <option value="premium">Premium</option>
                  </select>
                )}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
