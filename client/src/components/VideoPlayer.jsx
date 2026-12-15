import { Download } from 'lucide-react';
import { formatBytes, formatDuration } from '../api/client.js';

export default function VideoPlayer({ video }) {
  if (!video?.videoUrl) return null;

  return (
    <section className="panel player" aria-label="Finished video">
      <div className="player-stage">
        <div className={`player-frame frame-${video.format.replace(':', '-')}`}>
          <video src={video.videoUrl} poster={video.thumbnailUrl ?? undefined} controls playsInline />
        </div>
      </div>

      <div className="player-meta">
        <h3>{video.title}</h3>
        <dl className="meta-grid">
          <div><dt>Length</dt><dd>{formatDuration(video.durationSec)}</dd></div>
          <div><dt>Format</dt><dd>{video.format}</dd></div>
          <div><dt>Style</dt><dd>{video.style ?? '—'}</dd></div>
          <div><dt>Scenes</dt><dd>{video.scenes.length}</dd></div>
          <div><dt>Size</dt><dd>{formatBytes(video.sizeBytes)}</dd></div>
        </dl>

        <p className="providers-line">
          script <code>{video.scriptProvider}</code>
          {video.scenes[0] && (
            <>
              {' · '}images <code>{video.scenes[0].imageProvider}</code>
              {' · '}voice <code>{video.scenes[0].voiceProvider}</code>
            </>
          )}
        </p>

        <a className="btn btn-primary" href={video.videoUrl} download={`${video.title || 'reelmind'}.mp4`}>
          <Download size={15} aria-hidden="true" /> Download MP4
        </a>
      </div>
    </section>
  );
}
