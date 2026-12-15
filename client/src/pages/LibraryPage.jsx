import { useState } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { api } from '../api/client.js';
import Library from '../components/Library.jsx';

export default function LibraryPage() {
  const { videos, refreshLibrary, currentId, setCurrentId } = useOutletContext();
  const navigate = useNavigate();
  const [error, setError] = useState(null);

  const handleDelete = async (v) => {
    if (!window.confirm(`Delete "${v.title || v.prompt}"? This cannot be undone.`)) return;
    setError(null);
    try {
      await api.deleteVideo(v.id);
      if (v.id === currentId) setCurrentId(null);
    } catch (err) {
      setError(`Could not delete the video: ${err.message}`);
    }
    refreshLibrary();
  };

  const handleRetry = async (v) => {
    setError(null);
    try {
      await api.retryVideo(v.id);
      navigate(`/videos/${v.id}`);
    } catch (err) {
      setError(`Could not retry the video: ${err.message}`);
    }
  };

  return (
    <>
      {error && <p className="error-box" role="alert">{error}</p>}
      <Library
        videos={videos}
        onOpen={(v) => navigate(`/videos/${v.id}`)}
        onDelete={handleDelete}
        onRetry={handleRetry}
      />
    </>
  );
}
