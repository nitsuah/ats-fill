import { isTerminalApplicationStatus } from '../../../lib/tracker.js';
import {
  sanitizeIgnoredLearnedDefaultsMap,
  sanitizeLearnedDefaultsMap,
  trimLearnedDefaultsMap,
  trimIgnoredLearnedDefaultsMap,
  detectAtsFromUrl,
  getProfileFromResume,
  getResumeAttachmentSummary,
  getProfileCompleteness,
} from '../helpers.js';
import { withSettingsLock } from '../settings-lock.js';
import { encryptSecret } from '../../../lib/secret-box.js';

const OAUTH_SECRET_SETTINGS = ['linkedin_client_secret', 'google_client_secret'];

/** Settings without the credentials; callers get presence flags instead. */
function publicSettings(settings) {
  const {
    gemini_api_key: _key,
    linkedin_client_secret: _linkedin,
    google_client_secret: _google,
    ...rest
  } = settings;
  return rest;
}

/** Encrypt OAuth secrets that an older version stored as plain text. */
async function encryptLegacySecrets(settings) {
  const isLegacy = (source, field) => typeof source[field] === 'string' && source[field] !== '';
  if (!OAUTH_SECRET_SETTINGS.some((field) => isLegacy(settings, field))) return;
  try {
    await withSettingsLock(async () => {
      const latest = (await chrome.storage.local.get('settings')).settings || {};
      const encrypted = {};
      for (const field of OAUTH_SECRET_SETTINGS) {
        if (isLegacy(latest, field)) encrypted[field] = await encryptSecret(latest[field]);
      }
      await chrome.storage.local.set({ settings: { ...latest, ...encrypted } });
    });
  } catch {
    // Encryption unavailable: the stored value stays usable as it is.
  }
}

/** @returns {Promise<object>} */
export async function getState() {
  const data = await chrome.storage.local.get([
    'resume',
    'settings',
    'applications',
    'lastAnswers',
    'lastFillReport',
    'lastTrackedApplicationId',
    'learnedDefaults',
    'ignoredLearnedDefaults',
  ]);
  const settings = data.settings || {};
  await encryptLegacySecrets(settings);
  const resume = data.resume || {};
  const applications = data.applications || [];
  const lastAnswers = data.lastAnswers || null;
  const ignoredLearnedDefaults = sanitizeIgnoredLearnedDefaultsMap(data.ignoredLearnedDefaults || {});
  const learnedDefaults = sanitizeLearnedDefaultsMap(data.learnedDefaults || {}, ignoredLearnedDefaults);
  const trimmedLearnedDefaults = trimLearnedDefaultsMap(learnedDefaults);
  const trimmedIgnoredDefaults = trimIgnoredLearnedDefaultsMap(ignoredLearnedDefaults);
  if (
    Object.keys(trimmedLearnedDefaults).length !== Object.keys(data.learnedDefaults || {}).length ||
    Object.keys(trimmedIgnoredDefaults).length !== Object.keys(data.ignoredLearnedDefaults || {}).length
  ) {
    await chrome.storage.local.set({
      learnedDefaults: trimmedLearnedDefaults,
      ignoredLearnedDefaults: trimmedIgnoredDefaults,
    });
  }

  const lastTrackedApplicationId = data.lastTrackedApplicationId || null;
  const lastTrackedApplication = applications.find((app) => app.id === lastTrackedApplicationId) || null;
  const lastFillReport = lastTrackedApplication && !isTerminalApplicationStatus(lastTrackedApplication.status)
    ? (data.lastFillReport || null)
    : null;

  // Try to detect ATS from the active tab URL
  let currentAts = null;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.url) currentAts = detectAtsFromUrl(tab.url);
  } catch (_) {
    // Not a tab context (e.g. options page) — ignore
  }

  const profile = getProfileFromResume(resume.structured, settings);
  const resumeAttachment = getResumeAttachmentSummary(resume);

  return {
    hasApiKey: !!settings.gemini_api_key,
    hasLinkedinClientSecret: !!settings.linkedin_client_secret,
    hasGoogleClientSecret: !!settings.google_client_secret,
    hasResume: !!resume.structured,
    geminiModel: settings.gemini_model || null,
    resumeName: resumeAttachment?.name || resume.structured?.name || null,
    resumeAttachment,
    settings: publicSettings(settings),
    privacyConsent: !!settings.privacy_consent,
    profile,
    profileCompleteness: getProfileCompleteness(profile),
    learnedDefaultsCount: Object.keys(trimmedLearnedDefaults).length,
    applications,
    lastAnswers,
    lastFillReport,
    lastTrackedApplicationId,
    currentAts,
  };
}
