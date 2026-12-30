import app from './app.js';
import { connectDB, disconnectDB } from './config/db.js';
import { env } from './config/env.js';
import { logger } from './utils/logger.js';
import { closeSharedBrowser, warmSharedBrowser } from '../worker/services/playwrightJobAutomator.js';

async function startServer() {
  await connectDB();
  logger.info('Connected to MongoDB');

  const server = app.listen(env.PORT, '0.0.0.0', () => {
    logger.info(`JobPilot AI API server running on http://0.0.0.0:${env.PORT}`);
    if (env.WARM_BROWSER_ON_START) {
      const warmTimer = setTimeout(() => {
        warmSharedBrowser().catch(() => {});
      }, 500);
      warmTimer.unref?.();
    }
  });

  const shutdown = async (signal) => {
    logger.info(`Received ${signal}, shutting down API server gracefully...`);
    await closeSharedBrowser().catch(() => {});
    server.close(async () => {
      await disconnectDB();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 8000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startServer().catch((err) => {
  logger.error('Failed to start JobPilot AI API server', { error: err.message });
  process.exit(1);
});
