# CODGuard AI — Product Requirements Document (PRD)

**Product Name:** CODGuard AI  
**Version:** 1.0 (24-Hour Hackathon MVP)  
**Event:** Agents at Work Hackathon (Powered by Olostep)  
**Date:** December 12, 2026  

---

## 1. Project Overview

**CODGuard AI** is an AI-powered Cash on Delivery (COD) order verification and risk assessment SaaS platform built for Pakistani e-commerce businesses. It intercepts incoming COD orders, evaluates fraud and Return-to-Origin (RTO) risk using a deterministic rule engine, contacts customers via WhatsApp for automated confirmation, understands multilingual replies (English, Urdu, Roman Urdu) using an LLM, answers customer questions grounded in live store policies scraped via **Olostep**, schedules automated follow-ups, and surfaces actionable analytics in a merchant dashboard.

---

## 2. Problem Statement

Cash on Delivery accounts for the vast majority of e-commerce transactions in Pakistan. Merchants suffer severe operational and financial losses due to:
1. **Fake & Prank Orders:** Invalid phone numbers, fake names, or automated spam submissions.
2. **Accidental Orders:** Impulse taps on social media ads without genuine purchase intent.
3. **Incomplete / Ambiguous Addresses:** Missing house numbers, street names, sectors, or landmarks (e.g., `"Karachi"` or `"Gulberg Lahore"`), causing courier failure.
4. **Unreachable Customers:** Phones switched off or unanswered when the rider arrives.
5. **Duplicate Orders:** Customers clicking "Place Order" multiple times, resulting in duplicate dispatches and double courier charges.
6. **Manual Confirmation Bottlenecks:** Call-center agents manually calling hundreds of customers daily, leading to delays, human error, and high labor costs.
7. **Return-to-Origin (RTO) Losses:** Wasted forward and reverse courier fees, damaged inventory, and tied-up cash flow.

---

## 3. Proposed Solution

CODGuard AI automates the entire pre-dispatch COD verification lifecycle:
1. **Order Ingestion:** Receives COD orders via REST API (or simulated storefront / demo seed) and normalizes Pakistani phone numbers (`03xx...` / `923xx...` → `+923xxxxxxxxx`).
2. **Rule-Based Risk Assessment:** Computes an explainable risk score (`0–100`, categorized as `LOW`, `MEDIUM`, `HIGH`) based on phone validity, address completeness, order value (PKR), customer RTO history, and duplicate/velocity patterns.
3. **Pattern & Duplicate Detection:** Flags repeat orders sharing the same phone, address, or items within a configurable time window.
4. **Automated Customer Outreach:** Sends a WhatsApp confirmation message (via WhatsApp Cloud API or built-in Simulator Mode).
5. **AI Reply Understanding:** Classifies customer replies in English, Urdu, or Roman Urdu into structured intents (`CONFIRM`, `CANCEL`, `CLARIFY_ADDRESS`, `QUESTION`, `UNCLEAR`) and extracts address corrections.
6. **Olostep-Grounded Store Q&A:** Uses **Olostep** to discover, crawl, and scrape the merchant's website (delivery policies, return/exchange policies, FAQs, product details). Customer questions are answered strictly from retrieved store content and **must include clickable source links**.
7. **Automated Follow-Ups:** Periodically reminds unresponsive customers and escalates to `UNREACHABLE` or `NEEDS_HUMAN_REVIEW` after max retries.
8. **Merchant Analytics Dashboard:** Provides real-time visibility into confirmation rates, prevented RTO value (PKR), risk trends, conversation logs, and store knowledge coverage.

---

## 4. Target Audience & User Personas

### Target Audience
- Pakistani Direct-to-Consumer (D2C) e-commerce brands (apparel, electronics, cosmetics, footwear).
- Small and medium online stores running on Shopify, WooCommerce, or custom storefronts.
- Operations managers and store owners handling 20–2,000+ daily COD orders.

### User Personas
1. **Ayesha — D2C Store Owner (Karachi):** Runs a fashion brand shipping nationwide. Loses 18% of COD orders to RTO. Needs automated WhatsApp verification so her small team stops wasting hours on manual confirmation calls.
2. **Bilal — E-Commerce Operations Manager (Lahore):** Manages daily dispatch queues for an electronics store. Needs instant flagging of high-value risky orders, duplicate taps, and incomplete addresses before handing parcels to TCS/Leopards/Trax.
3. **Zain — Online Shopper (Islamabad):** Ordered a jacket via COD, wants to know if there is a 7-day size exchange policy and what the delivery time is before confirming. Replies in Roman Urdu on WhatsApp.

---

## 5. Business Objectives

- Reduce COD Return-to-Origin (RTO) rates by filtering fake, accidental, and duplicate orders before dispatch.
- Eliminate manual confirmation calls for routine orders.
- Increase customer trust and confirmation conversion by answering pre-dispatch policy/product questions instantly with verified store links.
- Quantify prevented RTO losses in PKR for store owners.

---

## 6. Functional Requirements

