/**
 * apply-bot — content.js
 * Classic (non-module) content script. Runs on job pages.
 * Chrome MV3 content scripts run as classic scripts and do not support
 * top-level import/export, so the content/ files listed in manifest.json
 * share one global scope. This file loads last: shared state and helpers,
 * the message listener, the message handlers and ATS detection.
 *
 * The top-level let/const declarations below must stay in this file: when the
 * files are injected a second time into the same page, redeclaring them stops
 * this file before it can register a second message listener.
 */

const DRAFT_STORAGE_KEY = 'applicationDrafts';
let draftSaveTimer = null;
let draftRestoreTimer = null;
let draftPersistenceStarted = false;
// Fields the user changed themselves (trusted events). Only these may be offered as learned answers.
const userEditedFields = new WeakMap();
function markUserEdited(el) {
  userEditedFields.set(el, fieldSignature(el));
}
// What a field holds: its checked state for choices, else its value.
function fieldSignature(el) {
  const type = ((el.getAttribute && el.getAttribute('type')) || '').toLowerCase();
  return type === 'radio' || type === 'checkbox' ? `checked:${Boolean(el.checked)}` : `value:${String(el.value ?? '')}`;
}
// True only while the field still holds what the user's own edit left in it,
// so a value the page swapped in afterwards is not learned.
function isUserValue(el) {
  return userEditedFields.has(el) && userEditedFields.get(el) === fieldSignature(el);
}

function hasExtensionContext() {
  return !!(globalThis.chrome?.runtime?.id && globalThis.chrome?.storage?.local);
}

function isExtensionContextInvalidatedError(error) {
  const message = error?.message || String(error || '');
  return /Extension context invalidated/i.test(message);
}

function warnIfRelevant(prefix, error) {
  if (isExtensionContextInvalidatedError(error)) return;
  console.warn(prefix, error);
}

// ── URL helpers ───────────────────────────────────────────────────────────────

/**
 * Check if a hostname matches a domain or any of its subdomains.
 * E.g. matchesDomain('boards.greenhouse.io', 'greenhouse.io') → true
 *      matchesDomain('evil-greenhouse.io.attacker.com', 'greenhouse.io') → false
 *
 * @param {string} hostname
 * @param {string} domain
 * @returns {boolean}
 */
function matchesDomain(hostname, domain) {
  return hostname === domain || hostname.endsWith('.' + domain);
}

// ── Message listener ──────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Answers are accepted only from this extension's own pages.
  if (msg?.type === 'INJECT_ANSWERS' && sender?.id !== chrome.runtime.id) return false;
  if (!frameOwnsMessage(msg)) return false;
  handleMessage(msg, sendResponse).then((result) => {
    // Only call sendResponse here if handleMessage returned a value
    // (FETCH_LINKEDIN_JOBS calls sendResponse directly and returns undefined)
    if (result !== undefined) sendResponse(result);
  }).catch((err) => {
    sendResponse({ success: false, error: err.message });
  });
  return true;
});

async function handleMessage(msg, sendResponse) {
  switch (msg.type) {
    case 'FILL_FORM':
      return handleFillForm(msg.expectedUrl, msg.frameSrcs);
    case 'INJECT_ANSWERS':
      if (!matchesExpectedFillDocument(msg.expectedUrl, msg.frameSrcs)) throw new Error('The application page navigated or changed. Try again on the intended tab.');
      return handleInjectAnswers(msg.payload);
    case 'GET_JOB_INFO':
      return handleGetJobInfo();
    case 'DETECT_ATS':
      return { ats: detectAts(), url: location.href };
    case 'FOCUS_FIELD':
      return handleFocusField(msg.payload);
    case 'FETCH_LINKEDIN_JOBS': {
      const { query, csrfToken } = msg.payload || {};
      const params = new URLSearchParams({
        keywords: query || '',
        start: '0',
        count: '25',
        origin: 'GLOBAL_SEARCH_HEADER',
        q: 'all',
      });
      const res = await fetch(`/voyager/api/jobs/search?${params}`, {
        headers: {
          'Csrf-Token': csrfToken || '',
          'X-Restli-Protocol-Version': '2.0.0',
          'Accept': 'application/vnd.linkedin.normalized+json+2.1',
        },
      });
      if (!res.ok) {
        sendResponse({ success: false, error: `LinkedIn responded ${res.status}` });
        return;
      }
      const data = await res.json();
      sendResponse({ success: true, data });
      return;
    }
    default:
      throw new Error('Unknown message: ' + msg.type);
  }
}

