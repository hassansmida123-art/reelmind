import { useCallback, useEffect, useState } from 'react';
import { api, isTerminal } from './api/client.js';
import { usePolling } from './hooks/usePolling.js';
import PromptForm from './components/PromptForm.jsx';
import JobProgress from './components/JobProgress.jsx';
import VideoPlayer from './components/VideoPlayer.jsx';
import SceneList from './components/SceneList.jsx';
import Library from './components/Library.jsx';
import ProviderStatus from './components/ProviderStatus.jsx';

import SignIn from './components/SignIn.jsx';
import Accounts from './components/Accounts.jsx';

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

  if (loading) return <main className="app" role="status">Loading ReelMind…</main>;
  if (!user) return <SignIn connectionError={connectionError} onSignIn={(account) => {
    setConnectionError('');
    setUser(account);
  }} />;
  return <Studio key={user.id} user={user} onAccountChange={setUser} />;
}

function Studio({ user, onAccountChange }) {
  const [meta, setMeta] = useState(null);
  const [metaError, setMetaError] = useState(null);
  const [activeId, setActiveId] = useState(null);
  const [videos, setVideos] = useState([]);
  const [tab, setTab] = useState('create');
  const [submitError, setSubmitError] = useState(null);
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

  const refreshLibrary = useCallback(() => {
    api.listVideos().then((r) => setVideos(r.videos)).catch(() => {});
  }, []);

  useEffect(() => { refreshLibrary(); }, [refreshLibrary]);

  // Watch the active job until it reaches a terminal state.
  const { data: active } = usePolling(
    () => api.getVideo(activeId),
    {
      enabled: Boolean(activeId),
      intervalMs: 1500,
      stopWhen: (v) => {
        if (isTerminal(v.status)) {
          refreshLibrary();
          setCancelling(false);
          // A stopped video gives its credit back; show the new count.
          if (v.status === 'cancelled') api.me().then(onAccountChange).catch(() => {});
          return true;
        }
        return false;
      },
    },
  );

  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  const handleCancel = async (v) => {
    setSubmitError(null);
    setCancelling(true);
    try {
      await api.cancelVideo(v.id);
    } catch (err) {
      setCancelling(false);
      setSubmitError(err.message);
    }
  };
  const busy = submitting || Boolean(active && !isTerminal(active.status));

  const handleSubmit = async (body) => {
    setSubmitError(null);
    setSubmitting(true);
    try {
      const created = await api.createVideo(body);
      onAccountChange(created.account);
      setActiveId(created.id);
      setTab('create');
      refreshLibrary();
    } catch (err) {
      setSubmitError(err.message);
      if (err.status === 409) api.me().then(onAccountChange).catch(() => {});
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (v) => {
    await api.deleteVideo(v.id).catch(() => {});
    if (v.id === activeId) setActiveId(null);
    refreshLibrary();
  };

  const handleRetry = async (v) => {
    await api.retryVideo(v.id).catch(() => {});
    setActiveId(v.id);
    setTab('create');
  };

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
          <button className={tab === 'create' ? 'is-active' : ''} onClick={() => setTab('create')}>Create</button>
          <button className={tab === 'library' ? 'is-active' : ''} onClick={() => setTab('library')}>
            Library {videos.length > 0 && <span className="count">{videos.length}</span>}
          </button>
          {user.role === 'admin' && <button className={tab === 'accounts' ? 'is-active' : ''}
            onClick={() => setTab('accounts')}>Accounts</button>}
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
        {tab === 'accounts' && user.role === 'admin' ? <Accounts /> : tab === 'create' ? (
          <div className="columns">
            <div className="col">
              <PromptForm
                formats={meta?.formats}
                styles={meta?.styles}
                imageAvailability={meta?.imageAvailability}
                onSubmit={handleSubmit}
                busy={busy}
              />
              {submitError && <p className="error-box">{submitError}</p>}
              <ProviderStatus meta={meta} />
            </div>

            <div className="col">
              {active ? (
                <>
                  <JobProgress video={active} onCancel={handleCancel} cancelling={cancelling} />
                  {active.status === 'done' && <VideoPlayer video={active} />}
                  <SceneList scenes={active.scenes} />
                </>
              ) : (
                <div className="card placeholder-card">
                  <p>Your render will appear here.</p>
                  <p className="hint">
                    The pipeline writes a script, generates one image per scene, records narration,
                    then stitches everything with FFmpeg. Expect one to four minutes.
                  </p>
                </div>
              )}
            </div>
          </div>
        ) : (
          <Library
            videos={videos}
            onOpen={(v) => { setActiveId(v.id); setTab('create'); }}
            onDelete={handleDelete}
            onRetry={handleRetry}
          />
        )}
      </main>

      <footer>
        <span>ReelMind · class project</span>
        {meta && <span>ffmpeg {meta.toolchain.ffmpeg ? 'ready' : 'missing'}</span>}
      </footer>
    </div>
  );
}
