# CODGuard AI — Technical Architecture Documentation

**Version:** 1.1 (24-Hour Hackathon MVP)  
**Date:** December 13, 2026  

---

## 1. System Architecture

CODGuard AI is structured as a **Modular Monolith** with a decoupled React SPA frontend and an Express.js REST API backend backed by MongoDB. This gives clean separation of concerns while keeping deployment and iteration fast for a 24-hour hackathon.

```text
                    [React + TypeScript SPA]
                              |
                    HTTPS / JSON (JWT)
                              v
                    [Express REST API]
                 /          |           \
                v           v            v
       [MongoDB]       [Olostep API]   [LLM API]
       Mongoose         ingestion      grounded Q&A
```

---

## 2. Technology Stack (with Justifications)

- **Frontend:**
  - **React + TypeScript + Vite + Tailwind CSS:** Typed, responsive single-page merchant application.
  - **React Router:** Client-side routing with guest and authenticated route guards.
  - **Axios:** Shared API client for bearer authentication, timeout handling, and normalized errors.
  - **lucide-react + Recharts:** Accessible interface icons and dashboard visualizations.
- **Backend:**
  - **Node.js + Express.js (ES Modules):** Core requested stack (`"type": "module"`).
  - **MongoDB + Mongoose:** Flexible document schemas for orders, audit logs, and knowledge chunks, plus native text indexing.
  - **zod:** Lightweight schema validation for incoming API payloads and environment variables.
  - **bcryptjs + jsonwebtoken:** Standard password hashing and stateless JWT authentication for merchant dashboard access.
  - **vitest + supertest:** Fast ESM-native unit and HTTP integration testing.
- **External APIs:**
  - **Olostep API (`https://api.olostep.com/v1`):** Store URL discovery, crawling, and markdown scraping.
  - **LLM API:** Multilingual intent classification and grounded Q&A generation.
  - **WhatsApp Cloud API:** Signed inbound webhook processing is present; outbound message delivery is not implemented.

---

## 3. Application Workflow

1. **Merchant Onboarding:** User registers/logs in → configures store name and website URL → invokes the knowledge ingestion service → it starts and polls a bounded Olostep crawl, retrieves each page, normalizes/chunks/classifies Markdown, and stores chunks in `knowledge_chunks` with the original `sourceUrl`.
2. **Order Ingestion:** `POST /api/orders` normalizes the phone (`+923xxxxxxxxx`), upserts `Customer` within the authenticated store, records address completeness, detects same-phone duplicates and velocity, computes deterministic risk, and saves the `Order` as `PENDING_VERIFICATION` with an initial audit entry. Demo orders use the same assessment flow. Customer outreach is Phase 6 work.
3. **Customer Interaction:** The backend accepts a customer message at `POST /api/orders/:orderId/conversation` → `LLMService` classifies intent → `OrderWorkflowService` updates order state or queries `KnowledgeRetrievalService` to create a grounded reply with citations. The frontend does not submit messages or call the LLM.
4. **Merchant Review:** The frontend queries orders filtered to `NEEDS_HUMAN_REVIEW`; the merchant can confirm, cancel, or return an order to AI follow-up. Conversation history is available through a store-scoped read API. Follow-up scheduling records pending work but does not deliver messages.

---

## 4. Frontend Architecture

The merchant dashboard is a React/TypeScript SPA under `frontend/`. It uses React Router lazy-loaded routes, Tailwind utility styling, reusable UI components, and a shared Axios client. `AuthContext` restores the JWT session from local storage, protects merchant routes, and clears expired sessions after API 401 responses.

Implemented routes:
- `/login` and `/register` — validated merchant authentication forms.
- `/` — dashboard counts, status/risk visualizations, and recent orders, all derived from authenticated order API responses.
- `/orders` — backend search, status/risk filters, and pagination.
- `/orders/:orderId` — order/customer/items/risk/audit details and supported confirm/cancel actions.
- `/review` — orders requiring human review, with the same supported status actions.
- `/knowledge` — store crawl metadata and store-scoped knowledge search.
- `/settings` — read-only account, store, and available configuration information.

