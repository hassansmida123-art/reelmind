import { formatDuration } from '../api/client.js';

export default function Library({ videos, onOpen, onDelete, onRetry }) {
  if (!videos?.length) {
    return <p className="empty">Nothing rendered yet. Generate your first video above.</p>;
  }

  return (
    <div className="library">
      {videos.map((v) => (
        <article key={v.id} className="card lib-card">
          <button className="lib-thumb" onClick={() => onOpen(v)}>
            {v.thumbnailUrl
              ? <img src={v.thumbnailUrl} alt="" loading="lazy" />
              : <div className={`lib-placeholder badge-${v.status}`}>{v.status}</div>}
            <span className="lib-format">{v.format}{v.style ? ` · ${v.style}` : ''}</span>
          </button>

          <div className="lib-body">
            <h4>{v.title || v.prompt}</h4>
            <p className="lib-meta">
              <span className={`badge badge-${v.status}`}>{v.status}</span>
              {v.durationSec ? ` · ${formatDuration(v.durationSec)}` : ''}
              {` · ${new Date(v.createdAt).toLocaleDateString()}`}
            </p>
            <div className="lib-actions">
              {v.status === 'done' && <button className="btn btn-sm" onClick={() => onOpen(v)}>Open</button>}
              {v.status === 'failed' && <button className="btn btn-sm" onClick={() => onRetry(v)}>Retry</button>}
              <button className="btn btn-sm btn-danger" onClick={() => onDelete(v)}>Delete</button>
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}
