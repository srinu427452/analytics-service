
require('dotenv').config();
const { Worker } = require('bullmq');
const { connection, QUEUE_NAME } = require('../common/queue');
const db = require('../common/db');
const logger = require('../common/logger');

const CONCURRENCY = process.env.WORKER_CONCURRENCY ? Number(process.env.WORKER_CONCURRENCY) : 5;

const worker = new Worker(
  QUEUE_NAME,
  // processor function: runs for each job
  async (job) => {
    const event = job.data;
    // Basic sanity checks (defensive)
    if (!event || !event.site_id || !event.event_type || !event.timestamp) {
      logger.warn('Skipping invalid job %s', job.id);
      throw new Error('Invalid event payload');
    }

    // Convert timestamp to timestamptz; let Postgres handle parsing via parameterized query
    const insertQuery = `
      INSERT INTO events (site_id, event_type, path, user_id, occurred_at)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING id
    `;

    // Note: parameterized queries avoid SQL injection
    const params = [
      event.site_id,
      event.event_type,
      event.path || null,
      event.user_id || null,
      event.timestamp
    ];

    try {
      const result = await db.query(insertQuery, params);
      logger.debug('Inserted event id=%s from job=%s', result.rows[0].id, job.id);
      return { insertedId: result.rows[0].id };
    } catch (err) {
      logger.error('DB write failed for job=%s: %o', job.id, err);
      // Throw to allow retry by BullMQ depending on retry policy (default: job fails)
      throw err;
    }
  },
  { connection, concurrency: CONCURRENCY }
);

// error handling and logging
worker.on('completed', (job) => {
  logger.debug('Job completed %s', job.id);
});

worker.on('failed', (job, err) => {
  logger.error('Job failed id=%s error=%o', job.id, err);
});

worker.on('error', (err) => {
  logger.error('Worker error: %o', err);
});

logger.info(`Processor worker started with concurrency=${CONCURRENCY}`);
