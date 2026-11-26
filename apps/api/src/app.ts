import express from 'express';
import { routes } from './routes/index.js';

export function createApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json());
  app.use(routes);
  return app;
}
