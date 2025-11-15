// src/common/queue.js
// Sets up BullMQ queue (Redis-backed). We expose helper to enqueue.
const { Queue, Worker, QueueScheduler } = require('bullmq');
const IORedis = require('ioredis');
const logger = require('./logger');

const connection = new IORedis({
  host: process.env.REDIS_HOST || '127.0.0.1',
  port: process.env.REDIS_PORT ? Number(process.env.REDIS_PORT) : 6379,
  password: process.env.REDIS_PASSWORD || undefined,
  maxRetriesPerRequest: null
});

const QUEUE_NAME = process.env.EVENT_QUEUE_NAME || 'events-queue';

const queue = new Queue(QUEUE_NAME, { connection });
// QueueScheduler ensures stalled jobs are reprocessed
const queueScheduler = new QueueScheduler(QUEUE_NAME, { connection });

module.exports = {
  queue,
  connection,
  QUEUE_NAME,
  Queue,
  Worker,
  QueueScheduler
};