// ── Fill form flow ────────────────────────────────────────────────────────────

async function handleFillForm(expectedUrl, frameSrcs) {
  if (!matchesExpectedFillDocument(expectedUrl, frameSrcs)) throw new Error('The application page navigated or changed. Try Fill again on the intended tab.');
  // 1. Extract JD + job meta
  const { jd, company, title, location: jobLocation, employment_type, remote, salary_range } = extractJobInfo();

  // 2. Collect any custom open-ended questions
  const customQuestions = collectCustomQuestions();

  // 3. Ask service worker to generate answers via Gemini
  const resp = await chrome.runtime.sendMessage({
    type: 'GENERATE_ANSWERS',
    payload: { jd, customQuestions, pageUrl: location.href },
  });

  if (!resp?.success) {
    throw new Error(resp?.error || 'Failed to generate answers');
  }
  if (!matchesExpectedFillDocument(expectedUrl, frameSrcs)) throw new Error('The application page navigated or changed. Try Fill again on the intended tab.');

  const answers = resp.answers;
  const warning = resp.warning || null;

  // 4. Merge custom answers into flat map
  if (answers.custom_answers && typeof answers.custom_answers === 'object') {
    for (const [q, a] of Object.entries(answers.custom_answers)) {
      answers[q] = a;
    }
  }

  // 5. Revalidate after async work, immediately before writing any field values.
  const fieldMap = await loadFieldMap();
  if (!matchesExpectedFillDocument(expectedUrl, frameSrcs)) throw new Error('The application page navigated or changed. Try Fill again on the intended tab.');
  const report = fillForm(answers, fieldMap);
  const combos = await fillComboboxes(answers, fieldMap).catch(() => ({ filled: 0, unresolved: [] }));
  report.filled += combos.filled;
  report.unresolved = dedupeUnresolvedFields([...report.unresolved, ...combos.unresolved]);
  report.resume = await attachSavedResume().catch((err) => ({ attached: 0, reason: 'error', error: err?.message }));

  // 6. Log the application
  const logged = await chrome.runtime.sendMessage({
    type: 'LOG_APPLICATION',
    payload: {
      company,
      title,
      url: jobPageUrl(),
      status: 'filled',
      jd_snippet: jd.slice(0, 300),
      description: jd.slice(0, 6000),
      location: jobLocation,
      employment_type,
      remote,
      salary_range,
      answers_generated: true,
      fill_report: report,
    },
  });

  // 7. Opt-in "Full auto": only ever after a normal fill, and only from this path.
  const autoSubmit = await startAutoSubmitIfEnabled({ report, warning, expectedUrl, frameSrcs, applicationId: logged?.entry?.id || null });

  return { success: true, filled: report.filled, company, title, warning, report, autoSubmit };
}

async function handleInjectAnswers(answers) {
  if (!answers) throw new Error('No answers to inject');
  const fieldMap = await loadFieldMap();
  const report = fillForm(answers, fieldMap);
  return { success: true, filled: report.filled, report };
}

async function handleGetJobInfo() {
  const info = extractJobInfo();
  return {
    success: true,
    job: {
      ...info,
      url: jobPageUrl(),
    },
  };
}

