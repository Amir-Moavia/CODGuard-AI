# CODGuard AI

CODGuard AI is an AI-assisted order verification and merchant operations platform for cash-on-delivery (COD) commerce. It helps merchants review incoming orders, understand risk signals, answer customer questions from their own store content, and route uncertain cases to human review.

The project combines a Node.js and Express API with a React and TypeScript merchant dashboard. The backend owns authentication, data access, order workflows, risk assessment, and provider credentials; the browser communicates with the API and does not receive Gemini or Olostep keys.

## Problem Statement

COD gives customers a convenient way to buy without paying upfront, but it also leaves merchants exposed to costly failed deliveries. In Pakistan and other markets where COD is common, an order may be placed with no genuine intent to receive it, or with an incorrect or unreachable phone number. When a parcel is refused or cannot be delivered, the merchant may lose money on packaging, courier charges, and staff time.

Verification is often handled manually. Merchants must contact customers, resolve incomplete addresses, distinguish a legitimate question from a cancellation, and answer repeated questions about delivery, returns, and products. That work takes time, and it can be difficult to spot patterns such as repeat failed deliveries or duplicate orders while keeping legitimate customers moving through the process.

## Our Solution

CODGuard AI brings order review, rule-based risk signals, customer-message processing, and store knowledge into one merchant workflow. It can classify a message, apply supported order-status changes, and answer store questions only when retrieved store content supports the answer. Unclear or unsupported cases can be escalated for a merchant to review.

Risk scores are decision-support signals, not proof of fraud. CODGuard AI does not guarantee that every fraudulent order will be detected or that every order will be verified automatically.

## How CODGuard AI Works

1. **An order is submitted.** A merchant or connected system creates an order through the authenticated orders API. This repository does not include a checkout plugin or a direct ecommerce-platform integration.
2. **The backend assesses risk.** The order workflow validates customer and delivery details and calculates a rule-based score. Signals include an invalid or non-Pakistani phone number, an incomplete address, a high COD amount, a similar recent order, order velocity, and the customer's recorded return-to-origin (RTO) history.
3. **A customer message is processed.** An authenticated caller submits a message for an order. The backend uses the configured language model to classify intent, including confirmation, cancellation, address clarification, and questions. English, Urdu, and Roman Urdu are supported by the classification workflow.
4. **Store questions use retrieved evidence.** For a question, the backend searches knowledge belonging to that store. The configured model produces an answer only when the retrieved content supports it; citations are checked against the retrieved sources. If evidence is missing, invalid, or uncertain, the workflow abstains and can flag the order for human review.
5. **The merchant reviews outcomes.** The dashboard shows order metrics, recent orders, status and risk details, and orders marked for human review. Merchants can confirm or cancel eligible orders and inspect store knowledge search results.

Conversation processing is available through the backend API. The current dashboard does not submit customer messages or display persisted conversation history, and generated messages are not delivered through a live WhatsApp integration.

## Key Features

- Merchant registration, login, and JWT-protected, store-scoped API access.
- Order creation, listing, search, filtering, pagination, detail views, and status updates.
- Explainable rule-based risk levels with recorded reasons and order audit history.
- Customer-message intent classification and supported order workflow actions.
- Store-scoped knowledge retrieval and evidence-checked citations for supported answers.
- Escalation to a human-review status when the workflow cannot safely resolve a case.
- Merchant dashboard for order metrics, recent activity, review queue, and knowledge search.

## Screenshots

The following dashboard captures use demo data. Account email, customer details, addresses, and order identifiers have been redacted for public display.

### Operations dashboard

![CODGuard AI operations dashboard with order metrics, verification status, and risk distribution. Demo order details are redacted.](pics/readme-dashboard.png)

<details>
<summary>Order detail view</summary>

![Order detail page showing verification status, risk assessment, and audit history. Customer contact details and order identifiers are redacted.](pics/readme-order-details.png)

</details>

<details>
<summary>Human-review escalation view</summary>

