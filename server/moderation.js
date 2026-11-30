const MAX_CONFIG_BYTES = 60 * 1024;
const MAX_TERMS = 5000;
const WORD = /[\p{L}\p{M}\p{N}]+/gu;
const EAST_ASIAN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

function normalize(text) {
  return text.normalize('NFKD').toLowerCase()
    .replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
    .replace(/ł/g, 'l').normalize('NFC');
}

export function moderationTokens(text) {
  return normalize(text).match(WORD) ?? [];
}

export function loadModeration(raw) {
  if (typeof raw !== 'string' || Buffer.byteLength(raw) > MAX_CONFIG_BYTES) return null;
  let config;
  try {
    config = JSON.parse(raw);
  } catch {
    return null;
  }
  if (config?.schemaVersion !== 1 || typeof config.version !== 'string' || !config.version.trim() ||
      config.matching?.mode !== 'exact' || config.matching.fuzzy !== false ||
      !config.languages || typeof config.languages !== 'object' || Array.isArray(config.languages)) return null;

  const wordPhrases = new Map();
  const eastAsianPhrases = new Set();
  let count = 0;
  for (const [language, terms] of Object.entries(config.languages)) {
    if (!/^[a-z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/.test(language) || !Array.isArray(terms)) return null;
    for (const term of terms) {
      if (++count > MAX_TERMS || typeof term !== 'string' || term.length > 120 || /[\p{C}]/u.test(term)) return null;
      const phrase = moderationTokens(term);
      if (!phrase.length) return null;
      const [first, ...rest] = phrase;
      if (/^(?:zh|ja)(?:-|$)/.test(language) && EAST_ASIAN.test(first) && phrase.length === 1) {
        eastAsianPhrases.add(first);
      } else {
        if (!wordPhrases.has(first)) wordPhrases.set(first, []);
        wordPhrases.get(first).push(rest);
      }
    }
  }
  if (!count) return null;

  return {
    blocks(text) {
      const words = moderationTokens(text);
      if (words.some((word, index) => wordPhrases.get(word)?.some(
        rest => rest.every((part, offset) => part === words[index + offset + 1])
      ))) return true;
      if (!words.some(word => EAST_ASIAN.test(word))) return false;
      return words.some(word => {
        if (!EAST_ASIAN.test(word)) return false;
        for (const phrase of eastAsianPhrases) {
          if (word.includes(phrase)) return true;
        }
        return false;
      });
    }
  };
}
