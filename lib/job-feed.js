// Bounded, host-checked fetching of job feeds and job pages.

const MAX_CUSTOM_RSS_BYTES = 1_000_000;

/* global TextDecoder, TextEncoder */
/**
 * Read a fetch Response body as text without ever holding more than
 * `maxBytes` of decoded data: streams res.body, throws and cancels the
 * stream the moment the budget is exceeded. Falls back to res.text() (with a
 * length check) for responses that expose no stream.
 * @param {Response} res
 * @param {number} maxBytes
 * @param {string} label  Used in the error message.
 * @returns {Promise<string>}
 */
async function readTextCapped(res, maxBytes, label) {
  const tooLarge = () => new Error(`${label} response is too large.`);
  if (!res.body || typeof res.body.getReader !== 'function') {
    // Without a stream the body cannot be bounded while reading, so the
    // response is only read when it declares a size within the budget.
    const header = res.headers?.get?.('content-length');
    const declared = header == null || header === '' ? NaN : Number(header);
    if (!Number.isFinite(declared) || declared < 0 || declared > maxBytes) {
      await discardBody(res);
      throw tooLarge();
    }
    const whole = await res.text();
    if (new TextEncoder().encode(whole).byteLength > maxBytes) throw tooLarge();
    return whole;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let received = 0;
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > maxBytes) throw tooLarge();
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } finally {
    try {
      await reader.cancel();
    } catch {
      // Already closed or errored: nothing left to release.
    }
  }
}

/**
 * Hosts the built-in job boards are fetched from. Custom feeds may reach these
 * hosts plus the host of the feed the user configured. Entries are bare
 * registrable hosts; subdomains match.
 */
export const JOB_FEED_HOSTS = [
  'remotive.com',
  'arbeitnow.com',
  'themuse.com',
  'adzuna.com',
  'usajobs.gov',
  'remoteok.com',
  'jobicy.com',
  'workingnomads.com',
  'reed.co.uk',
  'jooble.org',
  'hn.algolia.com',
  'weworkremotely.com',
  'remote.co',
  'indeed.com',
  'hackajob.com',
];
const JOB_FEED_TIMEOUT_MS = 15_000;

/** Lowercase, without a trailing dot: the form used for every host comparison. */
export function normalizeHost(host) {
  return String(host).toLowerCase().replace(/\.$/, '');
}

/**
 * True when `url` is an https URL without userinfo whose normalised hostname
 * equals an allowed host or is a dot-bounded subdomain of one. Substring and
 * prefix matches on the raw string are not accepted.
 * @param {string} url
 * @param {string[]} allowedHosts
 */
function isAllowedFeedUrl(url, allowedHosts, protocols = ['https:']) {
  let parsed;
  try {
    parsed = new URL(String(url));
  } catch {
    return false;
  }
  if (!protocols.includes(parsed.protocol)) return false;
  if (parsed.username || parsed.password) return false;
  const host = normalizeHost(parsed.hostname);
  return allowedHosts.some((entry) => {
    const allowed = normalizeHost(entry);
    return allowed !== '' && (host === allowed || host.endsWith(`.${allowed}`));
  });
}

/** Release a response body that will not be read. Errors here mean it is already closed. */
async function discardBody(res) {
  try {
    await res?.body?.cancel?.();
  } catch {
    // Already closed or errored: nothing left to release.
  }
}

/**
 * Fetch a job feed or job-detail page as text. By default the request follows
 * redirects (the extension runtime does not expose redirect hops), and the
 * response's final URL is checked against the allowlist, https and no-userinfo rules
 * before the body is read. A mismatch aborts the request and throws. The body
 * is capped at `maxBytes` and the whole request, including the body read, must
 * finish within `timeoutMs`. The redirect count is not capped here: the fetch
 * API reports only whether a redirect happened, not how many.
 * @param {string} url
 * User-configured feeds pass `redirect: 'error'` so any redirect is refused
 * before a request is made to the target (a manual redirect hides Location in
 * MV3, so it cannot be validated hop by hop).
 * Every request omits credentials and bypasses the HTTP cache. When
 * `contentTypes` is given, a response whose Content-Type contains none of
 * those fragments is refused before its body is read.
 * @param {{ doFetch: Function, signal?: AbortSignal, allowedHosts: string[],
 *           label?: string, timeoutMs?: number, maxBytes?: number,
 *           redirect?: 'follow'|'error', protocols?: string[],
 *           contentTypes?: string[] }} opts
 * @returns {Promise<string>}
 */
export async function fetchJobFeedText(url, {
  doFetch,
  signal,
  allowedHosts,
  label = 'Job feed',
  timeoutMs = JOB_FEED_TIMEOUT_MS,
  maxBytes = MAX_CUSTOM_RSS_BYTES,
  redirect = 'follow',
  protocols = ['https:'],
  contentTypes,
} = {}) {
  if (!isAllowedFeedUrl(url, allowedHosts, protocols)) {
    throw new Error(`${label} must use an allowed HTTPS host.`);
  }
  const controller = new AbortController();
  let rejectDeadline;
  const deadline = new Promise((_, reject) => { rejectDeadline = reject; });
  const fail = (message) => {
    controller.abort();
    rejectDeadline(new Error(message));
  };
  const onParentAbort = () => fail(`${label} was cancelled.`);
  const timer = setTimeout(() => fail(`${label} timed out.`), timeoutMs);
  if (signal?.aborted) onParentAbort();
  else signal?.addEventListener('abort', onParentAbort, { once: true });

  const read = async () => {
    const res = await doFetch(String(url), {
      signal: controller.signal,
      redirect,
      credentials: 'omit',
      cache: 'no-store',
    });
    const finalUrl = typeof res?.url === 'string' ? res.url : '';
    if (!finalUrl || !isAllowedFeedUrl(finalUrl, allowedHosts, protocols)) {
      controller.abort();
      await discardBody(res);
      throw new Error(`${label} resolved to a host that is not allowed.`);
    }
    if (!res.ok) {
      await discardBody(res);
      throw new Error(`${label} responded ${res.status}`);
    }
    if (contentTypes) {
      const type = String(res.headers?.get?.('content-type') || '').toLowerCase();
      if (!contentTypes.some((fragment) => type.includes(fragment))) {
        await discardBody(res);
        throw new Error(`${label} did not return a feed (unexpected content type).`);
      }
    }
    const contentLength = Number(res.headers?.get?.('content-length'));
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      await discardBody(res);
      throw new Error(`${label} response is too large.`);
    }
    return readTextCapped(res, maxBytes, label);
  };

  try {
    return await Promise.race([read(), deadline]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onParentAbort);
  }
}