| ID | Requirement | Priority | Scope |
|---|---|---|---|
| FR-01 | Merchant registration & JWT authentication | Must-Have | MVP |
| FR-02 | Store configuration & Olostep website crawl/scrape (`/v1/maps`, `/v1/crawls`, `/v1/scrapes`) | Must-Have | MVP |
| FR-03 | Knowledge base viewer, category tagging, and Q&A test sandbox | Must-Have | MVP |
| FR-04 | COD order ingestion API with PK phone normalization (`+92`) | Must-Have | MVP |
| FR-05 | Rule-based risk scoring engine (`0–100`, explainable reason codes) | Must-Have | MVP |
| FR-06 | Duplicate & velocity order detection | Must-Have | MVP |
| FR-07 | Automated WhatsApp outreach (Cloud API + Simulator Mode) | Must-Have | MVP |
| FR-08 | LLM intent classification & address extraction (EN / Urdu / Roman Urdu) | Must-Have | MVP |
| FR-09 | Grounded Q&A using Olostep-scraped chunks with mandatory source URLs | Must-Have | MVP |
| FR-10 | Automated follow-up scheduler & escalation (`UNREACHABLE` / `NEEDS_HUMAN_REVIEW`) | Must-Have | MVP |
| FR-11 | Merchant dashboard, orders queue, order detail, risk view, conversations, analytics, settings | Must-Have | MVP |
| FR-12 | Shopify / WooCommerce native webhook plugins | Nice-to-Have | Future |
| FR-13 | Courier API integration (TCS, Leopards, Trax booking) | Nice-to-Have | Future |
| FR-14 | Multi-tenant team RBAC & billing | Nice-to-Have | Future |

---

## 7. Non-Functional Requirements

- **Security:** All API keys (`OLOSTEP_API_KEY`, `LLM_API_KEY`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`, `JWT_SECRET`) stored exclusively in backend environment variables. Passwords hashed with `bcryptjs`. WhatsApp webhooks verified via `X-Hub-Signature-256`.
- **Reliability:** Input validation on all endpoints; centralized error handling; idempotent webhook processing using `whatsappMessageId`.
- **Performance:** Dashboard API responses `< 500ms`; Olostep crawl runs asynchronously with status polling; webhook acknowledges Meta within `< 2s`.
- **Usability:** Clean, responsive UI across desktop, tablet, and mobile viewports.

---

## 8. User Stories & Workflows

### Key User Stories
- *As a merchant*, I want to enter my store URL and have CODGuard AI automatically crawl my delivery, return, and FAQ pages via Olostep so the AI gives accurate, cited answers.
- *As a merchant*, I want incoming COD orders scored for risk and checked for duplicates so I don't ship fake or double orders.
- *As a customer*, I want to confirm, cancel, update my address, or ask a question in Roman Urdu on WhatsApp and get an immediate, helpful response with a link to the store's policy.
- *As an operations manager*, I want unresponsive orders to receive automatic follow-ups and escalate to human review if they still don't reply.

### Core Order Workflow
1. Order arrives (`POST /api/orders`) → Normalized & saved as `PENDING_VERIFICATION`.
2. `DuplicateDetector` & `RiskEngineService` evaluate order → Score & reasons attached.
3. Initial WhatsApp verification message sent → Status becomes `AWAITING_REPLY`, `nextFollowUpAt` set.
4. Customer replies → AI classifies intent:
   - `CONFIRM` → `CONFIRMED`
   - `CANCEL` → `CANCELLED`
   - `CLARIFY_ADDRESS` → Address updated; transitions to `CONFIRMED` or asks confirmation
   - `QUESTION` → Olostep knowledge retrieved → Grounded answer + source URLs sent
   - `UNCLEAR` → `NEEDS_HUMAN_REVIEW`
5. If no reply before `nextFollowUpAt` → Follow-up worker sends reminder (up to `maxFollowUps`), then marks `UNREACHABLE`.

---

## 9. MVP Scope vs. Out-of-Scope

### Essential Hackathon MVP
- Merchant auth (login/register) & store setup.
- Olostep store discovery, crawl, single-URL scrape, and grounded Q&A with source links.
- COD order ingestion, demo seeding, risk scoring, duplicate detection.
- AI conversation agent (EN/Urdu/Roman Urdu) + WhatsApp Cloud API + Simulator Mode.
- Automated follow-up background worker.
- All 9 dashboard pages with live MongoDB data.

### Out-of-Scope (Future Improvements)
- Direct courier parcel booking (TCS/Leopards/PostEx).
- Live Shopify/WooCommerce App Store OAuth installation.
- Voice call AI (IVR) fallback.
- Automated billing/subscription payments.

---

## 10. Success Metrics & Acceptance Criteria

- **Hackathon Demo Success:**
  - Crawls a real Pakistani e-commerce store via Olostep and indexes policy/product pages with source URLs.
  - Ingests normal, duplicate, incomplete-address, and high-value COD orders and accurately scores each.
  - Processes a Roman Urdu customer question (e.g., *"Return policy kya hai?"*) and returns a grounded answer with a clickable source link.
  - Processes a confirmation reply and updates dashboard KPIs and PKR savings in real time.
- **Technical Acceptance:**
  - Backend unit & integration tests pass.
  - Zero secrets exposed in frontend bundle or Git history.
