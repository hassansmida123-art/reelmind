import { Link } from 'react-router-dom';
import { Film, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import { STEP_LABELS, formatDuration, isTerminal } from '../api/client.js';

function Thumb({ video }) {
  const src = video.thumbnailUrl;
  return (
    <Link to={`/videos/${video.id}`} className="lib-thumb" aria-label={`Open ${video.title || video.prompt}`}>
      {src
        ? <img src={src} alt="" loading="lazy" />
        : <span className="lib-thumb-empty" aria-hidden="true"><Film size={22} /></span>}
      <span className="lib-format mono-label">{video.format}</span>
      {video.durationSec ? <span className="lib-duration mono-label">{formatDuration(video.durationSec)}</span> : null}
    </Link>
  );
}

export default function Library({ videos, busyId, onRename, onDelete, onRetry }) {
  return (
    <ul className="library">
      {videos.map((v) => {
        const finished = isTerminal(v.status);
        const name = v.title || v.prompt;
        return (
          <li key={v.id} className="lib-card">
            <Thumb video={v} />
            <div className="lib-body">
              <h2 className="lib-title" title={name}><Link to={`/videos/${v.id}`}>{name}</Link></h2>
              <p className="lib-meta">
                <span className={`badge badge-${v.status}`}>{STEP_LABELS[v.status] ?? v.status}</span>
                <span>{v.style}</span>
                <span>{new Date(v.createdAt).toLocaleDateString()}</span>
              </p>
              <div className="lib-actions">
                {v.status === 'failed' && (
                  <button className="btn btn-sm" onClick={() => onRetry(v)} disabled={busyId === v.id}>
                    <RotateCcw size={13} aria-hidden="true" /> Retry
                  </button>
                )}
                {/* Renaming and deleting are for finished videos; the server refuses both mid-render. */}
                {finished ? (
                  <>
                    <button className="btn btn-sm" onClick={() => onRename(v)} aria-label={`Rename ${name}`}>
                      <Pencil size={13} aria-hidden="true" /> Rename
                    </button>
                    <button className="btn btn-sm btn-ghost is-danger" onClick={() => onDelete(v)} aria-label={`Delete ${name}`}>
                      <Trash2 size={13} aria-hidden="true" /> Delete
                    </button>
                  </>
                ) : (
                  <Link className="btn btn-sm" to={`/videos/${v.id}`}>Watch progress</Link>
                )}
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
