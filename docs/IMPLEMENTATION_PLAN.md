# CODGuard AI — Implementation Plan & Architecture Specification

**Hackathon:** Agents at Work (Powered by Olostep) — 24-Hour Build  
**Project:** CODGuard AI (AI-Powered Cash on Delivery Order Verification & Risk Assessment Platform for Pakistani E-Commerce)  
**Status:** Planning Phase (Awaiting Approval Before Implementation)

---

## 1. Project Requirements Analysis

### 1.1 Problem Statement
Pakistani e-commerce merchants rely heavily on Cash on Delivery (COD), which exposes them to high Return-to-Origin (RTO) rates caused by:
- **Fake / prank orders** (invalid numbers, disposable details, automated spam).
- **Accidental orders** (impulse taps without purchase intent).
- **Incomplete or ambiguous addresses** (e.g., `"Karachi"` or `"Gulberg Lahore"` without house/street/sector/landmark).
- **Unreachable customers** at delivery time.
- **Unanswered pre-delivery questions** (delivery charges, return/exchange policy, sizing/product specs) causing customers to refuse parcels at the doorstep.

### 1.2 Core Functional Requirements
1. **Order Ingestion:** Accept COD orders via REST API (and simulated storefront/demo seeding) with Pakistani phone number normalization (`03xx...` / `923xx...` -> `+923xxxxxxxxx`).
2. **Rule-Based Risk Assessment:** Deterministic, explainable risk scoring (`0–100`, mapped to `LOW`, `MEDIUM`, `HIGH`) evaluating phone validity, address completeness, high COD order value (PKR), customer order/RTO history, and duplicate/velocity patterns.
3. **Duplicate & Pattern Detection:** Detect duplicate or rapid-fire orders sharing the same normalized phone, address, or items within a configurable time window.
4. **Automated Customer Outreach:** Contact customers via WhatsApp Cloud API (with an integrated **Simulator Mode** for hackathon/sandbox testing) to confirm, cancel, or clarify orders.
5. **Multilingual AI Reply Understanding:** Use an LLM to classify customer replies (English, Urdu, and Roman Urdu) into structured intents (`CONFIRM`, `CANCEL`, `CLARIFY_ADDRESS`, `QUESTION`, `UNCLEAR`) and extract updated address details.
6. **Order Verification State Machine:** Manage transitions across `PENDING_VERIFICATION`, `AWAITING_REPLY`, `CLARIFICATION_NEEDED`, `CONFIRMED`, `CANCELLED`, `UNREACHABLE`, and `NEEDS_HUMAN_REVIEW`.
7. **Olostep-Powered Store Knowledge & Grounded Q&A:** Use Olostep APIs (`/v1/maps`, `/v1/crawls`, `/v1/scrapes`) to discover, crawl, and scrape the merchant's store website for delivery policies, return policies, FAQs, and product info. Customer answers must be grounded in retrieved chunks and **include clickable source links**.
8. **Automated Follow-Up Scheduler:** Background worker that schedules and sends follow-up reminders for unresponsive customers, then escalates to `UNREACHABLE` / `NEEDS_HUMAN_REVIEW` after max retries.
9. **Business Dashboard & Analytics:** Responsive React + Tailwind dashboard displaying KPIs (confirmation rate, prevented RTO value in PKR, risk distribution), order queue, conversation logs with citations, and store knowledge management.

