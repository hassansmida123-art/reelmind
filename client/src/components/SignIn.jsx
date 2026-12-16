import { useState } from 'react';
import { Eye, EyeOff, LoaderCircle, TriangleAlert } from 'lucide-react';
import { api } from '../api/client.js';
import Brand from './Brand.jsx';

export default function SignIn({ onSignIn, notice, initialSignUp = false }) {
  const [signUp, setSignUp] = useState(initialSignUp);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reveal, setReveal] = useState(false);

  async function submit(event) {
    event.preventDefault();
    const credentials = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError('');
    try {
      onSignIn(await (signUp ? api.signUp : api.signIn)(credentials));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }


  return (
    <div className="auth">
      <aside className="auth-poster" aria-label="Featured reel: The Last Orbit">
        <img src="/art/orbit.webp" alt="An astronaut in an orange suit stands on a dune, facing a ringed planet." />
        <div className="viewfinder" aria-hidden="true">
          <span className="tick tick-tl" /><span className="tick tick-tr" />
          <span className="tick tick-bl" /><span className="tick tick-br" />
        </div>
        <p className="poster-frame-label" aria-hidden="true">Reel 01 · Frame 0241 · 2:3</p>
        <p className="poster-title">
          <span className="mono-label">Featured reel</span>
          <strong>The Last Orbit</strong>
        </p>
      </aside>

      <main className="auth-side">
        <div className="auth-card">
          <Brand size={34} />
          <header>
            <h1>{signUp ? 'Create your account' : 'Welcome back'}</h1>
            <p>Start with a prompt. Create a narrated short film with scenes and captions.</p>
          </header>

          {/* Keyed so switching mode starts from empty fields. */}
          <form key={signUp ? 'signup' : 'signin'} className="auth-form" onSubmit={submit}>
            <label className="field">
              <span className="field-label">Email</span>
              <input type="email" name="email" autoComplete="username" maxLength={254} required
                placeholder="you@example.com" />
            </label>

            <div className="field">
              <label className="field-label" htmlFor="auth-password">
                Password
                {signUp && <span className="aside">12 characters or more</span>}
              </label>
              <div className="input-wrap">
                <input id="auth-password" type={reveal ? 'text' : 'password'} name="password"
                  autoComplete={signUp ? 'new-password' : 'current-password'}
                  minLength={signUp ? 12 : undefined} maxLength={128} required />
                <button type="button" className="btn btn-ghost btn-icon" onClick={() => setReveal(!reveal)}
                  aria-pressed={reveal} aria-label={reveal ? 'Hide password' : 'Show password'}>
                  {reveal ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            {/* Why the user is back here (an ended session), until they try again. */}
            {notice && !error && <p role="status" className="notice">{notice}</p>}
            {error && (
              <p role="alert" className="notice notice-error"><TriangleAlert size={15} aria-hidden="true" />{error}</p>
            )}

            <button className="btn btn-primary btn-lg btn-block" disabled={busy}>
              {busy && <LoaderCircle size={16} className="spin" />}
              {signUp ? 'Create account' : 'Sign in'}
            </button>
          </form>

          <p className="auth-switch">
            {signUp ? 'Already have an account? ' : 'New to ReelMind? '}
            <button type="button" className="link-btn" disabled={busy} onClick={() => {
              setSignUp(!signUp);
              setError('');
              setReveal(false);
            }}>{signUp ? 'Sign in' : 'Create account'}</button>
          </p>
        </div>
      </main>
    </div>
  );
}