![Order detail page showing an order marked for human review. Customer contact details and order identifiers are redacted.](pics/readme-human-review.png)

</details>

## Architecture

```mermaid
flowchart LR
    Merchant[Merchant] --> Dashboard[Merchant Dashboard<br/>React + TypeScript]
    Dashboard <-->|HTTPS REST API / JWT bearer token| API[Backend API<br/>Node.js + Express]
    OrderSource[Order or customer message<br/>submitted by an authenticated client] --> API

    API --> Orders[Order Management]
    API --> Conversations[Conversation Workflow]
    Orders --> Risk[Rule-based Risk Assessment]
    Orders --> DB[(MongoDB)]
    Risk --> DB
    Conversations --> LLM[Configured LLM<br/>Gemini by default; OpenAI supported]
    Conversations --> Retrieval[Store-scoped Knowledge Retrieval]
    Retrieval --> Chunks[(MongoDB Knowledge Chunks)]
    Conversations --> Review[Human Review Status]
    Review --> API

    Ingestion[Internal Knowledge Ingestion Service] --> Crawl[Olostep Crawl API]
    Crawl -->|Crawl pages and Retrieve content| Ingestion
    Ingestion --> Process[Normalize, chunk, and categorize]
    Process --> Chunks
```

The order-source node represents payloads submitted to the backend API; it does not imply a built-in checkout, ecommerce, or messaging-channel integration. Knowledge ingestion is an internal backend service and is not currently exposed as a dashboard action or public API route.

## Technology Stack

| Area | Technologies |
| --- | --- |
| Backend | Node.js, Express, Mongoose, Zod, JWT, bcrypt |
| Database | MongoDB |
| Merchant dashboard | React, TypeScript, Vite, Tailwind CSS |
| Frontend API and UI | Axios, Recharts, Lucide React |
| Language models | Gemini by default; OpenAI provider is also supported |
| Website knowledge | Olostep Crawl and Retrieve APIs, MongoDB text search |
| Testing | Vitest, Supertest, Testing Library |

## Olostep Integration

The backend knowledge-ingestion service uses Olostep's **Crawl** workflow to collect pages from a merchant website. It polls the crawl status, lists crawl pages, and calls **Retrieve** to obtain page content in Markdown. The backend then normalizes the Markdown, splits it into chunks, categorizes the chunks, and persists them with store ownership and source metadata in MongoDB.

When a customer asks a store question, the conversation workflow searches only that store's indexed chunks. The configured language model (Gemini by default, with OpenAI also supported) is given the retrieved evidence. Supported answers must include citations that are validated against those sources; insufficient evidence results in a safe abstention and possible human-review escalation.

The **Store knowledge** page shows the authenticated store's crawl metadata and the read-only retrieval results, including the source URL and indexed timestamp when available. It does not start a crawl or invent a total chunk count. The order conversation shows citations on generated answers where supported.

The ingestion path is implemented as a backend service, but there is currently no public API route or dashboard control to start a crawl. No scheduled or continuous crawling is implemented. The Olostep client also contains Map and Scrape helpers, but they are not part of this ingestion pipeline.

