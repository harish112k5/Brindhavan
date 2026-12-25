import { createApp } from './app.js';
import { env } from './config/env.js';
import { prisma } from './config/db.js';
import { startBackgroundJobs, stopBackgroundJobs } from './jobs/scheduler.js';

const app = createApp();
const port = Number(process.env.PORT || env.API_PORT);
const server = app.listen(port, '0.0.0.0', () => {
  console.log(`Brindhavan API listening on http://0.0.0.0:${port}${env.API_PREFIX}`);
  console.log(`Swagger docs at http://0.0.0.0:${port}/api/docs`);
  startBackgroundJobs();
});

async function shutdown(signal: string) {
  console.log(`Received ${signal}, shutting down gracefully...`);
  stopBackgroundJobs();
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
