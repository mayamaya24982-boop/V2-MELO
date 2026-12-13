import pino from 'pino';

export type Logger = pino.Logger;

let rootLogger: Logger | null = null;

export function createLogger(level: string): Logger {
  rootLogger = pino({
    level,
    base: { service: 'melo-bot' },
    redact: {
      paths: [
        'token',
        'authorization',
        'password',
        '*.token',
        '*.password',
        '*.authorization',
        'headers.authorization',
        'headers.cookie'
      ],
      censor: '[redacted]'
    },
    formatters: {
      level: (label) => ({ level: label })
    },
    timestamp: pino.stdTimeFunctions.isoTime
  });
  return rootLogger;
}

export function getLogger(name?: string): Logger {
  if (!rootLogger) {
    rootLogger = pino({ level: process.env.LOG_LEVEL ?? 'info', base: { service: 'melo-bot' } });
  }
  return name ? rootLogger.child({ module: name }) : rootLogger;
}

/** Format a duration for log lines. */
export function msLabel(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(1)}s`;
}
