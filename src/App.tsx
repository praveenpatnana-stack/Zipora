import {useRef, useState} from 'react';
import type {FormEvent} from 'react';
import {AlertCircle, Check, Copy, ExternalLink} from 'lucide-react';

interface ShortenResponse {
  slug?: string;
  shortUrl?: string;
  originalUrl?: string;
  error?: string;
}

function validateUrlInput(rawValue: string): {ok: true; url: string} | {ok: false; error: string} {
  const trimmed = rawValue.trim();
  if (!trimmed) {
    return {ok: false, error: 'Please enter a URL to shorten.'};
  }

  if (trimmed.length > 2048) {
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

  try {
    const parsed = new URL(candidate);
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
  } catch {
    return {ok: false, error: 'Please enter a valid URL (for example, https://example.com).'};
  }
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback for restricted clipboard contexts
    }
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}

export default function App() {
  const [inputUrl, setInputUrl] = useState('');
  const [shortUrl, setShortUrl] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage('');
    setCopied(false);

    const validation = validateUrlInput(inputUrl);
    if (!validation.ok) {
      setShortUrl('');
      setErrorMessage(validation.error);
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch('/api/shorten', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({url: validation.url}),
      });

      const data = (await response.json()) as ShortenResponse;

      if (!response.ok || (!data.slug && !data.shortUrl)) {
        setShortUrl('');
        setErrorMessage(data.error || 'Failed to shorten URL. Please try again.');
        return;
      }

      const resolvedUrl =
        data.shortUrl && /^https?:\/\//i.test(data.shortUrl)
          ? data.shortUrl
          : data.slug
            ? `${window.location.origin}/${data.slug}`
            : '';

      if (!/^https?:\/\//i.test(resolvedUrl)) {
        setShortUrl('');
        setErrorMessage('Received an invalid shortened URL. Please try again.');
        return;
      }

      setShortUrl(resolvedUrl);
    } catch {
      setShortUrl('');
      setErrorMessage('Unable to reach the server. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleCopy() {
    if (!shortUrl) return;

    const ok = await copyTextToClipboard(shortUrl);
    if (!ok) {
      setErrorMessage('Could not copy to clipboard. Please copy the link manually.');
      return;
    }

    setCopied(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopied(false);
    }, 2000);
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <header className="w-full px-6 py-6 sm:px-10">
        <div className="max-w-5xl mx-auto flex items-center justify-center sm:justify-start">
          <a
            href="/"
            className="text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded-md"
          >
            Zipora
          </a>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 sm:px-6 pb-12 pt-4">
        <div className="w-full max-w-xl">
          <div className="text-center">
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 text-balance">
              Shorten Your Long URL
            </h1>
            <p className="mt-3 text-base text-slate-500">
              Turn long links into short, shareable URLs.
            </p>
          </div>

          <div className="mt-8 bg-white rounded-2xl border border-slate-200/80 shadow-[0_8px_30px_rgba(15,23,42,0.04)] p-6 sm:p-8">
            <form onSubmit={handleSubmit} noValidate className="space-y-3">
              <div>
                <label htmlFor="original-url-input" className="sr-only">
                  Original URL
                </label>
                <input
                  id="original-url-input"
                  type="url"
                  inputMode="url"
                  autoComplete="off"
                  spellCheck={false}
                  value={inputUrl}
                  onChange={(e) => {
                    setInputUrl(e.target.value);
                    if (errorMessage) setErrorMessage('');
                  }}
                  placeholder="Paste your original URL here..."
                  aria-invalid={Boolean(errorMessage)}
                  className="w-full h-12 px-4 rounded-xl border border-slate-200 bg-white text-slate-900 placeholder:text-slate-400 text-base transition-colors duration-150 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
                />
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full h-12 px-6 rounded-xl bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white text-base font-semibold transition-colors duration-150 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
              >
                {isSubmitting ? 'Shortening...' : 'Shorten URL'}
              </button>
            </form>

            {errorMessage && (
              <div
                role="alert"
                className="mt-4 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50/70 px-3.5 py-3 text-sm text-red-700"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{errorMessage}</span>
              </div>
            )}

           {shortUrl && (
           <div className="mt-5 pt-5 border-t border-slate-100">
             <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
               <a
                 href={shortUrl}
                 target="_blank"
                 rel="noopener noreferrer"
                 className="min-w-0 flex-1 font-mono text-sm sm:text-base text-slate-900 hover:text-blue-600 truncate transition-colors duration-150"
               >
                 {shortUrl}
               </a>
               <div className="flex items-center gap-2 shrink-0">
                 <button
                   type="button"
                   onClick={handleCopy}
                   className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-sm font-medium text-slate-700 transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                 >
                   {copied ? (
                     <>
                       <Check className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                       <span className="text-emerald-700">Copied!</span>
                     </>
                   ) : (
                     <>
                       <Copy className="w-4 h-4 text-slate-500" aria-hidden="true" />
                       <span>Copy</span>
                     </>
                   )}
                 </button>
                 <a
                   href={shortUrl}
                   target="_blank"
                   rel="noopener noreferrer"
                   className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-sm font-medium text-slate-700 transition-colors duration-150 whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                 >
                   <ExternalLink className="w-4 h-4 text-slate-500" aria-hidden="true" />
                   <span>Open</span>
                 </a>
               </div>
             </div>
           </div>
         )}
          </div>
        </div>
      </main>

      <footer className="w-full py-6 px-6 text-center text-xs text-slate-400">
        Copyright © 2026 Zipora. All rights reserved.
      </footer>
    </div>
  );
}
