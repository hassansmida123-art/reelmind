import { useState } from 'react';
import { formatDuration } from '../api/client.js';

export default function VideoPlayer({ video, onRename }) {
  if (!video?.videoUrl) return null;

  return (
    <div className="card player">
      <div className={`player-frame frame-${video.format.replace(':', '-')}`}>
        <video src={video.videoUrl} poster={video.thumbnailUrl ?? undefined} controls playsInline />
      </div>

      <div className="player-meta">
        <h3>{video.title}</h3>
        <dl className="meta-grid">
          <div><dt>Length</dt><dd>{formatDuration(video.durationSec)}</dd></div>
          <div><dt>Format</dt><dd>{video.format}</dd></div>
          <div><dt>Style</dt><dd>{video.style ?? '—'}</dd></div>
          <div><dt>Scenes</dt><dd>{video.scenes.length}</dd></div>
        </dl>

        <p className="providers">
          script <code>{video.scriptProvider}</code>
          {video.scenes[0] && (
            <>
              {' · '}images <code>{video.scenes[0].imageProvider}</code>
              {' · '}voice <code>{video.scenes[0].voiceProvider}</code>
            </>
          )}
        </p>

        <a className="btn" href={video.videoUrl} download={`${video.title || 'reelmind'}.mp4`}>
          Download MP4
        </a>
        {onRename && <RenameVideo title={video.title} onRename={onRename} />}
      </div>
    </div>
  );
}

function RenameVideo({ title, onRename }) {
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (saving || !draft?.trim()) return;
    setSaving(true);
    setError('');
    try {
      await onRename(draft.trim());
      setDraft(null);
      setSaved(true);
    } catch (reason) {
      setError(reason.message);
    } finally {
      setSaving(false);
    }
  }

  if (draft === null) {
    return (
      <div className="rename-video">
        <button type="button" className="btn btn-sm" onClick={() => {
          setSaved(false);
          setDraft(title || '');
        }}>Rename video</button>
        {saved && <p role="status">Title updated.</p>}
      </div>
    );
  }

  return (
    <form className="rename-video" onSubmit={submit}>
      <label className="field">
        <span className="field-label">Video title</span>
        <input type="text" value={draft} onChange={(event) => setDraft(event.target.value)}
          maxLength={120} required disabled={saving} />
      </label>
      {error && <p className="error-box" role="alert">{error}</p>}
      <div className="rename-actions">
        <button className="btn btn-sm btn-primary" disabled={saving || !draft.trim()}>
          {saving ? 'Saving…' : 'Save title'}
        </button>
        <button type="button" className="btn btn-sm" disabled={saving}
          onClick={() => { setDraft(null); setError(''); }}>Cancel</button>
      </div>
    </form>
  );
}
