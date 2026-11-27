# The Flight Tech Labs

A modern, high-performance static web platform showcasing native desktop software and web applications created by **The Flight Tech Labs**.

---

## 🌐 Overview

**The Flight Tech Labs** serves as the central digital hub and distribution portal for our software suite and digital initiatives:

- **Featured Native Applications**: Flagship desktop tools including [ResumeForge AI](apps/resumeforge-ai/index.html)—an offline-first ATS resume engineering suite for Windows 10/11.
- **Projects & Ecosystem Showcase**: Interactive catalogue detailing live web applications, simulations, and platforms (including Silicon Matrix, NAVIK Simulator, Kumari Kandam, Škoda Volkswagen India Showcase, Oru Payanam Aayiram Kathaigal, and Lumisphere).
- **Lightweight Architecture**: Fully vanilla architecture (HTML5, modern CSS, dynamic ES6 JavaScript) engineered without heavyweight frameworks or build overhead. Content and catalogs are dynamically driven through clean JSON state schemas.

---

## ⚡ Architecture & Tech Stack

| Layer | Technology | Details |
| :--- | :--- | :--- |
| **Frontend Core** | HTML5 / ES6 JavaScript | Semantic, zero-dependency client-side architecture with clean asynchronous data loading |
| **Design System** | Modern Vanilla CSS | Custom utility tokens, glassmorphism, responsive typography, and system dark theme (`assets/css/styles.css`) |
| **State & Data** | Structured JSON | Single source of truth for software releases (`apps.json`) and portfolio sites (`sites.json`) |
| **Routing & Hosting**| Vercel Engine | Clean URL routing (`/apps`, `/faq`), cache controls, custom redirects, and strict security headers via `vercel.json` |
| **SEO & Discoverability** | Standard Meta / XML | Structured Open Graph metadata, semantic document outlines, dynamic XML sitemap, and search engine directives (`robots.txt`) |

---

## 📁 Repository Structure

```text
flighttechlabs/
├── index.html                 # Platform landing & hero showcase
├── apps/
│   ├── index.html             # Software catalog (dynamically rendered from apps.json)
│   └── resumeforge-ai/
│       └── index.html         # Application showcase & release details
├── projects.html              # Web ecosystem directory (dynamically rendered from sites.json)
├── changelog.html             # Centralized versioning & release history
├── faq.html                   # Frequently Asked Questions & user guidance
├── about.html                 # Team overview, philosophy, and mission
├── contact.html               # Contact & communication portal
├── privacy.html               # Privacy Policy
├── terms.html                 # Terms of Service
├── 404.html                   # Custom error page
├── apps.json                  # Data schema: Application registry, releases & changelogs
├── sites.json                 # Data schema: Web projects, descriptions & URLs
├── vercel.json                # Deployment configuration, clean routing & HTTP headers
├── robots.txt                 # Crawler directives
├── sitemap.xml                # SEO index
├── assets/
│   ├── css/
│   │   └── styles.css         # Unified stylesheet & design system
│   ├── js/
│   │   └── main.js            # App hydration, theme handling & client logic
│   └── img/
│       └── favicon.svg        # Brand vector identity
└── downloads/
    └── README.txt             # Distribution asset guidelines & storage notes
```

---

## 📄 Data Schemas

The website utilizes declarative JSON files to manage content dynamically without touching markup:

### 1. Applications (`apps.json`)
Maintains metadata, distribution assets, feature lists, versioning, and release histories for desktop utilities.

```json
{
  "id": "resumeforge-ai",
  "slug": "resumeforge-ai",
  "name": "ResumeForge AI",
  "monogram": "RF",
  "tagline": "Offline-First ATS Resume Engineer",
  "description": "Desktop resume engineer for Windows.",
  "features": ["100% Offline", "Live Preview", "ATS Optimized"],
  "version": "1.0.0",
  "platform": "Windows 10 / 11 (64-bit)",
  "file": "https://github.com/.../releases/download/v1.0.0/...",
  "changelog": [
    {
      "version": "1.0.0",
      "date": "2026-10-23",
      "notes": ["Initial production release"]
    }
  ]
}
```

