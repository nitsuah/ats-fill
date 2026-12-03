// Which frame may read or fill the page, and which frame answers a message.
// A classic script: it shares the content-script global scope with the other content/ files and must be
// loaded before content.js (manifest.json and both injection lists in lib/utils.js).

// ── Frame guards ──────────────────────────────────────────────────────────────

const IS_TOP_FRAME = (() => {
  try { return window.top === window; } catch { return false; }
})();

// Tenant of an ATS-hosted URL, as "family:tenant", or null when the host does
// not encode one in a way we can read. Callers treat null as "refuse".
function atsFrameTenant(url) {
  // Location objects lack searchParams; normalise to a URL first.
  url = new URL(url.href);
  const host = url.hostname.toLowerCase();
  const inDomain = (domain) => host === domain || host.endsWith(`.${domain}`);
  const seg = () => (url.pathname.split('/').filter(Boolean)[0] || '').toLowerCase();
  const label = (skip) => {
    const first = host.split('.')[0];
    return skip.test(first) ? '' : first;
  };
  let family = '';
  let tenant = '';
  if (inDomain('greenhouse.io')) {
    family = 'greenhouse';
    // Read the first raw `for=`; an encoded value is refused rather than decoded.
    const rawFor = /[?&]for=([^&]*)/.exec(url.search);
    tenant = rawFor ? rawFor[1].toLowerCase() : (seg() === 'embed' ? '' : seg());
  } else if (inDomain('lever.co')) {
    family = 'lever'; tenant = seg();
  } else if (inDomain('ashbyhq.com') || inDomain('ashby.io')) {
    family = 'ashby'; tenant = seg();
  } else if (inDomain('jobvite.com')) {
    // The legacy CompanyJobs endpoint is shared by all companies; refuse it.
    family = 'jobvite'; tenant = seg() === 'companyjobs' ? '' : seg();
  } else if (inDomain('myworkdayjobs.com') || inDomain('workday.com')) {
    family = 'workday'; tenant = label(/^(www|jobs|careers|wd\d+|myworkdayjobs|workday)$/);
  } else if (inDomain('icims.com')) {
    family = 'icims'; tenant = label(/^(www|jobs|careers|icims)$/);
  } else if (inDomain('phenompeople.com')) {
    family = 'phenom'; tenant = label(/^(www|jobs|careers|phenompeople)$/);
  }
  return family && /^[a-z0-9][a-z0-9_-]*$/.test(tenant) ? `${family}:${tenant}` : null;
}

// A cross-origin frame may receive a request only if it is the iframe the top
// page actually embeds (origin + path) and belongs to the same ATS tenant.
function frameMatchesReportedIframe(own, frameSrcs) {
  if (!Array.isArray(frameSrcs) || frameSrcs.length > 100) return false;
  const ownTenant = atsFrameTenant(own);
  if (!ownTenant) return false;
  return frameSrcs.some((value) => {
    if (typeof value !== 'string') return false;
    let src;
    try { src = new URL(value); } catch { return false; }
    return src.protocol === 'https:' && src.origin === own.origin && src.pathname === own.pathname
      && atsFrameTenant(src) === ownTenant;
  });
}

/**
 * Validate the browser-verified application URL in the receiving frame.
 * Cross-origin referrers can be reduced to an origin by Referrer-Policy; in
 * that case the background has already verified the exact tab URL and targets
 * this specific documentId rather than broadcasting to a replacement document.
 */
function matchesExpectedFillDocument(expectedUrl, frameSrcs) {
  if (typeof expectedUrl !== 'string') return false;
  let expected;
  try { expected = new URL(expectedUrl); } catch { return false; }
  if (expected.protocol !== 'https:' && expected.protocol !== 'http:') return false;
  if (IS_TOP_FRAME) return location.href === expected.href;
  if (expected.hash) return false;
  // Child frames fill only when same-origin with the top-level page or hosted on a known ATS domain.
  const ownHost = location.hostname.toLowerCase();
  const knownAtsFrame = location.protocol === 'https:'
    && ['greenhouse.io', 'ashbyhq.com', 'ashby.io', 'lever.co', 'workday.com', 'myworkdayjobs.com', 'icims.com', 'jobvite.com', 'phenompeople.com']
      .some((domain) => ownHost === domain || ownHost.endsWith(`.${domain}`));
  if (location.origin !== expected.origin && !knownAtsFrame) return false;
  if (location.origin !== expected.origin && !frameMatchesReportedIframe(location, frameSrcs)) return false;
  try {
    const referrer = new URL(document.referrer);
    if (referrer.origin !== expected.origin) return false;
    const originOnly = referrer.pathname === '/' && referrer.search === '';
    return originOnly || (referrer.pathname === expected.pathname && referrer.search === expected.search);
  } catch {
    return false;
  }
}

/**
 * With `all_frames: true`, the same content script runs in the top document and
 * in every (same- or cross-origin) iframe — e.g. the iCIMS application form,
 * which lives inside an iframe. `chrome.tabs.sendMessage` delivers to all of
 * them but only the first `sendResponse` wins, so each frame must decide whether
 * it owns a given message. Frames that don't own it return `false` (decline the
 * channel) and stay silent, letting the right frame answer.
 *
 * @param {object} msg
 * @returns {boolean}
 */
function frameOwnsMessage(msg) {
  switch (msg?.type) {
    case 'FILL_FORM':
      // Reject stale or unbound fill messages before reading questions or writing fields.
      if (!matchesExpectedFillDocument(msg.expectedUrl, msg.frameSrcs)) return false;
      return getFillableInputs().length > 0 && (!IS_TOP_FRAME || !pageEmbedsAtsFrame());
    case 'INJECT_ANSWERS':
      // Same document guard as a normal fill. The frame that actually contains
      // the application fields fills them; a host page that embeds an ATS form
      // defers to that iframe, so the fill comes from one frame only.
      if (!matchesExpectedFillDocument(msg.expectedUrl, msg.frameSrcs)) return false;
      return getFillableInputs().length > 0 && (!IS_TOP_FRAME || !pageEmbedsAtsFrame());
    case 'FOCUS_FIELD':
      return !!findFieldForReviewTarget(msg.payload || {});
    case 'GET_JOB_INFO':
    case 'DETECT_ATS':
      // The embedded ATS form knows its own job; the host page only answers when
      // it has no embedded form.
      return IS_TOP_FRAME ? !pageEmbedsAtsFrame() : isEmbeddedAtsFormFrame();
    case 'FETCH_LINKEDIN_JOBS':
      return IS_TOP_FRAME;
    default:
      return IS_TOP_FRAME;
  }
}

// Hosts whose application form is commonly embedded in a career page's iframe.
const ATS_EMBED_HOST_RE = /greenhouse\.io|ashbyhq\.com|lever\.co|myworkdayjobs|icims\.com|jobvite\.com|phenompeople|phenom\.com/i;

/** True when this page shows a third-party ATS form inside one of its iframes. */
function pageEmbedsAtsFrame() {
  // An ATS's own page is never the host of an embed, even if it frames itself.
  if (ATS_EMBED_HOST_RE.test(location.hostname)) return false;
  return Array.from(document.querySelectorAll('iframe[src]'))
    .some((frame) => ATS_EMBED_HOST_RE.test(frame.getAttribute('src') || ''));
}

/** True for an embedded iframe that is an ATS page with fields to fill. */
function isEmbeddedAtsFormFrame() {
  return !IS_TOP_FRAME && detectAts() !== 'Generic' && getFillableInputs().length > 0;
}
