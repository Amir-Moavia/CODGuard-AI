# CODGuard AI — UI/UX Design System

**Product Name:** CODGuard AI  
**Category:** AI-Powered E-Commerce Operations SaaS  
**Design Direction:** Modern, professional, clean, high-trust SaaS operations dashboard.  

---

## 1. Color Palette (HEX)

| Role | Name | HEX | Usage |
|---|---|---|---|
| **Primary** | Deep Navy | `#0F172A` | Sidebar background, primary headings, high-emphasis text |
| **Primary Hover** | Slate Navy | `#1E293B` | Active sidebar items, dark hover states |
| **Secondary** | Indigo | `#4F46E5` | Primary CTA buttons, active links, focus rings |
| **Secondary Hover** | Deep Indigo | `#4338CA` | Primary button hover |
| **Accent** | Emerald Green | `#10B981` | Confirmed status, positive KPIs, RTO savings |
| **Background** | Light Neutral Grey | `#F8FAFC` | Main app canvas |
| **Surface** | Pure White | `#FFFFFF` | Cards, tables, modals, top header |
| **Border** | Cool Grey | `#E2E8F0` | Card borders, table dividers, input outlines |
| **Text Secondary** | Muted Slate | `#64748B` | Captions, table headers, secondary labels |
| **Warning / Medium Risk** | Amber | `#F59E0B` | `MEDIUM` risk, `CLARIFICATION_NEEDED`, `AWAITING_REPLY` |
| **Danger / High Risk** | Rose Red | `#EF4444` | `HIGH` risk, `CANCELLED`, `UNREACHABLE`, error states |
| **Info** | Sky Blue | `#0EA5E9` | `PENDING_VERIFICATION`, Olostep source badges |

---

## 2. Typography

- **Font Family:** `'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`
- **Scale & Weights:**
  - **Page Title (`h1`):** `24px` (`1.5rem`), `font-weight: 700`, `line-height: 1.3`, `#0F172A`
  - **Section Heading (`h2`):** `18px` (`1.125rem`), `font-weight: 600`, `line-height: 1.4`, `#0F172A`
  - **Card Title (`h3`):** `15px` (`0.9375rem`), `font-weight: 600`, `#0F172A`
  - **Body:** `14px` (`0.875rem`), `font-weight: 400`, `line-height: 1.5`, `#334155`
  - **Small / Table Meta:** `12px` (`0.75rem`), `font-weight: 500`, `#64748B`
  - **KPI Metric:** `28px` (`1.75rem`), `font-weight: 700`, `tabular-nums`, `#0F172A`

---

## 3. Spacing, Radius & Shadows

- **Spacing Scale:** Tailwind `4px` base grid (`p-4` = 16px, `p-6` = 24px, `gap-4` = 16px, `gap-6` = 24px).
- **Border Radius:**
  - Cards & Modals: `12px` (`rounded-xl`)
  - Buttons & Inputs: `8px` (`rounded-lg`)
  - Badges & Pills: `9999px` (`rounded-full`)
- **Shadows:**
  - Cards: `0 1px 3px rgba(15, 23, 42, 0.06)` (`shadow-sm`)
  - Modals / Dropdowns: `0 10px 25px rgba(15, 23, 42, 0.12)` (`shadow-lg`)

---

## 4. Core UI Components

- **Buttons:**
  - *Primary:* `bg-[#4F46E5] hover:bg-[#4338CA] text-white font-medium px-4 py-2 rounded-lg`
  - *Secondary:* `bg-white border border-[#E2E8F0] hover:bg-slate-50 text-[#0F172A] font-medium px-4 py-2 rounded-lg`
  - *Success / Confirm:* `bg-[#10B981] hover:bg-emerald-600 text-white`
  - *Danger / Cancel:* `bg-[#EF4444] hover:bg-red-600 text-white`
- **Inputs:** `bg-white border border-[#E2E8F0] rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-[#4F46E5] focus:border-[#4F46E5] outline-none`.
- **Cards & Tables:** White surface (`#FFFFFF`), `1px solid #E2E8F0`, `rounded-xl`. Tables use uppercase `12px` `#64748B` headers (`bg-slate-50`), `14px` rows with subtle hover (`hover:bg-slate-50/80`).
- **Sidebar Navigation:** Fixed `240px` left rail (`#0F172A`) on desktop, collapsible slide-over drawer on mobile. Displays CODGuard AI logo, navigation links with Lucide icons, and active store indicator at bottom.
- **Dashboard Layout:** `Sidebar` + `Topbar` (page title, store WhatsApp mode pill `Simulator` / `Live`, user avatar/logout) + scrollable `#F8FAFC` content container (`max-w-7xl mx-auto p-4 md:p-6`).

