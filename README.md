Zipora :-

* A minimal, fast URL shortener that turns long web links into short, readable, shareable URLs.

Features :-

* Readable Custom Slugs: Extracts meaningful keywords from the original URL path, removes filler words and tracking parameters, and formats links in lowercase with hyphens (e.g., /interior-design, /wireless-headphones).

* Automatic Uniqueness: Appends a numeric suffix (-2, -3, etc.) if a slug is already taken, or generates a clean two-word slug when no keywords are available.

* Persistent Storage & Redirects: Stores link mappings in a SQLite database (data/zipora.db) and redirects visitors using HTTP 302 responses.

* One-Click Copy & Open: Copies the generated short URL to the clipboard with `"Copied!"` feedback, or opens the shortened link directly in a new tab using the **Open** button beside it.
* URL Validation: Blocks empty values, spaces, invalid domains, and unsafe URL schemes on both the frontend and backend.

Tech Stack :-

- Frontend: React, TypeScript, Tailwind CSS, Lucide Icons
- Backend: Express, Node.js (node:sqlite)
- uild Tool: Vite

Getting Started :-

* Prerequisites
Node.js v22.5

Run Locally :-

- Install dependencies:

npm install

- Start the development server:

npm run dev

Production Build :-

npm run build
npm start

Environment Variables :-

* Copy .env.example to .env if you want to customize settings:
      - PORT — Server port (defaults to 3000)

* SHORT_BASE_URL — Custom domain used when generating short links (for example, https://zipora.com). Leave empty locally to use the active host origin.

API Endpoints :-

* POST /api/shorten — Validates { "url": "https://..." }, creates or returns the shortened link ({ slug, shortUrl, originalUrl }).

* GET /:slug — Looks up the slug in SQLite and redirects to the original URL (302 Found).
