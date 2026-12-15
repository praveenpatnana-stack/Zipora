import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import express from 'express';
import type {NextFunction, Request, Response} from 'express';

const PORT = Number(process.env.PORT) || 3000;
const MAX_URL_LENGTH = 2048;
const MAX_SLUG_WORDS = 3;
const MAX_SLUG_LENGTH = 36;

const RESERVED_SLUGS = new Set([
  'api',
  'assets',
  'src',
  'public',
  'static',
  'images',
  'styles',
  'script',
  'health',
  'favicon',
  'robots',
  'sitemap',
]);

const GENERIC_PATH_SEGMENTS = new Set([
  'p',
  'dp',
  'gp',
  'en',
  'us',
  'uk',
  'de',
  'fr',
  'es',
  'blog',
  'post',
  'posts',
  'article',
  'articles',
  'news',
  'product',
  'products',
  'item',
  'items',
  'category',
  'categories',
  'collection',
  'collections',
  'page',
  'pages',
  'view',
  'detail',
  'details',
  'index',
  'home',
  'shop',
  'store',
  'archive',
  'tag',
  'tags',
  'docs',
  'doc',
  'help',
  'support',
  'watch',
  'user',
  'users',
  'u',
  's',
  'c',
  'v',
]);

const STOP_WORDS = new Set([
  'a',
  'an',
  'the',
  'and',
  'or',
  'of',
  'in',
  'on',
  'at',
  'to',
  'for',
  'with',
  'by',
  'from',
  'is',
  'are',
  'was',
  'be',
  'it',
  'this',
  'that',
  'your',
  'our',
  'my',
  'about',
  'into',
  'over',
  'how',
  'what',
  'why',
  'when',
  'where',
  'best',
  'top',
  'new',
  'get',
  'buy',
  'shop',
  'page',
  'post',
  'article',
  'project',
  'item',
  'detail',
  'details',
  'info',
  'view',
  'link',
  'url',
  'html',
  'htm',
  'php',
  'aspx',
  'www',
  'com',
  'org',
  'net',
]);

const FALLBACK_ADJECTIVES = [
  'amber',
  'bright',
  'calm',
  'clear',
  'crisp',
  'fresh',
  'gentle',
  'golden',
  'green',
  'keen',
  'light',
  'lively',
  'lucid',
  'mild',
  'mint',
  'neat',
  'noble',
  'open',
  'plain',
  'pure',
  'quick',
  'quiet',
  'rapid',
  'sharp',
  'silver',
  'sleek',
  'smooth',
  'solid',
  'steady',
  'swift',
  'vivid',
  'warm',
];

const FALLBACK_NOUNS = [
  'anchor',
  'arch',
  'beacon',
  'branch',
  'bridge',
  'brook',
  'canyon',
  'cedar',
  'cloud',
  'coast',
  'crest',
  'field',
  'forest',
  'garden',
  'glade',
  'grove',
  'harbor',
  'haven',
  'hill',
  'island',
  'meadow',
  'oak',
  'path',
  'peak',
  'pine',
  'meadows',
  'ridge',
  'river',
  'shore',
  'spring',
  'stone',
  'valley',
];

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.resolve(DATA_DIR, 'zipora.db');

interface UrlRow {
  slug: string;
  original_url: string;
  created_at: string;
}

