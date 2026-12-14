import { useEffect, useState } from 'react';
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api, isTerminal } from './api/client.js';
import { usePolling } from './hooks/usePolling.js';
import PromptForm from './components/PromptForm.jsx';
import JobProgress from './components/JobProgress.jsx';
import VideoPlayer from './components/VideoPlayer.jsx';
import SceneList from './components/SceneList.jsx';
import LibraryPage from './components/LibraryPage.jsx';
import ProviderStatus from './components/ProviderStatus.jsx';

import SignIn from './components/SignIn.jsx';
import Accounts from './components/Accounts.jsx';

export default function App() {
  const location = useLocation();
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

  if (loading) return <main className="app" role="status">Loading ReelMind…</main>;
  const returnTo = location.state?.returnTo;
  const afterSignIn = typeof returnTo === 'string' && /^\/(?![\/\\]|login(?:\/|$))/.test(returnTo)
    ? returnTo
    : '/create';
  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to={afterSignIn} replace /> : (
        <SignIn connectionError={connectionError} onSignIn={(account) => {
          setConnectionError('');
          setUser(account);
        }} />
      )} />
      <Route path="/*" element={user ? <Studio key={user.id} user={user} onAccountChange={setUser} /> : (
        <Navigate to="/login" replace state={{ returnTo: location.pathname }} />
      )} />
    </Routes>
  );
}

function Studio({ user, onAccountChange }) {
  const navigate = useNavigate();
  const [meta, setMeta] = useState(null);
  const [metaError, setMetaError] = useState(null);
  const [submitError, setSubmitError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [accountBusy, setAccountBusy] = useState(false);
  const [accountError, setAccountError] = useState('');

  async function updateAccount(action) {
    setAccountBusy(true);
    setAccountError('');
    try {
      onAccountChange(await action());
    } catch (err) {
      setAccountError(err.message);
    } finally {
      setAccountBusy(false);
    }
  }

  useEffect(() => {
    api.meta().then(setMeta).catch((e) => setMetaError(e.message));
  }, []);

  const handleSubmit = async (body) => {
    setSubmitError(null);
    setSubmitting(true);
    try {
      const created = await api.createVideo(body);
      onAccountChange(created.account);
      navigate(`/videos/${created.id}`);
    } catch (err) {
      setSubmitError(err.message);
      if (err.status === 409) api.me().then(onAccountChange).catch(() => {});
    } finally {
      setSubmitting(false);
    }
  };

  const workspace = { meta, submitting, submitError, onSubmit: handleSubmit };

  async function refreshCredits() {
    try {
      const account = await api.me();
      onAccountChange((current) => current?.id === account.id ? account : current);
    } catch (error) {
      if (error.status !== 401) setAccountError(error.message);
    }
  }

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
        <nav className="tabs" aria-label="Studio">
          <NavLink to="/create">Create</NavLink>
          <NavLink to="/library">Library</NavLink>
          {user.role === 'admin' && <NavLink to="/accounts">Accounts</NavLink>}
        </nav>
        <div className="account-bar">
          <span>{user.email}</span>
          <span className="badge account-role">{user.role}</span>
          {user.videoLimit !== null && <span>{Math.max(0, user.videoLimit - user.videosUsed)} of {user.videoLimit} video credits left</span>}
          {user.role === 'standard' && <button className="btn btn-sm" disabled={accountBusy || submitting}
            onClick={() => updateAccount(api.upgrade)}>Try Premium</button>}
          <button className="btn btn-sm" disabled={accountBusy || submitting}
            onClick={() => updateAccount(api.signOut)}>Sign out</button>
        </div>
      </header>

      {accountError && <p className="error-box" role="alert">{accountError}</p>}
      {metaError && (
        <p className="error-box global">
          Cannot reach the API — is the server running on port 5000? <code>{metaError}</code>
        </p>
      )}

      <main>
        <Routes>
          <Route index element={<Navigate to="/create" replace />} />
          <Route path="create" element={
            <Workspace {...workspace}>
              <div className="card placeholder-card">
                <p>Your render will open here after you generate a video.</p>
                <p className="hint">
                  The pipeline writes a script, generates one image per scene, records narration,
                  then stitches everything with FFmpeg. Expect one to four minutes.
                </p>
              </div>
            </Workspace>
          } />
          <Route path="library" element={<LibraryPage />} />
          <Route path="videos/:id" element={<VideoRoute workspace={workspace} onCancelled={refreshCredits} />} />
          <Route path="accounts" element={user.role === 'admin' ? <Accounts /> : <Navigate to="/create" replace />} />
          <Route path="*" element={<Navigate to="/create" replace />} />
        </Routes>
      </main>

      <footer>
        <span>ReelMind · class project</span>
        {meta && <span>ffmpeg {meta.toolchain.ffmpeg ? 'ready' : 'missing'}</span>}
      </footer>
    </div>
  );
}

function Workspace({ meta, submitting, submitError, onSubmit, rendering, children }) {
  return (
    <div className="columns">
      <div className="col">
        <PromptForm
          formats={meta?.formats}
          styles={meta?.styles}
          imageAvailability={meta?.imageAvailability}
          onSubmit={onSubmit}
          busy={submitting || rendering}
        />
        {submitError && <p className="error-box" role="alert">{submitError}</p>}
        <ProviderStatus meta={meta} />
      </div>
      <div className="col">{children}</div>
    </div>
  );
}

function VideoRoute({ workspace, onCancelled }) {
  const { id } = useParams();
  return <VideoWorkspace key={id} id={id} workspace={workspace} onCancelled={onCancelled} />;
}

function VideoWorkspace({ id, workspace, onCancelled }) {
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState('');
  const { data: video, error, setData } = usePolling(
    (signal) => api.getVideo(id, signal),
    {
      stopWhen: (item) => {
        if (item.status === 'cancelled') onCancelled();
        return isTerminal(item.status);
      },
      shouldRetry: (reason) => !reason.status || reason.status >= 500 || reason.status === 429,
    },
  );

  async function rename(title) {
    setData(await api.renameVideo(id, title));
  }

  async function stopRender() {
    setCancelling(true);
    setCancelError('');
    try {
      await api.cancelVideo(id);
    } catch (reason) {
      setCancelError(reason.message);
      setCancelling(false);
    }
  }

  return (
    <Workspace {...workspace} rendering={video ? !isTerminal(video.status) : !error}>
      <Link to="/library">Back to library</Link>
      {!video && !error && <p role="status">Loading video…</p>}
      {error && <p className="error-box" role="alert">Could not load the video. {error}</p>}
      {cancelError && <p className="error-box" role="alert">{cancelError}</p>}
      {video && (
        <>
          <JobProgress video={video} onCancel={stopRender} cancelling={cancelling} />
          {video.status === 'done' && <VideoPlayer video={video} onRename={rename} />}
          <SceneList scenes={video.scenes} />
        </>
      )}
    </Workspace>
  );
}
