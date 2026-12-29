# Agent changelog

Notes for later coding agents. Read this before changing `/dr` consultation behaviour or the staff UI.

## 2026-12-29 — QR phone capture and optional offline folder

- `/capture` is public and authorised only by the single-session token in the URL fragment (`src/CapturePage.tsx`, `src/lib/captureLink.ts`, `api/capture.ts`, `api/_lib/captureRelay.ts`). Never move the token into the path or query.
- Files go over a direct WebRTC link, or as end-to-end encrypted chunks through Vercel Runtime Cache. Vercel Blob was unavailable on this account. Do not log tokens or payloads.
- The EMR form stays mounted behind the preview so the phone session survives.
- `src/lib/offlineFolder.ts` and `src/lib/archivePdf.ts` save an optional local copy on Print / Save as PDF. The print flow itself is unchanged. Never send that data to a server.

## 2026-12-23 — by GitHub Coder (second editor bot), approved by Dr. Kenil Shah

Approved for production with PR #10 and PR #11. Do not undo these behaviours unless the owner asks.

### (a) Live clinical AI is manual

The Live AI Clinical Assistant no longer auto-runs the differential or workup while the doctor types.

- Differential and workup run only when the doctor taps **Start interpretation**.
- After a result, later edits do **not** re-run it. The panel shows **Details changed since last interpretation** and a **Re-run interpretation** button.
- Image/video AI descriptions and PDF key-findings extraction may still run on upload. They must not start the differential or workup.
- Key files:
  - `src/components/emr/useLiveClinical.ts` — manual start / re-run only; no debounce or field-change effects that call the AI
  - `src/components/emr/LiveClinicalPanel.tsx` — Start / Re-run UI
  - `src/lib/liveClinical.ts` — client for `/api/consult-clinical-ai`
  - `api/consult-clinical-ai.ts` — differentials and workup endpoint

### (b) Complaints auto-polish

- The manual **Polish with AI** button on the complaints card was removed.
- Leaving the complaints field, or Enter / Done / Next on mobile, polishes the wording when the text is non-empty and changed since the last polish.
- A subtle **Polishing...** label shows while the request is in flight.
- If AI fails, the original text stays. If the doctor edits complaints while the request is in flight, those edits are kept.
- **Undo polish** restores the raw text.
- After leaving the field, focus moves to **Additional history** (`#history-additional`) and that field is scrolled into view.
- Polish must never start Live AI interpretation.
- The separate **AI Suggestions** panel still has its own **Polish Complaints** button.
- Key files:
  - `src/components/emr/SectionClinical.tsx`
  - `src/components/emr/useClinicalAssist.ts`
  - `src/components/emr/ClinicalAssistPanel.tsx`

### (c) Live AI panel position

The Live AI panel is inline between **Patient Reports (PDFs)** and **Provisional diagnosis**, on both mobile and desktop. It is no longer in the desktop sticky sidebar and no longer sits under complaints. The desktop sidebar is only for the AI Suggestions panel.

- Key file: `src/components/emr/EMRForm.tsx`

### (d) No duplicate vitals or exam inputs

The Live AI panel does not add a second vitals or examination form. It reads the existing consultation fields (history, vitals, systemic exam, local exam, media descriptions, report key findings) when the doctor taps Start interpretation.

### (e) Liquid glass restyle

Visual restyle only. No clinical logic changes.

- Glass tokens and utilities live in `src/index.css`: `.glass-page`, `.glass-card`, `.glass-bar`, `.glass-header`, `.glass-input`, `.glass-pill`.
- Shared pieces: `src/components/emr/ui.tsx`, `src/StaffTopBar.tsx`, `src/LoginScreen.tsx`, `src/Consultation.tsx`, `src/components/DateTimeChoiceCard.tsx`, `src/components/PdfImportButton.tsx`, `src/components/emr/LiveClinicalPanel.tsx`, `src/components/emr/ClinicalAssistPanel.tsx`.
- Text contrast must stay at WCAG AA. Inputs and textareas use an opaque-enough fill (`.glass-input`).
- Print and PDF output must stay plain white. Print CSS in `src/index.css` and `src/Consultation.tsx` must not pick up glass backgrounds, blur, or shadows.
- Blur only cards, the header, and the floating bottom bar. Do not blur dozens of chips, inputs, or list rows (mobile performance).
- If `backdrop-filter` is unsupported, the solid fallback in `src/index.css` applies.
- `prefers-reduced-motion` turns off the pill hover/press motion.

## Rules for future agents

- Keep Live AI interpretation manual: it starts only on **Start interpretation** or **Re-run interpretation**.
- Do not put glass styles, translucent fills, or backdrop blur into the printed / PDF prescription.
- Do not add a second vitals or exam form inside the Live AI panel.
- Complaints polish must not trigger the differential or workup.
