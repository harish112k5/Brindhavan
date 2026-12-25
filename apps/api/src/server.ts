import { createApp } from './app.js';
import { env } from './config/env.js';
import { prisma } from './config/db.js';
import { startBackgroundJobs, stopBackgroundJobs } from './jobs/scheduler.js';

const app = createApp();
const server = app.listen(env.API_PORT, () => {
  console.log(`Brindhavan API listening on http://localhost:${env.API_PORT}${env.API_PREFIX}`);
  console.log(`Swagger docs at http://localhost:${env.API_PORT}/api/docs`);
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
