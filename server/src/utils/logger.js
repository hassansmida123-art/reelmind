const COLORS = { info: '\x1b[36m', ok: '\x1b[32m', warn: '\x1b[33m', error: '\x1b[31m', dim: '\x1b[90m' };
const RESET = '\x1b[0m';

const stamp = () => new Date().toISOString().slice(11, 19);

const emit = (level, tag, msg, extra) => {
  const color = COLORS[level] ?? '';
  const line = `${COLORS.dim}${stamp()}${RESET} ${color}${level.toUpperCase().padEnd(5)}${RESET} ${COLORS.dim}[${tag}]${RESET} ${msg}`;
  console.log(line);
  if (extra !== undefined) console.log(`${COLORS.dim}      ${JSON.stringify(extra)}${RESET}`);
};

export const makeLogger = (tag) => ({
  info: (m, e) => emit('info', tag, m, e),
  ok: (m, e) => emit('ok', tag, m, e),
  warn: (m, e) => emit('warn', tag, m, e),
  error: (m, e) => emit('error', tag, m, e),
});

export const logger = makeLogger('app');
