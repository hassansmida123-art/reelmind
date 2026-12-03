import { useCallback, useEffect, useState } from 'react';
import { api, isTerminal } from './api/client.js';
import { usePolling } from './hooks/usePolling.js';
import PromptForm from './components/PromptForm.jsx';
import JobProgress from './components/JobProgress.jsx';
import VideoPlayer from './components/VideoPlayer.jsx';
import SceneList from './components/SceneList.jsx';
import Library from './components/Library.jsx';
import ProviderStatus from './components/ProviderStatus.jsx';

export default function App() {
  const [meta, setMeta] = useState(null);
  const [metaError, setMetaError] = useState(null);
  const [activeId, setActiveId] = useState(null);
  const [videos, setVideos] = useState([]);
  const [tab, setTab] = useState('create');
  const [submitError, setSubmitError] = useState(null);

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
          return true;
        }
        return false;
      },
    },
  );

  const busy = Boolean(active && !isTerminal(active.status));

  const handleSubmit = async (body) => {
    setSubmitError(null);
    try {
      const created = await api.createVideo(body);
      setActiveId(created.id);
      setTab('create');
      refreshLibrary();
    } catch (err) {
      setSubmitError(err.message);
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
        </nav>
      </header>

      {metaError && (
        <p className="error-box global">
          Cannot reach the API — is the server running on port 5000? <code>{metaError}</code>
        </p>
      )}

      <main>
        {tab === 'create' ? (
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
                  <JobProgress video={active} />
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
