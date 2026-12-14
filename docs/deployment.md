# CODGuard AI — Staging and Deployment Readiness

## Status

No staging database is configured. The workstation has a connected MongoDB URI, but its database name is not identified as staging and no staging-specific URI is present. Do not register test merchants or create orders against that connection. No account or order was created during this readiness review.

The current local configuration is development-only: `NODE_ENV` is `development`, the frontend API URL is loopback HTTP, and the backend client origin is local HTTP. Evaluating the current backend values as production fails the production checks for `CLIENT_URL`. Production values must be provisioned separately and checked without printing them.

## Phase 9 preparation status

Only local configuration and documentation have been prepared. No provider accounts were created, no cloud resources or billing were enabled, and no existing database was accessed or changed.

Staging-specific placeholder templates are available at [backend/.env.staging.example](../backend/.env.staging.example) and [frontend/.env.staging.example](../frontend/.env.staging.example). They are intentionally non-deployable until the staging URLs and database connection are supplied; the JWT placeholder is too short to pass production validation. Copy them to ignored `.env.staging` files only if needed for local staging work. On hosted services, enter secrets directly in the provider's environment-variable manager instead.

## Recommended student-hackathon architecture

- **Database:** a new MongoDB Atlas project named `CODGuard Staging`, with its own Free (formerly M0) cluster and a database named `codguard_staging`. Do not reuse the existing Atlas project, cluster, database user, or connection string.
- **Backend:** a Render Node.js Web Service using the `backend` directory as its root. Use the small paid service for predictable E2E testing; Render currently lists its 0.5 CPU / 512 MB service at **$7/month**. This avoids the free service's idle sleep and cold-start delay.
- **Frontend:** Cloudflare Pages static hosting using `frontend` as the root, `npm ci` as the install command, `npm run build` as the build command, and `dist` as the output directory. Set `VITE_API_BASE_URL` to the Render API's HTTPS URL ending in `/api`. Cloudflare Pages handles SPA route fallback when there is no top-level `404.html`.

The expected recurring baseline for predictable browser testing is **about $7/month before tax or any usage overages**, assuming the Atlas Free cluster and Cloudflare Pages Free plan are available for the accounts and regions selected. An all-free setup is currently listed at $0, but Render's free backend can sleep for 15 minutes between activity, take about a minute to wake, and be suspended if its outbound traffic is unusually high; that is a poor fit for reliable E2E runs. Do not select a paid plan or add billing without explicit approval.

### Provider comparison and current published limits

Pricing and plan details below were checked on **2026-12-13** against the providers' public pages. Eligibility, regional availability, quotas, and prices can change; confirm in each account before provisioning.

| Service | Current no-cost option | Paid / reliability option | Suitability and limitations |
| --- | --- | --- | --- |
| MongoDB Atlas | Free cluster: $0, 512 MB storage, shared resources; one Free cluster per project. | Dedicated starts at $56.94/month on the pricing page; unnecessary for this staging workload. | Free is appropriate for disposable staging, not as the only copy of important data. Free-cluster backups are currently a private-preview feature, so assume there are no dependable backups. Use a new Atlas project for isolation. |
| Render backend | Free Web Service: $0, 512 MB RAM, 750 free instance hours per workspace/month. | 0.5 CPU / 512 MB currently lists at $7/month. | Free services sleep after 15 minutes idle and take about a minute to wake. They have ephemeral storage and may be suspended for unusually high outbound traffic, including database/API traffic. Use paid compute only after approval if predictable browser tests are required. |
| Cloudflare Pages frontend | Free: $0, up to 500 builds/month and 20,000 files/site. | Paid plans are unnecessary for the current static frontend. | Suitable for this Vite SPA, with HTTPS and a `pages.dev` origin. |
| Vercel alternative | Hobby: $0, with published monthly allowances including 100 GB data transfer and 1 million CDN requests. | Pro starts at $20/month per developer seat. | Vite is supported, but direct SPA deep-linking requires a rewrite. Hobby is limited to personal/non-commercial use; its current terms also say Hobby content may be used to train AI models. Review that carefully before connecting a private source repository. |

