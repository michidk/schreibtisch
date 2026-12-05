import { lookup } from 'node:dns/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP } from 'node:net';
import { parseHTML, DOMParser } from 'linkedom';
import ipaddr from 'ipaddr.js';
import { AppError } from './store';

export function publicAddress(address: string) {
  try {
    return ipaddr.parse(address).range() === 'unicast';
  } catch {
    return false;
  }
}
export async function fetchPublic(
  urlText: string,
  redirects = 0,
): Promise<{ url: string; text: string; bytes: Buffer; mime: string }> {
  if (redirects > 4) throw new AppError(400, 'Too many redirects');
  const url = new URL(urlText);
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password
  )
    throw new AppError(400, 'Use a public HTTP or HTTPS URL');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host)
    ? [{ address: host, family: isIP(host) }]
    : await lookup(host, { all: true });
  if (!addresses.length || addresses.some((a) => !publicAddress(a.address)))
    throw new AppError(400, 'Private network sources are not allowed');
  const chosen = addresses[0]!;
  return new Promise((resolve, reject) => {
    const request = (url.protocol === 'https:' ? httpsRequest : httpRequest)(
      url,
      {
        family: chosen.family,
        headers: {
          'User-Agent': 'Schreibtisch/0.1 (source retrieval)',
          'Accept-Encoding': 'identity',
        },
        lookup: (_hostname, _options, callback) =>
          callback(null, chosen.address, chosen.family),
      },
      (response) => {
        if (
          response.statusCode &&
          response.statusCode >= 300 &&
          response.statusCode < 400 &&
          response.headers.location
        ) {
          response.resume();
          fetchPublic(
            new URL(response.headers.location, url).href,
            redirects + 1,
          ).then(resolve, reject);
          return;
        }
        if (response.statusCode !== 200) {
          response.resume();
          reject(new Error(`Source returned HTTP ${response.statusCode}`));
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        response.on('data', (chunk) => {
          size += chunk.length;
          if (size > 2_000_000) {
            request.destroy(new Error('Source is too large'));
            return;
          }
          chunks.push(Buffer.from(chunk));
        });
        response.on('end', () =>
          resolve({
            url: url.href,
            text: Buffer.concat(chunks).toString('utf8'),
            bytes: Buffer.concat(chunks),
            mime: String(response.headers['content-type'] ?? ''),
          }),
        );
        response.on('error', reject);
      },
    );
    request.setTimeout(15000, () =>
      request.destroy(new Error('Source timed out')),
    );
    request.on('error', reject);
    request.end();
  });
}
export async function readSource(url: string) {
  const result = await fetchPublic(url);
  if (!/html|text|json|xml/.test(result.mime))
    throw new Error('This source is not a readable text page');
  const { document } = parseHTML(result.text);
  document
    .querySelectorAll('script,style,nav,footer,header')
    .forEach((n) => n.remove());
  return {
    url: result.url,
    title:
      document.querySelector('title')?.textContent?.trim() ??
      new URL(url).hostname,
    excerpt:
      (document.querySelector('article,main') ?? document.body).textContent
        ?.replace(/\s+/g, ' ')
        .trim()
        .slice(0, 20000) ?? result.text.slice(0, 20000),
  };
}
export async function searchWeb(query: string) {
  if (process.env.SEARCH_API_KEY) {
    const searchURL = new URL(
      process.env.SEARCH_API_URL ??
        'https://api.search.brave.com/res/v1/web/search',
    );
    searchURL.searchParams.set('q', query);
    const r = await fetch(searchURL, {
      headers: {
        'X-Subscription-Token': process.env.SEARCH_API_KEY,
        Accept: 'application/json',
      },
    });
    if (!r.ok) throw new Error('Search provider failed');
    return await r.json();
  }
  const result = await fetchPublic(
    `https://www.bing.com/search?format=rss&q=${encodeURIComponent(query)}`,
  );
  const document = new DOMParser().parseFromString(result.text, 'text/xml');
  const items = [...document.querySelectorAll('item')]
    .slice(0, 8)
    .map((item) => ({
      title: item.querySelector('title')?.textContent,
      url: item.querySelector('link')?.textContent,
      description: item.querySelector('description')?.textContent,
    }));
  if (!items.length)
    throw new Error(
      'Web search returned no usable results. Configure SEARCH_API_KEY or provide a source URL.',
    );
  return items;
}

export function pageMetadata(html: string, pageURL: string) {
  const { document } = parseHTML(html);
  const meta = (names: string[]) => {
    for (const name of names) {
      const value = document
        .querySelector(`meta[property="${name}"], meta[name="${name}"]`)
        ?.getAttribute('content')
        ?.trim();
      if (value) return value;
    }
    return '';
  };
  const base = new URL(pageURL);
  let icon = new URL('/favicon.ico', base).href;
  const link =
    [...document.querySelectorAll('link[rel][href]')].find((node) =>
      node.getAttribute('rel')?.toLowerCase().split(/\s+/).includes('icon'),
    ) ?? document.querySelector('link[rel="apple-touch-icon"][href]');
  try {
    const candidate = new URL(
      link?.getAttribute('href') ?? '/favicon.ico',
      base,
    );
    if (
      ['http:', 'https:'].includes(candidate.protocol) &&
      !candidate.username &&
      !candidate.password
    )
      icon = candidate.href;
  } catch {}
  return {
    title: (
      meta(['og:title', 'twitter:title']) ||
      document.querySelector('title')?.textContent?.trim() ||
      base.hostname
    ).slice(0, 500),
    description: meta([
      'og:description',
      'description',
      'twitter:description',
    ]).slice(0, 2000),
    icon,
  };
}
export async function fetchPageMetadata(url: string) {
  const result = await fetchPublic(url);
  if (!/html/i.test(result.mime)) throw new Error('Source is not an HTML page');
  return pageMetadata(result.text, result.url);
}
