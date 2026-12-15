import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw, TriangleAlert } from 'lucide-react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { SESSION_EXPIRED, api } from './api/client.js';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import SignIn from './components/SignIn.jsx';
import Accounts from './components/Accounts.jsx';
import StudioLayout from './pages/StudioLayout.jsx';
import CreatePage from './pages/CreatePage.jsx';
import StylePreview from './components/StylePreview.jsx';
import VideoPage from './pages/VideoPage.jsx';
import LibraryPage from './pages/LibraryPage.jsx';

const Home = lazy(() => import('./pages/home/Home.jsx'));

/**
 * The route table.
 *
 *   /                 public homepage (Poster), for guests and signed-in users
 *   /home/:concept    public homepage previews, with the design switcher
 *   /login            public; signed-in users are sent on
 *   /create           the prompt form
 *   /videos/:id       one video: progress, player, scenes
 *   /library          the user's videos
 *   /admin/accounts   admins only
 *
 * /create and /videos/:id share CreatePage as a layout route, so the form
 * keeps what was typed while the right-hand column changes.
 */
export default function App() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [bootError, setBootError] = useState('');
  const [notice, setNotice] = useState('');
  const signedIn = useRef(false);
  signedIn.current = Boolean(user);

  // Ask the server who is signed in. Only the latest attempt may answer,
  // so a slow first try cannot overwrite a retry.
  const attempt = useRef(0);
  const boot = useCallback(() => {
    const mine = ++attempt.current;
    setLoading(true);
    setBootError('');
    api.me({ boot: true }).then((account) => {
      if (mine === attempt.current) setUser(account);
    }).catch((err) => {
      // 401 is the ordinary "nobody is signed in". Anything else means we
      // could not find out, which is not the same as being signed out.
      if (mine === attempt.current && err.status !== 401) setBootError(err.message);
    }).finally(() => {
      if (mine === attempt.current) setLoading(false);
    });
  }, []);

  useEffect(() => {
    boot();
    // Any request refused with 401 while signed in: the session ended on
    // the server (expired, or signed out elsewhere). Go back to sign-in
    // and say why, instead of leaving a page full of failed requests.
    const expire = () => {
      if (!signedIn.current) return;
      setNotice('Your session has ended. Sign in again to continue.');
      setUser(null);
    };
    window.addEventListener(SESSION_EXPIRED, expire);
    return () => {
      attempt.current += 1;
      window.removeEventListener(SESSION_EXPIRED, expire);
    };
  }, [boot]);

  // Wait for /auth/me before routing, or a signed-in user reloading
  // /library would be bounced to /login and back.
  if (loading) return <main className="boot" role="status">Loading ReelMind…</main>;

  if (bootError) {
    return (
      <main className="boot">
        <div className="state" role="alert">
          <TriangleAlert size={26} aria-hidden="true" />
          <h1>ReelMind could not start</h1>
          <p>{bootError}</p>
          <button className="btn btn-primary" onClick={boot}><RotateCcw size={14} aria-hidden="true" /> Try again</button>
        </div>
      </main>
    );
  }

  return (
    <Routes>
      <Route path="/" element={
        <Suspense fallback={<main className="boot" role="status">Loading ReelMind…</main>}>
          <Home user={user} landing />
        </Suspense>
      } />
      <Route path="/home/:concept" element={
        <Suspense fallback={<main className="boot" role="status">Loading ReelMind…</main>}>
          <Home user={user} />
        </Suspense>
      } />
      <Route path="/login" element={(
        <LoginRoute user={user} notice={notice} onSignIn={(account) => {
          setNotice('');
          setUser(account);
        }} />
      )} />

      <Route element={(
        <ProtectedRoute user={user}>
          <StudioLayout key={user?.id} user={user} onAccountChange={setUser} onSignedOut={() => { setNotice(''); setUser(null); }} />
        </ProtectedRoute>
      )}>
        <Route element={<CreatePage />}>
          <Route path="/create" element={<StylePreview />} />
          <Route path="/videos/:id" element={<VideoPage />} />
        </Route>
        <Route path="/library" element={<LibraryPage />} />
        <Route path="/admin/accounts" element={(
          <ProtectedRoute user={user} roles={['admin']}><Accounts /></ProtectedRoute>
        )} />
      </Route>

      <Route path="*" element={<Navigate to="/create" replace />} />
    </Routes>
  );
}

/** Signed-in users have no business on /login: send them where they were going. */
function LoginRoute({ user, notice, onSignIn }) {
  const location = useLocation();
  if (user) return <Navigate to={location.state?.from ?? '/create'} state={location.state?.from?.state} replace />;
  return <SignIn initialSignUp={location.state?.signup === true} notice={notice} onSignIn={onSignIn} />;
}
