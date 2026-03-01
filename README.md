# UGC Video Builder — Backend API

Production-grade NestJS backend for a SaaS UGC video builder platform.

## Tech Stack
- **Runtime:** Node.js + NestJS
- **Database:** PostgreSQL + Drizzle ORM
- **Cache/Queue:** Redis + BullMQ
- **Storage:** AWS S3 / MinIO (local)
- **Auth:** JWT + Refresh Tokens + Google OAuth
- **Billing:** Stripe
- **AI:** OpenAI + ElevenLabs
- **Video:** FFmpeg

---

## Quick Start (Local Development)

### Prerequisites
- Docker & Docker Compose
- Node.js 20+

### 1. Clone and configure
```bash
cp .env.example .env
# Edit .env with your API keys (Stripe, OpenAI, ElevenLabs, Google OAuth)
```

### 2. Start all services
```bash
docker compose up -d
```

### 3. Install dependencies
```bash
npm install
```

### 4. Generate and run migrations
```bash
npm run db:generate   # generates SQL from schema.ts
npm run db:migrate    # applies migrations to database
npm run db:seed       # seeds plans + admin user
```

### 5. Start the API
```bash
npm run start:dev
```

### 6. Start the worker (separate terminal)
```bash
npm run start:worker
```

### Access Points
| Service | URL |
|---------|-----|
| API | http://localhost:3000 |
| Swagger Docs | http://localhost:3000/api/docs |
| BullMQ Board | http://localhost:3000/admin/queues |
| Adminer (DB) | http://localhost:8080 |
| MinIO Console | http://localhost:9001 (admin/adminpass) |
| MailHog | http://localhost:8025 |

---

## Project Structure

```
src/
├── main.ts                     # Bootstrap + global middleware
├── app.module.ts               # Root module
├── config/
│   └── configuration.ts        # Typed env config
├── database/
│   ├── schema.ts               # Drizzle schema (all tables)
│   ├── database.module.ts      # DB connection pool
│   ├── migrate.ts              # Migration runner
│   ├── migrations/             # Generated SQL migrations
│   └── seeds/                  # Seed data
└── modules/
    ├── auth/                   # JWT, refresh tokens, Google OAuth
    ├── users/                  # User profiles
    ├── workspaces/             # Multi-tenant workspaces
    ├── projects/               # Video projects + versioning
    ├── media/                  # S3 upload orchestration
    ├── ai/                     # OpenAI + ElevenLabs
    ├── rendering/              # BullMQ render pipeline
    ├── billing/                # Stripe + webhook processor
    ├── credits/                # Credit deduction system
    ├── admin/                  # Admin dashboard
    ├── analytics/              # Usage events
    └── webhooks/               # Stripe + internal callbacks
```

---

## Database Commands

```bash
npm run db:generate   # Generate migrations from schema changes
npm run db:migrate    # Apply pending migrations
npm run db:push       # Push schema directly (dev only)
npm run db:studio     # Open Drizzle Studio (visual DB browser)
npm run db:seed       # Seed initial data
```

---

## API Authentication

All protected routes require:
```
Authorization: Bearer <accessToken>
```

Access tokens expire in **15 minutes**. Use the refresh endpoint to rotate:
```
POST /api/v1/auth/refresh
Cookie: refresh_token=<token>
```

Refresh tokens are stored as **httpOnly cookies** and rotated on every use.

---

## Credit System

| Action | Credits |
|--------|---------|
| Script generation | 2 |
| Script refinement | 1 |
| Voiceover (per min) | 5 |
| Image generation | 3 |
| Video render 720p | 10 |
| Video render 1080p | 20 |
| Video render 4K | 50 |

Credits are atomically reserved before job execution. Failed jobs trigger automatic refunds.

---

## Environment Variables

See `.env.example` for the complete list with descriptions.

**Required for core functionality:**
- `DATABASE_URL` — PostgreSQL connection string
- `REDIS_URL` — Redis connection string
- `JWT_ACCESS_SECRET` — Min 64 chars, random
- `JWT_REFRESH_SECRET` — Min 64 chars, different from access secret
- `STRIPE_SECRET_KEY` — Stripe API key
- `STRIPE_WEBHOOK_SECRET` — From Stripe webhook dashboard
- `OPENAI_API_KEY` — OpenAI API key
- `ELEVENLABS_API_KEY` — ElevenLabs API key
- `AWS_ACCESS_KEY_ID` + `AWS_SECRET_ACCESS_KEY` — AWS credentials

---

## Deployment

```bash
# Build production image
docker build -f infrastructure/docker/Dockerfile.api -t ugcbuilder-api .

# Run migrations before deployment
docker run --env-file .env ugcbuilder-api node dist/database/migrate.js
```

See `infrastructure/aws/` for ECS task definitions.
