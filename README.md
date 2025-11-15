# Analytics Service — README

---

## Project Overview

**Analytics Service** is a lightweight, production-oriented Node.js application that captures website analytics events with a focus on **very fast ingestion** and asynchronous processing. It’s designed to accept high-volume event traffic, enqueue events quickly so clients are not blocked, process and persist events in the background, and provide a reporting API that returns aggregated summaries.

**Main features**

* Fast `POST /event` ingestion endpoint that validates and **enqueues** events (returns immediately).
* Background **Processor** worker that consumes the queue and writes events to PostgreSQL.
* Reporting `GET /stats` endpoint that returns aggregated metrics:

  * `total_views` (page views)
  * `unique_users`
  * `top_paths` by views
* Uses Redis (BullMQ) as the queue and PostgreSQL as durable storage.
* Basic security (helmet), rate limiting, structured logging, and safe parameterized SQL.

---

## Installation Instructions (Prerequisites)

Before you begin, ensure you have the following installed:

* Node.js 18+ and `npm`
* Redis (v6+)
* PostgreSQL (12+)

Optional (recommended for local dev):

* `psql` CLI or a DB GUI (pgAdmin, TablePlus)
* `redis-cli`

Files included in the repo (single-folder layout):

```
.
├─ package.json
├─ .env.example
├─ README.md
├─ sql/schema.sql
└─ src/
   ├─ common/{db.js,queue.js,logger.js,validation.js}
   ├─ ingestion/server.js
   ├─ processor/worker.js
   └─ reporting/server.js
```

---

## Usage

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment

Copy `.env.example` → `.env` and set appropriate values:

```
PG_HOST=localhost
PG_PORT=5432
PG_DATABASE=analytics
PG_USER=analytics_user
PG_PASSWORD=strongpassword

REDIS_HOST=127.0.0.1
REDIS_PORT=6379

INGESTION_PORT=3000
REPORTING_PORT=3001

WORKER_CONCURRENCY=5
```

### 3. Prepare the database

Create the database and user, then run the schema:

Example (adjust credentials as needed):

```sql
-- run in psql or your DB client
CREATE DATABASE analytics;
CREATE USER analytics_user WITH PASSWORD 'strongpassword';
GRANT ALL PRIVILEGES ON DATABASE analytics TO analytics_user;
```

Then apply schema:

```bash
psql -h $PG_HOST -U analytics_user -d analytics -f sql/schema.sql
```

### 4. Start services

Open three terminals (or use a process manager / PM2 / systemd) and run:

**Ingestion API**

```bash
npm run start:ingestion
# or
node src/ingestion/server.js
```

**Reporting API**

```bash
npm run start:reporting
# or
node src/reporting/server.js
```

**Processor Worker**

```bash
npm run start:worker
# or
node src/processor/worker.js
```

You can also run all services with `npm run start:all` (requires `concurrently`).

---

## Contributing

Thanks for wanting to contribute! Please open issues or PRs and follow these guidelines:

* Fork the repo, create a feature branch, and open a PR to `main`.
* Keep changes scoped: ingestion, processor, or reporting changes should be in their respective folders.
* Add tests (or at least manual steps) for new behavior.
* Keep security in mind (no secrets in code, use env vars, parameterized SQL).

Below are important notes about design decisions and how the system is structured.

### Architecture Decision — asynchronous processing (the queue)

**What I implemented**

* **Queue**: Redis-backed queue using **BullMQ**.
* **Ingestion**: `POST /event` validates payload and **enqueues** a job into BullMQ. The endpoint awaits only the enqueue call and returns `202 Accepted` immediately.
* **Processor**: A long-running worker (`src/processor/worker.js`) consumes jobs from the queue and writes them to PostgreSQL.

**Why this approach**

