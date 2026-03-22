import { serve } from '@hono/node-server';
import { app } from './api/server.js';
import { createLogger } from './core/logger.js';

const PORT = parseInt(process.env['PORT'] ?? '3000', 10);
const logger = createLogger('server_start');

serve({ fetch: app.fetch, port: PORT }, () => {
  logger.info('LightClaw server started', { port: PORT });

  console.log(`
╔══════════════════════════════════════════╗
║          🐾  LightClaw  v0.1.0           ║
╠══════════════════════════════════════════╣
║  POST  /run     Submit a task            ║
║  GET   /health  Health check             ║
╠══════════════════════════════════════════╣
║  Server → http://localhost:${PORT}          ║
╚══════════════════════════════════════════╝
  `);
});
