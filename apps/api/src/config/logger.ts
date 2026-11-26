import pino from 'pino';
import { env } from './env.js';

// Never log document text or API keys.
export const logger = pino({
  level: env.LOG_LEVEL,
  redact: ['req.headers["x-api-key"]', 'req.headers.authorization'],
  ...(env.NODE_ENV === 'development'
    ? { transport: { target: 'pino-pretty', options: { colorize: true } } }
    : {}),
});
