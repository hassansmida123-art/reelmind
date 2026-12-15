import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Clapperboard, Film, LogOut, TriangleAlert, Users } from 'lucide-react';
import { api } from '../api/client.js';
import Brand from '../components/Brand.jsx';

const navClass = ({ isActive }) => (isActive ? 'is-active' : '');

/**
 * The signed-in shell: top bar, navigation, and the state every page
 * shares (provider info, the library list, the account). Pages render in
 * the <Outlet /> and read that state with useOutletContext().
 */
export default function StudioLayout({ user, onAccountChange, onSignedOut }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();

  const [meta, setMeta] = useState(null);
  const [metaError, setMetaError] = useState(null);
  // null = not loaded yet, which the Library shows as its loading state.
  const [videos, setVideos] = useState(null);
  const [libraryError, setLibraryError] = useState(null);
  // True while the video on screen is still rendering; locks the form.
  const [rendering, setRendering] = useState(false);
  const [accountBusy, setAccountBusy] = useState(false);
  const [accountError, setAccountError] = useState('');

  // Nothing may set state after this shell is gone (sign-out, or another
  // account signing in): a late reply would belong to the previous user.
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const loadMeta = useCallback(() => {
    setMetaError(null);
    api.meta()
      .then((result) => { if (alive.current) setMeta(result); })
      .catch((err) => { if (alive.current) setMetaError(err.message); });
  }, []);
  useEffect(() => { loadMeta(); }, [loadMeta]);

  /**
   * Load the library. Several things ask at once (this shell, the Library
   * page, a finished render, a rename), so:
   *   - while a load is in flight, callers share it instead of starting another;
   *   - a request made during a load triggers exactly one more afterwards,
   *     because the one in flight may predate the change that prompted it;
   *   - loads run one after another, so an older reply can never land on
   *     top of a newer one.
   */
  const library = useRef({ inFlight: null, again: false });
  const refreshLibrary = useCallback(() => {
    const state = library.current;
    if (state.inFlight) {
      state.again = true;
      return state.inFlight;
    }
    const run = async () => {
      do {
        state.again = false;
        try {
          const result = await api.listVideos();
          if (!alive.current) return;
          setVideos(result.videos);
          setLibraryError(null);
        } catch (err) {
          if (!alive.current) return;
          setLibraryError(err.message);
        }
      } while (state.again);
    };
    state.inFlight = run().finally(() => { state.inFlight = null; });
    return state.inFlight;
  }, []);

  // LibraryPage does its own initial load on a direct visit.
  const firstPath = useRef(pathname);
  useEffect(() => {
    if (firstPath.current !== '/library') refreshLibrary();
  }, [refreshLibrary]);

  const refreshAccount = useCallback(() => {
    // A 401 here signs the user out through the session-expired event;
    // any other failure just leaves the last known credit count on screen.
    api.me().then((account) => { if (alive.current) onAccountChange(account); }).catch(() => {});
  }, [onAccountChange]);

  async function signOut() {
    setAccountBusy(true);
    setAccountError('');
    try {
      await api.signOut();
      // Leave for /login first, so the guard does not record this page as
      // somewhere to come back to: the next person to sign in may be someone else.
      navigate('/login', { replace: true });
      onSignedOut();
    } catch (err) {
      setAccountError(err.message);
      setAccountBusy(false);
    }
  }

  const onCreate = pathname === '/create' || pathname.startsWith('/videos/');
  const creditsLeft = user.videoLimit === null ? null : Math.max(0, user.videoLimit - user.videosUsed);

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-inner">
          <Link to="/create" className="brand-link" aria-label="ReelMind, new video">
            <Brand />
          </Link>

          <nav className="nav" aria-label="Main">
            {/* Create always opens the clean workspace, never the last video. */}
            <NavLink to="/create" title="Create" className={onCreate ? 'is-active' : ''} aria-current={onCreate ? 'page' : undefined}>
              <Clapperboard size={16} aria-hidden="true" /><span className="nav-label">Create</span>
            </NavLink>
            <NavLink to="/library" title="Library" className={navClass}>
              <Film size={16} aria-hidden="true" /><span className="nav-label">Library</span>
              {videos?.length > 0 && <span className="count" aria-label={`${videos.length} videos`}>{videos.length}</span>}
            </NavLink>
            {user.role === 'admin' && (
              <NavLink to="/admin/accounts" title="Accounts" className={navClass}>
                <Users size={16} aria-hidden="true" /><span className="nav-label">Accounts</span>
              </NavLink>
            )}
          </nav>

          <div className="account">
            <span className="account-email" title={user.email}>{user.email}</span>
            <span className={`badge ${user.role === 'standard' ? '' : 'badge-accent'}`} title={`Account role: ${user.role}`}>{user.role}</span>
            {creditsLeft !== null && (
              <span className={`credits ${creditsLeft === 0 ? 'is-empty' : ''}`}
                title={`${creditsLeft} of ${user.videoLimit} video credits left`}>
                <b>{creditsLeft}</b>/{user.videoLimit}<span className="sr-only"> video credits left</span>
                <span className="credits-word" aria-hidden="true"> credits</span>
              </span>
            )}
            <button className="btn btn-ghost btn-sm" disabled={accountBusy} onClick={signOut} aria-label="Sign out" title="Sign out">
              <LogOut size={15} aria-hidden="true" /><span className="signout-label">Sign out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="page">
        <div className="page-banners">
          {accountError && <p className="notice notice-error" role="alert"><TriangleAlert size={15} />{accountError}</p>}
          {metaError && (
            <p className="notice notice-error" role="alert">
              <TriangleAlert size={15} />
              <span>Video options could not be loaded, so defaults are shown. {metaError}</span>
              <button className="btn btn-sm" onClick={loadMeta}>Try again</button>
            </p>
          )}
        </div>

        <Outlet context={{
          user, meta, videos, libraryError, refreshLibrary, refreshAccount, onAccountChange,
          rendering, setRendering,
        }} />
      </main>

      <footer className="footer">
        <div className="footer-inner">
          <span>ReelMind · class project</span>
          {meta && <span>ffmpeg {meta.toolchain.ffmpeg ? 'ready' : 'missing'}</span>}
        </div>
      </footer>
    </div>
  );
}
