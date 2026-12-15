import { useEffect, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import { api, isTerminal } from '../api/client.js';
import { usePolling } from '../hooks/usePolling.js';
import JobProgress from '../components/JobProgress.jsx';
import VideoPlayer from '../components/VideoPlayer.jsx';
import SceneList from '../components/SceneList.jsx';

/**
 * /videos/:id — the dynamic route. Keyed by id so moving from one video
 * to another starts a fresh watcher instead of showing the last video's
 * data under the new address.
 */
export default function VideoPage() {
  const { id } = useParams();
  return <VideoWatcher key={id} id={id} />;
}

function VideoWatcher({ id }) {
  const { refreshLibrary, refreshAccount, setCurrentId, setRendering } = useOutletContext();
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState(null);

  // Watch the job until it reaches a terminal state.
  const { data: video, error } = usePolling(() => api.getVideo(id), {
    intervalMs: 1500,
    stopWhen: (v) => {
      if (!isTerminal(v.status)) return false;
      refreshLibrary();
      setCancelling(false);
      // A stopped video gives its credit back; show the new count.
      if (v.status === 'cancelled') refreshAccount();
      return true;
    },
  });

  const status = video?.status;
  useEffect(() => {
    if (status) setCurrentId(id);
    setRendering(Boolean(status) && !isTerminal(status));
    return () => setRendering(false);
  }, [id, status, setCurrentId, setRendering]);

  const handleCancel = async (v) => {
    setCancelError(null);
    setCancelling(true);
    try {
      await api.cancelVideo(v.id);
    } catch (err) {
      setCancelling(false);
      setCancelError(err.message);
    }
  };

  if (!video) {
    // A bad or foreign id answers 400/404; say so rather than spin forever.
    return error ? (
      <div className="card placeholder-card">
        <p className="error-box" role="alert">This video could not be opened: {error}</p>
        <p><Link className="btn btn-sm" to="/library">Back to the library</Link></p>
      </div>
    ) : <div className="card placeholder-card" role="status">Loading video…</div>;
  }

  return (
    <>
      <JobProgress video={video} onCancel={handleCancel} cancelling={cancelling} />
      {cancelError && <p className="error-box" role="alert">{cancelError}</p>}
      {video.status === 'done' && <VideoPlayer video={video} />}
      <SceneList scenes={video.scenes} />
    </>
  );
}
