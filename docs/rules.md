# CODGuard AI — Development Rules & Engineering Standards

**Applies To:** All developers and AI coding agents working on CODGuard AI.  
**Date:** December 12, 2026  

---

## 1. Mandatory Rules — WHAT TO DO

1. **Follow the Approved Architecture:** Adhere strictly to `docs/architecture.md` and `docs/design.md`. Keep routes, controllers, services, models, and utilities cleanly separated.
2. **Write Modular & Reusable Code:** Extract shared logic into helpers/services (backend) and reusable UI components (frontend). Avoid monolithic files.
3. **Follow Consistent Naming Conventions:**
   - JavaScript with ES Modules (`import` / `export`, `"type": "module"`).
   - Backend files: `camelCase.js` for services/utils/controllers/routes; `PascalCase.js` for Mongoose models.
   - Frontend files: `PascalCase.jsx` for components and pages; `camelCase.js` for API helpers and hooks.
   - Variables & functions: `camelCase`; constants: `UPPER_SNAKE_CASE`.
4. **Validate Incoming Data:** Validate every request body, query, and parameter with `zod` before passing data to controllers/services. Validate environment variables at startup.
5. **Implement Proper Error Handling:** Wrap async route handlers, throw structured application errors, and handle them in the centralized `errorHandler.js` middleware.
6. **Use Environment Variables for Secrets:** Store all credentials (`MONGO_URI`, `JWT_SECRET`, `OLOSTEP_API_KEY`, `LLM_API_KEY`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`) in `.env` (never committed; document keys in `.env.example`).
7. **Write Meaningful Tests:** Test risk scoring rules, phone normalization, duplicate detection, order workflow transitions, and key API endpoints using `vitest` and `supertest`.
8. **Follow Security Best Practices:** Hash passwords with `bcryptjs`, verify JWTs on protected routes, verify `X-Hub-Signature-256` on Meta webhooks, and never expose stack traces or secrets in responses.
9. **Check Existing Files Before Creating New Ones:** Inspect the directory and existing modules before adding files to avoid duplication.
10. **Read Relevant Documentation Before Integrating External APIs:** Verify exact endpoints, headers, and payloads against official Olostep, WhatsApp Cloud API, and LLM docs.
11. **Keep Frontend & Backend Responsibilities Separate:** Frontend handles presentation, routing, and user interaction; backend handles business logic, AI/Olostep/WhatsApp calls, and database persistence.
12. **Update Project Memory (`docs/memory.md`) After Every Completed Phase:** Record completed tasks, installed packages, decisions, and any bugs or blockers.

---

## 2. Strict Prohibitions — WHAT TO AVOID

1. **Do NOT unnecessarily modify unrelated files** outside the scope of the current task.
2. **Do NOT duplicate existing functionality** (e.g., re-implementing phone normalization or risk rules in controllers).
3. **Do NOT install unnecessary dependencies** without documenting their necessity in `docs/architecture.md` and `docs/memory.md`.
4. **NEVER hardcode API keys, tokens, or secrets** anywhere in source code.
5. **NEVER expose backend secrets to the frontend** (no `VITE_*` variables for Olostep, LLM, or WhatsApp tokens).
6. **Do NOT invent API methods or SDK functionality**—only use verified endpoints and parameters.
7. **Do NOT use fake production data** as real analytics; clearly label demo seed data via explicit demo seed actions.
8. **Do NOT claim something works without testing it** and observing actual passing output.
9. **Do NOT change the architecture without explicit approval.**
10. **Do NOT overengineer the MVP** (no microservices, message brokers, or complex abstractions unnecessary for a 24-hour hackathon).
11. **Do NOT silently remove existing functionality** when refactoring.

---

## 3. Git & Commit Conventions

- **Branching:** `main` for stable milestones; feature branches (`feat/risk-engine`, `feat/olostep-kb`, `feat/dashboard`) when working in parallel.
- **Commit Messages (Conventional Commits):**
  - `docs: ...` — Documentation updates
  - `feat: ...` — New features
  - `fix: ...` — Bug fixes
  - `test: ...` — Adding or updating tests
  - `chore: ...` — Tooling, config, dependencies
- **Pre-Commit Check:** Ensure `.env` is ignored in `.gitignore` and no secrets are staged.

---

## 4. Testing Requirements

- **Unit Tests (`backend/tests/`):**
  - Pakistani phone normalization (`0300...`, `+92300...`, invalid numbers).
  - Address completeness checker.
  - Deterministic risk scoring & duplicate detection edge cases.
  - Order verification state transitions & citation validation.
- **Integration Tests:**
  - `GET /api/health`, auth flow, `POST /api/orders`, `POST /api/orders/:id/simulate-reply` (mocking external LLM/Olostep HTTP calls where appropriate).
- **End-to-End Smoke Verification:**
  - Real Olostep crawl/scrape against a live store URL, real LLM intent/Q&A call, and full UI walkthrough before demo.
