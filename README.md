# XzeCure Staff Billing

Official billing tool for XzeCure, intended to run at [staff.xzecure.com](https://staff.xzecure.com).

This is the single billing app for staff. The marketing site at www.xzecure.com no longer hosts `/bill`.

## Features

- Simple username + password staff login (checked on the server by `api/staff-auth.ts`)
- Service catalog, cart, visit charges, urgency surcharge, and manual total override
- Invoice number, discounts (amount or %), native print, and PDF export
- WhatsApp receipt share, payment QR, and Google review link on the PDF

## Run locally

```bash
npm install
npm run dev
```

`npm run dev` serves the page only, not the `/api` routes, so login does not work under plain Vite. Use `vercel dev` to run the page and the API routes together.

## Access

One staff login (username checked case-insensitively). The server stores only a salted scrypt hash of the password and sets a signed HttpOnly session cookie (30 days). Optional env: `STAFF_SESSION_SECRET`, `STAFF_PASSWORD_HASH`.

## Staff hub (Billing + Consultation Notes)

- `/` is Billing and `/dr` (alias `/consultation`) is Consultation Notes. Both sit behind the same username/password staff login. The top bar switches between them and keeps the URL in sync.
- Consultation Notes does **not** save anything (no drafts, no database). Use **New patient** between patients; letterhead and doctor details are kept until the page is refreshed.
- On `/dr`, the Live AI Clinical Assistant waits until the doctor taps **Start interpretation**. Typing, vitals, examination, image/video descriptions and report key findings do not start a differential on their own. After a result, edits show a hint and a **Re-run interpretation** button. Image/video AI descriptions and PDF key-findings extraction still run when those files are uploaded.
- Leaving the complaints field polishes the wording automatically when the text is new. **Undo polish** restores the original text. Polish does not start the differential.
- Agent notes for the 2026-12-23 consultation and UI changes: [`docs/CHANGELOG-AGENTS.md`](docs/CHANGELOG-AGENTS.md).

### AI Suggestions (`api/clinical-assist.ts`)

- Serverless route that polishes complaints and suggests differentials and examinations. Complaint polish is applied when the doctor leaves the field, and can be undone. Other suggestions are added only when the doctor clicks.
- Requires `OPENROUTER_API_KEY` in the Vercel project env (server-side only, never `VITE_`-prefixed). Optional: `OPENROUTER_MODEL`, `OPENROUTER_FALLBACK_MODEL`.
- Checks: same-origin, a valid signed staff session cookie (from `/api/staff-auth`), and 30 requests / 10 min per user. Only age, sex, complaints, history and vitals are sent: no name, phone, address or DOB.
- The session-cookie check is duplicated in `api/staff-auth.ts` and `api/clinical-assist.ts`; keep them in sync.
