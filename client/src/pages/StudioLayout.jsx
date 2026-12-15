import { useCallback, useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api/client.js';

const navClass = ({ isActive }) => (isActive ? 'is-active' : '');

/**
 * The signed-in shell: header, navigation, and the state every page
 * shares (provider info, the library list, the account). Pages render in
 * the <Outlet /> and read that state with useOutletContext().
 */
export default function StudioLayout({ user, onAccountChange }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();

  const [meta, setMeta] = useState(null);
  const [metaError, setMetaError] = useState(null);
  const [videos, setVideos] = useState([]);
  // The video last created or opened, so "Create" returns to a render in
  // progress instead of a blank form.
  const [currentId, setCurrentId] = useState(null);
  // True while that video is still rendering; locks the form.
  const [rendering, setRendering] = useState(false);
  const [accountBusy, setAccountBusy] = useState(false);
  const [accountError, setAccountError] = useState('');

  useEffect(() => {
    api.meta().then(setMeta).catch((e) => setMetaError(e.message));
  }, []);

  const refreshLibrary = useCallback(() => {
    api.listVideos().then((r) => setVideos(r.videos)).catch(() => {});
  }, []);

  useEffect(() => { refreshLibrary(); }, [refreshLibrary]);

  const refreshAccount = useCallback(() => {
    api.me().then(onAccountChange).catch(() => {});
  }, [onAccountChange]);

  async function signOut() {
    setAccountBusy(true);
    setAccountError('');
    try {
      await api.signOut();
      // Leave for /login first, so the guard does not record this page as
      // somewhere to come back to: the next person to sign in may be someone else.
      navigate('/login', { replace: true });
      onAccountChange(null);
    } catch (err) {
      setAccountError(err.message);
      setAccountBusy(false);
    }
  }

  const onCreate = pathname === '/create' || pathname.startsWith('/videos/');

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" />
          <div>
            <h1>ReelMind</h1>
            <p>AI video generator — script, images, voice, render</p>
          </div>
        </div>
        <nav className="tabs">
          <NavLink to={currentId ? `/videos/${currentId}` : '/create'} className={onCreate ? 'is-active' : ''}>
            Create
          </NavLink>
          <NavLink to="/library" className={navClass}>
            Library {videos.length > 0 && <span className="count">{videos.length}</span>}
          </NavLink>
          {user.role === 'admin' && <NavLink to="/admin/accounts" className={navClass}>Accounts</NavLink>}
        </nav>
        <div className="account-bar">
          <span>{user.email}</span>
          <span className="badge account-role">{user.role}</span>
          {user.videoLimit !== null && <span>{Math.max(0, user.videoLimit - user.videosUsed)} of {user.videoLimit} video credits left</span>}
          <button className="btn btn-sm" disabled={accountBusy} onClick={signOut}>Sign out</button>
        </div>
      </header>

      {accountError && <p className="error-box" role="alert">{accountError}</p>}
      {metaError && (
        <p className="error-box global">
          Cannot reach the API — is the server running? <code>{metaError}</code>
        </p>
      )}

      <main>
        <Outlet context={{
          user, meta, videos, refreshLibrary, refreshAccount, onAccountChange,
          currentId, setCurrentId, rendering, setRendering,
        }} />
      </main>

      <footer>
        <span>ReelMind · class project</span>
        {meta && <span>ffmpeg {meta.toolchain.ffmpeg ? 'ready' : 'missing'}</span>}
      </footer>
    </div>
  );
}