The UI does not fabricate metrics, orders, AI classifications, or citations. The backend currently has no analytics aggregation endpoint, conversation-history read endpoint, crawl-trigger endpoint, complete chunk-list endpoint, or store-settings update endpoint. Consequently, dashboard metrics are calculated from order-list queries; conversation history and crawl initiation are not presented as functional controls; settings are read-only; knowledge displays only data available through the existing profile and search APIs.

The configured API base URL is `VITE_API_BASE_URL` (defaults to `http://localhost:5000/api` in development and same-origin `/api` in production). Production builds reject non-HTTPS remote frontend/API origins and API URLs containing credentials, query strings, or fragments; loopback HTTP is allowed only for local testing. The backend's production configuration also requires `CLIENT_URL` to be an explicit HTTPS origin for exact-origin CORS. The browser contains no provider API keys; it sends only the merchant JWT to the backend.

---

## 5. Backend Architecture

Strict layered separation:
- **Routes (`src/routes/`):** Map HTTP verbs/paths to middleware and controllers, including authenticated `orderRoutes.js`.
- **Middleware (`src/middleware/`):** `authMiddleware` (JWT), `validate(zodSchema)`, `verifyWhatsappSignature`, `errorHandler`.
- **Controllers (`src/controllers/`):** Parse validated request data, call services, format JSON responses, including `orderController.js`.
- **Services (`src/services/`):** Business logic (`orderService`, `riskEngine`, `duplicateDetector`, `velocityDetector`, `olostepClient`, `knowledgeIngestionService`, `knowledgePersistenceService`, `knowledgeRetrievalService`, `llmService`, `whatsappService`, `orderWorkflow`).
- **Models (`src/models/`):** Mongoose schemas and indexes.
- **Jobs (`src/jobs/`):** `followUpWorker.js`.

---

## 6. Database Architecture & MongoDB Schemas

### 6.1 `User` (`users`)
- `_id`, `name` (String), `email` (String, unique), `passwordHash` (String), `role` (`MERCHANT` | `ADMIN`), `storeId` (ObjectId → `Store`), `timestamps`.

### 6.2 `Store` (`stores`)
- `_id`, `ownerId` (ObjectId → `User`), `name`, `websiteUrl`, `domain` (indexed), `whatsappPhoneNumberId`, `crawlStatus` (`IDLE` | `MAPPING` | `CRAWLING` | `COMPLETED` | `FAILED`), `lastCrawlJobId`, `lastCrawledAt`, `settings`: `{ highValueThresholdPKR: 15000, duplicateWindowHours: 24, maxFollowUps: 2, followUpIntervalMinutes: 30, whatsappMode: 'SIMULATOR' | 'CLOUD_API' }`.

### 6.3 `KnowledgeChunk` (`knowledge_chunks`)
- `_id`, `storeId` (ObjectId → `Store`, indexed), `sourceUrl` (String, required), `title` (String), `category` (`DELIVERY` | `RETURNS` | `FAQ` | `PRODUCT` | `GENERAL`), `content` (String, required), `olostepRetrieveId` (String), `scrapedAt` (Date).
- **Index:** Text index on `{ title: 'text', content: 'text' }`.

### 6.4 `Customer` (`customers`)
- `_id`, `storeId` (ObjectId → `Store`), `phoneNormalized` (String, `+923xxxxxxxxx`), `name`, `totalOrders`, `confirmedOrders`, `cancelledOrders`, `rtoCount`, `lastOrderAt`.
- **Index:** Unique compound `{ storeId: 1, phoneNormalized: 1 }`.

