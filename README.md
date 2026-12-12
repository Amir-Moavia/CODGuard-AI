# CODGuard AI

CODGuard AI helps cash-on-delivery merchants verify orders, assess risk, answer customer questions from store knowledge, and route uncertain cases for human review.

The project includes a Node.js/Express API and a responsive React merchant dashboard. The backend owns authentication, database access, provider integrations, and business workflows; the browser communicates with the API and does not receive provider credentials.

## Features

- Merchant registration, login, and JWT-protected API access.
- Store-scoped order management, search, filtering, and pagination.
- Order risk assessment, verification status updates, and audit history.
- Customer conversation workflows with AI intent classification.
- Knowledge-grounded delivery and return policy answers, with safe abstention and escalation when evidence is insufficient.
- Store knowledge search with citations.
- A merchant dashboard with recent orders, metrics, and human-review views.

The frontend exposes only actions supported by the backend. Conversation-history retrieval, crawl controls, indexed-chunk listing, and settings updates are not currently available through the API.

## Architecture

| Area | Technology |
| --- | --- |
| Backend API | Node.js, Express, Mongoose, Zod |
| Database | MongoDB |
| Merchant dashboard | React, TypeScript, Vite, Tailwind CSS |
| Charts and icons | Recharts, Lucide React |
| Testing | Vitest, Supertest, Testing Library |
| AI and knowledge providers | Gemini and Olostep, configured on the backend only |

```text
CODGuard AI
├── backend/   Express API, authentication, order workflows, integrations
├── frontend/  React merchant dashboard
└── docs/      Deployment and staging guidance
```

## Prerequisites

- Node.js `^20.19.0` or `>=22.12.0`
- npm
- A MongoDB database dedicated to local development or staging

Do not point development or staging tests at a shared demo or production database.

## Run locally

### 1. Configure and start the backend

```sh
cd backend
npm ci
cp -n .env.example .env
npm run dev
```

Edit `backend/.env` locally with the appropriate values. `MONGO_URI` should point to an isolated development database. The API listens on port `5000` by default.

### 2. Configure and start the frontend

In another terminal:

```sh
cd frontend
npm ci
cp -n .env.example .env
npm run dev
```

The frontend defaults to `http://localhost:5000/api`. Set `VITE_API_BASE_URL` in `frontend/.env` if the backend uses another address. The development dashboard is served at `http://localhost:5173`.

`cp -n` avoids overwriting an existing `.env` file. Keep actual environment files out of source control; the checked-in `.env.example` files contain placeholders only.

## Environment configuration

### Backend

| Variable | Purpose |
| --- | --- |
| `PORT` | API port; defaults to `5000` locally. |
| `NODE_ENV` | Runtime environment (`development`, `test`, or `production`). |
| `CLIENT_URL` | Exact frontend origin allowed by CORS. Production requires HTTPS. |
| `MONGO_URI` | MongoDB connection string. Use a separate database for each environment. |
| `JWT_SECRET` | Signs authentication tokens. Production requires a unique strong secret; the development fallback is not for deployment. |
| `JWT_EXPIRES_IN` | Token lifetime; defaults to `7d`. |
| `LLM_PROVIDER`, `LLM_API_KEY`, `GEMINI_API_KEY`, `GEMINI_MODEL` | Backend-only LLM configuration. Provider credentials are optional unless the corresponding AI workflow is enabled. |
| `OLOSTEP_API_KEY` | Backend-only key for authorized Olostep knowledge ingestion. |
| `ALLOW_SYNTHETIC_TEST_PHONE` | Development-only test phone support; keep `false` outside development. |
| `WHATSAPP_MODE` | WhatsApp integration mode; defaults to `SIMULATOR`. |

### Frontend

| Variable | Purpose |
| --- | --- |
| `VITE_API_BASE_URL` | API base URL compiled into the frontend. Use an HTTPS API URL or same-origin `/api` in production. Never put secrets in `VITE_` variables. |

Keep database credentials, JWT secrets, and AI provider keys in backend environment configuration or a hosting provider's secret manager. Never commit real `.env` files.

## API overview

All API routes are under `/api`.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Liveness check. |
| `GET` | `/api/ready` | Readiness check; returns `503` until MongoDB is connected. |
| `POST` | `/api/auth/register` | Register a merchant. |
| `POST` | `/api/auth/login` | Authenticate a merchant. |
| `GET` | `/api/auth/me` | Return the authenticated merchant session. |
| `GET`, `POST` | `/api/orders` | List or create orders for the authenticated store. |
| `GET` | `/api/orders/:orderId` | Retrieve an order. |
| `PATCH` | `/api/orders/:orderId/status` | Update a supported order status. |
| `POST` | `/api/orders/:orderId/conversation` | Process a customer message for an order. |
| `GET` | `/api/stores/current/knowledge/search` | Search knowledge for the authenticated store. |

Protected routes require a JWT Bearer token. Store access is scoped to the authenticated merchant.

## Tests and builds

Backend:

```sh
cd backend
npm test
```

Frontend:

```sh
cd frontend
npm test
npm run typecheck
npm run build
```

For a production frontend build, configure `VITE_API_BASE_URL` as an HTTPS API URL or `/api` for a same-origin deployment.

## Deployment

Staging and deployment prerequisites, hosting recommendations, environment configuration, CORS, and health checks are documented in [docs/deployment.md](docs/deployment.md). Do not deploy until a separate staging database and production-grade secrets have been configured.

## Security

- `.env`, `.env.*`, private keys, and credential files are excluded by `.gitignore`; `.example` templates remain trackable.
- Keep provider API keys and MongoDB credentials on the backend only.
- Use a unique database and least-privilege database user for each environment.
- Configure production CORS with the exact HTTPS frontend origin; do not use wildcard origins.
- Never paste credentials into source code, documentation, issues, or chat.
