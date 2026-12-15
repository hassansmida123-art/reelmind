import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import { Check, Clapperboard, Film, RotateCcw, TriangleAlert } from 'lucide-react';
import { api, isTerminal } from '../api/client.js';
import Library from '../components/Library.jsx';
import RenameDialog from '../components/RenameDialog.jsx';
import DeleteDialog from '../components/DeleteDialog.jsx';

const REFRESH_MS = 3000;

export default function LibraryPage() {
  const { videos, libraryError, refreshLibrary } = useOutletContext();
  const navigate = useNavigate();
  const headingRef = useRef(null);

  const [renaming, setRenaming] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState(null);
  const [toast, setToast] = useState(null);

  // Fresh on arrival, then keep refreshing while anything is still rendering.
  useEffect(() => { refreshLibrary(); }, [refreshLibrary]);
  const active = videos?.some((v) => !isTerminal(v.status)) ?? false;
  useEffect(() => {
    if (!active) return undefined;
    const timer = setInterval(refreshLibrary, REFRESH_MS);
    return () => clearInterval(timer);
  }, [active, refreshLibrary]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  const handleRetry = async (v) => {
    setError(null);
    setBusyId(v.id);
    try {
      await api.retryVideo(v.id);
      navigate(`/videos/${v.id}`);
    } catch (err) {
      setError(`Could not retry "${v.title || v.prompt}": ${err.message}`);
      setBusyId(null);
    }
  };

  const handleRenamed = async () => {
    setRenaming(null);
    await refreshLibrary();
    setToast('Title saved');
  };

  const handleDeleted = async () => {
    setDeleting(null);
    await refreshLibrary();
    setToast('Video deleted');
    // The button that opened the dialog went with its card.
    headingRef.current?.focus();
  };

  const count = videos?.length ?? 0;

  return (
    <>
      <div className="page-head">
        <div>
          <h1 ref={headingRef} tabIndex={-1}>Library</h1>
          <p aria-live="polite">
            {videos === null ? 'Loading your videos…'
              : count === 0 ? 'No videos yet'
              : `${count} video${count === 1 ? '' : 's'}${active ? ' · updating while renders finish' : ''}`}
          </p>
        </div>
        <Link className="btn btn-primary" to="/create"><Clapperboard size={15} aria-hidden="true" /> New video</Link>
      </div>

      {error && <p className="notice notice-error lib-notice" role="alert"><TriangleAlert size={15} aria-hidden="true" />{error}</p>}

      {/* A failed refresh keeps the list on screen and says so; only a failed first load replaces it. */}
      {libraryError && videos !== null && (
        <p className="notice notice-error lib-notice" role="status">
          <TriangleAlert size={15} aria-hidden="true" />
          <span>The library could not be refreshed, so this list may be out of date. {libraryError}</span>
          <button className="btn btn-sm" onClick={refreshLibrary}>Try again</button>
        </p>
      )}

      {videos === null && !libraryError && (
        <ul className="library" aria-hidden="true">
          {[0, 1, 2, 3].map((n) => (
            <li key={n} className="lib-card is-skeleton"><div className="lib-thumb" /><div className="lib-body"><span /><span /></div></li>
          ))}
        </ul>
      )}

      {libraryError && videos === null && (
        <div className="panel state" role="alert">
          <TriangleAlert size={24} aria-hidden="true" />
          <h2>The library could not be loaded</h2>
          <p>{libraryError}</p>
          <button className="btn" onClick={refreshLibrary}><RotateCcw size={14} aria-hidden="true" /> Try again</button>
        </div>
      )}

      {videos !== null && count === 0 && (
        <div className="panel state">
          <Film size={26} aria-hidden="true" />
          <h2>Nothing here yet</h2>
          <p>Videos you generate are kept here, ready to watch, rename or download.</p>
          <Link className="btn btn-primary" to="/create">Make your first video</Link>
        </div>
      )}

      {count > 0 && (
        <Library videos={videos} busyId={busyId} onRetry={handleRetry} onRename={setRenaming} onDelete={setDeleting} />
      )}

      {renaming && <RenameDialog video={renaming} onClose={() => setRenaming(null)} onRenamed={handleRenamed} />}
      {deleting && <DeleteDialog video={deleting} onClose={() => setDeleting(null)} onDeleted={handleDeleted} />}

      <div className="toast-region" role="status" aria-live="polite">
        {toast && <p className="toast"><Check size={14} strokeWidth={3} aria-hidden="true" />{toast}</p>}
      </div>
    </>
  );
}
