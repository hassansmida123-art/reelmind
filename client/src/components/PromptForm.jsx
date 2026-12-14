import { useState } from 'react';
import ImageProviderPicker from './ImageProviderPicker.jsx';
import StylePicker from './StylePicker.jsx';

const VOICES = [
  { key: 'female', label: 'Female', icon: '♀' },
  { key: 'male', label: 'Male', icon: '♂' },
];

const EXAMPLES = [
  'why cats purr',
  'how the Sahara desert was once green',
  'the physics behind why the sky is blue',
  '3 habits that quietly ruin your sleep',
];

export default function PromptForm({ formats, styles, imageAvailability, onSubmit, busy }) {
  const [prompt, setPrompt] = useState('');
  const [format, setFormat] = useState('9:16');
  const [style, setStyle] = useState('realistic');
  const [targetSeconds, setTargetSeconds] = useState(45);
  const [language, setLanguage] = useState('en');
  const [subtitles, setSubtitles] = useState(true);
  const [imageProvider, setImageProvider] = useState('auto');
  const [voiceGender, setVoiceGender] = useState('female');

  const picked = (imageAvailability ?? []).find((p) => p.name === imageProvider);
  const blocked = Boolean(picked && !picked.available);

  const submit = (e) => {
    e.preventDefault();
    if (prompt.trim().length < 3) return;
    // The server rejects this too (409); stopping here saves the round trip
    // and keeps the reason next to the control that caused it.
    if (blocked) return;
    onSubmit({
      prompt: prompt.trim(), format, style, targetSeconds, language, subtitles, imageProvider, voiceGender,
    });
  };

  return (
    <form className="card prompt-form" onSubmit={submit}>
      <label className="field">
        <span className="field-label">What should the video be about?</span>
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="e.g. why cats purr"
          rows={3}
          maxLength={2000}
          disabled={busy}
        />
      </label>

      <div className="examples">
        {EXAMPLES.map((ex) => (
          <button key={ex} type="button" className="chip" onClick={() => setPrompt(ex)} disabled={busy}>
            {ex}
          </button>
        ))}
      </div>

      <div className="field-row">
        <label className="field">
          <span className="field-label">Format</span>
          <div className="format-picker">
            {(formats ?? []).map((f) => (
              <button
                key={f.key}
                type="button"
                className={`format-option ${format === f.key ? 'is-active' : ''}`}
                onClick={() => setFormat(f.key)}
                disabled={busy}
              >
                <span className={`format-shape shape-${f.key.replace(':', '-')}`} />
                <strong>{f.key}</strong>
                <small>{f.width}&times;{f.height}</small>
              </button>
            ))}
          </div>
        </label>
      </div>

      <StylePicker styles={styles} value={style} onChange={setStyle} disabled={busy} />

      <div className="field-row">
        <label className="field">
          <span className="field-label">Length — {targetSeconds}s</span>
          <input
            type="range"
            min={15}
            max={120}
            step={5}
            value={targetSeconds}
            onChange={(e) => setTargetSeconds(Number(e.target.value))}
            disabled={busy}
          />
        </label>

        <label className="field field-narrow">
          <span className="field-label">Language</span>
          <select value={language} onChange={(e) => setLanguage(e.target.value)} disabled={busy}>
            <option value="en">English</option>
            <option value="fr">Français</option>
          </select>
        </label>
      </div>

      <div className="field-row">
        <div className="field">
          <span className="field-label">Voice-over</span>
          <div className="format-picker" role="radiogroup" aria-label="Voice-over">
            {VOICES.map((v) => (
              <button
                key={v.key}
                type="button"
                role="radio"
                aria-checked={voiceGender === v.key}
                className={`format-option voice-option ${voiceGender === v.key ? 'is-active' : ''}`}
                onClick={() => setVoiceGender(v.key)}
                disabled={busy}
              >
                <span className="voice-icon" aria-hidden="true">{v.icon}</span>
                <strong>{v.label}</strong>
              </button>
            ))}
          </div>
          <small className="hint">
            ElevenLabs voice. If ElevenLabs is out of credits, the Windows fallback may only have a female voice.
          </small>
        </div>
      </div>

      <div className="field-row">
        <ImageProviderPicker
          availability={imageAvailability}
          value={imageProvider}
          onChange={setImageProvider}
          disabled={busy}
        />
      </div>

      <div className={`caption-toggle ${subtitles ? 'is-on' : ''}`}>
        <label className="switch">
          <input
            type="checkbox"
            checked={subtitles}
            onChange={(e) => setSubtitles(e.target.checked)}
            disabled={busy}
          />
          <span className="switch-track" aria-hidden="true" />
          <span className="switch-label">
            <strong>Captions</strong>
            <small>{subtitles ? 'Burned into the video, word by word' : 'No text on screen'}</small>
          </span>
        </label>

        {/* Shows the style the renderer will actually produce, so the
            choice is not made from a word like "captions" alone. */}
        <p className="caption-sample" aria-hidden="true">
          <span>WORD</span> <span className="is-active">BY</span> <span>WORD</span>
        </p>
      </div>

      <button
        className="btn btn-primary btn-lg"
        type="submit"
        disabled={busy || blocked || prompt.trim().length < 3}
      >
        {busy ? 'Generating…' : blocked ? `${imageProvider} unavailable` : 'Generate video'}
      </button>
    </form>
  );
}
