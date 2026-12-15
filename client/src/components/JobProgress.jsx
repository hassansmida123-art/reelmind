import { Check, LoaderCircle, Square, TriangleAlert } from 'lucide-react';
import { STEP_LABELS, isTerminal } from '../api/client.js';

const STEPS = ['queued', 'scripting', 'imaging', 'voicing', 'assembling', 'done'];

export default function JobProgress({ video, onCancel, cancelling }) {
  if (!video) return null;

  const failed = video.status === 'failed';
  const stopped = video.status === 'cancelled';
  const running = !isTerminal(video.status);
  const stopping = running && (cancelling || video.cancelRequested);
  const currentIndex = STEPS.indexOf(video.status);

  return (
    <section className="panel job" aria-label="Render progress">
      <div className="panel-head">
        <h2 className="job-title">{video.title || video.prompt}</h2>
        <div className="job-actions">
          <span className={`badge badge-${video.status}`}>
            {running && <LoaderCircle size={11} className="spin" aria-hidden="true" />}
            {STEP_LABELS[video.status] ?? video.status}
          </span>
          {running && onCancel && (
            <button type="button" className="btn btn-sm" onClick={() => onCancel(video)} disabled={stopping}>
              <Square size={11} fill="currentColor" aria-hidden="true" />
              {stopping ? 'Stopping…' : 'Stop'}
            </button>
          )}
        </div>
      </div>

      <div className="panel-body job-body">
        <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={100}
          aria-valuenow={Math.round(video.progress)} aria-label="Render progress">
          <div className={`bar-fill ${failed ? 'is-failed' : ''} ${stopped ? 'is-stopped' : ''}`}
            style={{ width: `${video.progress}%` }} />
        </div>

        <ol className="steps">
          {STEPS.slice(0, 5).map((s, i) => {
            const state = failed && i === currentIndex ? 'failed'
              : currentIndex > i || video.status === 'done' ? 'done'
              : currentIndex === i ? 'active' : 'todo';
            return (
              <li key={s} className={`step step-${state}`} aria-current={state === 'active' ? 'step' : undefined}>
                <span className="step-dot" aria-hidden="true">{state === 'done' && <Check size={9} strokeWidth={4} />}</span>
                {STEP_LABELS[s]}
              </li>
            );
          })}
        </ol>

        {stopping && <p className="hint" role="status">Stopping after the current scene finishes…</p>}

        {stopped && (
          <p className="notice" role="status">
            <span><strong>Stopped.</strong> Nothing was rendered, and your video credit was given back.</span>
          </p>
        )}

        {failed && (
          <p className="notice notice-error" role="alert">
            <TriangleAlert size={15} aria-hidden="true" />
            <span><strong>Render failed.</strong> {video.error}</span>
          </p>
        )}

        {video.log?.length > 0 && (
          <details className="log">
            <summary>Pipeline log ({video.log.length})</summary>
            <pre tabIndex={0}>
              {video.log
                .map((l) => `${new Date(l.at).toLocaleTimeString()}  ${l.level.padEnd(5)} [${l.step}] ${l.message}`)
                .join('\n')}
            </pre>
          </details>
        )}
      </div>
    </section>
  );
}
