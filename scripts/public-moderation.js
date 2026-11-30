import { loadModeration, moderationTokens } from '../server/moderation.js';

const sources = [
  { repo: 'LDNOOBW/List-of-Dirty-Naughty-Obscene-and-Otherwise-Bad-Words', branch: 'master',
    files: Object.fromEntries('ar cs da de en eo es fa fi fil fr fr-CA-u-sd-caqc hi hu it ja kab ko nl no pl pt ru sv th tlh tr zh'.split(' ').map(code => [code === 'fr-CA-u-sd-caqc' ? 'fr-CA' : code, code])) },
  { repo: 'dsojevic/profanity-list', branch: 'main', files: { en: 'en.txt' } },
  { repo: 'jromest/filipino-badwords-list', branch: 'master', files: { fil: 'lib/array.js' } },
];

async function fetchText(request, url) {
  const response = await request(url, { redirect: 'error', signal: AbortSignal.timeout(10_000) });
  if (!response.ok || !response.body) throw new Error();
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
      size += value.byteLength;
      if (size > 64 * 1024) throw new Error();
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
  }
}

function decodeTerms(text, path) {
  if (!path.endsWith('.js')) return text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const match = /^module\.exports\s*=\s*(\[[\s\S]*\])\s*;?\s*$/.exec(text);
  if (!match) throw new Error();
  const terms = JSON.parse(match[1]);
  if (!Array.isArray(terms) || terms.some(term => typeof term !== 'string')) throw new Error();
  return terms;
}

export async function loadPublicModeration(request) {
  const revisions = [];
  const languages = new Map();
  for (const { repo, branch, files } of sources) {
    try {
      const metadata = await fetchText(request, `https://api.github.com/repos/${repo}/branches/${branch}`);
      const sha = JSON.parse(metadata).commit?.sha;
      if (typeof sha !== 'string' || !/^[a-f0-9]{40}$/.test(sha)) throw new Error();
      const records = await Promise.all(Object.entries(files).map(async ([language, path]) => {
        const text = await fetchText(request, `https://raw.githubusercontent.com/${repo}/${sha}/${path}`);
        return [language, decodeTerms(text, path)];
      }));
      for (const [language, terms] of records) {
        const unique = languages.get(language) ?? new Map();
        let usable = 0;
        for (const term of terms) {
          const key = moderationTokens(term).join(' ');
          if (!key) continue;
          if (term.length > 120 || /[\p{C}]/u.test(term)) throw new Error();
          usable++;
          if (!unique.has(key)) unique.set(key, term);
        }
        if (!usable) throw new Error();
        languages.set(language, unique);
      }
      revisions.push({ repo, sha });
    } catch {
      throw new Error(`Could not import public moderation data from ${repo}.`);
    }
  }
  const lists = Object.fromEntries([...languages].map(([language, terms]) => [language, [...terms.values()]]));
  const config = JSON.stringify({
    schemaVersion: 1,
    version: revisions.map(({ sha }) => sha.slice(0, 12)).join('.'),
    matching: { mode: 'exact', fuzzy: false },
    languages: lists,
  });
  if (!loadModeration(config)) throw new Error('Combined public moderation configuration failed validation or exceeded its limits.');
  return { config, revisions, count: Object.values(lists).reduce((sum, terms) => sum + terms.length, 0) };
}
