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
