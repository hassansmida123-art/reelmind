/**
 * Visual style selector.
 *
 * The chosen style changes both what the script model writes as each
 * scene's image prompt and what is sent to the image model, so the
 * narration and the pictures stay in agreement.
 */
export default function StylePicker({ styles, value, onChange, disabled }) {
  if (!styles?.length) return null;

  return (
    <div className="field">
      <span className="field-label">Visual style</span>
      <div className="style-grid">
        {styles.map((s) => (
          <button
            key={s.key}
            type="button"
            className={`style-option ${value === s.key ? 'is-active' : ''}`}
            onClick={() => onChange(s.key)}
            disabled={disabled}
            title={s.blurb}
          >
            <span className="style-emoji" aria-hidden="true">{s.emoji}</span>
            <strong>{s.label}</strong>
            <small>{s.blurb}</small>
          </button>
        ))}
      </div>
    </div>
  );
}
