# CODGuard AI Merchant Dashboard

Responsive React and TypeScript dashboard for authenticated CODGuard merchants. It uses the existing backend API and does not call Olostep or LLM providers from the browser.

## Run locally

1. Start the backend from the project root:

   ```sh
   cd backend
   npm install
   npm run dev
   ```

2. In another terminal, configure and start the frontend:

   ```sh
   cd frontend
   npm install
   cp .env.example .env
   npm run dev
   ```

   Set `VITE_API_BASE_URL` in `.env` if the backend is not at `http://localhost:5000/api`. For production, configure an HTTPS API URL (or use the same-origin `/api` default); the backend must also have `CLIENT_URL` set to the frontend's HTTPS origin.

## Scripts

- `npm run dev` — Vite development server.
- `npm run build` — TypeScript project build and optimized production bundle.
- `npm test` — frontend Vitest suite.

The UI currently supports authentication, order dashboard/list/details, supported status changes, human-review queue, store knowledge search, and read-only account/store settings. Conversation-history reads, analytics aggregation, crawl controls, indexed-chunk listing, and settings updates are not available in the backend API and are not simulated by the frontend.
