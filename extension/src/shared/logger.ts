type Level = 'debug' | 'info' | 'warn' | 'error';

const ORDER: Record<Level, number> = { debug: 0, info: 1, warn: 2, error: 3 };

function readMinLevel(): Level {
  const fromGlobal = (globalThis as { KEENSENSE_LOG_LEVEL?: Level }).KEENSENSE_LOG_LEVEL;
  if (fromGlobal && fromGlobal in ORDER) return fromGlobal;
  return 'info';
}

export interface Logger {
  debug: (msg: string, ctx?: Record<string, unknown>) => void;
  info: (msg: string, ctx?: Record<string, unknown>) => void;
  warn: (msg: string, ctx?: Record<string, unknown>) => void;
  error: (msg: string, ctx?: Record<string, unknown>) => void;
}

export function createLogger(module: string): Logger {
  return {
    debug: (m, ctx) => emit('debug', module, m, ctx),
    info: (m, ctx) => emit('info', module, m, ctx),
    warn: (m, ctx) => emit('warn', module, m, ctx),
    error: (m, ctx) => emit('error', module, m, ctx),
  };
}

function emit(level: Level, module: string, msg: string, ctx?: Record<string, unknown>): void {
  if (ORDER[level] < ORDER[readMinLevel()]) return;
  const prefix = `[keensense:${module}]`;
  if (ctx) console[level](prefix, msg, ctx);
  else console[level](prefix, msg);
}
