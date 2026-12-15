/**
 * The ReelMind mark: a lens aperture closing on a play triangle.
 * The same drawing is the favicon (public/favicon.svg).
 */
const BLADES = 'M16.0 1.6L23.23 13.65 M28.47 8.8L21.65 21.09 M28.47 23.2L14.42 23.43 M16.0 30.4L8.77 18.35 M3.53 23.2L10.35 10.91 M3.53 8.8L17.58 8.57';
const IRIS = '17.58,8.57 23.23,13.65 21.65,21.09 14.42,23.43 8.77,18.35 10.35,10.91';

export function BrandMark({ size = 28 }) {
  return (
    <svg className="brand-mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <circle cx="16" cy="16" r="15" fill="var(--accent)" />
      <path d={BLADES} stroke="var(--accent-ink)" strokeWidth="1.5" strokeLinecap="round" fill="none" />
      <polygon points={IRIS} fill="var(--accent-ink)" />
      <path d="M13.7 12.4 20 16l-6.3 3.6z" fill="var(--accent)" />
    </svg>
  );
}

export default function Brand({ size = 28, tagline }) {
  return (
    <span className="brand">
      <BrandMark size={size} />
      <span className="brand-text">
        <span className="brand-name">ReelMind</span>
        {tagline && <span className="brand-tagline">{tagline}</span>}
      </span>
    </span>
  );
}
