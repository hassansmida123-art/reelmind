import { useState } from 'react';
import { Outlet, useNavigate, useOutletContext } from 'react-router-dom';
import { api } from '../api/client.js';
import PromptForm from '../components/PromptForm.jsx';
import ProviderStatus from '../components/ProviderStatus.jsx';

/**
 * Layout for /create and /videos/:id: the form on the left, and whichever
 * of the two routes matched on the right. Being a layout route, it stays
 * mounted when a submit moves from /create to /videos/:id, so the prompt
 * the user typed is still there.
 */
export default function CreatePage() {
  const studio = useOutletContext();
  const { meta, rendering, onAccountChange, refreshAccount, refreshLibrary, setCurrentId } = studio;
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);

  const handleSubmit = async (body) => {
    setSubmitError(null);
    setSubmitting(true);
    try {
      const created = await api.createVideo(body);
      onAccountChange(created.account);
      setCurrentId(created.id);
      refreshLibrary();
      navigate(`/videos/${created.id}`);
    } catch (err) {
      setSubmitError(err.message);
      // 409: out of credits, or the role changed under us. Show the real count.
      if (err.status === 409) refreshAccount();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="columns">
      <div className="col">
        <PromptForm
          formats={meta?.formats}
          styles={meta?.styles}
          imageAvailability={meta?.imageAvailability}
          onSubmit={handleSubmit}
          busy={submitting || rendering}
        />
        {submitError && <p className="error-box" role="alert">{submitError}</p>}
        <ProviderStatus meta={meta} />
      </div>

      <div className="col">
        {/* Pass the studio state on to the nested route. */}
        <Outlet context={studio} />
      </div>
    </div>
  );
}

export function CreatePlaceholder() {
  return (
    <div className="card placeholder-card">
      <p>Your render will appear here.</p>
      <p className="hint">
        The pipeline writes a script, generates one image per scene, records narration,
        then stitches everything with FFmpeg. Expect one to four minutes.
      </p>
    </div>
  );
}
