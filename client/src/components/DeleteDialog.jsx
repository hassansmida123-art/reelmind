import { useState } from 'react';
import { LoaderCircle, TriangleAlert } from 'lucide-react';
import { api } from '../api/client.js';
import Dialog from './Dialog.jsx';

/** Confirm, then DELETE /api/videos/:id. Focus starts on Cancel, the safe choice. */
export default function DeleteDialog({ video, onClose, onDeleted }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const name = video.title || video.prompt;

  async function confirm() {
    setBusy(true);
    setError('');
    try {
      await api.deleteVideo(video.id);
      onDeleted(video);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Dialog title="Delete this video?" onClose={onClose} busy={busy}>
      <div className="dialog-body">
        <p><strong className="dialog-subject">{name}</strong></p>
        <p className="hint">
          The video, its images and its narration are removed for good. This cannot be undone,
          and the video credit it used is not returned.
        </p>
        {error && <p className="notice notice-error" role="alert"><TriangleAlert size={15} aria-hidden="true" />{error}</p>}
      </div>
      <div className="dialog-foot">
        <button type="button" className="btn" onClick={onClose} disabled={busy} data-autofocus>Cancel</button>
        <button type="button" className="btn btn-danger" onClick={confirm} disabled={busy}>
          {busy && <LoaderCircle size={14} className="spin" aria-hidden="true" />}
          Delete video
        </button>
      </div>
    </Dialog>
  );
}
