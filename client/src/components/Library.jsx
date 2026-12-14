import { formatDuration } from '../api/client.js';
import { Link } from 'react-router-dom';

export default function Library({ videos, onDelete, onRetry, pending }) {
  if (!videos?.length) {
    return <p className="empty">Nothing rendered yet. <Link to="/create">Generate your first video</Link>.</p>;
  }

  return (
    <div className="library">
      {videos.map((v) => (
        <article key={v.id} className="card lib-card">
          <Link className="lib-thumb" to={`/videos/${v.id}`} aria-label={`Open ${v.title || v.prompt}`}>
            {v.thumbnailUrl
              ? <img src={v.thumbnailUrl} alt="" loading="lazy" />
              : <div className={`lib-placeholder badge-${v.status}`}>{v.status}</div>}
            <span className="lib-format">{v.format}{v.style ? ` · ${v.style}` : ''}</span>
          </Link>

          <div className="lib-body">
            <h4>{v.title || v.prompt}</h4>
            <p className="lib-meta">
              <span className={`badge badge-${v.status}`}>{v.status}</span>
              {v.durationSec ? ` · ${formatDuration(v.durationSec)}` : ''}
              {` · ${new Date(v.createdAt).toLocaleDateString()}`}
            </p>
            <div className="lib-actions">
              {v.status === 'done' && <Link className="btn btn-sm" to={`/videos/${v.id}`}>Open</Link>}
              {v.status === 'failed' && <button className="btn btn-sm" disabled={pending} onClick={() => onRetry(v)}>Retry</button>}
              <button className="btn btn-sm btn-danger" disabled={pending} onClick={() => onDelete(v)}>Delete</button>
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}
