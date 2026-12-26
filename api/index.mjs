import { createApp } from '../apps/api/dist/app.js';

// Reuse Express app instance across warm Vercel Function invocations for lowest latency.
const app = createApp();

export default app;
