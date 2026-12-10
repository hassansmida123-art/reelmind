import { useState } from 'react';
import { api } from '../api/client.js';

export default function SignIn({ onSignIn, connectionError }) {
  const [signUp, setSignUp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const title = signUp ? 'Create an account' : 'Sign in';

  async function submit(event) {
    event.preventDefault();
    const credentials = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError('');
    try {
      onSignIn(await (signUp ? api.signUp : api.signIn)(credentials));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="app auth-page">
      <div className="brand">
        <span className="brand-mark" />
        <div><h1>ReelMind</h1><p>AI video generator</p></div>
      </div>
      <form key={title} className="card" onSubmit={submit}>
        <h2>{title}</h2>
        <label className="field">
          <span className="field-label">Email</span>
          <input type="email" name="email" autoComplete="username" maxLength={254} required />
        </label>
        <label className="field">
          <span className="field-label">Password</span>
          <input type="password" name="password" autoComplete={signUp ? 'new-password' : 'current-password'}
            minLength={signUp ? 12 : undefined} maxLength={128} required />
        </label>
        {signUp && <p className="hint">Use at least 12 characters.</p>}
        {(error || connectionError) && <p role="alert" className="error-box">{error || connectionError}</p>}
        <button className="btn btn-primary btn-lg" disabled={busy}>{title}</button>
        <button type="button" className="btn btn-lg auth-switch" disabled={busy} onClick={() => {
          setSignUp(!signUp);
          setError('');
        }}>{signUp ? 'Already have an account? Sign in' : 'New to ReelMind? Create an account'}</button>
      </form>
    </main>
  );
}
