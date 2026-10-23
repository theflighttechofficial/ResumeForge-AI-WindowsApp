export * from './schema/resume';
export * from './schema/analysis';
export * from './api';
export * from './templates';
export * from './demo';
export { analyzeResume, ENGINE_VERSION } from './engine/analyze';
export { analyzeJobDescription } from './engine/jobAnalyzer';
export { matchResumeToJob, matchKeywords, SUPPORTING_TERMS } from './engine/matcher';
export { computeScores, computeQuality, SCORE_WEIGHTS } from './engine/scoring';
export {
  evaluateReadiness,
  detectStuffing,
  statusForScore,
  READINESS_WEIGHTS,
  READINESS_THRESHOLD,
  READINESS_DISCLAIMER,
  STATUS_LABELS,
} from './engine/readiness';
export * from './engine/projects';
export * from './engine/career';
export { analyzeBullets, analyzeRedundancy, analyzeLength, analyzeSummary, analyzeStructure, formattingChecks } from './engine/resumeAnalyzer';
export { buildRuleSuggestions, hashId } from './engine/suggestions';
export { verifyRewrite, stricterTruth, appearsInSource, type TruthCheck } from './engine/truth';
export { ruleRewriteBullet } from './engine/rewrite';
export { applyPatch, applyPatches } from './engine/apply';
export { measureImpact, buildFixPlan, priorityOf, impactBetween, preciseOverall } from './engine/impact';
export { findTerms, lookupTerm, skillBucket, TAXONOMY, HARD_SKILL_CATEGORIES } from './engine/taxonomy';
export { resumeFragments, resumeToText, bulletFragments, type Fragment } from './engine/corpus';
export {
  sanitizeText,
  extractMetrics,
  extractNumbers,
  findWeakPhrase,
  parseLooseDate,
  totalYears,
  DATE_RANGE_RE,
  DATE_TOKEN,
  STRONG_VERBS,
  WEAK_PHRASES,
  words,
  contentTokens,
} from './engine/text';
export * from './render';
export * from './providers';
