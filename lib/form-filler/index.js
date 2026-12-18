/**
 * lib/form-filler/index.js - Main entry point, re-exports all modules
 */

export { fillForm, collectCustomQuestions } from './api.js';
export { collectFormFields } from './collect.js';
export { fillYesNoButtonGroups, hasMeaningfulValue, setFieldValue, findBestSelectOptionValue } from './values.js';
export { isOtherSpecifyField, isNonAnswer, highlightField, getAssociatedLabelText, getOwnGroupLegend, parseYesNoAnswer, isChoiceButton, getYesNoGroupLabel, getYesNoButtonOption } from './helpers.js';
export { normalizeLookupText, isStandardField, isQuestionLike, isSelfIdentificationLabel, shouldPersistLearnedValue, getLearnedMemoryKey, isIgnoredLearnedPrompt, scoreCandidateSimilarity, findLearnedAnswer, resolveFieldKey, resolveAnswerKeyFromCandidates, getAssociatedLabelText as getAssociatedLabelTextResolve, getFieldContextText, labelContainsPattern, containsWholeWords } from './resolve.js';
export { describeUnresolvedField, dedupeUnresolvedFields } from './unresolved.js';