---

## 5. Status Badges & Risk Indicators

### Verification Status Badges (Pill)
- `CONFIRMED`: Emerald (`bg-emerald-50 text-emerald-700 border-emerald-200`)
- `AWAITING_REPLY`: Amber (`bg-amber-50 text-amber-700 border-amber-200`)
- `CLARIFICATION_NEEDED`: Orange (`bg-orange-50 text-orange-700 border-orange-200`)
- `PENDING_VERIFICATION`: Sky (`bg-sky-50 text-sky-700 border-sky-200`)
- `NEEDS_HUMAN_REVIEW`: Indigo (`bg-indigo-50 text-indigo-700 border-indigo-200`)
- `CANCELLED` / `UNREACHABLE`: Rose (`bg-rose-50 text-rose-700 border-rose-200`)

### Risk Indicators
- `LOW (0–34)`: Emerald dot + score (`15/100 Low`)
- `MEDIUM (35–69)`: Amber dot + score (`45/100 Medium`)
- `HIGH (70–100)`: Rose dot + score (`85/100 High`) + optional `DUPLICATE` tag.

---

## 6. Responsive Breakpoints & UI States

- **Breakpoints:** Mobile `< 768px` (drawer sidebar, stacked cards), Tablet `768px–1023px` (2-col KPI grid), Desktop `>= 1024px` (persistent sidebar, 4-col KPI grid, split order detail).
- **Empty States:** Centered icon, clear message, and primary CTA (e.g., *"No orders yet — Seed Demo Orders or Create a Test Order"*).
- **Loading States:** Clean skeleton shimmer blocks matching card/table geometry.
- **Error States:** Dismissible inline alert banner (`bg-rose-50 border-rose-200 text-rose-800`) with retry action.
- **Notifications & Alerts:** Top-right toast notifications (`success`, `warning`, `error`) auto-dismissing after 4 seconds.

---

## 7. Page Designs (9 Pages)

1. **Login & Registration (`/login`, `/register`):** Centered card on `#F8FAFC` with CODGuard AI Deep Navy branding, email/password fields, store name (on register), and clear validation feedback.
2. **Main Dashboard (`/`):** 4 KPI cards (Total Orders, Confirmation Rate %, High-Risk Flagged, Estimated RTO Savings in PKR), Verification Status summary bar, and "Action Required" table (`NEEDS_HUMAN_REVIEW` / `CLARIFICATION_NEEDED`).
3. **Orders Management (`/orders`):** Search + filter bar (Status, Risk Level), "New Test Order" & "Seed Demo Orders" buttons, paginated order table with risk score, duplicate badge, city, PKR total, and status.
4. **Order Details (`/orders/:id`):** Two-column split:
   - *Left:* Customer & Pakistani address completeness check, items & PKR total, Explainable Risk Score breakdown (rule-by-rule points), Duplicate link, Manual Override buttons (`Confirm`, `Cancel`).
   - *Right:* WhatsApp-style conversation thread with delivery ticks, AI intent badges, **clickable Olostep source citation links** under Q&A replies, and an inline "Simulate Customer Reply" box.
5. **Risk Assessment (`/risk`):** Dedicated view of `HIGH` and `MEDIUM` risk orders, duplicate clusters, and top triggered risk rules (e.g., Incomplete Address, Duplicate Phone, High-Value COD).
6. **Customer Conversations (`/conversations`):** Unified inbox list on the left (order ID, customer phone, last message, status) and selected conversation thread on the right.
7. **Store Knowledge Base (`/knowledge`):** Store URL form + "Discover & Crawl with Olostep" button, crawl status indicator, single-URL scrape input, categorized chunks (`DELIVERY`, `RETURNS`, `FAQ`, `PRODUCT`) with source links, and "Test AI Q&A" sandbox.
8. **Analytics (`/analytics`):** Confirmation vs. Cancellation vs. Unreachable breakdown, Risk Level distribution, Top Pakistani Cities by order/risk volume, and total PKR saved from prevented RTOs.
9. **Settings (`/settings`):** Store profile, risk engine thresholds (`highValueThresholdPKR`, `duplicateWindowHours`), follow-up cadence (`followUpIntervalMinutes`, `maxFollowUps`), and WhatsApp mode toggle (`SIMULATOR` vs `CLOUD_API`).
