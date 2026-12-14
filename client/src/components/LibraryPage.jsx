import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client.js';
import Library from './Library.jsx';

export default function LibraryPage() {
  const navigate = useNavigate();
  const [videos, setVideos] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [reloadCount, setReloadCount] = useState(0);
  const [actionError, setActionError] = useState('');
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoadError('');
    api.listVideos(controller.signal).then(({ videos: rows }) => {
      if (!controller.signal.aborted) setVideos(rows);
    }).catch((error) => {
      if (!controller.signal.aborted) setLoadError(error.message);
    });
    return () => controller.abort();
  }, [reloadCount]);

  async function act(video, action) {
    setPending(true);
    setActionError('');
    try {
      if (action === 'delete') {
        await api.deleteVideo(video.id);
        setVideos((rows) => rows.filter((row) => row.id !== video.id));
        setReloadCount((count) => count + 1);
      } else {
        await api.retryVideo(video.id);
        navigate(`/videos/${video.id}`);
      }
    } catch (error) {
      setActionError(error.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      {loadError && (
        <div className="error-box" role="alert">
          <p>Could not load the library. {loadError}</p>
          <button className="btn btn-sm" onClick={() => setReloadCount((count) => count + 1)}>Try again</button>
        </div>
      )}
      {!videos && !loadError && <p role="status">Loading videos…</p>}
      {actionError && <p className="error-box" role="alert">{actionError}</p>}
      {videos && (
        <Library videos={videos} pending={pending}
          onDelete={(video) => act(video, 'delete')} onRetry={(video) => act(video, 'retry')} />
      )}
    </>
  );
}
