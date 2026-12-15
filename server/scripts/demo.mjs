// Use the same isolated server as the browser tests. No demo password,
// database name or signing key is reused across runs.
import { startServer } from './isolatedServer.js';

const server = await startServer({ worker: true, classroom: true, authAttemptsPerMinute: 20 });
console.log(`
ReelMind classroom demo    ${server.base}
Admin email               ${server.secrets.adminEmail}
Temporary password        ${server.secrets.adminPassword}

Create a separate account for the student role.
Choose “The last orbit” for the bundled 15-second storyboard.
Offline demo only. Download your MP4 before stopping.
Ctrl+C discards this session's accounts and renders.
`);

let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  await server.stop();
}
process.on('SIGINT', close);
process.on('SIGTERM', close);
