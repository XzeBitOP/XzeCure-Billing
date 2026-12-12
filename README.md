# XzeCure Staff Billing

Official billing tool for XzeCure, intended to run at [staff.xzecure.com](https://staff.xzecure.com).

This is the single billing app for staff. The marketing site at www.xzecure.com no longer hosts `/bill`.

## Features

- Firebase email/password login (same Firebase project as the marketing site)
- Service catalog, cart, visit charges, urgency surcharge, and manual total override
- Invoice number, discounts (amount or %), native print, and PDF export
- WhatsApp receipt share, payment QR, and Google review link on the PDF

## Run locally

```bash
npm install
npm run dev
```

Sign in with a staff Firebase account. Add `localhost` (already typical) and `staff.xzecure.com` under Firebase Authentication → Authorized domains, or login will fail on the custom domain.

## Access

Only allowlisted staff emails can reach the billing screen. Update `src/auth.ts` if the staff list changes, or later switch to Firebase custom claims.

## Staff hub (Billing + Consultation Notes)

- `/` is Billing and `/dr` (alias `/consultation`) is Consultation Notes. Both sit behind the same Firebase staff login (`src/auth.ts` allowlist). The top bar switches between them and keeps the URL in sync.
- Consultation Notes does **not** save anything (no drafts, no database). Use **New patient** between patients; letterhead and doctor details are kept until the page is refreshed.
- Firebase login only works on domains listed in Firebase console → Authentication → Settings → Authorized domains (add `staff.xzecure.com`, and a preview domain if you want to log in on previews).

### AI Suggestions (`api/clinical-assist.ts`)

- Serverless route that polishes complaints and suggests differentials and examinations. Suggestions only: nothing is added to the note unless the doctor clicks.
- Requires `OPENROUTER_API_KEY` in the Vercel project env (server-side only, never `VITE_`-prefixed). Optional: `OPENROUTER_MODEL`, `OPENROUTER_FALLBACK_MODEL`.
- Checks: same-origin, a valid Firebase ID token for an allowlisted staff email, and 30 requests / 10 min per user. Only age, sex, complaints, history and vitals are sent: no name, phone, address or DOB.
- Keep `STAFF_EMAILS` in `api/clinical-assist.ts` in sync with `src/auth.ts`.
