import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import cors from 'cors';

import { config, ensureDataDir, SOSO_DIR } from './config.js';
import { router } from './routes.js';
import { startAutonomy, stopAutonomy } from './autonomy.js';
import { stats, dbFilePath } from './db.js';
import { initVectorTables, backfillEmbeddings } from './rag.js';
import { initWebSocketServer } from './websocket.js';
import { initThreadTables } from './threads.js';
import { initAlertTables, scheduleProactiveChecks } from './alerts.js';
import { initEventStoreTables } from './eventstore.js';
import { shutdownWorkers } from './workerpool.js';

ensureDataDir();

// Initialize vector tables for RAG
initVectorTables().catch(console.error);

// Initialize thread tables
initThreadTables();

// Initialize alert tables
initAlertTables();

// Initialize event store tables
initEventStoreTables();

// Backfill embeddings in background (non-blocking)
setTimeout(() => {
  backfillEmbeddings().catch(console.error);
}, 5000);

// Schedule proactive checks (every 5 minutes)
scheduleProactiveChecks(5 * 60 * 1000).unref();

const app = express();

app.use(cors());
app.use(express.json({ limit: '30mb' }));

app.get('/api/health', (req, res) => {
  res.json({ ok: true, service: 'soso', memory: stats() });
});

app.use('/api', router);

// Serve the built frontend when it exists (production / single-process mode).
const webDist = path.join(SOSO_DIR, 'web', 'dist');
if (fs.existsSync(webDist)) {
  app.use(express.static(webDist));
  app.get(/^(?!\/api).*/, (req, res) => {
    res.sendFile(path.join(webDist, 'index.html'));
  });
}

const server = app.listen(config.port, config.host, () => {
  const url = `http://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${config.port}`;
  console.log(`\n  Soso is awake on ${url}`);
  console.log(`  Memory bank: ${dbFilePath()}`);
  console.log(`  Brain: ${process.env.LLM_PROVIDER || 'auto'} | Autonomy every ${config.autonomyIntervalMin} min\n`);
  startAutonomy();
});

// Initialize WebSocket server for real-time updates
initWebSocketServer(server);

function shutdown(signal) {
  console.log(`\n  ${signal} — Soso is going to sleep.`);
  stopAutonomy();
  shutdownWorkers().catch(console.error);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
