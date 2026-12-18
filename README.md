# Ehsan TVET

Local improvements dated 2026-11-24 are described in [docs/review-notes.md](docs/review-notes.md), [docs/seo-plan.md](docs/seo-plan.md) and [docs/security-skill-issues.md](docs/security-skill-issues.md). The latest runtime security/API tests require a working isolated environment before release; syntax validation alone is not a security certification.

`npm run build` refreshes the public program pages, homepage catalogue/schema and sitemap from `public/content.json`. It does not publish private local CMS data automatically. The Vercel site remains static until its API and persistent storage are provisioned.

Malay landing page and a working single-admin CMS, added to the supplied `admin-panel` branch. The original property website and its Next.js admin remain intact; this self-contained TVET app is in `tvet/` and does not depend on the property database.

## Run

Requires Node.js 22 or newer. No package installation or build step is needed.

```sh
cd tvet
npm start
```

Landing page: http://localhost:4180. Admin: http://localhost:4180/admin.

Users live in `data/users.json` and the audit log in `data/audit.json`. Roles: Pentadbir (everything, plus users and audit log), Penyunting (site content and programs) and Staf Pertanyaan (enquiries). On the first run a first admin user (`admin`, or `ADMIN_USERNAME`) is created and a random password is printed once; an existing `credentials.json` is migrated to this user. To reset everything, delete `data/users.json` and start with `ADMIN_PASSWORD=...`. Set `ADMIN_PASSWORD` before the first run to choose it. Only a salted scrypt hash is saved. Runtime data lives in `data/` (ignored by Git). Sessions expire after eight hours and are cleared on restart.

## Brand

Primary burgundy: `#4a0a08`. Accent gold: `#cb8920`. Shared across landing page, admin, controls and favicon.

## Features

- Responsive Malay landing page, course filtering and detail dialogs, PDF downloads, video, FAQ and WhatsApp link.
- Contact form saves enquiries to the server; no email service is configured.
- Authenticated admin edits headline, introduction, contact details and three supplied programs.
- Enquiry inbox with status updates, filtering and CSV export.
- Unsaved-change warnings, validation, session protection, basic request rate limiting and same-origin write checks.
- Uses supplied photos, video and course PDFs; the commercial quotation is not published.

## Meta Pixel setup

1. In Meta Events Manager, open the website data source and copy its Pixel ID.
2. Sign in as an administrator, open **Meta Tracking**, paste the ID, enable the pixel and save.
3. Open the public website through **Test Events** in Events Manager and accept ad measurement. Verify `PageView` on a public page, `Lead` after a successful enquiry and `WhatsAppClick` when the WhatsApp button opens.

Visitors can change their choice using **Pilihan privasi**. Tracking is disabled until an administrator enables it and a visitor opts in. The enquiry form works independently of the visitor’s tracking choice. Event calls contain no enquiry form fields.

## Design and motion

The landing page uses a mobile-first editorial layout in `public/design.css`, an arched hero image, staggered desktop cards, a mobile action bar, and native dialog bottom sheets. `public/motion.js` adds one-time viewport reveals, opening transitions, scroll progress, active navigation and FAQ transitions. Motion respects `prefers-reduced-motion`; animations finish when the tab is hidden. Content is visible without motion JavaScript.

## Content verification

Both full-certificate PDFs list one month in one section and twelve months in another. Duration therefore reads “Hubungi penyelaras”. Fees follow supplied screenshots and remain subject to institute confirmation. Marketing copy is draft copy. Existing supplied posters are used as training imagery, not independently verified photographs.

## Validation

`npm test` runs isolated integration tests for login, protected editing, enquiry validation, concurrent submissions, status updates, cross-origin rejection, restart persistence and logout. Tests use a temporary data directory and leave real content untouched.

## Deployment

Run one Node process behind an HTTPS reverse proxy to localhost:4180. Set `NODE_ENV=production` for secure cookies. Keep `DATA_DIR` on a private persistent volume, restrict access and back it up. This file-backed app is for a single instance; use a transactional database before scaling to multiple processes. The included project has not been deployed publicly or connected to the existing property admin database.

The Vercel deployment serves the public landing page from `public/` and the admin API through `api/handler.mjs`. Production uses `DATABASE_URL` (Neon Postgres), `PUBLIC_ORIGIN` (the exact site origin such as `https://ehsantvet.edu.my`; separate several origins with commas, for example the bare domain and `www`) and a private `ADMIN_BOOTSTRAP` JSON object containing the initial admin username, scrypt salt and password hash. The bootstrap is used only while creating the first account. Local development continues to use private files under `data/`.

Production stores CMS records, hashed session tokens, rate limits and audit history transactionally. A database transaction lock prevents concurrent admin writes from overwriting each other across function instances. Images are stored in Postgres and served through a restricted public media endpoint, with a 4 MB upload limit. This small CMS serializes requests and is intended for modest traffic. Monitor the database free-plan quota. Static programme HTML is regenerated from the reviewed versioned catalogue using `npm run build`.
