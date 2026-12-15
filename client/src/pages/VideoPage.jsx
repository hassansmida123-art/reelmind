import { useEffect, useRef, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import { LoaderCircle, TriangleAlert, WifiOff } from 'lucide-react';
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
  const topRef = useRef(null);

  // Arriving here (most often by pressing Generate at the bottom of a long
  // form on a phone) should show the progress, not wherever the page was
  // scrolled to. Focus follows, so a screen reader starts here as well.
  useEffect(() => {
    const top = topRef.current;
    if (!top) return;
    top.scrollIntoView({ block: 'start' });
    top.focus({ preventScroll: true });
  }, [id]);

  return (
    <div ref={topRef} className="video-page" role="region" tabIndex={-1} aria-label="Video">
      <VideoWatcher key={id} id={id} />
    </div>
  );
}

function VideoWatcher({ id }) {
  const { refreshLibrary, refreshAccount, setRendering } = useOutletContext();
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
    setRendering(Boolean(status) && !isTerminal(status));
    return () => setRendering(false);
  }, [status, setRendering]);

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
    // A bad or foreign id answers 400/404: say so rather than spin forever.
    if (error?.final) {
      return (
        <div className="panel state" role="alert">
          <TriangleAlert size={22} aria-hidden="true" />
          <h2>This video could not be opened</h2>
          <p>{error.message}</p>
          <Link className="btn" to="/library">Back to the library</Link>
        </div>
      );
    }
    return (
      <div className="panel state" role="status">
        <LoaderCircle size={22} className="spin" aria-hidden="true" />
        <p>{error ? `Could not load the video yet. Trying again… (${error.message})` : 'Loading video…'}</p>
      </div>
    );
  }

  return (
    <>
      {/* The video is on screen but the latest check failed. */}
      {error && (error.final ? (
        <p className="notice notice-error" role="alert">
          <TriangleAlert size={15} aria-hidden="true" />
          <span>This video can no longer be updated: {error.message}. What you see is the last known state.</span>
          <Link className="btn btn-sm" to="/library">Library</Link>
        </p>
      ) : (
        <p className="notice" role="status">
          <WifiOff size={15} aria-hidden="true" />
          <span>Could not check on this video just now. Trying again… ({error.message})</span>
        </p>
      ))}
      <JobProgress video={video} onCancel={handleCancel} cancelling={cancelling} />
      {cancelError && <p className="notice notice-error" role="alert">{cancelError}</p>}
      {video.status === 'done' && <VideoPlayer video={video} />}
      <SceneList scenes={video.scenes} />
    </>
  );
}
