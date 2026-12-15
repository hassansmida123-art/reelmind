import { useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { api } from './api/client.js';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import SignIn from './components/SignIn.jsx';
import Accounts from './components/Accounts.jsx';
import StudioLayout from './pages/StudioLayout.jsx';
import CreatePage, { CreatePlaceholder } from './pages/CreatePage.jsx';
import VideoPage from './pages/VideoPage.jsx';
import LibraryPage from './pages/LibraryPage.jsx';

/**
 * The route table.
 *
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
  const [connectionError, setConnectionError] = useState('');

  useEffect(() => {
    let active = true;
    const expire = () => setUser(null);
    window.addEventListener('reelmind:session-expired', expire);
    api.me().then((account) => {
      if (active) setUser(account);
    }).catch((err) => {
      if (active && err.status !== 401) setConnectionError(err.message);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
      window.removeEventListener('reelmind:session-expired', expire);
    };
  }, []);

  // Wait for /auth/me before routing, or a signed-in user reloading
  // /library would be bounced to /login and back.
  if (loading) return <main className="app" role="status">Loading ReelMind…</main>;

  return (
    <Routes>
      <Route path="/login" element={(
        <LoginRoute user={user} connectionError={connectionError} onSignIn={(account) => {
          setConnectionError('');
          setUser(account);
        }} />
      )} />

      <Route element={(
        <ProtectedRoute user={user}>
          <StudioLayout key={user?.id} user={user} onAccountChange={setUser} />
        </ProtectedRoute>
      )}>
        <Route element={<CreatePage />}>
          <Route path="/create" element={<CreatePlaceholder />} />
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
function LoginRoute({ user, connectionError, onSignIn }) {
  const location = useLocation();
  if (user) return <Navigate to={location.state?.from ?? '/create'} replace />;
  return <SignIn connectionError={connectionError} onSignIn={onSignIn} />;
}