An app with an empty `file` is treated as not released: its card shows an "In development" chip and a disabled "Coming soon" button. Set `file` (and `downloadLabel`, for example `Download for Android`) when the first release is out.

### 2. Projects & Sites (`sites.json`)
Drives the portfolio index on `projects.html` for associated web applications and client showcases.

```json
{
  "name": "NAVIK Simulator",
  "url": "https://navik-simulator.vercel.app/",
  "monogram": "NS",
  "category": "Simulation & Aviation",
  "about": "A web-based interactive navigation and flight simulator."
}
```

---

## 🛠️ Admin

The public site has no sign-in. The editor lives at `/admin` and is protected by a password.

**What it edits**
- **Downloads**: swap an app's download link for a new release. "Check link" confirms the file answers and fills in the size. Version, date, file name, button text and a changelog entry are updated in the same step.
- **Apps**: every field on the app cards and pages, features, screenshots, changelog, order, adding and deleting apps. A new app gets its page at `/apps/<id>` automatically.
- **Projects**: the sites on the Projects page and the home page.

Edits stay a draft in the browser until **Publish changes**. Publishing sends them to `/api/content`, which validates them and saves them as one commit on GitHub. Vercel redeploys on that commit, so the site updates in about a minute. The same commit keeps `sitemap.xml` and the `<noscript>` lists in step.

**How it works**

| Path | What it does |
|---|---|
| `admin/` | The editor (static page) |
| `api/login.js`, `api/logout.js`, `api/session.js` | Password sign-in with a signed, HttpOnly session cookie (8 hours) |
| `api/content.js` | Loads and saves `apps.json` and `sites.json` |
| `api/check-link.js` | Checks a download link from the server |
| `api/download.js` | `/download/<app>` redirects to the app's current link (short names like `/download/fridgechef` work) |

**Set up on Vercel** (Project > Settings > Environment Variables, then redeploy). See `.env.example`.

| Variable | Value |
|---|---|
| `ADMIN_PASSWORD` | Your admin password, 12 characters or more |
| `SESSION_SECRET` | Random text, 32 characters or more: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `GITHUB_TOKEN` | Fine-grained token: GitHub > Settings > Developer settings > Fine-grained tokens. Repository access: only `TheFlightTechLabs`. Permission: **Contents: Read and write** |
| `GITHUB_REPO` | `theflighttechofficial/TheFlightTechLabs` |
| `GITHUB_BRANCH` | `Main` |

Without these, `/admin` shows what is missing and nobody can sign in.

**Security notes**
- Five wrong passwords lock an IP out for 15 minutes. Serverless instances do not share that counter, so a long password is the real protection.
- Requests that change anything must come from the site itself (Origin check plus a custom header) and carry the session cookie (`SameSite=Strict`).
- `/admin` and `/api` send `noindex` and are blocked in `robots.txt`.
- Rotate `SESSION_SECRET` to sign everyone out. Revoke the GitHub token to stop all saving.

**Internal links.** Every page's footer lists each app, each app page has a "More from The Flight Tech Labs" panel linking the other apps, and app pages carry `SoftwareApplication` and `BreadcrumbList` JSON-LD. These blocks sit between `<!-- ftl:... -->` markers and are rewritten from `apps.json` on every admin save. After editing `apps.json` by hand, run `node scripts/sync-links.js`.

**Run it locally**

```
node scripts/dev-server.js
```

Opens the site at http://localhost:3000 and the admin at http://localhost:3000/admin. Locally, saves are written to the files in this folder instead of GitHub; review them with `git diff`. The password is `ADMIN_PASSWORD` from your shell or a `.env` file, or `local-admin-password` if neither is set.

---

## 🔒 Security & Routing

Configured at the network edge via `vercel.json`:
- **Clean URLs**: Extensionless routing (e.g., `/projects` maps cleanly to `/projects.html`).
- **Download links**: `/download/<app>` is rewritten to `api/download.js`, which reads `apps.json`.
- **Security Headers**: Includes `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `X-XSS-Protection`, and strict `Referrer-Policy`.
- **Attachment Handling**: Content-Disposition controls for software delivery binaries.

---

## ⚖️ License & Copyright

© The Flight Tech Labs. All rights reserved.