See the [Olostep API documentation](https://www.olostep.com/api-endpoints) and [Crawls endpoint documentation](https://www.olostep.com/api-endpoints/crawls).

## Project Structure

```text
.
├── backend/
│   ├── src/
│   │   ├── config/       # Environment and database configuration
│   │   ├── controllers/  # HTTP request handlers
│   │   ├── middleware/   # Authentication, validation, and error handling
│   │   ├── models/       # MongoDB models
│   │   ├── routes/       # Express API routes
│   │   └── services/     # Order, risk, LLM, and Olostep workflows
│   ├── tests/
│   └── package.json
├── frontend/
│   ├── src/
│   │   ├── api/          # API client and endpoint functions
│   │   ├── auth/         # Session and route guards
│   │   ├── components/
│   │   └── pages/        # Dashboard, orders, review, knowledge, and settings
│   └── package.json
└── docs/
    ├── deployment.md
    ├── architecture.md
    └── ...
```

## Prerequisites

- Node.js `^20.19.0` or `>=22.12.0` and npm.
- A MongoDB database isolated for local development.
- Optional backend-only provider credentials for AI conversation processing and Olostep knowledge ingestion.

Do not use a shared demo or production database for local development or tests.

## Local Installation and Setup

The backend and frontend run as separate applications. Start each in its own terminal.

### Backend

From the project root, change to the backend directory:

```sh
cd backend
```

Install the locked dependencies:

```sh
npm ci
```

Create a local environment file without overwriting an existing one:

```sh
cp -n .env.example .env
```

Edit `backend/.env` locally. Set `MONGO_URI` to a development-only database and use a local JWT secret. The backend defaults to port `5000` and allows the Vite development origin at `http://localhost:5173`. Configure LLM credentials only if you intend to run conversation processing, and configure `OLOSTEP_API_KEY` only when authorized ingestion is invoked. Do not enable demo mode in this general-purpose environment file.

Start the backend development server:

```sh
npm run dev
```

### Frontend

Open a second terminal and change to the frontend directory:

```sh
cd frontend
```

Install the locked dependencies:

```sh
npm ci
```

Create the frontend environment file without overwriting an existing one:

```sh
cp -n .env.example .env
```

The checked-in frontend example targets `http://localhost:5000/api`. Change `VITE_API_BASE_URL` in `frontend/.env` only if the local API uses another address.

Start the Vite development server:

```sh
npm run dev
```

Vite serves the dashboard at `http://localhost:5173` by default. Keep the backend and frontend running in their separate terminals.

## Explore Live Demo

The isolated demo uses its own local MongoDB database and a dedicated environment file. On Ubuntu, install MongoDB Community Server using the [official Ubuntu installation guide](https://www.mongodb.com/docs/manual/tutorial/install-mongodb-on-ubuntu/), then start and verify the local service:

```sh
sudo systemctl enable --now mongod
sudo systemctl status mongod
mongosh --quiet --eval 'db.adminCommand({ ping: 1 })'
```

From `backend/`, create the local-demo environment file without overwriting an existing one:

```sh
cp -n .env.local-demo.example .env.local-demo
```

The template targets only `127.0.0.1:27017/codguard_demo` with direct connections, leaves `MONGO_URI` and external provider credentials blank, and does not load `backend/.env`. Do not replace its `DEMO_MONGO_URI` with a remote URI. Seed the fictional data and start the backend using the dedicated scripts:

```sh
npm run demo:seed:local
npm run dev:local-demo
```

Then start the frontend as described above. The login screen shows **Explore Live Demo**. Demo mode fails at startup if its dedicated local database URI is absent or invalid; it never falls back to `MONGO_URI`.

The demo endpoint creates or reuses one dedicated user and one dedicated demo store, issues a normal JWT, and seeds 12 idempotent fictional orders plus preloaded fictional knowledge and sample conversation records. The sample data includes normal, high-value, repeated-attempt, RTO-history, clarification, and human-review cases. Preloaded conversation entries are labeled as examples. On an order detail, **Simulate a customer message** explicitly runs the existing conversation workflow; it may use the configured AI provider and never sends WhatsApp or other outbound messages. Demo mutations are allowed but remain isolated to the dedicated demo store, so pending orders can be confirmed or cancelled. Demo login and automatic demo seeding are disabled when `NODE_ENV=production`.

Seeding is idempotent and only writes to the validated local `codguard_demo` database and its dedicated `isDemo` store. It does not call Gemini or Olostep and does not trigger live crawling.

## Environment Variables

Keep actual environment files out of source control. The `.env.example` files are templates; replace placeholders only in local ignored files or a hosting provider's secret manager.

### Backend

| Variable | Purpose and requirements |
| --- | --- |
| `PORT` | Backend port; defaults to `5000`. |
| `NODE_ENV` | `development`, `test`, or `production`; defaults to `development`. |
| `CLIENT_URL` | Exact frontend origin allowed by CORS. Production requires an explicit HTTPS origin. |
| `MONGO_URI` | MongoDB connection string. Required in production; use a different database and least-privilege credentials per environment. |
| `JWT_SECRET` | Signs access tokens. Production requires a unique secret of at least 32 characters; never use the development fallback in deployment. |
| `JWT_EXPIRES_IN` | Token lifetime; defaults to `7d`. |
| `LLM_PROVIDER` | `gemini` or `openai`; defaults to `gemini`. |
| `LLM_API_KEY` | Backend-only key for the selected LLM provider. |
| `GEMINI_API_KEY` | Backend-only Gemini key; used as a fallback when `LLM_API_KEY` is unset and Gemini is selected. |
| `GEMINI_MODEL` | Gemini model name; defaults to `gemini-3.5-flash-lite`. |
| `OLOSTEP_API_KEY` | Backend-only Olostep key; required only when the knowledge-ingestion service is invoked. |
| `ALLOW_SYNTHETIC_TEST_PHONE` | Defaults to `false`; `true` is allowed only in development. |
| `WHATSAPP_MODE` | `SIMULATOR` or `CLOUD_API`; defaults to `SIMULATOR`. Cloud mode does not send outbound messages in this implementation. |
| `DEMO_MODE` | `true` or `false`; enables demo login and demo data only outside production. When true, `DEMO_MONGO_URI` is mandatory and `MONGO_URI` is ignored. |
| `DEMO_MONGO_URI` | Required when `DEMO_MODE=true`; must point directly to the local `codguard_demo` database at `127.0.0.1` or `::1` and include `directConnection=true`. |
| `DEMO_USER_NAME` | Display name for the dedicated demo merchant. |
| `DEMO_USER_EMAIL` | Email used to locate or create the dedicated demo merchant. It must not belong to a real account. |
| `DEMO_STORE_NAME` | Name for the dedicated isolated demo store. |
| `WHATSAPP_PHONE_NUMBER_ID` | Optional configured receiving phone-number ID check for the signed webhook. The store must also have this ID saved on its profile for tenant mapping. |
| `WHATSAPP_APP_SECRET` | Required to accept webhook POSTs; verifies Meta's `X-Hub-Signature-256` HMAC-SHA256 signature over the original request bytes. |
| `WHATSAPP_VERIFY_TOKEN` | Used for Meta's webhook GET challenge verification. |
| `WHATSAPP_ACCESS_TOKEN` | Reserved for a future outbound sender; no outbound message is sent by this application. |

The API can start without LLM or Olostep keys. The corresponding AI or ingestion workflow needs its provider credentials when explicitly invoked.

### Frontend

| Variable | Purpose and requirements |
| --- | --- |
| `VITE_API_BASE_URL` | API base URL compiled into the frontend. Defaults to `http://localhost:5000/api` in the example; use an HTTPS API URL or same-origin `/api` in production. This value is public configuration, not a secret. |

Never put MongoDB credentials, JWT secrets, Gemini keys, Olostep keys, or other credentials in a `VITE_` variable. Frontend build-time variables are included in browser-delivered assets.

## API Overview

All routes are prefixed with `/api`. Protected routes require `Authorization: Bearer <JWT>` and operate on the authenticated merchant's store.

| Method | Endpoint | Authentication | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | No | Liveness check for the Express process. |
| `GET` | `/api/ready` | No | Readiness check; reports unavailable until MongoDB is connected. |
| `POST` | `/api/auth/register` | No | Register a merchant and associated store. |
| `POST` | `/api/auth/login` | No | Authenticate a merchant and return a session token. |
| `POST` | `/api/auth/demo` | No | Authenticate the isolated demo merchant when demo mode is enabled outside production. |
| `GET` | `/api/auth/me` | Yes | Return the authenticated user and store. |
| `POST` | `/api/orders` | Yes | Create an order and calculate its initial risk assessment. |
| `POST` | `/api/orders/seed-demo` | Yes | Seed demo orders for the authenticated store; intended for development or disposable staging only. |
| `GET` | `/api/orders` | Yes | List the store's orders with supported status, risk, search, and pagination filters. |
| `GET` | `/api/orders/:orderId` | Yes | Retrieve one order belonging to the authenticated store. |
| `PATCH` | `/api/orders/:orderId/status` | Yes | Update an order's verification status and audit history. |
| `POST` | `/api/orders/:orderId/conversation` | Yes | Process a customer message and return the workflow result; it does not deliver a message through WhatsApp. |
| `GET` | `/api/orders/:orderId/conversation` | Yes | Read store-scoped persisted conversation messages. |
| `GET` | `/api/orders/analytics` | Yes | Return store-scoped aggregate order and risk counts plus recent orders. |
| `POST` | `/api/orders/follow-ups/run` | Yes | Schedule pending follow-ups once; it does not deliver them or increment sent-attempt counts. |
| `POST` | `/api/whatsapp/webhook` | No | Accept signed Meta inbound text webhooks only when the receiving phone-number ID uniquely maps to a store. Replies are generated but not sent. |
| `GET` | `/api/stores/current/knowledge/search` | Yes | Search indexed knowledge for the authenticated store. |

There is no public crawl/ingestion endpoint, indexed-chunk listing endpoint, or automated outbound WhatsApp/follow-up sender in the current API.

## Running Tests and Checks

Run backend tests from the `backend/` directory:

```sh
npm test
```

Run frontend tests from the `frontend/` directory:

```sh
npm test
```

Run the frontend TypeScript check from the `frontend/` directory:

```sh
npm run typecheck
```

Build the frontend for production from the `frontend/` directory:

```sh
npm run build
```

## Security Considerations

- Keep `.env` files, API keys, database URIs, and signing secrets out of Git and logs.
- Store Gemini, OpenAI, and Olostep credentials only in backend environment configuration or a secret manager.
- Use separate development, staging, and production databases and credentials.
- Use a unique, randomly generated production `JWT_SECRET` of at least 32 characters.
- Configure production CORS with the exact HTTPS frontend origin; do not use wildcard origins.
- The frontend currently stores its bearer token in `localStorage`. This is not an HttpOnly-cookie session; use HTTPS and protect the application from cross-site scripting (XSS).
- The order risk score is heuristic and should support, not replace, merchant judgment.

## Deployment Documentation

See [docs/deployment.md](docs/deployment.md) for staging prerequisites, hosting recommendations, environment configuration, CORS, and health checks. The deployment guide records that isolated staging infrastructure has not been provisioned; this README does not claim that production deployment or authenticated staging browser testing is complete.

## Current Limitations

- Risk assessment is rule-based. Scores and flags are not a definitive fraud determination.
- Orders and customer messages must be submitted through the API; no ecommerce checkout integration is included.
- Conversation processing is API-based. There is no live WhatsApp delivery integration, conversation-history read API, or dashboard conversation composer.
- Olostep ingestion exists as a backend service but cannot currently be triggered through the API or dashboard. Continuous crawling is not implemented.
- The dashboard can search matching knowledge chunks but cannot list all chunks or edit store settings.
- The dashboard exposes order-level review and status actions; some AI diagnostics and persisted conversation details are not exposed by the read API.
- Production deployment and isolated staging verification are not complete, as described in the deployment documentation.

## Future Improvements

These are potential follow-on tasks, not features currently exposed by the application:

- Add authenticated controls and status reporting for starting and monitoring knowledge ingestion.
- Add a secure conversation-history API and merchant review interface.
- Add store-settings update endpoints with appropriate validation and authorization.
- Integrate ecommerce order sources and customer messaging channels where required.
- Evaluate secure cookie-based session handling and additional production hardening.

## Contributing

Contributions and issue reports are welcome. Keep changes scoped, avoid committing environment files or credentials, and run the relevant backend or frontend tests before opening a pull request. Document behavior and API changes, and distinguish implemented features from planned work.