function initDatabase(): DatabaseSync {
  fs.mkdirSync(DATA_DIR, {recursive: true});
  const db = new DatabaseSync(DB_FILE);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS urls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      original_url TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_urls_slug ON urls(slug);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_urls_original_url ON urls(original_url);
  `);
  return db;
}

function validateAndNormalizeUrl(
  rawInput: unknown,
): {ok: true; url: string} | {ok: false; error: string} {
  if (typeof rawInput !== 'string') {
    return {ok: false, error: 'Please enter a URL to shorten.'};
  }

  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {ok: false, error: 'Please enter a URL to shorten.'};
  }

  if (trimmed.length > MAX_URL_LENGTH) {
    return {ok: false, error: 'URL is too long. Maximum length is 2,048 characters.'};
  }

  if (/[\s\u0000-\u001F\u007F]/.test(trimmed)) {
    return {ok: false, error: 'Please enter a valid URL without spaces.'};
  }

  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(trimmed);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (scheme !== 'http' && scheme !== 'https') {
      return {ok: false, error: 'Please enter a valid HTTP or HTTPS URL.'};
    }
  }

  const candidate = schemeMatch ? trimmed : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return {ok: false, error: 'Please enter a valid URL (for example, https://example.com).'};
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {ok: false, error: 'Please enter a valid HTTP or HTTPS URL.'};
  }

  if (!parsed.hostname || !parsed.hostname.includes('.')) {
    return {ok: false, error: 'Please enter a valid URL with a domain name.'};
  }

  const tld = parsed.hostname.split('.').pop() || '';
  if (!/^[a-zA-Z0-9-]{2,}$/.test(tld)) {
    return {ok: false, error: 'Please enter a valid URL with a domain name.'};
  }

  return {ok: true, url: parsed.toString()};
}

function isOpaqueIdToken(token: string): boolean {
  if (/^\d+$/.test(token)) return true;
  if (token.length >= 7 && /\d/.test(token) && /[a-z]/.test(token)) return true;
  if (token.length >= 10 && /^[0-9a-f]+$/.test(token)) return true;
  return false;
}

function extractWordsFromSegment(segment: string): string[] {
  let decoded = segment;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    decoded = segment;
  }

  // Strip common file extensions at the end of path segments
  const withoutExtension = decoded.replace(/\.(html?|php|aspx?|jsp|pdf|json|xml)$/i, '');

  // Split camelCase boundaries, then non-alphanumeric separators
  const normalized = withoutExtension
    .replace(/([a-z])([A-Z])/g, '$1-$2')
    .toLowerCase();

  const rawTokens = normalized.split(/[^a-z0-9]+/).filter(Boolean);
  const meaningful: string[] = [];

  for (const token of rawTokens) {
    if (token.length < 2) continue;
    if (STOP_WORDS.has(token)) continue;
    if (isOpaqueIdToken(token)) continue;
    if (!meaningful.includes(token)) {
      meaningful.push(token);
    }
  }

  return meaningful;
}

function generateReadableFallbackSlug(): string {
  const adjective = FALLBACK_ADJECTIVES[crypto.randomInt(FALLBACK_ADJECTIVES.length)];
  const noun = FALLBACK_NOUNS[crypto.randomInt(FALLBACK_NOUNS.length)];
  return `${adjective}-${noun}`;
}

function buildCandidateSlug(parsedUrl: URL): string {
  const rawSegments = parsedUrl.pathname.split('/').filter(Boolean);
  const segmentWordLists: string[][] = [];

  for (const segment of rawSegments) {
    const cleanedSegment = segment.toLowerCase().replace(/\.(html?|php|aspx?|jsp|pdf)$/i, '');
    if (GENERIC_PATH_SEGMENTS.has(cleanedSegment)) continue;
    if (/^\d+$/.test(cleanedSegment)) continue;

    const words = extractWordsFromSegment(segment);
    if (words.length > 0) {
      segmentWordLists.push(words);
    }
  }

  let chosenWords: string[] = [];

  if (segmentWordLists.length > 0) {
    // Prefer the most specific trailing segment first
    const lastWords = segmentWordLists[segmentWordLists.length - 1];
    chosenWords = [...lastWords];

    // If trailing segment only gave 1 word, combine with an earlier meaningful segment
    if (chosenWords.length < 2 && segmentWordLists.length > 1) {
      const priorWords = segmentWordLists[segmentWordLists.length - 2];
      const merged: string[] = [];
      for (const word of [...priorWords, ...chosenWords]) {
        if (!merged.includes(word)) {
          merged.push(word);
        }
      }
      chosenWords = merged;
    }
  } else {
    // Fallback to readable host label when the URL has no meaningful path
    const hostParts = parsedUrl.hostname
      .toLowerCase()
      .split('.')
      .filter((part) => part && part !== 'www' && part !== 'm' && part !== 'app');
    if (hostParts.length >= 2) {
      const domainLabel = hostParts[0];
      if (domainLabel !== 'example' && !/^\d+$/.test(domainLabel)) {
        chosenWords = extractWordsFromSegment(domainLabel);
      }
    }
  }

  if (chosenWords.length === 0) {
    return generateReadableFallbackSlug();
  }

  const trimmedWords: string[] = [];
  let currentLength = 0;

  for (const word of chosenWords) {
    const nextLength = currentLength === 0 ? word.length : currentLength + 1 + word.length;
    if (trimmedWords.length >= MAX_SLUG_WORDS || nextLength > MAX_SLUG_LENGTH) {
      break;
    }
    trimmedWords.push(word);
    currentLength = nextLength;
  }

  const slug = trimmedWords.join('-').replace(/^-+|-+$/g, '');
  if (!slug || slug.length < 2 || RESERVED_SLUGS.has(slug)) {
    return generateReadableFallbackSlug();
  }

  return slug;
}

function generateRandomSuffix(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let result = '';
  for (let i = 0; i < 4; i++) {
    result += chars[crypto.randomInt(chars.length)];
  }
  return result;
}

function resolveBaseUrl(req: Request): string {
  const configuredShortBase = process.env.SHORT_BASE_URL?.trim();
  if (
    configuredShortBase &&
    /^https?:\/\//i.test(configuredShortBase) &&
    !configuredShortBase.includes('MY_')
  ) {
    return configuredShortBase.replace(/\/+$/, '');
  }

  const hostHeader = req.get('x-forwarded-host') || req.get('host');
  if (hostHeader && /^[a-zA-Z0-9.-]+(:\d+)?$/.test(hostHeader)) {
    const protoHeader = req.get('x-forwarded-proto');
    const proto =
      protoHeader === 'http' || protoHeader === 'https'
        ? protoHeader
        : req.protocol === 'https'
          ? 'https'
          : 'http';
    return `${proto}://${hostHeader}`;
  }

  const envAppUrl = process.env.APP_URL?.trim();
  if (envAppUrl && /^https?:\/\//i.test(envAppUrl) && !envAppUrl.includes('MY_')) {
    return envAppUrl.replace(/\/+$/, '');
  }

  return `http://localhost:${PORT}`;
}

