import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const OUT_DIR = path.resolve(process.cwd(), 'public', 'data');
fs.mkdirSync(OUT_DIR, { recursive: true });

const CEDICT_URL =
  'https://www.mdbg.net/chinese/export/cedict/cedict_1_0_ts_utf-8_mdbg.txt.gz';
const MMAH_URL =
  'https://raw.githubusercontent.com/skishore/makemeahanzi/master/dictionary.txt';
const JMDICT_RELEASE_API =
  'https://api.github.com/repos/scriptin/jmdict-simplified/releases/latest';

function extractSingleJsonFromTgz(tgzBuffer) {
  const tar = zlib.gunzipSync(tgzBuffer);
  let offset = 0;
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    // Check for two zero blocks (end of tar archive)
    if (header.every((b) => b === 0)) break;

    const nameRaw = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const sizeOctal = header.subarray(124, 136).toString('utf8').replace(/\0.*$/, '').trim();
    const typeFlag = String.fromCharCode(header[156]);
    const size = parseInt(sizeOctal || '0', 8) || 0;
    const dataStart = offset + 512;
    const dataEnd = dataStart + size;

    if ((typeFlag === '0' || typeFlag === '\0') && nameRaw.endsWith('.json')) {
      return JSON.parse(tar.subarray(dataStart, dataEnd).toString('utf8'));
    }

    const paddedSize = Math.ceil(size / 512) * 512;
    offset = dataStart + paddedSize;
  }
  throw new Error('No .json file found inside .tgz archive');
}

const TONE_MARKS = {
  a: ['a', 'ā', 'á', 'ǎ', 'à', 'a'],
  e: ['e', 'ē', 'é', 'ě', 'è', 'e'],
  i: ['i', 'ī', 'í', 'ǐ', 'ì', 'i'],
  o: ['o', 'ō', 'ó', 'ǒ', 'ò', 'o'],
  u: ['u', 'ū', 'ú', 'ǔ', 'ù', 'u'],
  ü: ['ü', 'ǖ', 'ǘ', 'ǚ', 'ǜ', 'ü'],
  A: ['A', 'Ā', 'Á', 'Ǎ', 'À', 'A'],
  E: ['E', 'Ē', 'É', 'Ě', 'È', 'E'],
  I: ['I', 'Ī', 'Í', 'Ǐ', 'Ì', 'I'],
  O: ['O', 'Ō', 'Ó', 'Ǒ', 'Ò', 'O'],
  U: ['U', 'Ū', 'Ú', 'Ǔ', 'Ù', 'U'],
  Ü: ['Ü', 'Ǖ', 'Ǘ', 'Ǚ', 'Ǜ', 'Ü'],
};

function convertSyllableTone(syllable) {
  const match = syllable.match(/^([a-zA-ZüÜ:]+)([1-5])$/);
  if (!match) return syllable.replace(/u:/gi, (m) => (m[0] === 'U' ? 'Ü' : 'ü'));

  let base = match[1].replace(/u:/g, 'ü').replace(/U:/g, 'Ü');
  const tone = Number(match[2]);
  if (tone === 5) return base;

  const lower = base.toLowerCase();
  let targetIndex = -1;

  if (lower.includes('a')) targetIndex = lower.indexOf('a');
  else if (lower.includes('e')) targetIndex = lower.indexOf('e');
  else if (lower.includes('o')) targetIndex = lower.indexOf('o');
  else {
    for (let i = lower.length - 1; i >= 0; i--) {
      if ('iuü'.includes(lower[i])) {
        targetIndex = i;
        break;
      }
    }
  }

  if (targetIndex === -1) return base;
  const ch = base[targetIndex];
  const mapped = TONE_MARKS[ch]?.[tone] ?? ch;
  return base.slice(0, targetIndex) + mapped + base.slice(targetIndex + 1);
}

export function numberedPinyinToToneMarks(raw) {
  return raw
    .trim()
    .split(/\s+/)
    .map(convertSyllableTone)
    .join(' ');
}

