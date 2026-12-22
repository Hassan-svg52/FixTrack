import http from 'node:http';
import { env } from './config/env.js';
import { connectDB, disconnectDB } from './config/db.js';
import { logger } from './config/logger.js';
import { connectRedis, disconnectRedis } from './config/redis.js';
import { createApp } from './app.js';
import { startAppointmentScheduler, stopAppointmentScheduler } from './jobs/appointmentScheduler.js';
import { initSockets } from './sockets/index.js';

async function main() {
  await connectDB();
  await connectRedis();

  const app = createApp();
  const server = http.createServer(app);
  const io = initSockets(server);
  startAppointmentScheduler();

  server.listen(env.PORT, () => logger.info(`FixTrack API listening on http://localhost:${env.PORT}`));

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Shutting down gracefully');
    stopAppointmentScheduler();
    io.close();
    server.close(async () => {
      await Promise.allSettled([disconnectDB(), disconnectRedis()]);
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('unhandledRejection', (reason) => logger.error({ reason }, 'Unhandled promise rejection'));
}

main().catch((err) => {
  logger.fatal({ err }, 'Failed to start FixTrack API');
  process.exit(1);
});
