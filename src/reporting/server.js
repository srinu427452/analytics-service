
require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const morgan = require('morgan');
const logger = require('../common/logger');
const db = require('../common/db');
const { statsQuerySchema } = require('../common/validation');

const PORT = process.env.REPORTING_PORT || 3001;

const app = express();
app.use(helmet());
app.use(express.json({ limit: '100kb' }));
app.use(morgan('combined', { stream: { write: (msg) => logger.info(msg.trim()) } }));

/**
 * GET /stats?site_id=...&date=YYYY-MM-DD
 */
app.get('/stats', async (req, res) => {
  try {
    // Validate query params
    const { error, value } = statsQuerySchema.validate(req.query, { convert: true });
    if (error) {
      logger.warn('Invalid stats query: %s', error.message);
      return res.status(400).json({ error: 'Invalid query', details: error.message });
    }

    const site_id = value.site_id;
    let date = value.date ? new Date(value.date) : null;

    // Build SQL filters
    let whereClauses = ['site_id = $1'];
    const params = [site_id];
    let paramIndex = 2;

    if (date) {
      // Only events that occurred on the provided date (UTC)
      // Use date(occurred_at) = $2
      whereClauses.push(`(date(occurred_at) = $${paramIndex})`);
      params.push(date.toISOString().slice(0, 10)); // YYYY-MM-DD
      paramIndex++;
    }

    const where = whereClauses.join(' AND ');

    // 1) total_views (count of page_view events). If you have other event types, filter by event_type.
    const totalViewsQuery = `
      SELECT COUNT(*)::int AS total_views
      FROM events
      WHERE ${where} AND event_type = 'page_view'
    `;

    // 2) unique_users
    const uniqueUsersQuery = `
      SELECT COUNT(DISTINCT user_id)::int AS unique_users
      FROM events
      WHERE ${where} AND user_id IS NOT NULL
    `;

    // 3) top_paths (paths with most views)
    const topPathsQuery = `
      SELECT path, COUNT(*)::int AS views
      FROM events
      WHERE ${where} AND event_type = 'page_view'
      GROUP BY path
      ORDER BY views DESC
      LIMIT 10
    `;

    // Execute in parallel
    const [totalRes, uniqueRes, topPathsRes] = await Promise.all([
      db.query(totalViewsQuery, params),
      db.query(uniqueUsersQuery, params),
      db.query(topPathsQuery, params)
    ]);

    const resp = {
      site_id,
      date: date ? date.toISOString().slice(0, 10) : null,
      total_views: totalRes.rows[0].total_views,
      unique_users: uniqueRes.rows[0].unique_users,
      top_paths: topPathsRes.rows.map(r => ({ path: r.path || '/', views: r.views }))
    };

    return res.json(resp);
  } catch (err) {
    logger.error('Reporting error: %o', err);
    return res.status(500).json({ error: 'internal_server_error' });
  }
});

app.get('/health', (req, res) => res.json({ status: 'ok', service: 'reporting' }));

app.listen(PORT, () => {
  logger.info(`Reporting service listening on port ${PORT}`);
});
