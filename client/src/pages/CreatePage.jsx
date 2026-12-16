import { useState } from 'react';
import { Outlet, useLocation, useMatch, useNavigate, useOutletContext } from 'react-router-dom';
import { api } from '../api/client.js';
import PromptForm from '../components/PromptForm.jsx';
import { DEFAULT_DRAFT, FALLBACK_FORMATS, FALLBACK_STYLES, PROMPT_MAX } from '../components/formOptions.js';

/**
 * Layout for /create and /videos/:id: the prompt editor on the left, and
 * whichever of the two routes matched on the right (the live preview, or
 * a video's progress and player). Being a layout route, it stays mounted
 * when a submit moves from /create to /videos/:id, so the form keeps
 * what was typed.
 */
export default function CreatePage() {
  const studio = useOutletContext();
  const { meta, rendering, onAccountChange, refreshAccount, refreshLibrary } = studio;
  const navigate = useNavigate();
  const watching = Boolean(useMatch('/videos/:id'));

  const { state } = useLocation();
  const [draft, setDraft] = useState(() => {
    const preset = state?.preset;
    if (!preset) return DEFAULT_DRAFT;
    return {
      ...DEFAULT_DRAFT,
      prompt: typeof preset.prompt === 'string' ? preset.prompt.slice(0, PROMPT_MAX) : '',
      format: preset.format === '16:9' ? '16:9' : DEFAULT_DRAFT.format,
      style: FALLBACK_STYLES.find(s => s.key === preset.style)?.key ?? DEFAULT_DRAFT.style,
      targetSeconds: preset.targetSeconds === 15 ? 15 : DEFAULT_DRAFT.targetSeconds,
    };
  });
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);

  const handleSubmit = async (body) => {
    setSubmitError(null);
    setSubmitting(true);
    try {
      const created = await api.createVideo(body);
      onAccountChange(created.account);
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
    <div className={`workspace ${watching ? 'is-watching' : ''}`}>
      <div className="workspace-main">
        <PromptForm
          draft={draft}
          onChange={setDraft}
          formats={meta?.formats?.length ? meta.formats : FALLBACK_FORMATS}
          styles={meta?.styles?.length ? meta.styles : FALLBACK_STYLES}
          meta={meta}
          onSubmit={handleSubmit}
          busy={submitting || rendering}
          submitting={submitting}
          error={submitError}
        />
      </div>

      <div className="workspace-side">
        {/* Pass the studio state, plus the draft, on to the nested route. */}
        <Outlet context={{ ...studio, draft }} />
      </div>
    </div>
  );
}