* **Low latency for clients:** Writing to Redis is orders of magnitude faster than waiting for a DB write. Enqueue is the only blocking step — typically sub-millisecond to a few milliseconds.
* **Durability & reliability:** Redis (properly configured with AOF/RDB) plus retries in BullMQ gives resilience. Failed jobs can be retried or moved to a dead-letter list.
* **Scalability:** Workers can be scaled horizontally. Multiple ingestion instances can run behind a load balancer.
* **Separation of concerns:** The ingestion API is minimal and focused only on accepting and validating events. The worker handles heavy I/O (DB writes).
* **Operational flexibility:** The queue gives observability into backlog and allows you to prioritize or throttle processing.

**Alternatives considered**

* Kafka or SQS for larger systems with massive throughput and retention needs. For the scope of this project, BullMQ/Redis was chosen because it’s simple to run locally and matches the requirement for immediate enqueue + background processing.

---

### Database Schema

A single table stores events. The schema is intentionally simple and optimized for typical analytics queries.

**`events` table**

```
events
├─ id            BIGSERIAL PRIMARY KEY
├─ site_id       TEXT NOT NULL
├─ event_type    TEXT NOT NULL
├─ path          TEXT
├─ user_id       TEXT
├─ occurred_at   TIMESTAMPTZ NOT NULL   -- timestamp of the event
└─ created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
```

**Indexes**

* `idx_events_site_date` on `(site_id, date(occurred_at))` — speeds queries filtering by site + date.
* `idx_events_site_date_path` on `(site_id, date(occurred_at), path)` — helps top-path aggregations.
* `idx_events_site_date_user` on `(site_id, date(occurred_at)), user_id` — helps unique user counts.

**Notes**

* For very large datasets consider partitioning the `events` table by date (monthly/daily) and maintaining materialized daily aggregates for fast reporting.
* If `user_id` is sensitive, consider hashing or storing privacy-friendly identifiers.

---

### Setup Instructions — build & run entire system

1. **Start PostgreSQL & Redis**

   * Locally: use your OS packages or Docker.
   * Example Docker (not provided in repo by default):

     ```bash
     docker run -d --name pg -e POSTGRES_PASSWORD=strongpassword -p 5432:5432 postgres:14
     docker run -d --name redis -p 6379:6379 redis:6
     ```

2. **Install Node deps**

   ```bash
   npm install
   ```

3. **Create `.env`**

   ```bash
   cp .env.example .env
   # edit .env to match your credentials
   ```

4. **Create DB & run schema**

   ```bash
   psql -h $PG_HOST -U $PG_USER -c "CREATE DATABASE analytics;"
   psql -h $PG_HOST -U $PG_USER -d analytics -f sql/schema.sql
   ```

5. **Run services**

   * Start ingestion:

     ```bash
     npm run start:ingestion
     ```
   * Start reporting:

     ```bash
     npm run start:reporting
     ```
   * Start worker:

     ```bash
     npm run start:worker
     ```

6. **Verify health endpoints**

   * Ingestion: `GET http://localhost:3000/health`
   * Reporting: `GET http://localhost:3001/health`

---

### API Usage — example `curl` commands

**1) POST /event** — enqueue an event (returns `202 Accepted`)

```bash
curl -X POST "http://localhost:3000/event" \
  -H "Content-Type: application/json" \
  -d '{
    "site_id": "site-abc-123",
    "event_type": "page_view",
    "path": "/pricing",
    "user_id": "user-xyz-789",
    "timestamp": "2025-11-12T19:30:01Z"
  }'
```

Expected response:

```json
{ "status": "accepted" }
```

**2) GET /stats** — aggregated stats for a site and optional date

```bash
# with date (YYYY-MM-DD)
curl "http://localhost:3001/stats?site_id=site-abc-123&date=2025-11-12"

# without date (returns all-time aggregation)
curl "http://localhost:3001/stats?site_id=site-abc-123"
```

Typical response:

```json
{
  "site_id": "site-abc-123",
  "date": "2025-11-12",
  "total_views": 1450,
  "unique_users": 212,
  "top_paths": [
    { "path": "/pricing", "views": 700 },
    { "path": "/blog/post-1", "views": 500 },
    { "path": "/", "views": 250 }
  ]
}
```

---

