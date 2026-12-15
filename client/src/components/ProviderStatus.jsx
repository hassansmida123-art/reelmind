/**
 * Shows which provider each stage will actually use. Without this it is
 * easy to spend an afternoon wondering why every render looks like a
 * placeholder when the real answer is "no API key is set".
 */
export default function ProviderStatus({ meta }) {
  if (!meta) return null;

  const rows = [
    ['Script', meta.providers.script, meta.chains.script],
    ['Images', meta.providers.image, meta.chains.image],
    ['Voice', meta.providers.voice, meta.chains.voice],
  ];

  return (
    <div className="providers">
      <p className="hint">Each stage tries its chain left to right and falls through on failure.</p>

      <dl className="provider-rows">
        {rows.map(([label, list, chain]) => {
          const active = chain.filter((n) => list.find((p) => p.name === n)?.configured);
          const willUse = active[0] ?? 'none';
          return (
            <div key={label} className="provider-row">
              <dt>{label}</dt>
              <dd>
                <span className="pills">
                  {chain.map((name) => {
                    const ok = list.find((x) => x.name === name)?.configured;
                    return (
                      <span key={name} className={`pill ${ok ? 'pill-ok' : 'pill-off'}`}
                        title={ok ? 'ready' : 'no credentials'}>
                        {name}<span className="sr-only">{ok ? ' (ready)' : ' (no credentials)'}</span>
                      </span>
                    );
                  })}
                </span>
                <span className="will-use">
                  uses <code>{willUse}</code>{willUse === 'mock' && ' (placeholder)'}
                </span>
              </dd>
            </div>
          );
        })}
      </dl>

      <p className="hint">
        ffmpeg: {meta.toolchain.ffmpeg ? <span className="ok">detected</span> : <span className="bad">missing</span>}
      </p>
    </div>
  );
}
