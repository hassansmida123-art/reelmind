import { STEP_LABELS } from '../api/client.js';

const STEPS = ['queued', 'scripting', 'imaging', 'voicing', 'assembling', 'done'];

export default function JobProgress({ video }) {
  if (!video) return null;

  const failed = video.status === 'failed';
  const currentIndex = STEPS.indexOf(video.status);

  return (
    <div className="card job-progress">
      <div className="job-head">
        <h3>{video.title || video.prompt}</h3>
        <span className={`badge badge-${video.status}`}>{STEP_LABELS[video.status] ?? video.status}</span>
      </div>

      <div className="bar">
        <div
          className={`bar-fill ${failed ? 'is-failed' : ''}`}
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
