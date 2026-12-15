import { useId, useRef, useState } from 'react';
import { ArrowRight, LoaderCircle, SlidersHorizontal, WifiOff } from 'lucide-react';
import ImageProviderPicker from './ImageProviderPicker.jsx';
import ProviderStatus from './ProviderStatus.jsx';
import StylePicker from './StylePicker.jsx';
import {
  EXAMPLES, FORMAT_NAMES, LANGUAGES, PROMPT_MAX, PROMPT_MIN, VOICES, isBundledDemo,
} from './formOptions.js';

/**
 * The prompt editor. Its values live in CreatePage (`draft`) so the live
 * preview beside it can follow every change.
 */
export default function PromptForm({
  draft, onChange, formats, styles, meta, onSubmit, busy, submitting, error,
}) {
  const ids = { prompt: useId(), help: useId(), length: useId() };
  // Do not complain about an empty box before the user has tried anything.
  const [touched, setTouched] = useState(false);
  const promptRef = useRef(null);
  const blockedRef = useRef(null);

  // Functional update: two changes in the same tick must not overwrite each other.
  const set = (patch) => onChange((current) => ({ ...current, ...patch }));

  const length = draft.prompt.trim().length;
  const tooShort = length < PROMPT_MIN;
  const invalid = touched && tooShort;

  const imageAvailability = meta?.imageAvailability;
  const picked = (imageAvailability ?? []).find((p) => p.name === draft.imageProvider);
  const blocked = Boolean(picked && !picked.available);

  const submit = (event) => {
    event.preventDefault();
    setTouched(true);
    // The server rejects both of these too; stopping here saves the round
    // trip and keeps the reason next to the control that caused it.
    // On a phone the prompt is a screen or more above the button, so the
    // message alone would be out of sight: go to the problem.
    if (tooShort) {
      promptRef.current?.scrollIntoView({ block: 'center' });
      promptRef.current?.focus({ preventScroll: true });
      return;
    }
    if (blocked) {
      blockedRef.current?.focus();
      return;
    }
    onSubmit({ ...draft, prompt: draft.prompt.trim() });
  };

  return (
    <form className="panel composer" onSubmit={submit} noValidate>
      <div className="panel-head">
        <h1>New video</h1>
        {meta?.offline && (
          <span className="badge badge-warn" title="No online providers are in use. Renders use the built-in offline providers.">
            <WifiOff size={11} aria-hidden="true" /> Offline
          </span>
        )}
      </div>

      <div className="panel-body composer-body">
        <div className="field">
          <label className="field-label" htmlFor={ids.prompt}>
            What should the video be about?
            <span className="aside" aria-hidden="true">{draft.prompt.length} / {PROMPT_MAX}</span>
          </label>
          <textarea
            id={ids.prompt}
            ref={promptRef}
            value={draft.prompt}
            onChange={(e) => set({ prompt: e.target.value })}
            onBlur={() => setTouched(true)}
            placeholder="A one-line idea, e.g. why cats purr"
            rows={2}
            maxLength={PROMPT_MAX}
            disabled={busy}
            aria-invalid={invalid}
            aria-describedby={ids.help}
          />
          <p id={ids.help} className={invalid ? 'field-error' : 'hint'} role={invalid ? 'alert' : undefined}>
            {invalid
              ? `Write at least ${PROMPT_MIN} characters so there is something to make a video about.`
              : !meta?.offline ? 'A sentence or two is enough to get started.'
              : isBundledDemo(draft) ? 'Bundled story and images with narration from this computer.'
              : 'Try “The last orbit” for illustrated scenes. Other prompts use placeholders.'}
          </p>

          <div className="examples" role="group" aria-label="Example prompts">
            {EXAMPLES.map((example) => (
              <button key={example.label} type="button" className="chip" disabled={busy}
                data-selected={draft.prompt === example.apply.prompt}
                onClick={() => { set(example.apply); setTouched(false); }}>
                {example.label}
              </button>
            ))}
          </div>
        </div>

        <StylePicker styles={styles} value={draft.style} onChange={(style) => set({ style })} disabled={busy} />

        <div className="composer-grid">
          <fieldset className="field">
            <legend>
              Format
              <span className="aside">{draft.format}</span>
            </legend>
            <div className="segmented">
              {formats.map((f) => (
                <button key={f.key} type="button" aria-pressed={draft.format === f.key}
                  onClick={() => set({ format: f.key })} disabled={busy}
                  title={`${f.width}×${f.height}`}>
                  <span className={`shape shape-${f.key.replace(':', '-')}`} aria-hidden="true" />
                  {FORMAT_NAMES[f.key] ?? f.key}<span className="sr-only"> {f.key}</span>
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="field">
            <legend>Voice-over</legend>
            <div className="segmented">
              {VOICES.map((v) => (
                <button key={v.key} type="button" aria-pressed={draft.voiceGender === v.key}
                  onClick={() => set({ voiceGender: v.key })} disabled={busy}>
                  {v.label}
                </button>
              ))}
            </div>
          </fieldset>

          <div className="field">
            <label className="field-label" htmlFor={ids.length}>
              Length <span className="aside">{draft.targetSeconds}s</span>
            </label>
            <input id={ids.length} type="range" min={15} max={120} step={5}
              value={draft.targetSeconds}
              onChange={(e) => set({ targetSeconds: Number(e.target.value) })}
              aria-valuetext={`${draft.targetSeconds} seconds`}
              disabled={busy} />
          </div>

          <label className="field">
            <span className="field-label">Language</span>
            <select value={draft.language} onChange={(e) => set({ language: e.target.value })} disabled={busy}>
              {LANGUAGES.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}
            </select>
          </label>
        </div>

        <label className="switch">
          <input type="checkbox" checked={draft.subtitles}
            onChange={(e) => set({ subtitles: e.target.checked })} disabled={busy} />
          <span className="switch-text">
            <strong>Captions</strong>
            <small>{draft.subtitles ? 'Burned into the video, word by word' : 'No text on screen'}</small>
          </span>
        </label>

        <details className="advanced">
          <summary><SlidersHorizontal size={14} aria-hidden="true" /> Advanced: providers</summary>
          <div className="advanced-body">
            <ImageProviderPicker
              availability={imageAvailability}
              value={draft.imageProvider}
              onChange={(imageProvider) => set({ imageProvider })}
              disabled={busy}
            />
            <ProviderStatus meta={meta} />
          </div>
        </details>
      </div>

      <div className="composer-foot">
        {error && <p className="notice notice-error" role="alert">{error}</p>}
        {blocked && (
          <p className="notice notice-error" role="alert" tabIndex={-1} ref={blockedRef}>
            {draft.imageProvider} is unavailable: {picked.reason}. Pick another image provider under Advanced.
          </p>
        )}
        <button className="btn btn-primary btn-lg btn-block" type="submit" disabled={busy || blocked}>
          {busy
            ? <><LoaderCircle size={17} className="spin" aria-hidden="true" /> {submitting ? 'Starting…' : 'Generating…'}</>
            : <>Generate video <ArrowRight size={17} aria-hidden="true" /></>}
        </button>
      </div>
    </form>
  );
}
