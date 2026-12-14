import { STEP_LABELS, isTerminal } from '../api/client.js';

const STEPS = ['queued', 'scripting', 'imaging', 'voicing', 'assembling', 'done'];

export default function JobProgress({ video, onCancel, cancelling }) {
  if (!video) return null;

  const failed = video.status === 'failed';
  const stopped = video.status === 'cancelled';
  const stopping = !isTerminal(video.status) && (cancelling || video.cancelRequested);
  const currentIndex = STEPS.indexOf(video.status);

  return (
    <div className="card job-progress">
      <div className="job-head">
        <h3>{video.title || video.prompt}</h3>
        <div className="job-actions">
          <span className={`badge badge-${video.status}`}>{STEP_LABELS[video.status] ?? video.status}</span>
          {!isTerminal(video.status) && onCancel && (
            <button
              type="button"
              className="btn btn-sm btn-stop"
              onClick={() => onCancel(video)}
              disabled={stopping}
            >
              {stopping ? 'Stopping…' : '■ Stop'}
            </button>
          )}
        </div>
      </div>

      <div className="bar">
        <div
          className={`bar-fill ${failed ? 'is-failed' : ''} ${stopped ? 'is-stopped' : ''}`}
          style={{ width: `${video.progress}%` }}
        />
      </div>

      <ol className="steps">
        {STEPS.slice(0, 5).map((s, i) => {
          const state = failed && i === currentIndex ? 'failed'
            : currentIndex > i || video.status === 'done' ? 'done'
            : currentIndex === i ? 'active' : 'todo';
          return (
            <li key={s} className={`step step-${state}`}>
              <span className="step-dot" />
              {STEP_LABELS[s]}
            </li>
          );
        })}
      </ol>

      {stopping && (
        <p className="hint">Stopping after the current scene finishes…</p>
      )}

      {stopped && (
        <p className="hint">
          <strong>Stopped.</strong> Nothing was rendered, and your video credit was given back.
        </p>
      )}

      {failed && (
        <p className="error-box">
          <strong>Render failed.</strong> {video.error}
        </p>
      )}

      {video.log?.length > 0 && (
        <details className="log">
          <summary>Pipeline log ({video.log.length})</summary>
          <pre>
            {video.log
              .map((l) => `${new Date(l.at).toLocaleTimeString()}  ${l.level.padEnd(5)} [${l.step}] ${l.message}`)
              .join('\n')}
          </pre>
        </details>
      )}
    </div>
  );
}
