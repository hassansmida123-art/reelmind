import { useId, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { api } from '../api/client.js';
import Dialog from './Dialog.jsx';

export const TITLE_MAX = 120;

/** Rename a finished video: PATCH /api/videos/:id { title }. */
export default function RenameDialog({ video, onClose, onRenamed }) {
  const [title, setTitle] = useState(video.title || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inputId = useId();
  const helpId = useId();

  const trimmed = title.trim();
  const problem = trimmed.length < 1 ? 'Enter a title.'
    : trimmed.length > TITLE_MAX ? `Use ${TITLE_MAX} characters or fewer.` : '';
  const unchanged = trimmed === (video.title || '');

  async function submit(event) {
    event.preventDefault();
    if (problem) { setError(problem); return; }
    if (unchanged) { onClose(); return; }
    setBusy(true);
    setError('');
    try {
      onRenamed(await api.renameVideo(video.id, trimmed));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Dialog title="Rename video" onClose={onClose} busy={busy}>
      <form onSubmit={submit} noValidate>
        <div className="dialog-body">
          <div className="field">
            <label className="field-label" htmlFor={inputId}>
              Title
              <span className={`aside ${trimmed.length > TITLE_MAX ? 'bad' : ''}`} aria-hidden="true">
                {trimmed.length} / {TITLE_MAX}
              </span>
            </label>
            <input id={inputId} type="text" value={title} data-autofocus
              onChange={(e) => { setTitle(e.target.value); setError(''); }}
              onFocus={(e) => e.target.select()}
              maxLength={TITLE_MAX + 40}
              aria-invalid={Boolean(error)}
              aria-describedby={helpId}
              disabled={busy}
              autoComplete="off" />
            <p id={helpId} className={error ? 'field-error' : 'hint'} role={error ? 'alert' : undefined}>
              {error || `1 to ${TITLE_MAX} characters. Only the title changes; the video stays as rendered.`}
            </p>
          </div>
        </div>
        <div className="dialog-foot">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy || Boolean(problem)}>
            {busy && <LoaderCircle size={14} className="spin" aria-hidden="true" />}
            Save title
          </button>
        </div>
      </form>
    </Dialog>
  );
}
