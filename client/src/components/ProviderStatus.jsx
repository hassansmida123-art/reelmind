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
    <div className="card providers-card">
      <h3>Providers</h3>
      <p className="hint">Each stage tries its chain left to right and falls through on failure.</p>

      <table>
        <tbody>
          {rows.map(([label, list, chain]) => {
            const active = chain.filter((n) => list.find((p) => p.name === n)?.configured);
            const willUse = active[0] ?? 'none';
            return (
              <tr key={label}>
                <th>{label}</th>
                <td>
                  {chain.map((name) => {
                    const p = list.find((x) => x.name === name);
                    const ok = p?.configured;
                    return (
                      <span key={name} className={`pill ${ok ? 'pill-ok' : 'pill-off'}`} title={ok ? 'ready' : 'no credentials'}>
                        {name}
                      </span>
                    );
                  })}
                </td>
                <td className="will-use">
                  → <code>{willUse}</code>
                  {willUse === 'mock' && <em> placeholder</em>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <p className="hint">
        ffmpeg: {meta.toolchain.ffmpeg ? <span className="ok">detected</span> : <span className="bad">missing</span>}
      </p>
    </div>
  );
}
