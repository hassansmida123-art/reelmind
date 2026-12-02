import { formatBytes, formatDuration } from '../api/client.js';

export default function VideoPlayer({ video }) {
  if (!video?.videoUrl) return null;

  return (
    <div className="card player">
      <div className={`player-frame frame-${video.format.replace(':', '-')}`}>
        <video src={video.videoUrl} poster={video.thumbnailUrl ?? undefined} controls playsInline />
      </div>

      <div className="player-meta">
        <h3>{video.title}</h3>
        <dl className="meta-grid">
          <div><dt>Length</dt><dd>{formatDuration(video.durationSec)}</dd></div>
          <div><dt>Format</dt><dd>{video.format}</dd></div>
          <div><dt>Size</dt><dd>{formatBytes(video.sizeBytes)}</dd></div>
          <div><dt>Scenes</dt><dd>{video.scenes.length}</dd></div>
        </dl>

        <p className="providers">
          script <code>{video.scriptProvider}</code>
          {video.scenes[0] && (
            <>
              {' · '}images <code>{video.scenes[0].imageProvider}</code>
              {' · '}voice <code>{video.scenes[0].voiceProvider}</code>
            </>
          )}
        </p>

        <a className="btn" href={video.videoUrl} download={`${video.title || 'reelmind'}.mp4`}>
          Download MP4
        </a>
      </div>
    </div>
  );
}
