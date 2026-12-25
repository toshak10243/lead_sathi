import express from 'express';
import cors from 'cors';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import webhooks, { processMetaBody } from './routes/webhooks.js';
import { crmCallbacks } from './routes/integrations.js';
import { startInboundWorker } from './services/inbound.js';
import { startIntentWorker } from './services/intent-jobs.js';
import auth, { browserWriteGuard } from './routes/auth.js';
import api from './routes/api.js';
import widget from './routes/widget.js';
import { startFollowups } from './services/followups.js';
import { startSalesAlerts } from './services/sales.js';
import { startJobAlerts } from './services/job-alerts.js';
import { startRetention } from './services/privacy.js';

import helmet from 'helmet';
import { logger, requestLogger } from './services/logger.js';
import { pool } from './db.js';
import { aiQueue } from './services/queue.js';
import { startCrmWorker } from './services/crm.js';
import { apiLimiter, publicLimiter } from './middleware/rateLimiter.js';

const app = express();
const dir = path.dirname(fileURLToPath(import.meta.url));

// Trust proxy for Nginx / Cloudflare to read real client IP for rate limiting
app.set('trust proxy', 1);

// Enterprise Security Headers via Helmet (allow chat widget embed iframes/scripts)
app.use(helmet({
  contentSecurityPolicy: false, // Allows cross-origin widget script embedding
  crossOriginEmbedderPolicy: false,
}));

// The mapped JSON can be larger than the accepted 5 MB CSV.
app.use('/api/leads/import', express.json({ limit: '12mb' }));
app.use('/api/media/products/import', express.json({ limit: '6mb' }));
// keep the raw body — needed to verify Meta's webhook signature
app.use(express.json({ limit: '2mb', verify: (req, _res, buf) => { req.rawBody = buf; } }));

app.use(requestLogger);

// Rate limiters & routes
app.use('/widget', cors(), publicLimiter, widget);                          // public: any website
app.use('/widget.js', cors(), express.static(path.join(dir, '../public/widget.js')));
app.use('/webhooks/crm', publicLimiter, crmCallbacks);
app.use('/webhooks', publicLimiter, webhooks);                              // public: Meta only (signature checked)
app.use('/auth', cors({ origin: config.clientUrl, credentials: true }), browserWriteGuard, auth);
app.use('/api', cors({ origin: config.clientUrl, credentials: true }), apiLimiter, browserWriteGuard, api);



// Enterprise Health Probes (Kubernetes & Load-Balancer compliant)
app.get('/healthz', (_req, res) => res.json({ status: 'live', uptime: process.uptime() }));

app.get('/readyz', async (_req, res) => {
  try {
    await pool.query('SELECT 1 FROM crm_deliveries LIMIT 0');
    await pool.query('SELECT 1 FROM inbound_jobs LIMIT 0');
    await pool.query('SELECT 1 FROM intent_jobs LIMIT 0');
    res.json({
      status: 'ready',
      database: 'connected',
      queues: {
        inbound: (await pool.query("SELECT status,count(*)::int AS count FROM inbound_jobs GROUP BY status")).rows,
        intent: (await pool.query("SELECT status,count(*)::int AS count FROM intent_jobs GROUP BY status")).rows,
        crm: (await pool.query("SELECT status,count(*)::int AS count FROM crm_deliveries GROUP BY status")).rows,
        ai: aiQueue.getMetrics(),
      },
      memory: process.memoryUsage(),
      uptime: process.uptime(),
    });
  } catch (err) {
    logger.error('Readiness probe failed', { error: err.message });
    res.status(503).json({ status: 'unready', error: err.message });
  }
});

app.get('/health', (_req, res) => res.json({ ok: true }));

// optional: serve the built React app from the same server
const clientDist = path.join(dir, '../../client/dist');
app.use(express.static(clientDist));
app.get(/^\/(?!api|auth|webhooks|widget|health|ready).*/, (_req, res, next) => res.sendFile(path.join(clientDist, 'index.html'), err => err && next()));

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  logger.error('Request failed', { traceId: req.traceId, code: err.code || err.name });
  const status = err.status || (err.code === '22P02' ? 400 : err.code === '23505' ? 409 : 500);
  res.status(status).json({ error: status === 500 ? 'Something went wrong. Please try again.' : status === 409 ? 'This record already exists.' : 'Invalid request.' });
});

const stopInbound = process.env.NODE_ENV === 'test' ? () => {} : startInboundWorker(processMetaBody);
const stopIntent = process.env.NODE_ENV === 'test' ? () => {} : startIntentWorker();
const stopCrm = process.env.NODE_ENV === 'test' ? () => {} : startCrmWorker();
const stopFollowups = process.env.NODE_ENV === 'test' ? () => {} : startFollowups();
const stopSales = process.env.NODE_ENV === 'test' ? () => {} : startSalesAlerts();
const stopJobAlerts = process.env.NODE_ENV === 'test' ? () => {} : startJobAlerts();
const stopRetention = process.env.NODE_ENV === 'test' ? () => {} : startRetention();
export const server = app.listen(config.port, () => {
  logger.info(`LeadSathi Enterprise Server live on port :${config.port}`);
  logger.info(`Meta webhook URL → ${config.publicUrl}/webhooks/meta`);
});

async function shutdown() {
  stopInbound(); stopIntent(); stopCrm(); stopFollowups(); stopJobAlerts(); stopRetention(); stopSales();
  server.close();
  await pool.end();
  process.exit(0);
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
