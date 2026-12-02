export default function SceneList({ scenes }) {
  if (!scenes?.length) return null;

  return (
    <div className="card scene-list">
      <h3>Scenes</h3>
      <ol>
        {scenes.map((s) => (
          <li key={s.index} className="scene">
            {s.imageUrl
              ? <img src={s.imageUrl} alt={`scene ${s.index + 1}`} loading="lazy" />
              : <div className="scene-placeholder" />}
            <div className="scene-body">
              <p className="narration">{s.narration}</p>
              <p className="image-prompt">{s.imagePrompt}</p>
              <p className="scene-meta">
                {s.durationSec ? `${s.durationSec.toFixed(1)}s` : 'pending'}
                {s.audioUrl && <audio src={s.audioUrl} controls preload="none" />}
              </p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