Sources: [Atlas pricing](https://www.mongodb.com/pricing), [Atlas Free-cluster limits](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/), [Atlas database users](https://www.mongodb.com/docs/atlas/security-add-mongodb-users/), [Render pricing](https://render.com/pricing), [Render Free services](https://render.com/docs/free), [Render outbound IP ranges](https://render.com/docs/outbound-ip-addresses), [Cloudflare Pages limits](https://developers.cloudflare.com/pages/platform/limits/), [Cloudflare Pages SPA behavior](https://developers.cloudflare.com/pages/configuration/serving-pages/), [Vercel pricing](https://vercel.com/pricing), [Vercel Hobby terms](https://vercel.com/legal/terms), and [Vercel Vite SPA routing](https://vercel.com/docs/frameworks/frontend/vite).

## Staging provisioning procedure

These are manual steps for the project owner. Stop before any step that creates an account or resource, selects a paid plan, or enables billing unless separately approved.

1. **Atlas:** sign in to an existing authorized Atlas account or create one. Create a new project (not the existing demo project), then create a Free cluster in a region near the chosen Render region. Free clusters are limited to one per project and only offered in supported regions.
2. **Atlas database access:** create a distinct application database user with `readWrite` only on `codguard_staging`. Do not reuse an existing demo or admin user. In Network Access, add the Render service's outbound IP CIDR ranges for its selected region, obtained from that service's Render dashboard. Do not allow `0.0.0.0/0`.
3. **Atlas connection:** copy the new cluster's connection string and select `codguard_staging` as its database. Put it only in the staging backend's `MONGO_URI` secret. Never copy the current demo URI or import demo records.
4. **Render backend:** connect the project repository (the current local workspace has no Git repository metadata, so a Git remote/repository must be set up for provider auto-deploy), select `backend` as the root directory, use `npm ci` and `npm start`, and select `/api/ready` as the health-check path. The hosting platform supplies `PORT`.
5. **Render environment:** set `NODE_ENV=production`, the new staging `MONGO_URI`, a newly generated unique `JWT_SECRET` (at least 32 random characters), `CLIENT_URL` to the exact HTTPS Cloudflare Pages origin, and `ALLOW_SYNTHETIC_TEST_PHONE=false`. Keep `LLM_API_KEY`, `GEMINI_API_KEY`, and `OLOSTEP_API_KEY` unset unless separate live-provider approval is given. Do not put secrets in repository files or logs.
6. **Cloudflare Pages frontend:** connect the same repository, set the project root to `frontend`, install command to `npm ci`, build command to `npm run build`, and output directory to `dist`. Set the build-time variable `VITE_API_BASE_URL` to `https://<the-render-service>.onrender.com/api`. This is public client configuration, not a secret.
7. After Pages assigns its HTTPS `*.pages.dev` origin, update Render's `CLIENT_URL` to that exact origin (scheme + host, no path or trailing route) and redeploy the backend. Then check `GET /api/health` for liveness and `GET /api/ready` for MongoDB readiness before creating only disposable staging test data.

The backend uses exact-origin CORS. Do not use wildcard origins. `/api/health` confirms that Express is running; `/api/ready` returns `503` until MongoDB is connected and is the appropriate deployment readiness check.

### Accounts and approvals required

- MongoDB Atlas account with permission to create a project, cluster, database user, and IP access-list entry.
- Render account and a Git provider account/repository for automatic deploys.
- Cloudflare account and Git provider authorization for Pages.
- Explicit owner approval before selecting Render's paid $7/month backend or enabling any billing. No accounts or resources have been created by this preparation.

## Required production configuration

Backend environment:

| Variable | Requirement |
| --- | --- |
| `NODE_ENV` | Set explicitly to `production`. |
| `PORT` | Use the port supplied by the hosting platform; defaults to `5000` locally. |
| `MONGO_URI` | Required; use the production database URI, not staging or demo credentials. |
| `JWT_SECRET` | Required, at least 32 characters, randomly generated, and not the development fallback. |
| `CLIENT_URL` | Required by production validation; one exact HTTPS frontend origin, without credentials, path, query, or fragment. |
| `JWT_EXPIRES_IN` | Optional; defaults to `7d`. Set an approved expiry for the deployment. |
| `LLM_PROVIDER` | Optional; defaults to `gemini`. |
| `LLM_API_KEY` / `GEMINI_API_KEY` | Backend-only; configure only when live conversation processing is intended. |
| `GEMINI_MODEL` | Optional; defaults to the model configured in the backend environment schema. |
| `OLOSTEP_API_KEY` | Backend-only; required only when authorized knowledge ingestion is invoked. |
| `ALLOW_SYNTHETIC_TEST_PHONE` | Keep `false` in production; production validation rejects `true`. |
| `WHATSAPP_MODE` | Optional; `SIMULATOR` or `CLOUD_API`. |
| `WHATSAPP_VERIFY_TOKEN` / `WHATSAPP_APP_SECRET` | Required only for real webhook verification. |
| `WHATSAPP_ACCESS_TOKEN` / `WHATSAPP_PHONE_NUMBER_ID` | Required for Cloud API outbound messages. |

Frontend build environment:

| Variable | Requirement |
| --- | --- |
| `VITE_API_BASE_URL` | Optional for same-origin `/api`; otherwise set the HTTPS API base URL. Never put secrets in `VITE_` variables. |

The checked-in `.env.example` files contain local-development placeholders, and `.env.staging.example` files are non-deployable staging templates. Create deployment secrets in the hosting platform; do not commit real `.env` files.

## Build, test, and start commands

Run from the project root:

```sh
cd backend
npm ci
npm test
npm start
```

In the frontend build job:

```sh
cd frontend
npm ci
npm test
npm run typecheck
VITE_API_BASE_URL=/api npm run build
```

The example builds for same-origin `/api`; set `VITE_API_BASE_URL` to the HTTPS API URL in the hosting build environment when frontend and backend use separate origins. Production builds reject insecure HTTP API URLs. Publish `frontend/dist/` as static assets. Both package manifests constrain Node to `^20.19.0 || >=22.12.0` to satisfy Vite and Mongoose runtime requirements.

## Health checks and network configuration

- `GET /api/health` is the liveness endpoint.
- `GET /api/ready` is the readiness endpoint and returns a non-success status until MongoDB is connected.
- Configure backend CORS `CLIENT_URL` to the exact HTTPS frontend origin. Do not use wildcard origins.
- Ensure the host allows backend egress to MongoDB Atlas and, only when enabled, the configured LLM and Olostep APIs.

## Staging gate

Before authenticated end-to-end testing:

1. Provision a distinct staging database and credential, then set a staging-only `MONGO_URI`.
2. Set `NODE_ENV=production` for a production-like staging run, a unique staging `JWT_SECRET`, and the HTTPS staging frontend `CLIENT_URL`.
3. Configure `VITE_API_BASE_URL` for the staging API and confirm the built bundle contains no provider secrets.
4. Create only staging merchant/order fixtures and use read-only verification except for explicitly disposable staging orders.
5. Keep Gemini and Olostep disabled or mocked unless a separately approved live test is required.

No deployment was performed as part of this phase.
