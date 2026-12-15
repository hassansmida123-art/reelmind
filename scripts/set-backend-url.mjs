/**
 * Point the Vercel-hosted client at the backend running on this computer.
 *
 *   npm run vercel:backend -- https://something.trycloudflare.com
 *
 * Vercel forwards /api and /media to the address in client/vercel.json.
 * That address is the public URL of a tunnel to the local server, and a
 * free tunnel gets a new one every time it starts. This rewrites the two
 * lines that hold it; commit and push the file and Vercel redeploys.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const file = new URL('../client/vercel.json', import.meta.url);
const input = process.argv[2];

let backend;
try {
  backend = new URL(input);
} catch {
  backend = null;
}
if (!backend || backend.protocol !== 'https:' || backend.pathname !== '/' || backend.search || backend.hash) {
  console.error('Give the tunnel address, for example:\n  npm run vercel:backend -- https://something.trycloudflare.com');
  console.error('It must start with https:// and have nothing after the host name.');
  process.exit(1);
}

const config = JSON.parse(readFileSync(file, 'utf8'));
let changed = 0;
for (const rule of config.rewrites ?? []) {
  const forwarded = rule.source.match(/^\/(api|media)\/:path\*$/);
  if (!forwarded) continue;
  rule.destination = `${backend.origin}/${forwarded[1]}/:path*`;
  changed += 1;
}
if (changed !== 2) {
  console.error('client/vercel.json no longer has the /api and /media rules this script updates.');
  process.exit(1);
}

writeFileSync(file, JSON.stringify(config, null, 2).replace(/\{\n\s+"source": (.*),\n\s+"destination": (.*)\n\s+\}/g, '{ "source": $1, "destination": $2 }') + '\n');
console.log(`client/vercel.json now forwards /api and /media to ${backend.origin}`);
console.log('Commit and push client/vercel.json so Vercel redeploys with it.');