async function startServer(): Promise<void> {
  const db = initDatabase();

  const findByOriginalUrl = db.prepare('SELECT slug, original_url, created_at FROM urls WHERE original_url = ?');
  const findBySlug = db.prepare('SELECT slug, original_url, created_at FROM urls WHERE slug = ?');
  const insertUrl = db.prepare('INSERT INTO urls (slug, original_url, created_at) VALUES (?, ?, ?)');

  function reserveUniqueSlug(baseSlug: string): string {
    if (!RESERVED_SLUGS.has(baseSlug) && !findBySlug.get(baseSlug)) {
      return baseSlug;
    }

    for (let counter = 2; counter <= 15; counter++) {
      const candidate = `${baseSlug}-${counter}`;
      if (!RESERVED_SLUGS.has(candidate) && !findBySlug.get(candidate)) {
        return candidate;
      }
    }

    for (let attempt = 0; attempt < 15; attempt++) {
      const candidate = `${baseSlug}-${generateRandomSuffix()}`;
      if (!RESERVED_SLUGS.has(candidate) && !findBySlug.get(candidate)) {
        return candidate;
      }
    }

    throw new Error('Could not generate a unique short link.');
  }

  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({limit: '16kb'}));

  app.post('/api/shorten', (req: Request, res: Response) => {
    const body = req.body as {url?: unknown} | undefined;
    const validation = validateAndNormalizeUrl(body?.url);
    if (!validation.ok) {
      res.status(400).json({error: validation.error});
      return;
    }

    const originalUrl = validation.url;
    const baseUrl = resolveBaseUrl(req);

    // Avoid shortening an already-shortened link pointing to this service
    try {
      const parsedInput = new URL(originalUrl);
      const parsedBase = new URL(baseUrl);
      const maybeSlug = parsedInput.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
      if (parsedInput.host === parsedBase.host && maybeSlug) {
        const existingShort = findBySlug.get(maybeSlug) as UrlRow | undefined;
        if (existingShort) {
          res.json({
            slug: existingShort.slug,
            shortUrl: `${baseUrl}/${existingShort.slug}`,
            originalUrl: existingShort.original_url,
          });
          return;
        }
      }
    } catch {
      // Ignore host parsing errors
    }

    const existing = findByOriginalUrl.get(originalUrl) as UrlRow | undefined;
    if (existing) {
      res.json({
        slug: existing.slug,
        shortUrl: `${baseUrl}/${existing.slug}`,
        originalUrl: existing.original_url,
      });
      return;
    }

    const parsedUrl = new URL(originalUrl);
    const candidateSlug = buildCandidateSlug(parsedUrl);

    let savedSlug = '';
    for (let retry = 0; retry < 5; retry++) {
      const uniqueSlug = reserveUniqueSlug(candidateSlug);
      try {
        insertUrl.run(uniqueSlug, originalUrl, new Date().toISOString());
        savedSlug = uniqueSlug;
        break;
      } catch {
        // Retry if another concurrent request claimed the slug or URL
        const raced = findByOriginalUrl.get(originalUrl) as UrlRow | undefined;
        if (raced) {
          savedSlug = raced.slug;
          break;
        }
      }
    }

    if (!savedSlug) {
      res.status(500).json({error: 'Unable to save shortened URL. Please try again.'});
      return;
    }

    res.status(201).json({
      slug: savedSlug,
      shortUrl: `${baseUrl}/${savedSlug}`,
      originalUrl,
    });
  });

  app.get('/:slug', (req: Request, res: Response, next: NextFunction) => {
    const rawSlug = req.params.slug;
    if (typeof rawSlug !== 'string') {
      next();
      return;
    }

    const slug = rawSlug.toLowerCase();
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 64) {
      next();
      return;
    }

    const row = findBySlug.get(slug) as UrlRow | undefined;
    if (!row || !/^https?:\/\//i.test(row.original_url)) {
      next();
      return;
    }

    res.setHeader('Cache-Control', 'no-store');
    res.redirect(302, row.original_url);
  });

  if (process.env.NODE_ENV !== 'production') {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Zipora server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Zipora server:', err);
  process.exit(1);
});
