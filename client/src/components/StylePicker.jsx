import { Check } from 'lucide-react';
import { styleTile } from './formOptions.js';

/**
 * Visual style selector: six image tiles.
 *
 * The chosen style changes both what the script model writes as each
 * scene's image prompt and what is sent to the image model, so the
 * narration and the pictures stay in agreement.
 */
export default function StylePicker({ styles, value, onChange, disabled }) {
  return (
    <fieldset className="field">
      <legend>Visual style</legend>
      <div className="style-strip">
        {styles.map((s) => {
          const selected = value === s.key;
          return (
            <button
              key={s.key}
              type="button"
              className="style-tile"
              aria-pressed={selected}
              onClick={() => onChange(s.key)}
              disabled={disabled}
              title={s.blurb}
            >
              <span className="style-tile-art">
                <img src={styleTile(s.key)} alt="" loading="lazy" width="508" height="508" />
                {selected && <span className="style-tile-check" aria-hidden="true"><Check size={12} strokeWidth={3.5} /></span>}
              </span>
              <span className="style-tile-label">{s.label}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
