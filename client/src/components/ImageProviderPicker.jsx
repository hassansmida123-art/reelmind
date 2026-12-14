/**
 * Lets the user pin the image provider instead of taking whatever the
 * chain reaches first.
 *
 * Two things this has to get right:
 *
 *   - An unavailable provider is shown and explained, not hidden. "Why is
 *     cloudflare missing from the list?" is a worse question than reading
 *     "out of neurons until 00:00 UTC" next to a disabled option.
 *   - Availability here is what the SERVER knows (see
 *     imageProviderAvailability). A provider can still fail after being
 *     reported ready, so the render-failed message stays the real answer.
 */

const AUTO = 'auto';

export default function ImageProviderPicker({ availability, value, onChange, disabled }) {
  const list = availability ?? [];
  const chosen = list.find((p) => p.name === value);
  const unavailable = chosen && !chosen.available;

  return (
    <label className="field">
      <span className="field-label">Image provider</span>

      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled || list.length === 0}
      >
        <option value={AUTO}>Automatic — try the chain in order</option>
        {list.map((p) => (
          <option key={p.name} value={p.name} disabled={!p.available}>
            {p.name}
            {p.available ? (p.inChain ? '' : ' — not in the automatic chain') : ` — ${p.reason}`}
          </option>
        ))}
      </select>

      {value === AUTO ? (
        <small className="hint">
          Falls through to the next provider when one is out of quota or down.
        </small>
      ) : unavailable ? (
        <small className="hint bad">
          {value} is unavailable: {chosen.reason}
          {chosen.retryAt && <> · retry after {new Date(chosen.retryAt).toLocaleString()}</>}
        </small>
      ) : (
        <small className="hint">
          {value} only — no fallback, so the render fails with its reason if it cannot serve.
          {chosen?.reason ? ` (${chosen.reason})` : ''}
        </small>
      )}
    </label>
  );
}
