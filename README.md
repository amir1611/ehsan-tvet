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

## Performance

The first screen was never the slow part (about 1 s on a 10 Mbps connection). What made the site feel slow was everything below it: scrolling the whole homepage downloaded 8.8 MB on desktop and 7.8 MB on mobile, mostly images far larger than shown. `pengambilan-januari-2027.png` was 5.2 MB (2048 px, shown about 400 px wide), four campus photos of 270–480 KB were shown at 600 px or less, the social preview image was 1.9 MB and the video 23 MB. A second visit felt fast only because browsers cache those files for 7 days.

Measured on localhost with a cold cache, before → after this change:

| | Before | After |
| --- | --- | --- |
| Campus section fully loaded, phone on 5 Mbps | 12.7 s | 1.7 s |
| Campus section fully loaded, desktop on 10 Mbps | 7.3 s | 1.1 s |
| Site's own files for a full scroll | 7.3 MB | 0.86 MB |
| Whole page for a full scroll, desktop / mobile (incl. the Instagram feed) | 8.9 / 8.0 MB | 2.4 / 1.4 MB |
| `video.mp4` | 23 MB | 5.5 MB |
| Social preview image | 1.9 MB | 0.18 MB |

The Elfsight Instagram feed (about 1.5 MB on desktop) is now the heaviest thing on the page; its script loads only when the feed is about a screen away. The feed's size can only be reduced in the Elfsight widget settings (fewer posts).

- **Images.** Originals in `public/assets/` keep their names (the CMS stores them) and are never renamed or deleted. After adding or replacing an image there, run `npm run media` (on a Mac, needs `brew install webp`), which adds resized WebP copies to `public/assets/opt/` as `<name>-<width>-<hash8>.webp` plus `manifest.json`, then `npm run build`, which puts the matching `srcset` into the pages and stamps `?v=<hash>` on the site's CSS/JS URLs. Commit both outputs.
- **Admin uploads** have no WebP copies and are served as uploaded, so the admin scales any image wider or taller than 1600 px, or larger than about 600 KB, to at most 1600 px in the browser and uploads it as WebP (JPEG where the browser cannot write WebP; PNGs with transparency stay PNG). The 4 MB server limit and accepted types are unchanged.
- **Fonts** (DM Sans, Manrope) are self-hosted in `public/assets/fonts/`; the content security policy no longer allows `fonts.googleapis.com` or `fonts.gstatic.com`.

Cache policy, the same in `server.mjs` and `vercel.json` (checked by `npm test`), and in `deploy/litespeed.htaccess` for LiteSpeed:

| Files | `Cache-Control` |
| --- | --- |
| Images in `/assets/opt/`, fonts in `/assets/fonts/`, `.css`/`.js` requested with `?v=` | `public, max-age=31536000, immutable`: the name or URL changes whenever the content does |
| HTML, `/assets/opt/manifest.json`, originals in `/assets/` (for example `video.mp4`, replaced in place), everything else | `public, max-age=0, must-revalidate` with an ETag, so unchanged files answer 304 |
| `/admin` | `no-store` |

Dot-files such as `.htaccess` and `.env` are never served; `/.well-known/` still is.

**cPanel / LiteSpeed.** LiteSpeed serves files from the domain's document root itself (compressed, 7-day cache by default); only pages and `/api/*` reach Node. `deploy/litespeed.htaccess` holds the rules that add the year-long cache for `/assets/opt/` and `/assets/fonts/`, the WebP/WOFF2/MP4 types and the dot-file block. It lives outside `public/` on purpose, so no upload or `git pull` can overwrite the document root's own `.htaccess`. Add its rules by hand, once:

1. In cPanel → Domains, note the document root of `ehsantvet.edu.my`, and open its `.htaccess` in File Manager (Settings → Show Hidden Files).
2. If it has a `# DO NOT REMOVE. CLOUDLINUX PASSENGER CONFIGURATION BEGIN … END` block, that block connects the domain to the Node app (Setup Node.js App writes it): never delete or replace it. Paste the contents of `deploy/litespeed.htaccess` below the END line, and save.
3. If the document root is a copy of `public/` (for example `public_html`), copy the whole of `public/` there on every deploy, including `assets/opt/`, `assets/fonts/` and the rebuilt CSS/JS; otherwise LiteSpeed serves stale files under the new `?v=` URLs.
4. Check: `curl -sI https://ehsantvet.edu.my/assets/fonts/dm-sans-v17-latin.woff2` shows `content-type: font/woff2` and `cache-control: public, max-age=31536000, immutable`; `curl -sI https://ehsantvet.edu.my/.htaccess` answers 403 or 404; the homepage, `/program/satu-fasa` and `/api/content` still answer 200. If anything answers 500, remove the added rules again.