### 1.3 Non-Functional Requirements
- **Security:** All API keys (`OLOSTEP_API_KEY`, `LLM_API_KEY`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`) remain strictly on the Node.js backend. Webhook payloads are verified via `X-Hub-Signature-256`.
- **Reliability:** Input validation (Zod), centralized error handling, idempotent webhook processing, and unit/integration tests for critical logic.
- **Clean Architecture:** Modular separation between routes/controllers, domain services, external API clients, and database models.

---

## 2. System Architecture

CODGuard AI uses a **Modular Monolith** architecture (Node.js/Express backend + React/Vite frontend) to maximize development speed in 24 hours while maintaining clean boundaries.

```text
+-----------------------------------------------------------------------+
|                        React + Tailwind SPA                           |
|  Dashboard | Orders Queue | Order Detail & Chat | Knowledge | Settings|
+-----------------------------------+-----------------------------------+
                                    | HTTPS / JSON (REST API)
                                    v
+-----------------------------------------------------------------------+
|                     Express.js Backend (Node.js)                      |
|                                                                       |
|  +------------------+  +-------------------+  +--------------------+  |
|  |  API Routes &    |  |  Webhook Handler  |  | Follow-Up Worker   |  |
|  |  Zod Validation  |  |  (Meta Signature) |  | (Interval/Cron)    |  |
|  +--------+---------+  +---------+---------+  +---------+----------+  |
|           |                      |                      |             |
|           v                      v                      v             |
|  +-----------------------------------------------------------------+  |
|  |                        Domain Services                          |  |
|  | - OrderWorkflowService   - RiskEngineService                    |  |
|  | - DuplicateDetector      - KnowledgeRetrievalService            |  |
|  +----+-------------------------+--------------------------+-------+  |
|       |                         |                          |          |
|       v                         v                          v          |
|  +------------+         +---------------+          +---------------+  |
|  | Olostep    |         | LLM Service   |          | WhatsApp      |  |
|  | Client     |         | (Intent + RAG)|          | Provider      |  |
|  | (/v1/maps, |         |               |          | (Cloud API /  |  |
|  |  crawls,   |         |               |          |  Simulator)   |  |
|  |  scrapes)  |         |               |          |               |  |
|  +-----+------+         +-------+-------+          +-------+-------+  |
+--------+------------------------+--------------------------+----------+
         |                        |                          |
         v                        v                          v
  [Olostep API]              [LLM API]             [Meta Graph API v21.0]
                                  |
                                  v
                        [MongoDB / Mongoose]
```

### Key Workflows
1. **Store Onboarding (Olostep):** Merchant submits store URL -> `OlostepClient` calls `POST /v1/maps` to discover URLs, filters for policy/FAQ/product pages, and runs `POST /v1/crawls` (or `POST /v1/scrapes` for targeted pages) -> Markdown content is chunked and saved to MongoDB `knowledge_chunks` with `sourceUrl`.
2. **Order Ingestion & Risk Check:** `POST /api/orders` -> Normalize PK phone -> Upsert `Customer` -> Run `DuplicateDetector` & `RiskEngineService` -> Save `Order` -> Send initial WhatsApp verification message -> Schedule `nextFollowUpAt`.
3. **Inbound Reply & Grounded Q&A:** WhatsApp webhook (or Simulator endpoint) receives message -> `LLMService` classifies intent ->
   - `CONFIRM`: Update order to `CONFIRMED`, send confirmation reply.
   - `CANCEL`: Update order to `CANCELLED`, send polite acknowledgement.
   - `CLARIFY_ADDRESS`: Extract address fields, update `Order.shippingAddress`, ask for final confirmation if needed or confirm.
   - `QUESTION`: `KnowledgeRetrievalService` fetches top relevant `KnowledgeChunk` docs -> `LLMService` generates grounded answer **with `sourceUrl` citations** -> Send reply and keep order in `AWAITING_REPLY`.
   - `UNCLEAR`: Escalate to `NEEDS_HUMAN_REVIEW`.

### Proposed Directory Structure
```text
Olostep_hackathon/
├── docs/
│   └── IMPLEMENTATION_PLAN.md
├── server/
│   ├── src/
│   │   ├── config/          # env.js, db.js
│   │   ├── models/          # Store, Order, Customer, KnowledgeChunk, ConversationMessage
│   │   ├── services/        # riskEngine, duplicateDetector, olostepClient, llmService, whatsappService, orderWorkflow
│   │   ├── jobs/            # followUpWorker.js
│   │   ├── middleware/      # errorHandler, validate, verifyWhatsappSignature
│   │   ├── routes/          # orders, stores, analytics, webhooks
│   │   ├── utils/           # phoneNormalizer.js, addressParser.js
│   │   └── app.js / server.js
│   └── tests/               # riskEngine.test.js, duplicateDetector.test.js, orders.test.js
└── client/
    ├── src/
    │   ├── api/             # axios/fetch client
    │   ├── components/      # RiskBadge, StatusBadge, KpiCard, ConversationThread, etc.
    │   ├── pages/           # Dashboard, Orders, OrderDetail, KnowledgeBase, Settings
    │   └── App.jsx
```

---

## 3. Database Schema (MongoDB / Mongoose)

### 3.1 `stores` (`Store`)
| Field | Type | Notes |
|---|---|---|
| `name` | String (required) | Store display name |
| `websiteUrl` | String (required) | Root URL (e.g., `https://example.pk`) |
| `domain` | String (indexed) | Extracted hostname |
| `whatsappPhoneNumberId` | String | Meta Phone Number ID |
| `crawlStatus` | Enum | `IDLE`, `MAPPING`, `CRAWLING`, `COMPLETED`, `FAILED` |
| `lastCrawlJobId` | String | Olostep crawl ID |
| `lastCrawledAt` | Date | Timestamp of last successful sync |
| `settings` | Object | `highValueThresholdPKR` (default `15000`), `duplicateWindowHours` (default `24`), `maxFollowUps` (default `2`), `followUpIntervalMinutes` (default `30`), `whatsappMode` (`SIMULATOR` \| `CLOUD_API`) |

### 3.2 `knowledge_chunks` (`KnowledgeChunk`)
| Field | Type | Notes |
|---|---|---|
| `storeId` | ObjectId (ref `Store`, indexed) | Owning store |
| `sourceUrl` | String (required) | Exact URL scraped by Olostep (used for citations) |
| `title` | String | Page title |
| `category` | Enum | `DELIVERY`, `RETURNS`, `FAQ`, `PRODUCT`, `GENERAL` |
| `content` | String (required) | Cleaned markdown chunk |
| `olostepRetrieveId` | String | Reference ID from Olostep crawl/scrape |
| `scrapedAt` | Date | When retrieved |
*Indexes:* MongoDB text index on `{ title: "text", content: "text" }` for fast keyword/BM25-style retrieval.

### 3.3 `customers` (`Customer`)
| Field | Type | Notes |
|---|---|---|
| `storeId` | ObjectId (ref `Store`) | Owning store |
| `phoneNormalized` | String (required) | E.164 `+923xxxxxxxxx` |
| `name` | String | Latest customer name |
| `totalOrders` | Number (default 0) | Lifetime order count |
| `confirmedOrders` | Number (default 0) | Confirmed count |
| `cancelledOrders` | Number (default 0) | Cancelled count |
| `rtoCount` | Number (default 0) | Historical RTO count |
| `lastOrderAt` | Date | Timestamp of last order |
*Indexes:* Unique compound index `{ storeId: 1, phoneNormalized: 1 }`.

### 3.4 `orders` (`Order`)
| Field | Type | Notes |
|---|---|---|
| `storeId` | ObjectId (ref `Store`, indexed) | Owning store |
| `customerId` | ObjectId (ref `Customer`) | Linked customer |
| `externalOrderId` | String (required) | Store order reference (e.g., `PK-1042`) |
| `customerName` | String (required) | Recipient name |
| `phoneRaw` | String (required) | Original input phone |
| `phoneNormalized` | String (required, indexed) | Normalized `+92...` |
| `shippingAddress` | Object | `{ raw, city, area, streetOrLandmark, isComplete, missingFields[] }` |
| `items` | Array | `[{ name, sku, quantity, pricePKR }]` |
| `totalAmountPKR` | Number (required) | Total COD amount |
| `riskAssessment` | Object | `{ score (0-100), level (LOW/MEDIUM/HIGH), reasons: [{ code, message, points }], isDuplicate, duplicateOfOrderId }` |
| `verificationStatus` | Enum (indexed) | `PENDING_VERIFICATION`, `AWAITING_REPLY`, `CLARIFICATION_NEEDED`, `CONFIRMED`, `CANCELLED`, `UNREACHABLE`, `NEEDS_HUMAN_REVIEW` |
| `followUpCount` | Number (default 0) | Number of reminders sent |
| `nextFollowUpAt` | Date (indexed) | Next scheduled reminder timestamp |
| `auditLog` | Array | `[{ action, actor, note, timestamp }]` |
*Indexes:* `{ storeId: 1, verificationStatus: 1, nextFollowUpAt: 1 }` for follow-up worker; `{ storeId: 1, phoneNormalized: 1, createdAt: -1 }` for duplicate checks.

### 3.5 `conversation_messages` (`ConversationMessage`)
| Field | Type | Notes |
|---|---|---|
| `orderId` | ObjectId (ref `Order`, indexed) | Associated order |
| `storeId` | ObjectId (ref `Store`) | Associated store |
| `direction` | Enum | `OUTBOUND`, `INBOUND` |
| `channel` | Enum | `WHATSAPP_CLOUD`, `SIMULATOR` |
| `whatsappMessageId` | String (sparse unique) | Meta `wamid` for idempotency & status updates |
| `deliveryStatus` | Enum | `QUEUED`, `SENT`, `DELIVERED`, `READ`, `FAILED` |
| `body` | String (required) | Message text |
| `detectedIntent` | String | `CONFIRM`, `CANCEL`, `CLARIFY_ADDRESS`, `QUESTION`, `UNCLEAR`, `N/A` |
| `citations` | Array | `[{ title, url }]` (populated for AI Q&A replies) |
| `createdAt` | Date | Timestamp |

---

## 4. Backend API Endpoints

### Health
- `GET /api/health` — Server and MongoDB connection status.

### Stores & Olostep Knowledge Base
- `GET /api/stores` — List stores (or get active default store).
- `POST /api/stores` — Create/update store configuration.
- `POST /api/stores/:storeId/crawl` — Trigger Olostep discovery (`/v1/maps`) and crawl/scrape (`/v1/crawls` or `/v1/scrapes`) for the store website.
- `GET /api/stores/:storeId/crawl-status` — Poll crawl progress and chunk counts.
- `POST /api/stores/:storeId/knowledge/scrape-url` — Scrape a single policy/product URL via Olostep `POST /v1/scrapes`.
- `GET /api/stores/:storeId/knowledge` — List/search indexed `KnowledgeChunk` records with source URLs.
- `POST /api/stores/:storeId/knowledge/ask` — Test grounded Q&A directly from the Knowledge Base UI.

### Orders & Verification
- `POST /api/orders` — Ingest new COD order, run risk & duplicate analysis, and initiate outreach.
- `POST /api/orders/seed-demo` — Seed realistic Pakistani COD test orders for demoing.
- `GET /api/orders` — List orders with filters (`status`, `riskLevel`, `search`, `page`, `limit`).
- `GET /api/orders/:orderId` — Get full order, risk breakdown, duplicate reference, and conversation thread.
- `PATCH /api/orders/:orderId/status` — Manual merchant override (`CONFIRMED`, `CANCELLED`, `NEEDS_HUMAN_REVIEW`, etc.).
- `POST /api/orders/:orderId/trigger-verification` — Manually send/re-send outreach message.
- `POST /api/orders/:orderId/simulate-reply` — Simulate an inbound customer message through the AI intent + Olostep RAG pipeline.

### Analytics
- `GET /api/analytics/overview` — Returns total orders, status counts, risk distribution, confirmation rate, and estimated PKR saved (sum of cancelled/prevented high-risk COD orders).

### Webhooks
- `GET /api/webhooks/whatsapp` — Meta Cloud API verification (`hub.mode`, `hub.verify_token`, `hub.challenge`).
- `POST /api/webhooks/whatsapp` — Receives incoming WhatsApp messages and delivery status updates (`sent`, `delivered`, `read`, `failed`), verified via `X-Hub-Signature-256`.

---

## 5. Frontend Pages & Reusable Components

### Pages
1. **Dashboard Overview (`/`):**
   - KPI cards: Total COD Orders, Confirmed Rate (%), High-Risk Flagged, Estimated RTO Savings (PKR).
   - Verification Status breakdown & Risk Level distribution.
   - "Action Required" queue (`NEEDS_HUMAN_REVIEW`, `CLARIFICATION_NEEDED`, `UNREACHABLE`).
2. **Orders Queue (`/orders`):**
   - Filter bar (Status, Risk Level, Search by Order ID / Phone / City).
   - "New Test Order" modal + "Seed Demo Orders" button.
   - Responsive table with Risk Score badge, Duplicate badge, Verification Status, and quick link to detail.
3. **Order Detail & AI Conversation (`/orders/:id`):**
   - Left column: Order items & PKR total, Address Completeness checker, Explainable Risk Score breakdown (each triggered rule + points), Duplicate alert link, Manual Override buttons (`Confirm`, `Cancel`).
   - Right column: WhatsApp-style conversation thread showing outbound/inbound messages, delivery status ticks, detected AI intent tags, and **clickable Olostep source citation links** under Q&A replies. Includes a "Simulate Customer Reply" input bar when in Simulator mode.
4. **Store Knowledge Base (`/knowledge`):**
   - Store website URL input + "Discover & Crawl with Olostep" button.
   - Single-URL quick scrape input.
   - Table/cards of scraped pages grouped by category (`DELIVERY`, `RETURNS`, `FAQ`, `PRODUCT`) with source URLs and content preview.
   - "Ask Store AI" test widget showing grounded answer + source links.
5. **Settings (`/settings`):**
   - Configure risk thresholds (high-value PKR, duplicate window hours), follow-up cadence (interval minutes, max reminders), and WhatsApp mode (`SIMULATOR` vs `CLOUD_API`).

### Reusable Components
- `Layout` (responsive sidebar + mobile drawer + top header)
- `KpiCard`, `RiskBadge`, `StatusBadge`, `DuplicateBadge`
- `OrderTable`, `CreateOrderModal`
- `ConversationThread`, `CitationList`

---

## 6. External API Dependencies (Verified Against Official Docs)

| Dependency | Base URL / Endpoint | Purpose | Auth & Security |
|---|---|---|---|
| **Olostep API** | `https://api.olostep.com/v1/maps`<br>`https://api.olostep.com/v1/crawls`<br>`https://api.olostep.com/v1/crawls/{id}`<br>`https://api.olostep.com/v1/crawls/{id}/pages`<br>`https://api.olostep.com/v1/retrieve`<br>`https://api.olostep.com/v1/scrapes` | Discover store URLs, crawl policy/FAQ/product pages, and scrape markdown content with JS rendering. | `Authorization: Bearer <OLOSTEP_API_KEY>` (Backend only) |
| **WhatsApp Cloud API** | `POST https://graph.facebook.com/v21.0/{PHONE_NUMBER_ID}/messages`<br>Webhook `GET`/`POST` | Send template messages (initial outreach) & text messages (24h window); receive replies & status updates. | `Authorization: Bearer <WHATSAPP_ACCESS_TOKEN>`; Webhook `X-Hub-Signature-256` HMAC-SHA256 verification with `WHATSAPP_APP_SECRET` |
| **LLM API** | OpenAI / Gemini REST API | Multilingual intent classification (EN/Urdu/Roman Urdu), address extraction, and grounded Q&A synthesis. | `LLM_API_KEY` (Backend only) |

---

## 7. Realistic 24-Hour MVP Development Roadmap

| Time Window | Phase | Deliverables & Milestones |
|---|---|---|
| **Hours 0–3** | **Project Setup & Core Models** | Initialize `server/` (Express, Mongoose, Zod, Vitest) and `client/` (Vite, React, Tailwind). Define MongoDB schemas (`Store`, `Order`, `Customer`, `KnowledgeChunk`, `ConversationMessage`) and `/api/health`. |
| **Hours 3–7** | **Risk Engine & Order Ingestion** | Build PK phone normalizer (`+92`), address completeness checker, `DuplicateDetector`, and `RiskEngineService`. Implement `POST /api/orders`, `GET /api/orders`, `GET /api/orders/:id`, `PATCH /api/orders/:id/status`. Write unit tests for risk & duplicate rules. |
| **Hours 7–11** | **Olostep Integration & Knowledge Base** | Implement `OlostepClient` (`/v1/maps`, `/v1/crawls`, `/v1/retrieve`, `/v1/scrapes`). Build store crawl & chunking pipeline, MongoDB text search, and `KnowledgeRetrievalService`. |
| **Hours 11–15** | **LLM Intent + Grounded Q&A + WhatsApp** | Implement `LLMService` (structured JSON intent + grounded Q&A with mandatory `sourceUrl` citations). Implement `WhatsappProvider` (`CloudApiProvider` + `SimulatorProvider`), webhook `GET`/`POST` with signature verification, and `OrderWorkflowService`. |
| **Hours 15–17** | **Follow-Up Scheduler & Analytics** | Build `followUpWorker` (periodic check for `nextFollowUpAt`, sends reminders, escalates to `UNREACHABLE`). Implement `GET /api/analytics/overview` and `POST /api/orders/seed-demo`. **MVP Backend Complete.** |
| **Hours 17–21** | **Frontend Dashboard & UI** | Build `Layout`, `Dashboard`, `Orders`, `OrderDetail` (with risk breakdown, chat thread, citations, and reply simulator), `KnowledgeBase`, and `Settings` pages. |
| **Hours 21–24** | **Testing, Polish & Demo Prep** | End-to-end verification (real store crawl via Olostep, order ingestion, Roman Urdu reply, grounded Q&A with links, follow-up trigger). Run automated test suite, fix edge cases, and prepare demo script. |

---

## 8. Technical Risks & Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| **Meta WhatsApp Business / Template approval delays** during a 24h hackathon | Cannot send live outbound messages to arbitrary numbers. | Build a clean `WhatsappProvider` interface with both `CloudApiProvider` (real Meta v21.0 integration) and `SimulatorProvider` (routes messages through the exact same AI & DB pipeline, testable directly in the Order Detail UI). |
| **Slow or oversized Olostep crawls** on large e-commerce stores | Crawl timeouts or irrelevant pages polluting Q&A context. | Use `POST /v1/maps` first to inventory URLs, filter for high-signal paths (`/shipping`, `/delivery`, `/return`, `/refund`, `/faq`, `/policy`, `/product`), cap `max_pages` (e.g., 15–20), and fall back to `POST /v1/scrapes` for specific URLs. |
| **Multilingual / Roman Urdu ambiguity** (e.g., *"Bhai kal bhej dena"*, *"Ghalat address hai"*) | Misclassified order status or wrong cancellations. | Provide explicit English + Roman Urdu + Urdu few-shot examples in the LLM system prompt, enforce strict JSON schema output, and route low-confidence/`UNCLEAR` replies to `NEEDS_HUMAN_REVIEW`. |
| **LLM hallucinating store policies or omitting citations** | Wrong delivery fees or fake URLs sent to customers. | Instruct the LLM to answer *only* from retrieved `KnowledgeChunk` snippets; programmatically verify returned `citations` against actual retrieved `sourceUrl` values and attach them in the UI/message. |
| **Duplicate Meta webhook deliveries** | Duplicate AI replies or corrupted state transitions. | Enforce `whatsappMessageId` uniqueness in `ConversationMessage` and return `200 OK` immediately after signature verification while processing asynchronously. |