async function handleFocusField(target = {}) {
  const field = findFieldForReviewTarget(target);
  if (!field) {
    return { success: false, error: 'Could not find that field on the page. It may have moved or already been completed.' };
  }

  field.scrollIntoView({ behavior: 'smooth', block: 'center' });
  try {
    field.focus({ preventScroll: true });
  } catch {
    field.focus();
  }
  highlightField(field);

  return { success: true, label: describeField(field) };
}

// ── Load field-map.json ───────────────────────────────────────────────────────

async function loadFieldMap() {
  try {
    const response = await chrome.runtime.sendMessage({ type: 'GET_FIELD_MAP' });
    return response?.success === false ? {} : (response || {});
  } catch {
    return {};
  }
}

// ── ATS detection ─────────────────────────────────────────────────────────────

function detectAts() {
  const host = location.hostname;
  const path = `${location.pathname} ${location.search}`.toLowerCase();

  if (matchesDomain(host, 'greenhouse.io') && (/\/jobs\/|job_app|application/.test(path) || qs('#application_form, #content'))) return 'Greenhouse';
  if ((matchesDomain(host, 'ashbyhq.com') || matchesDomain(host, 'ashby.io')) && (/\/application|\/jobs\/|\/job\//.test(path) || qs('.ashby-job-posting-description, form'))) return 'Ashby';
  if (matchesDomain(host, 'lever.co') && (/\/postings\/|\/jobs\/|\/apply/.test(path) || qs('.posting-apply, .application-form'))) return 'Lever';
  if (matchesDomain(host, 'linkedin.com') && /\/jobs\/view\//.test(path)) return 'LinkedIn Easy Apply';
  if (matchesDomain(host, 'workday.com') && (/\/job\/|requisition|\/apply/.test(path) || qs('[data-automation-id="jobPostingHeader"]'))) return 'Workday';
  if (matchesDomain(host, 'icims.com') && (/\/jobs\/|\/job\//.test(path) || qs('#iCIMS_JobContent'))) return 'iCIMS';

  // Custom career domains (e.g. samsara.com/company/careers, abnormal.ai/careers)
  // commonly render a third-party ATS natively or embed its form/links. Sniff
  // the page for the ATS's fingerprints so detection still works off-domain.
  const embedded = detectEmbeddedAts();
  if (embedded) return embedded;

  return 'Generic';
}

function detectEmbeddedAts() {
  const urlAttrs = [];
  for (const el of document.querySelectorAll('iframe[src], a[href], form[action], script[src], link[href]')) {
    const value = el.getAttribute('src') || el.getAttribute('href') || el.getAttribute('action') || '';
    if (value) urlAttrs.push(value.toLowerCase());
  }

  let markup = '';
  try { markup = (document.documentElement.innerHTML || '').slice(0, 60000).toLowerCase(); } catch { /* ignore */ }
  const hay = `${urlAttrs.join(' ')} ${markup}`;

  if (/greenhouse\.io|grnhse|us-greenhouse-mail|job-boards\.greenhouse/.test(hay)) return 'Greenhouse';
  if (/ashbyhq\.com|jobs\.ashby|ashby\.io/.test(hay)) return 'Ashby';
  if (/(?:jobs\.)?lever\.co|lever-client/.test(hay)) return 'Lever';
  if (/myworkdayjobs|\.workday\.com/.test(hay)) return 'Workday';
  if (/icims\.com/.test(hay)) return 'iCIMS';
  if (/jobvite\.com/.test(hay)) return 'Jobvite';
  if (/phenompeople|phenom\.com/.test(hay)) return 'Phenom';
  return null;
}

// ── Auto-detect on load ───────────────────────────────────────────────────────

(function init() {
  initDraftPersistence();

  // Only the host page announces the detected ATS; embedded form iframes skip
  // the (innerHTML-scanning) detection to avoid redundant work in every frame.
  if (!IS_TOP_FRAME) return;

  const ats = detectAts();
  if (ats !== 'Generic') {
    chrome.runtime.sendMessage({ type: 'ATS_DETECTED', payload: { ats } }).catch(() => {});
  }
})();
