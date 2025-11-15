
require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const morgan = require('morgan');
const logger = require('../common/logger');
const { queue } = require('../common/queue');
const { eventSchema } = require('../common/validation');

const PORT = process.env.INGESTION_PORT || 3000;

const app = express();

// Middlewares
app.use(helmet());
app.use(express.json({ limit: '100kb' })); // ensure request body limit
app.use(morgan('combined', { stream: { write: (msg) => logger.info(msg.trim()) } }));

// Basic rate limiter (tweak for your use case)
const limiter = rateLimit({
  windowMs: 10 * 1000, // 10 seconds
  max: 200 // allow 200 requests per 10s per IP by default — adapt per infra
});
app.use(limiter);

// POST /event - very fast path
app.post('/event', async (req, res) => {
  try {
    // Validate quickly with Joi (synchronous-ish)
    const { error, value } = eventSchema.validate(req.body, { convert: true });
    if (error) {
      logger.warn('Invalid event payload: %s', error.message);
      return res.status(400).json({ error: 'Invalid payload', details: error.message });
    }

    // Prepare event object for queue
    const event = {
      site_id: value.site_id,
      event_type: value.event_type,
      path: value.path,
      user_id: value.user_id,
      timestamp: value.timestamp // keep ISO string; worker will parse
    };

    // Put into queue. This is asynchronous and fast.
    // We don't await DB operations here — only await queue.add to ensure enqueued (but BullMQ enqueue is fast).
    await queue.add('ingest-event', event, {
      removeOnComplete: true,
      removeOnFail: { count: 1000 }
    });

    // Immediately respond success (202 Accepted)
    return res.status(202).json({ status: 'accepted' });
  } catch (err) {
    // Unexpected server error — return 500
    logger.error('Error enqueuing event: %o', err);
    return res.status(500).json({ error: 'internal_server_error' });
  }
});

// Health check
app.get('/health', (req, res) => res.json({ status: 'ok', service: 'ingestion' }));

app.listen(PORT, () => {
  logger.info(`Ingestion service listening on port ${PORT}`);
});
