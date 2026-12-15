export default function SceneList({ scenes }) {
  if (!scenes?.length) return null;

  return (
    <section className="panel scene-list" aria-label="Scenes">
      <div className="panel-head">
        <h3>Scenes</h3>
        <span className="mono-label">{scenes.length} total</span>
      </div>
      <ol>
        {scenes.map((s) => (
          <li key={s.index} className="scene">
            <div className="scene-thumb">
              {s.imageUrl
                ? <img src={s.imageUrl} alt={`Scene ${s.index + 1}`} loading="lazy" />
                : <span className="mono-label">Pending</span>}
            </div>
            <div className="scene-body">
              <p className="scene-meta">
                <span className="mono-label">Scene {String(s.index + 1).padStart(2, '0')}</span>
                <span className="mono-label">{s.durationSec ? `${s.durationSec.toFixed(1)}s` : 'pending'}</span>
              </p>
              <p className="narration">{s.narration}</p>
              <p className="image-prompt">{s.imagePrompt}</p>
              {s.audioUrl && <audio src={s.audioUrl} controls preload="none" aria-label={`Narration for scene ${s.index + 1}`} />}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
