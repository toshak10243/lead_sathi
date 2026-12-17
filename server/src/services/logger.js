// Enterprise Structured JSON Logger with Correlation IDs
// Compatible with Datadog, Grafana Loki, AWS CloudWatch, and PM2 logs

const LOG_LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const CURRENT_LEVEL = process.env.LOG_LEVEL || (process.env.NODE_ENV === 'production' ? 'info' : 'debug');

function formatLog(level, message, meta = {}) {
  const timestamp = new Date().toISOString();
  const entry = {
    timestamp,
    level,
    message,
    pid: process.pid,
    service: 'leadsathi-backend',
    ...meta,
  };
  return JSON.stringify(entry);
}

export const logger = {
  debug(msg, meta) {
    if (LOG_LEVELS[CURRENT_LEVEL] <= LOG_LEVELS.debug) console.log(formatLog('DEBUG', msg, meta));
  },
  info(msg, meta) {
    if (LOG_LEVELS[CURRENT_LEVEL] <= LOG_LEVELS.info) console.log(formatLog('INFO', msg, meta));
  },
  warn(msg, meta) {
    if (LOG_LEVELS[CURRENT_LEVEL] <= LOG_LEVELS.warn) console.warn(formatLog('WARN', msg, meta));
  },
  error(msg, meta) {
    if (LOG_LEVELS[CURRENT_LEVEL] <= LOG_LEVELS.error) console.error(formatLog('ERROR', msg, meta));
  },
};

/**
 * Express Request Logger Middleware with Correlation Trace ID
 */
export function requestLogger(req, res, next) {
  const start = Date.now();
  const traceId = req.headers['x-request-id'] || `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  req.traceId = traceId;
  res.setHeader('x-request-id', traceId);

  res.on('finish', () => {
    const duration = Date.now() - start;
    const { method, ip } = req;
    const originalUrl = req.originalUrl.split('?')[0];
    const statusCode = res.statusCode;

    // Skip polling ping noise in production logs
    if (originalUrl === '/health' || originalUrl === '/healthz') return;

    logger.info(`${method} ${originalUrl} ${statusCode} (${duration}ms)`, {
      traceId,
      method,
      url: originalUrl,
      statusCode,
      durationMs: duration,
      ip: req.headers['x-forwarded-for'] || ip,
      userId: req.user?.uid || null,
      businessId: req.businessId || null,
    });
  });

  next();
}
