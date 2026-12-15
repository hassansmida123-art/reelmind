import { useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  FALLBACK_FORMATS, FALLBACK_STYLES, FORMAT_NAMES, LANGUAGES, VOICES, isBundledDemo, stylePreviewArt,
} from './formOptions.js';

const SAMPLE_WORDS = ['Your', 'story', 'word', 'by', 'word'];

/** Step through the caption words, unless the user asked for less motion. */
function useActiveWord(count, enabled) {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    setIndex(0);
    if (!enabled || count < 2) return undefined;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    const timer = setInterval(() => setIndex((i) => (i + 1) % count), 520);
    return () => clearInterval(timer);
  }, [count, enabled]);
  return index;
}

/**
 * The right-hand column on /create: a live reference for the format and
 * style being chosen. It is stock art for the style, not a frame from the
 * user's video, and it says so.
 */
export default function StylePreview() {
  const { draft, meta } = useOutletContext();

  const formats = meta?.formats?.length ? meta.formats : FALLBACK_FORMATS;
  const styles = meta?.styles?.length ? meta.styles : FALLBACK_STYLES;
  const format = formats.find((f) => f.key === draft.format) ?? formats[0];
  const style = styles.find((s) => s.key === draft.style) ?? styles[0];

  // Caption sample: the first words of the prompt once there are some.
  const typed = draft.prompt.trim().split(/\s+/).filter(Boolean).slice(0, 5);
  const words = typed.length >= 2 ? typed.map(word => word.length > 14 ? word.slice(0, 13) + '…' : word) : SAMPLE_WORDS;
  const active = useActiveWord(words.length, draft.subtitles);

  // What this picture is, in relation to what the render will produce.
  const offline = Boolean(meta?.offline);
  const bundled = offline && isBundledDemo(draft);
  const sample = bundled
    ? { tag: 'Bundled demo art', note: 'The Last Orbit uses three original stills, a scripted story and local narration.' }
    : offline
      ? { tag: 'Style reference', note: 'Switch styles to compare the artwork. Only the sample includes illustrated scenes.' }
      : { tag: 'Style reference', note: "This image previews the framing. Your selected image provider supplies the final scenes." };

  const facts = [
    `${FORMAT_NAMES[format.key] ?? format.key} ${format.key}`,
    `${format.width}×${format.height}`,
    `${draft.targetSeconds}s`,
    LANGUAGES.find((l) => l.key === draft.language)?.label ?? draft.language,
    `${VOICES.find((v) => v.key === draft.voiceGender)?.label ?? draft.voiceGender} voice`,
    draft.subtitles ? 'Captions on' : 'No captions',
  ];

  return (
    <section className="panel preview" aria-label="Format and style preview">
      <div className="panel-head">
        <h2>Preview</h2>
        <span className="preview-head-tags">
          <span className={`badge ${bundled ? 'badge-warn' : ''}`}>{sample.tag}</span>
        </span>
      </div>

      <div className="preview-stage">
        <figure className={`frame frame-${format.key.replace(':', '-')}`}>
          {/* Keyed so a style change swaps the picture instead of morphing it. */}
          <img key={`${style.key}-${format.key}`} src={stylePreviewArt(style.key, format.key)}
            alt={`Reference image for the ${style.label} style.`} />

          <div className="frame-guides" aria-hidden="true">
            <span className="guide-third guide-v1" /><span className="guide-third guide-v2" />
            <span className="guide-third guide-h1" /><span className="guide-third guide-h2" />
            <span className="guide-safe" />
            <span className="tick tick-tl" /><span className="tick tick-tr" />
            <span className="tick tick-bl" /><span className="tick tick-br" />
            <span className="frame-tag frame-tag-l">{style.label}</span>
            <span className="frame-tag frame-tag-r">{format.key}</span>
          </div>

          {draft.subtitles && (
            <p className="frame-caption" aria-hidden="true">
              {words.map((word, i) => (
                <span key={`${word}-${i}`} className={i === active ? 'is-active' : ''}>{word}</span>
              ))}
            </p>
          )}
        </figure>
      </div>

      <div className="preview-foot">
        <p className="preview-style"><strong>{style.label}</strong>{style.blurb && <span> · {style.blurb}</span>}</p>
        <ul className="preview-facts">
          {facts.map((fact) => <li key={fact}>{fact}</li>)}
        </ul>
        <p className="hint">{sample.note}</p>
      </div>
    </section>
  );
}