### 6.5 `Order` (`orders`)
- `_id`, `storeId` (ObjectId → `Store`, indexed), `customerId` (ObjectId → `Customer`), `externalOrderId` (String), `customerName`, `phoneRaw`, `phoneNormalized` (indexed), `shippingAddress`: `{ raw, city, area, streetOrLandmark, isComplete, missingFields: [String] }`, `items`: `[{ name, sku, quantity, pricePKR }]`, `totalAmountPKR` (Number), `riskAssessment`: `{ score, level ('LOW'|'MEDIUM'|'HIGH'), reasons: [{ code, message, points }], isDuplicate, duplicateOfOrderId }`, `verificationStatus` (`PENDING_VERIFICATION` | `AWAITING_REPLY` | `CLARIFICATION_NEEDED` | `CONFIRMED` | `CANCELLED` | `RTO` | `UNREACHABLE` | `NEEDS_HUMAN_REVIEW`), `rtoCountedAt` (Date or null; retained once this order contributes to its customer's `rtoCount`), `followUpCount` (Number), `nextFollowUpAt` (Date, indexed), `auditLog`: `[{ action, actor, note, timestamp }]`, `timestamps`.
- **Indexes:** Unique `{ storeId: 1, externalOrderId: 1 }`, `{ storeId: 1, verificationStatus: 1, nextFollowUpAt: 1 }`, `{ storeId: 1, phoneNormalized: 1, createdAt: -1 }`.

### 6.6 `ConversationMessage` (`conversation_messages`)
- `_id`, `orderId` (ObjectId → `Order`, indexed), `storeId` (ObjectId → `Store`), `direction` (`OUTBOUND` | `INBOUND`), `channel` (`API` | `WHATSAPP_CLOUD` | `SIMULATOR`), `whatsappMessageId` (String, sparse unique), `deliveryStatus` (`QUEUED` | `GENERATED` | `RECEIVED` | `SENT` | `DELIVERED` | `READ` | `FAILED`), `body` (String), `detectedIntent` (String), `citations`: `[{ title, url }]`, `createdAt`.

---

## 7. REST API Endpoints & Examples

### Auth
- `POST /api/auth/register` — Register merchant & create default store.
- `POST /api/auth/login` — Authenticate and return JWT.
- `GET /api/auth/me` — Get current user & store.

### Stores & Olostep Knowledge Base (JWT Protected)
- `GET /api/stores/current` — Get active store config.
- `PUT /api/stores/current` — Update store URL & settings.
- `POST /api/stores/current/crawl` — Trigger Olostep discovery + crawl.
- `GET /api/stores/current/crawl-status` — Poll crawl job status.
- `POST /api/stores/current/knowledge/scrape-url` — Scrape single URL via Olostep `/v1/scrapes`.
- `GET /api/stores/current/knowledge` — List/filter indexed chunks.
- `GET /api/stores/current/knowledge/search` — Search indexed chunks by keyword, scoped to the authenticated store.
- `POST /api/stores/current/knowledge/ask` — Test grounded Q&A.

### Orders & Risk (JWT Protected)
- `POST /api/orders` — Create and associate a COD order within the authenticated store, then persist its deterministic risk assessment. Customer outreach remains deferred to Phase 6.
- `POST /api/orders/seed-demo` — Seed three fixed Pakistani COD demo orders for the authenticated store. Accepts no body or `{}`; any supplied fields (including `storeId`) are rejected. Deterministic `externalOrderId` values and the existing unique `{ storeId, externalOrderId }` index make repeated requests idempotent. Existing orders with colliding IDs and customers with colliding demo phone numbers are skipped, never modified. The response contains counts and identifiers/statuses only, not customer details. Returns `201` if any order was created and `200` otherwise.
- `GET /api/orders` — List authenticated-store orders; supports `status`, stored `riskLevel`, case-insensitive literal search (up to 100 characters) across order/customer/address fields, `page`, and `limit`. Defaults are `page=1`, `limit=20`; maximum `limit=100`. Returns `{ orders, pagination }`. Risk filtering reads the stored risk field and does not calculate risk.
- `GET /api/orders/:orderId` — Get an order only within the authenticated store, including store-matched customer fields and audit log. Missing and cross-store orders both return `404 ORDER_NOT_FOUND`.
- `PATCH /api/orders/:orderId/status` — Update to any status in the `Order` schema enum and append an audit event with previous/new statuses, actor, and timestamp. Moving an order to `RTO` also increments its same-store customer's `rtoCount` exactly once per order in the same transaction. No status-transition restrictions are defined or enforced. A concurrent status change is reported as `409 ORDER_STATUS_CONFLICT`.
- `POST /api/orders/:orderId/conversation` — Authenticated, store-scoped Phase 5 API ingress for processing a customer message. Accepts only `{ "message": "..." }` (1–2,000 characters), persists inbound/outbound `API` conversation messages, and returns a generated reply plus validated citations. It does not send messages through WhatsApp or a simulator.
- `POST /api/orders/:orderId/trigger-verification` — Re-send outreach.
- `POST /api/orders/:orderId/simulate-reply` — Simulate customer reply through AI + Olostep pipeline.

### Analytics & Conversations (JWT Protected)
- `GET /api/analytics/overview` — KPIs, status/risk counts, estimated PKR saved.
- `GET /api/conversations` — Recent conversations across orders.

### Webhooks (Public, Signature Verified)
- `GET /api/webhooks/whatsapp` — Meta verification (`hub.challenge`).
- `POST /api/webhooks/whatsapp` — Incoming messages & delivery statuses.

#### Example: `POST /api/orders`
**Request:**
```json
{
  "externalOrderId": "PK-1042",
  "customerName": "Hamza Tariq",
  "phone": "03001234567",
  "shippingAddress": "House 14, Street 6, DHA Phase 5, Lahore",
  "items": [{ "name": "Leather Jacket", "quantity": 1, "pricePKR": 18500 }],
  "totalAmountPKR": 18500
}
```
**Response (`201 Created`):**
```json
{
  "order": {
    "_id": "675a...",
    "storeId": "6759...",
    "customerId": "6758...",
    "externalOrderId": "PK-1042",
    "customerName": "Hamza Tariq",
    "phoneRaw": "03001234567",
    "phoneNormalized": "+923001234567",
    "shippingAddress": {
      "raw": "House 14, Street 6, DHA Phase 5, Lahore",
      "city": "",
      "area": "",
      "streetOrLandmark": "",
      "isComplete": true,
      "missingFields": []
    },
    "items": [{ "name": "Leather Jacket", "sku": "", "quantity": 1, "pricePKR": 18500 }],
    "totalAmountPKR": 18500,
    "verificationStatus": "PENDING_VERIFICATION",
    "auditLog": [{
      "action": "ORDER_CREATED",
      "actor": "MERCHANT",
      "note": "Order created via API"
    }]
  }
}
```

#### Examples: order management
`GET /api/orders?status=CONFIRMED&riskLevel=HIGH&search=Hamza&page=2&limit=10` returns:
```json
{
  "orders": [{ "_id": "675a...", "externalOrderId": "PK-1042", "verificationStatus": "CONFIRMED" }],
  "pagination": {
    "page": 2,
    "limit": 10,
    "total": 12,
    "totalPages": 2,
    "hasNextPage": false,
    "hasPreviousPage": true
  }
}
```

`GET /api/orders/675a...` returns `{ "order": { "...": "...", "customerId": { "name": "Hamza Tariq" }, "auditLog": [] } }`. `PATCH /api/orders/675a.../status` accepts `{ "status": "CONFIRMED" }` and returns `{ "order": { "...": "...", "verificationStatus": "CONFIRMED" } }`.

#### Example: `POST /api/orders/seed-demo`
**Request:** No body (an empty JSON object is also accepted).

**Response (`201 Created`; repeated request with no new records returns `200 OK`):**
```json
{
  "requestedCount": 3,
  "createdCount": 3,
  "alreadyPresentCount": 0,
  "skippedCount": 0,
  "orders": [
    {
      "id": "675a...",
      "externalOrderId": "CODGUARD-DEMO-001",
      "status": "PENDING_VERIFICATION"
    }
  ]
}
```

The service reuses order validation, Pakistani phone normalization, address completeness checks, customer association, and transactional order creation. Demo customers are not renamed if a matching customer appears concurrently. Demo records have a `DEMO_ORDER_SEEDED` audit action and `CODGUARD-DEMO-` external ID prefix. Existing real orders and customers are not overwritten. If a database error occurs after some orders have been inserted, the request fails rather than reporting success; retrying safely processes only records that remain to be seeded.

---

## 8. Olostep Integration Architecture

All calls use `Authorization: Bearer <OLOSTEP_API_KEY>` against `https://api.olostep.com/v1`:
1. **Discovery (`POST /v1/maps`):** Maps URLs on `store.websiteUrl`. Backend filters for high-signal paths (`/shipping`, `/delivery`, `/return`, `/refund`, `/exchange`, `/faq`, `/policy`, `/product`).
2. **Crawl (`POST /v1/crawls`):** `knowledgeIngestionService` starts crawls with a default `max_pages` of 20 (bounded to 100), polls `GET /v1/crawls/{id}` using finite attempts and intervals, paginates `GET /v1/crawls/{id}/pages` with loop/request bounds, and retrieves each page's Markdown via `GET /v1/retrieve`. Before network activity, it fetches the store scoped by `{ storeId, ownerId }`, requires the supplied HTTPS URL to match the configured store host (or its subdomain; `www` is treated as an alias), and runs a bounded DNS preflight. It processes pages sequentially and persists per source URL through the existing persistence service. Page-level failures are reported as `partial`; a successful crawl with zero pages/chunks returns `empty`; `completed` requires a positive chunk count and reconciled successful persistence counts (inserted, updated, or idempotently skipped). Structured diagnostics carry one generated `ingestionId` across crawl creation, status checks, page retrieval, pagination, provider HTTP diagnostics, and persistence; they log only the URL origin plus safe status/count metadata and fixed error codes, never credentials, URL paths/queries, resolved IPs, or provider payloads. Crawl creation/status failures are returned as sanitized errors.
3. **Single-Page Scrape (`POST /v1/scrapes`):** Sends `{ url_to_scrape, formats: ["markdown"] }` for targeted policy/product URLs.
4. **Storage & Retrieval:** Markdown is split into clean chunks (`~1000` chars) with `sourceUrl` and saved in `knowledge_chunks`. Retrieval uses MongoDB `$text` search to pass top 3–5 chunks to the LLM.

### Ingestion safety and DNS recovery

- Ingestion accepts HTTPS URLs only, rejects URL credentials and non-default ports, and checks the requested host against the authenticated owner's configured store domain. The store lookup remains scoped to both owner and store; a caller cannot use a different URL host to crawl another site under that store.
- The DNS preflight uses Node's built-in resolver with a five-second bound and runs before any Olostep call. A definitive `ENOTFOUND`/`ENODATA` result fails with `WEBSITE_DNS_UNRESOLVABLE`; temporary resolver failures or a timeout fail with `WEBSITE_DNS_PREFLIGHT_TEMPORARY_FAILURE` so they are not described as permanent domain failures. Unexpected resolver failures return `WEBSITE_DNS_PREFLIGHT_FAILED`. Messages and diagnostics do not include resolver addresses, network topology, or raw resolver errors.
- Safe recovery procedure: after DNS changes, verify the hostname with the system resolver and at least one public resolver; proceed only after valid A/AAAA resolution. Then perform read-only HTTPS checks for the homepage, robots file, and sitemap. Start an authorized crawl only after those checks succeed, and retain the structured stdout logs. Verify a non-empty result by checking the returned status/counts and exact-store knowledge chunks with their original source URLs. Do not treat `empty` as ingestion success or run a policy-answer verification without actual retrieved knowledge.

---

## 9. AI Agent Workflow

### Provider and structured output

`llmService.js` supports the configured `LLM_PROVIDER` (`gemini` or `openai`) through native `fetch`, requires a backend-only API key, times out after 12 seconds, and sanitizes provider/network/parse failures. `LLM_API_KEY` is the generic key; the existing `GEMINI_API_KEY` remains a Gemini fallback. Missing key configuration does not prevent server startup.

Gemini uses the validated `GEMINI_MODEL` setting (default `gemini-3.5-flash-lite`), restricted to URL-safe model identifiers. It calls the `v1beta/models/{model}:generateContent` endpoint with `x-goog-api-key`, `systemInstruction`, `contents`, and JSON response mode (`responseMimeType: "application/json"`); parsed text is validated locally against strict Zod schemas. The Gemini request intentionally sets neither a sampling parameter such as `temperature` nor `maxOutputTokens`; output limits and minimal thinking use model defaults. OpenAI remains on `gpt-4o-mini`, with its existing JSON mode and temperature setting.

The Gemini model was migrated from the shut-down `gemini-2.5-flash` identifier. Google says its endpoint auto-routes to `gemini-3.5-flash-lite`, but recommends changing the identifier; the newer model deprecates sampling parameters. Provider failures produce safe internal diagnostics containing only provider, fixed failure category, and HTTP status when available. Diagnostics exclude credentials, headers, prompts, and provider response bodies; they are not included in customer-facing errors.

The classifier returns strict JSON containing `intent`, `confidence`, `extractedAddress`, `replyLanguage`, and `questionCategory`. Supported intents are `CONFIRM`, `CANCEL`, `CLARIFY`, `CLARIFY_ADDRESS`, `QUESTION`, and `UNCLEAR`; question categories distinguish delivery policy, return policy, product, general store information, other, and none. Confidence below `0.75`, malformed output, or provider failure is treated as unclear and escalated. Customer message, history, order summary, and retrieved website content are explicitly untrusted prompt data.

### Store-scoped workflow and persistence

`POST /api/orders/:orderId/conversation` uses the existing JWT middleware and derives `storeId` only from the authenticated user. It validates the order and same-store customer association before persisting a customer message. Conversation history is read by `{ storeId, orderId }` (latest ten messages) and supplied as context. The API channel plus `direction` distinguishes customer `INBOUND` messages (`RECEIVED`) from agent `OUTBOUND` generated replies (`GENERATED`). The endpoint returns the generated reply; it does not transmit it externally.

- `CONFIRM` and `CANCEL` update order status through the existing transactional `updateOrderStatus()` service before the corresponding acknowledgement is saved or returned. Conflicting terminal statuses are escalated instead of overwritten.
- `CLARIFY` moves an open order to `CLARIFICATION_NEEDED`. `CLARIFY_ADDRESS` persists only an address extraction that is verifiably present in the customer's message, through a store-scoped transaction; it asks the customer to confirm and never auto-confirms the order.
- `QUESTION` performs a store-scoped `searchKnowledge()` before generation. Delivery, return, and product queries use their corresponding knowledge categories. Only same-store chunks with HTTP(S) source URLs are passed to the LLM. Every returned citation must match a retrieved source URL; titles and URLs are populated from the retrieved records, not generated by the model.
- No matching knowledge, invalid citations, low-confidence intent, missing LLM configuration, or provider failure produces a clear unverified/review response and escalates open orders to `NEEDS_HUMAN_REVIEW`. No policy or product answer is generated when retrieval is empty.

Only validated backend workflow branches can update order state; the LLM cannot write to MongoDB or choose status updates directly. Unexpected internal errors are returned through a sanitized conversation error response. Knowledge results and order/message history remain store-scoped.

The `ConversationMessage` schema uses `RECEIVED` for inbound messages and `GENERATED` for replies that have not been transmitted. `SENT` is never assigned merely because a reply was generated.

---

## 10. WhatsApp Integration Architecture

- **Provider Pattern (`WhatsappProvider`):**
  - `CloudApiProvider`: Calls `POST https://graph.facebook.com/v21.0/{PHONE_NUMBER_ID}/messages` (`type: "template"` for initial outreach outside 24h window; `type: "text"` inside 24h window).
  - `SimulatorProvider`: Persists outbound messages and accepts simulated inbound replies via `/api/orders/:id/simulate-reply`, running the exact same AI & workflow pipeline.
- **Webhook Security:** `POST /api/whatsapp/webhook` requires `WHATSAPP_APP_SECRET`, verifies `X-Hub-Signature-256` (HMAC-SHA256) against the original raw request body using timing-safe comparison, and fails closed on missing/invalid signatures. The receiving `metadata.phone_number_id` must map to exactly one store. Sender matching is normalized and store-scoped; multiple active orders are rejected as ambiguous.
- **Outbound Limitation:** The webhook runs the conversation workflow and persists a generated reply, but does not call the WhatsApp Graph API. Cloud credentials do not enable sending in this implementation.

---

## 11. Risk Assessment Engine (Deterministic)

Scores are the sum of triggered rules, capped at `100` (`0–34: LOW`, `35–69: MEDIUM`, `70–100: HIGH`). Each triggered rule is saved in `Order.riskAssessment.reasons` as `{ code, message, points }`; the assessment also stores `score`, `level`, `recommendedAction`, `isDuplicate`, and `duplicateOfOrderId`. The score is deterministic decision support, not a machine-learning fraud verdict.
Stable reason codes are `INVALID_PHONE`, `INCOMPLETE_ADDRESS`, `HIGH_VALUE_COD`, `DUPLICATE_ORDER`, `ORDER_VELOCITY`, and `CUSTOMER_RTO_HISTORY`.

- **Invalid/Non-PK Phone Format:** `+40`. Normal `POST /api/orders` input remains rejected by Phase 3 validation before persistence; this rule can score legacy or alternate-source records.
- **Incomplete Address:** `+25` when the existing `validateAddressCompleteness()` utility marks the address incomplete (including a raw address shorter than 15 trimmed characters). The current schema has no separate house-number or sector fields.
- **High-Value COD:** `+20` when `totalAmountPKR >= store.settings.highValueThresholdPKR`; the store setting defaults to PKR `15,000`.
- **Duplicate Order:** `+35` when a prior order in the same store and configured `duplicateWindowHours` has the same normalized phone and either the same normalized raw address or the same normalized item-name/quantity signature. Text comparison trims, lowercases, and collapses whitespace; item order does not affect the signature. The most recent matching order is saved as `duplicateOfOrderId`. The candidate search is sorted newest-first and bounded to 1,000 records.
- **Velocity Spike:** `+25` when at least three orders, including the incoming candidate, share the phone within the configured window. The same store `duplicateWindowHours` setting is used (default 24 hours); only the two previous records needed to reach the threshold are fetched. A direct duplicate match takes precedence, so the same recent-order evidence is not also scored as velocity.
- **Customer Historical RTO:** `+30` when the associated customer has `rtoCount >= 1`.

Both detection queries always include the authenticated `storeId`, normalized phone, and a `createdAt` time bound. They use the existing `{ storeId: 1, phoneNormalized: 1, createdAt: -1 }` index; no additional index was required. Duplicate matches are flagged and scored, not rejected. Risk is calculated in the shared order creation transaction before persistence, including demo seeding. Existing orders are not backfilled or recalculated. Because the schema defaults risk to score `0` and level `LOW`, legacy unassessed orders cannot be distinguished from genuinely low-risk orders without an explicit future migration/schema decision.

The recommendation is based on the final band: low risk proceeds through standard verification (checking any individual signal), medium risk calls for reviewing flagged details before dispatch, and high risk calls for pausing dispatch for manual verification. Cancellation counts are not treated as delivery refusals because the current data does not distinguish customer refusals from other cancellations. No per-customer order-value baseline is currently stored or configured, so an unusual-value-versus-history rule is not scored. The engine is not an ML fraud detector.

The duplicate scan reads at most the 1,000 most recent candidates for a phone/window; a qualifying match older than that bound could be missed in an extreme-volume window, although velocity remains detectable.

### RTO Count Maintenance and Historical Reconciliation

When a store-scoped order transitions to `RTO`, `updateOrderStatus()` atomically updates the status, appends the audit event, sets `rtoCountedAt`, and increments the associated same-store customer's `rtoCount`. The marker remains set after later status changes, so returning to `RTO` does not count the same order twice. Transaction write conflicts and conditional status/marker matching prevent concurrent requests from adding the same contribution twice. Missing or cross-store customer associations reject the transition, and the transaction leaves the order and customer unchanged.

Existing RTO orders from before this marker was introduced are candidates for a one-time operator-reviewed reconciliation. From `backend/`, run `node scripts/reconcile-rto-counts.js` for a read-only report. Review the eligible order/store/customer identifiers, existing customer counts, and invalid associations; only eligible records with a valid same-store customer association are included. If approved, rerun with `--apply --confirm-plan=<planHash>` copied from that report. Apply mode recomputes and verifies the plan, then marks and increments each order in its own transaction. A partial failure is safe to rerun because already-marked orders are excluded. The command is never run automatically at application startup.

The original records have no marker showing which RTO orders, if any, may already have been reflected in a manually populated `rtoCount`. The dry-run therefore identifies all currently-RTO, unmarked orders but cannot prove they are absent from a pre-existing/manual count. Operators must review and resolve that ambiguity before applying; records with invalid or missing associations are reported and left unchanged. No historical reconciliation was executed as part of this implementation.

---

## 12. Follow-Up Scheduling

- `POST /api/orders/follow-ups/run` manually schedules due-eligible orders; there is no cron/worker that invokes it automatically.
- Scheduling atomically changes `followUpStatus` from `NOT_SCHEDULED` to `PENDING`, sets `nextFollowUpAt`, and appends an audit entry. Existing records without the new status are handled as unscheduled.
- Scheduling does not increment `followUpCount`; that count is reserved for actual attempts.
- There is no outbound follow-up delivery provider/worker. `ATTEMPTED`, `SENT`, and `FAILED` states exist for future delivery integration but are not claimed or set by this scheduler.

---

## 13. Error Handling & Security

- **Error Handling:** Centralized Express error middleware returning `{ error: { code, message, details? } }`. Never leaks stack traces in production.
- **Security:** Helmet headers, CORS restricted to frontend origin, rate limiting on auth/order endpoints, `bcryptjs` password hashing, `jsonwebtoken` auth, backend-only API keys, `X-Hub-Signature-256` verification.

---

## 14. Complete Folder & File Structure

```text
Olostep_hackathon/
├── docs/
│   ├── prd.md
│   ├── architecture.md
│   ├── rules.md
│   ├── phases.md
│   ├── design.md
│   └── memory.md
├── backend/
│   ├── src/
│   │   ├── config/        # env.js, db.js
│   │   ├── models/        # User.js, Store.js, KnowledgeChunk.js, Customer.js, Order.js, ConversationMessage.js
│   │   ├── middleware/    # auth.js, validate.js, verifyWhatsappSignature.js, errorHandler.js
│   │   ├── services/      # riskEngine.js, duplicateDetector.js, olostepClient.js, knowledgeService.js, llmService.js, whatsappService.js, orderWorkflow.js
│   │   ├── controllers/   # authController.js, storeController.js, orderController.js, analyticsController.js, webhookController.js
│   │   ├── routes/        # authRoutes.js, storeRoutes.js, orderRoutes.js, analyticsRoutes.js, webhookRoutes.js
│   │   ├── jobs/          # followUpWorker.js
│   │   ├── utils/         # phoneNormalizer.js, addressChecker.js
│   │   ├── app.js
│   │   └── server.js
│   ├── tests/
│   ├── .env.example
│   └── package.json
├── frontend/
│   ├── src/
│   │   ├── api/           # client.js, authApi.js, ordersApi.js, storesApi.js, analyticsApi.js
│   │   ├── context/       # AuthContext.jsx
│   │   ├── components/    # Layout.jsx, KpiCard.jsx, RiskBadge.jsx, StatusBadge.jsx, OrderTable.jsx, ConversationThread.jsx, CitationList.jsx, CreateOrderModal.jsx
│   │   ├── pages/         # Login.jsx, Register.jsx, Dashboard.jsx, Orders.jsx, OrderDetail.jsx, RiskAssessment.jsx, Conversations.jsx, KnowledgeBase.jsx, Settings.jsx
│   │   ├── App.jsx
│   │   └── main.jsx
│   ├── index.html
│   └── package.json
├── .gitignore
└── README.md
```