async function fetchBuffer(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'LirikHanzi-DatasetPrep/1.0' },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: ${res.status} ${res.statusText}`);
  }
  const ab = await res.arrayBuffer();
  return Buffer.from(ab);
}

async function buildCedict() {
  console.log('Downloading CC-CEDICT...');
  const gzBuf = await fetchBuffer(CEDICT_URL);
  const rawText = zlib.gunzipSync(gzBuf).toString('utf8');

  // Map: simplified -> array of [pinyin, defs, traditional?]
  const dict = {};
  let entryCount = 0;

  for (const line of rawText.split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^(\S+)\s+(\S+)\s+\[([^\]]+)\]\s+\/(.+)\/\s*$/);
    if (!match) continue;

    const [, trad, simp, rawPinyin, rawDefs] = match;
    const defs = rawDefs
      .split('/')
      .map((d) => d.trim())
      .filter(Boolean)
      .slice(0, 6);

    if (defs.length === 0) continue;

    const pinyin = numberedPinyinToToneMarks(rawPinyin);
    const tuple = trad !== simp ? [pinyin, defs, trad] : [pinyin, defs];

    if (!dict[simp]) {
      dict[simp] = [tuple];
    } else {
      // Avoid duplicate identical pinyin + first def
      const exists = dict[simp].some(
        (item) => item[0] === pinyin && item[1][0] === defs[0]
      );
      if (!exists && dict[simp].length < 12) {
        dict[simp].push(tuple);
      }
    }
    entryCount++;
  }

  const outPath = path.join(OUT_DIR, 'cedict-compact.json');
  // Sort entries per simplified word so common lowercase / non-surname definitions appear first
  for (const key of Object.keys(dict)) {
    dict[key].sort((a, b) => {
      const aIsProper = /^[A-Z]/.test(a[0]) || /^surname\b/i.test(a[1][0] || '') ? 1 : 0;
      const bIsProper = /^[A-Z]/.test(b[0]) || /^surname\b/i.test(b[1][0] || '') ? 1 : 0;
      if (aIsProper !== bIsProper) return aIsProper - bIsProper;
      const aVariant = /^(old )?variant of\b/i.test(a[1][0] || '') ? 1 : 0;
      const bVariant = /^(old )?variant of\b/i.test(b[1][0] || '') ? 1 : 0;
      return aVariant - bVariant;
    });
    dict[key] = dict[key].slice(0, 4);
  }
  const json = JSON.stringify(dict);
  fs.writeFileSync(outPath, json, 'utf8');
  console.log(
    `Saved cedict-compact.json: ${Object.keys(dict).length} unique simplified terms (${entryCount} parsed), ${(
      Buffer.byteLength(json) /
      1024 /
      1024
    ).toFixed(2)} MB`
  );
}

async function buildMakeMeAHanzi() {
  console.log('Downloading Make Me a Hanzi dictionary.txt...');
  const buf = await fetchBuffer(MMAH_URL);
  const rawText = buf.toString('utf8');

  // Map: char -> { r: radical, d: decomposition, m?: definition, p?: pinyin, e?: etymologyHint }
  const chars = {};
  let count = 0;

  for (const line of rawText.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const obj = JSON.parse(line);
      if (!obj.character) continue;
      const entry = {
        r: obj.radical || '',
        d: obj.decomposition || '？',
      };
      if (obj.definition) entry.m = obj.definition;
      if (Array.isArray(obj.pinyin) && obj.pinyin.length > 0) {
        entry.p = obj.pinyin[0];
      }
      if (obj.etymology) {
        const parts = [];
        if (obj.etymology.type) parts.push(obj.etymology.type);
        if (obj.etymology.hint) parts.push(obj.etymology.hint);
        if (obj.etymology.semantic) parts.push(`meaning: ${obj.etymology.semantic}`);
        if (obj.etymology.phonetic) parts.push(`sound: ${obj.etymology.phonetic}`);
        if (parts.length > 0) entry.e = parts.join(' • ');
      }
      chars[obj.character] = entry;
      count++;
    } catch {
      // skip malformed line
    }
  }

  const outPath = path.join(OUT_DIR, 'hanzi-decomp.json');
  const json = JSON.stringify(chars);
  fs.writeFileSync(outPath, json, 'utf8');
  console.log(
    `Saved hanzi-decomp.json: ${count} characters, ${(
      Buffer.byteLength(json) /
      1024 /
      1024
    ).toFixed(2)} MB`
  );
}

async function buildJapaneseDatasets() {
  console.log('Fetching jmdict-simplified release metadata...');
  const releaseRes = await fetch(JMDICT_RELEASE_API, {
    headers: { 'User-Agent': 'Cadence-DatasetPrep/1.0' },
  });
  if (!releaseRes.ok) {
    throw new Error(`Failed to fetch jmdict-simplified release: ${releaseRes.status}`);
  }
  const release = await releaseRes.json();
  const assets = Array.isArray(release.assets) ? release.assets : [];

  const jmdictAsset = assets.find((a) => /^jmdict-eng-\d.*\.json\.tgz$/.test(a.name));
  const kanjidicAsset = assets.find((a) => /^kanjidic2-en-.*\.json\.tgz$/.test(a.name));
  if (!jmdictAsset || !kanjidicAsset) {
    throw new Error('Could not find jmdict-eng or kanjidic2-en .json.tgz assets');
  }

  console.log(`Downloading ${jmdictAsset.name}...`);
  const jmdictJson = extractSingleJsonFromTgz(
    await fetchBuffer(jmdictAsset.browser_download_url)
  );
  const dict = {};
  const rankMap = {};
  let jpWordCount = 0;

  for (const word of jmdictJson.words || []) {
    const defs = [];
    for (const s of word.sense || []) {
      for (const g of s.gloss || []) {
        if (g.text && !defs.includes(g.text)) {
          defs.push(g.text);
          if (defs.length >= 3) break;
        }
      }
      if (defs.length >= 3) break;
    }
    if (defs.length === 0) continue;

    const kanas = word.kana || [];
    const kanjis = word.kanji || [];
    if (kanas.length === 0) continue;

    const addEntry = (surface, reading, isCommon) => {
      if (!surface || !reading) return;
      const entry = [reading, defs];
      if (!dict[surface]) {
        dict[surface] = [entry];
        rankMap[surface] = [isCommon ? 1 : 0];
      } else {
        const dup = dict[surface].some((e) => e[0] === reading);
        if (!dup) {
          if (isCommon && !rankMap[surface][0]) {
            dict[surface].unshift(entry);
            rankMap[surface].unshift(1);
          } else if (dict[surface].length < 2) {
            dict[surface].push(entry);
            rankMap[surface].push(isCommon ? 1 : 0);
          }
          if (dict[surface].length > 2) {
            dict[surface] = dict[surface].slice(0, 2);
            rankMap[surface] = rankMap[surface].slice(0, 2);
          }
        }
      }
    };

    for (const kj of kanjis) {
      const matchingKana =
        kanas.find(
          (kn) =>
            (kn.appliesToKanji?.includes('*') || kn.appliesToKanji?.includes(kj.text)) &&
            kn.common
        ) ??
        kanas.find(
          (kn) => kn.appliesToKanji?.includes('*') || kn.appliesToKanji?.includes(kj.text)
        ) ??
        kanas[0];
      if (matchingKana) {
        addEntry(kj.text, matchingKana.text, Boolean(kj.common || matchingKana.common));
        jpWordCount++;
      }
    }

    // Index kana-only words and common kana surface forms (never overwriting kanji words unless kana-only)
    for (const kn of kanas) {
      if (kanjis.length === 0 || kn.common) {
        addEntry(kn.text, kn.text, Boolean(kn.common));
        jpWordCount++;
      }
    }
  }

  const jmdictOutPath = path.join(OUT_DIR, 'jmdict-compact.json');
  const jmdictOutStr = JSON.stringify(dict);
  fs.writeFileSync(jmdictOutPath, jmdictOutStr, 'utf8');
  console.log(
    `Saved jmdict-compact.json: ${Object.keys(dict).length} terms (${jpWordCount} indexed), ${(
      Buffer.byteLength(jmdictOutStr) /
      1024 /
      1024
    ).toFixed(2)} MB`
  );

  console.log(`Downloading ${kanjidicAsset.name}...`);
  const kanjidicJson = extractSingleJsonFromTgz(
    await fetchBuffer(kanjidicAsset.browser_download_url)
  );
  const kanjiChars = {};
  let kjCount = 0;

  for (const ch of kanjidicJson.characters || []) {
    if (!ch.literal) continue;
    const readings = [];
    const meanings = [];
    for (const grp of ch.readingMeaning?.groups || []) {
      for (const rd of grp.readings || []) {
        if ((rd.type === 'ja_on' || rd.type === 'ja_kun') && rd.value) {
          const cleanRd = rd.value.replace(/-/g, '');
          if (!readings.includes(cleanRd) && readings.length < 5) {
            readings.push(cleanRd);
          }
        }
      }
      for (const mn of grp.meanings || []) {
        if ((!mn.lang || mn.lang === 'en') && mn.value) {
          if (!meanings.includes(mn.value) && meanings.length < 4) {
            meanings.push(mn.value);
          }
        }
      }
    }
    if (readings.length > 0 || meanings.length > 0) {
      const obj = {};
      if (readings.length > 0) obj.r = readings;
      if (meanings.length > 0) obj.m = meanings;
      kanjiChars[ch.literal] = obj;
      kjCount++;
    }
  }

  const kanjidicOutPath = path.join(OUT_DIR, 'kanjidic-compact.json');
  const kanjidicOutStr = JSON.stringify(kanjiChars);
  fs.writeFileSync(kanjidicOutPath, kanjidicOutStr, 'utf8');
  console.log(
    `Saved kanjidic-compact.json: ${kjCount} kanji, ${(
      Buffer.byteLength(kanjidicOutStr) /
      1024 /
      1024
    ).toFixed(2)} MB`
  );
}

async function main() {
  const forceAll = process.argv.includes('--force');
  const jobs = [];
  if (forceAll || !fs.existsSync(path.join(OUT_DIR, 'cedict-compact.json'))) {
    jobs.push(buildCedict());
  }
  if (forceAll || !fs.existsSync(path.join(OUT_DIR, 'hanzi-decomp.json'))) {
    jobs.push(buildMakeMeAHanzi());
  }
  if (
    forceAll ||
    !fs.existsSync(path.join(OUT_DIR, 'jmdict-compact.json')) ||
    !fs.existsSync(path.join(OUT_DIR, 'kanjidic-compact.json'))
  ) {
    jobs.push(buildJapaneseDatasets());
  }
  await Promise.all(jobs);
  console.log('Dataset preparation complete.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
