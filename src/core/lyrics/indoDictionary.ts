import { KANGXI_RADICAL_MEANINGS_ID, getRadicalMeaningId } from '../language/radicals';
import type { CharBreakdown, WordDetail } from '../types';

const TRANSLATE_URL = 'https://translate.googleapis.com/translate_a/single';
const CACHE_STORAGE_KEY = 'cadence_indo_dict_v1';
const MAX_CACHE_ENTRIES = 1200;

export interface CachedIndoEntry {
  definitions: string[];
  updatedAt: number;
}

/**
 * Curated, learner-friendly Bahasa Indonesia definitions for high-frequency
 * Mandarin & Japanese particles, pronouns, connectors, and common lyric words.
 * These avoid stiff machine translations and work 100% offline.
 */
export const CURATED_INDO_WORDS: Record<'zh' | 'ja', Record<string, string[]>> = {
  zh: {
    的: ['kepemilikan ("-nya" / "milik")', 'penghubung kata sifat ke kata benda'],
    了: ['penanda sudah terjadi / perubahan keadaan'],
    吗: ['partikel tanya ("apakah...?")'],
    嗎: ['partikel tanya ("apakah...?")'],
    呢: ['partikel penegas / pertanyaan balik ("bagaimana dengan...?")'],
    吧: ['partikel ajakan / dugaan ("yuk" / "ya kan")'],
    啊: ['partikel seruan / penekanan perasaan'],
    呀: ['partikel seruan lembut'],
    嘛: ['partikel penegas ("kan" / "memang")'],
    着: ['sedang berlangsung / tetap dalam keadaan'],
    著: ['sedang berlangsung / tetap dalam keadaan'],
    过: ['pernah mengalami', 'melewati / melampaui'],
    過: ['pernah mengalami', 'melewati / melampaui'],
    地: ['penghubung kata keterangan ("dengan ...")', 'tanah / tempat'],
    得: ['penghubung tingkat / hasil kata kerja', 'mendapatkan / harus'],
    我: ['aku / saya'],
    你: ['kamu / engkau'],
    妳: ['kamu (perempuan)'],
    您: ['Anda (sopan)'],
    他: ['dia (laki-laki)'],
    她: ['dia (perempuan)'],
    它: ['itu / ia (benda atau hewan)'],
    我们: ['kami / kita'],
    我們: ['kami / kita'],
    你们: ['kalian'],
    你們: ['kalian'],
    他们: ['mereka'],
    他們: ['mereka'],
    自己: ['diri sendiri'],
    不: ['tidak / bukan'],
    没: ['tidak (lampau) / tidak punya'],
    沒: ['tidak (lampau) / tidak punya'],
    没有: ['tidak ada / tidak punya'],
    沒有: ['tidak ada / tidak punya'],
    是: ['adalah / benar / ya'],
    在: ['di / sedang (melakukan sesuatu)'],
    有: ['ada / memiliki'],
    和: ['dan / bersama'],
    跟: ['dengan / mengikuti'],
    与: ['dan / dengan'],
    與: ['dan / dengan'],
    也: ['juga'],
    都: ['semua / seluruhnya'],
    很: ['sangat'],
    太: ['terlalu / amat'],
    真: ['sungguh / benar-benar'],
    最: ['paling'],
    更: ['lebih (lagi)'],
    还: ['masih / juga', 'mengembalikan'],
    還: ['masih / juga', 'mengembalikan'],
    就: ['langsung / segera / memang begitu'],
    才: ['baru saja / baru (setelah sekian lama)'],
    又: ['lagi / kembali (sudah terjadi)'],
    再: ['lagi (akan datang) / sekali lagi'],
    只: ['hanya / cuma'],
    祇: ['hanya / cuma'],
    把: ['memperlakukan / mengarahkan objek (partikel 把)', 'menggenggam'],
    被: ['di- (penanda kalimat pasif)', 'selimut'],
    给: ['memberi / untuk / kepada'],
    給: ['memberi / untuk / kepada'],
    让: ['membiarkan / membuat / menyuruh'],
    讓: ['membiarkan / membuat / menyuruh'],
    对: ['kepada / terhadap', 'benar / tepat'],
    對: ['kepada / terhadap', 'benar / tepat'],
    为: ['untuk / demi / karena'],
    為: ['untuk / demi / karena'],
    因为: ['karena / sebab'],
    因為: ['karena / sebab'],
    所以: ['jadi / oleh karena itu'],
    但是: ['tetapi / namun'],
    可是: ['tapi / namun'],
    却: ['namun / tetapi', 'malah / justru'],
    卻: ['namun / tetapi', 'malah / justru'],
    不过: ['namun / hanya saja'],
    不過: ['namun / hanya saja'],
    如果: ['jika / kalau'],
    只要: ['asalkan / selama'],
    虽然: ['meskipun / walaupun'],
    雖然: ['meskipun / walaupun'],
    还是: ['tetap / masih', 'atau (dalam pertanyaan)'],
    還是: ['tetap / masih', 'atau (dalam pertanyaan)'],
    已经: ['sudah / telah'],
    已經: ['sudah / telah'],
    曾经: ['pernah / dulu'],
    曾經: ['pernah / dulu'],
    其实: ['sebenarnya / sesungguhnya'],
    其實: ['sebenarnya / sesungguhnya'],
    可能: ['mungkin / barangkali'],
    也许: ['mungkin / barangkali'],
    也許: ['mungkin / barangkali'],
    一定: ['pasti / tentu'],
    一直: ['terus-menerus / selalu'],
    一起: ['bersama-sama'],
    一样: ['sama / serupa'],
    一樣: ['sama / serupa'],
    什么: ['apa'],
    什麼: ['apa'],
    怎么: ['bagaimana / kenapa'],
    怎麼: ['bagaimana / kenapa'],
    为什么: ['kenapa / mengapa'],
    為什麼: ['kenapa / mengapa'],
    谁: ['siapa'],
    誰: ['siapa'],
    哪里: ['di mana / ke mana'],
    哪裡: ['di mana / ke mana'],
    这: ['ini'],
    這: ['ini'],
    那: ['itu'],
    会: ['akan / bisa (kemampuan)'],
    會: ['akan / bisa (kemampuan)'],
    能: ['bisa / mampu'],
    可以: ['boleh / bisa'],
    要: ['ingin / mau / akan / harus'],
    想: ['ingin / berpikir / merindukan'],
    想要: ['menginginkan / mau'],
    知道: ['tahu / mengetahui'],
    觉得: ['merasa / menurutku'],
    覺得: ['merasa / menurutku'],
    以为: ['mengira / menyangka'],
    以為: ['mengira / menyangka'],
    忘记: ['melupakan / lupa'],
    忘記: ['melupakan / lupa'],
    记得: ['mengingat / ingat'],
    記得: ['mengingat / ingat'],
    爱: ['cinta / mencintai'],
    愛: ['cinta / mencintai'],
    喜欢: ['suka / menyukai'],
    喜歡: ['suka / menyukai'],
    保留: ['menyimpan / mempertahankan', 'menahan diri / tidak diungkapkan seluruhnya'],
    哭泣: ['menangis / terisak'],
    眼泪: ['air mata'],
    眼淚: ['air mata'],
    距离: ['jarak'],
    距離: ['jarak'],
    回忆: ['kenangan / mengingat kembali'],
    回憶: ['kenangan / mengingat kembali'],
    时间: ['waktu'],
    時間: ['waktu'],
    世界: ['dunia'],
    明天: ['besok'],
    昨天: ['kemarin'],
    今天: ['hari ini'],
    现在: ['sekarang'],
    現在: ['sekarang'],
    以后: ['nanti / setelah ini'],
    以後: ['nanti / setelah ini'],
    永远: ['selamanya / abadi'],
    永遠: ['selamanya / abadi'],
    温柔: ['lembut / penuh kasih'],
    溫柔: ['lembut / penuh kasih'],
    孤独: ['kesepian / sendiri'],
    孤獨: ['kesepian / sendiri'],
    寂寞: ['kesepian / sunyi'],
    幸福: ['bahagia / kebahagiaan'],
    快乐: ['senang / gembira'],
    快樂: ['senang / gembira'],
    难过: ['sedih / pilu'],
    難過: ['sedih / pilu'],
    伤心: ['patah hati / sedih'],
    傷心: ['patah hati / sedih'],
    离开: ['pergi / meninggalkan'],
    離開: ['pergi / meninggalkan'],
    回来: ['kembali / pulang'],
    回來: ['kembali / pulang'],
    等待: ['menunggu / menanti'],
    遇见: ['bertemu / berjumpa'],
    遇見: ['bertemu / berjumpa'],
    放弃: ['menyerah / melepaskan'],
    放棄: ['menyerah / melepaskan'],
    相信: ['percaya / meyakini'],
    希望: ['berharap / harapan'],
    梦想: ['impian / cita-cita'],
    夢想: ['impian / cita-cita'],
    心: ['hati / perasaan'],
    梦: ['mimpi'],
    夢: ['mimpi'],
    风: ['angin'],
    風: ['angin'],
    雨: ['hujan'],
    夜: ['malam'],
    光: ['cahaya / sinar'],
    星: ['bintang'],
    天: ['langit / hari'],
    海: ['laut'],
    花: ['bunga', 'menghabiskan (waktu/uang)'],
    说: ['berkata / berbicara'],
    說: ['berkata / berbicara'],
    看: ['melihat / memandang'],
    听: ['mendengar / mendengarkan'],
    聽: ['mendengar / mendengarkan'],
    笑: ['tertawa / tersenyum'],
    哭: ['menangis'],
    走: ['berjalan / pergi'],
    去: ['pergi'],
    来: ['datang'],
    來: ['datang'],
    等: ['menunggu', 'dan lain-lain'],
    给予: ['memberikan'],
    給予: ['memberikan'],
    或许: ['mungkin / barangkali'],
    或許: ['mungkin / barangkali'],
    确实: ['memang / sungguh'],
    確實: ['memang / sungguh'],
    朋友: ['teman / sahabat'],
    故事: ['cerita / kisah'],
    曾经的: ['yang pernah ada / dulu'],
  },
  ja: {
    は: ['penanda topik kalimat ("mengenai..." / "adalah")'],
    が: ['penanda subjek kalimat', 'tetapi / namun (di akhir klausa)'],
    を: ['penanda objek langsung kata kerja'],
    に: ['di / ke / pada (waktu & tujuan)'],
    へ: ['ke / menuju (arah)'],
    で: ['di (lokasi kegiatan) / dengan (alat/cara)'],
    と: ['dan / bersama', 'penanda kutipan ("bahwa")'],
    も: ['juga / pun'],
    の: ['kepemilikan ("-nya" / "dari")'],
    や: ['dan (contoh sebagian / dan lain-lain)'],
    か: ['partikel tanya ("apakah...?") / atau'],
    よ: ['partikel penegas di akhir kalimat ("lho" / "ya")'],
    ね: ['partikel persetujuan ("kan?" / "ya kan")'],
    な: ['partikel penegas / larangan lembut ("jangan")'],
    わ: ['partikel penegas bernuansa lembut'],
    から: ['dari / karena'],
    まで: ['sampai / hingga'],
    より: ['daripada / dari'],
    だけ: ['hanya / cuma'],
    ばかり: ['melulu / baru saja / sekitar'],
    ながら: ['sambil (melakukan dua hal bersamaan)'],
    ように: ['seperti / agar / supaya'],
    ため: ['demi / untuk / karena'],
    ために: ['demi / untuk / karena'],
    けど: ['tetapi / namun'],
    けれど: ['tetapi / namun'],
    けれども: ['tetapi / namun'],
    でも: ['tapi / namun / bahkan'],
    のに: ['padahal / meskipun'],
    ので: ['karena / sebab'],
    だから: ['karena itu / makanya'],
    だけど: ['tapi / namun'],
    そして: ['dan / lalu / kemudian'],
    しかし: ['namun / akan tetapi'],
    私: ['aku / saya'],
    わたし: ['aku / saya'],
    僕: ['aku (laki-laki / lembut)'],
    ぼく: ['aku (laki-laki / lembut)'],
    俺: ['aku / gue (kasual laki-laki)'],
    君: ['kamu / dirimu'],
    きみ: ['kamu / dirimu'],
    あなた: ['kamu / Anda / sayang'],
    みんな: ['semua orang / semuanya'],
    誰: ['siapa'],
    だれ: ['siapa'],
    誰か: ['seseorang'],
    何: ['apa'],
    なに: ['apa'],
    何か: ['sesuatu'],
    どこ: ['di mana / ke mana'],
    ここ: ['di sini'],
    そこ: ['di situ'],
    いつ: ['kapan'],
    いつか: ['suatu hari nanti / kapan-kapan'],
    いつも: ['selalu'],
    ずっと: ['selalu / terus-menerus / jauh lebih'],
    もっと: ['lebih (lagi)'],
    きっと: ['pasti / tentu saja'],
    たぶん: ['mungkin / barangkali'],
    やっぱり: ['memang / seperti dugaan'],
    ただ: ['hanya / cuma'],
    まだ: ['masih / belum'],
    もう: ['sudah / lagi'],
    また: ['lagi / kembali'],
    今: ['sekarang / saat ini'],
    いま: ['sekarang / saat ini'],
    今日: ['hari ini'],
    明日: ['besok'],
    昨日: ['kemarin'],
    夜: ['malam'],
    朝: ['pagi'],
    空: ['langit', 'kosong'],
    星: ['bintang'],
    月: ['bulan'],
    光: ['cahaya / sinar'],
    影: ['bayangan'],
    風: ['angin'],
    雨: ['hujan'],
    雪: ['salju'],
    花: ['bunga'],
    海: ['laut'],
    心: ['hati / perasaan'],
    夢: ['mimpi / impian'],
    愛: ['cinta / kasih sayang'],
    恋: ['cinta / jatuh cinta'],
    涙: ['air mata'],
    声: ['suara'],
    言葉: ['kata-kata / ucapan'],
    笑顔: ['wajah tersenyum / senyuman'],
    世界: ['dunia'],
    時間: ['waktu'],
    記憶: ['ingatan / kenangan'],
    思い出: ['kenangan'],
    未来: ['masa depan'],
    過去: ['masa lalu'],
    一人: ['sendirian / satu orang'],
    二人: ['berdua / dua orang'],
    友達: ['teman / sahabat'],
    ありがとう: ['terima kasih'],
    さようなら: ['selamat tinggal'],
    さよなら: ['selamat tinggal'],
    ごめん: ['maaf'],
    好き: ['suka / sayang'],
    大好き: ['sangat suka / cinta banget'],
    笑う: ['tertawa / tersenyum'],
    泣く: ['menangis'],
    走る: ['berlari'],
    駆ける: ['berlari kencang / melesat'],
    歩く: ['berjalan'],
    見る: ['melihat / memandang'],
    聞く: ['mendengar / bertanya'],
    言う: ['berkata / mengucapkan'],
    思う: ['berpikir / merasa / merindukan'],
    忘れる: ['melupakan / lupa'],
    覚える: ['mengingat / menghafal'],
    信じる: ['percaya / meyakini'],
    待つ: ['menunggu'],
    会う: ['bertemu / berjumpa'],
    探す: ['mencari'],
    届く: ['sampai / tersampaikan'],
    消える: ['menghilang / padam'],
    変わる: ['berubah'],
    終わる: ['berakhir / selesai'],
    始まる: ['dimulai'],
  },
};

const NOISE_ONLY_DEF_RE =
  /^(?:CL:|variant of|old variant of|archaic variant of|Japanese variant of|erhua variant of|abbr\.?\s+for|abbreviation of|see also\b|see\s+[^\s]+|Taiwan pr\.|also pr\.|same as\b|surname\s+[A-Z]|used in\s+[\u4e00-\u9fff]|Bacaan Kana:|Kana\s*·|Definisi kata belum ditemukan)/i;

const META_GRAMMAR_RE =
  /^(?:indicates\b|used (?:after|before|to|as|for|in)\b|marks\b|denotes\b|particle (?:indicating|used|that)\b|sentence[- ]final particle|measure word for|classifier for)/i;

const ENGLISH_IDIOM_REWRITES: Array<[RegExp, string]> = [
  [/\bto have reservations\b/gi, 'feel hesitant'],
  [/\bhave reservations\b/gi, 'feel hesitant'],
  [/\bto put aside(?: for later)?\b/gi, 'save for later'],
  [/\bput aside(?: for later)?\b/gi, 'save for later'],
  [/\bto hold back\b/gi, 'restrain oneself'],
  [/\bhold back\b/gi, 'restrain oneself'],
  [/\bto pass away\b/gi, 'die peacefully'],
  [/\bto look forward to\b/gi, 'eagerly await'],
  [/\bto break up\b/gi, 'end a relationship'],
  [/\bto give up\b/gi, 'surrender or quit'],
  [/\bto cheer up\b/gi, 'feel happier'],
  [/\bto miss (?:sb|someone)\b/gi, 'miss someone'],
  [/\bsb\b/g, 'someone'],
  [/\bsth\b/g, 'something'],
];

const ENGLISH_COMMON_WORDS_RE =
  /\b(?:to|the|of|for|with|from|into|onto|about|and|or|in|on|at|by|as|be|is|are|was|were|not|no|one|two|someone|something|oneself|indicates|particle|used|variant|surname|classifier|measure|weep|laugh|smile|heart|water|person|house|home|love|dream|night|world|time|remember|forget|hold|have|keep|retain|stay|remain|protect|safeguard|preserve|leave|cry|sob|wail|shed|tear|eyes|voice|wind|rain|flower|sky|star|moon|sun|light|shadow|friend|story|distance|memory|feel|think|want|know|come|go|walk|run|see|hear|listen|speak|say|give|make|take|put|get|wait|meet|find|lose|change|end|begin|good|bad|big|small|long|short|high|low|old|new|young|happy|sad|lonely|gentle|soft|sweet|bitter|cold|warm|hot|dark|bright|white|black|red|blue|green|gold|silver|fire|snow|sea|ocean|river|mountain|tree|forest|road|way|door|window|hand|foot|head|face|mouth|ear|blood|life|death|soul|spirit|body|mind|thought|feeling|emotion|pain|sorrow|joy|hope|wish|promise|secret|truth|lie|mistake|fault|sorry|thanks|goodbye|hello|please|maybe|perhaps|always|never|forever|again|still|already|only|just|very|too|more|most|all|every|each|some|any|many|much|few|little|first|last|next|before|after|between|under|over|through|around|without|because|although|though|however|but|if|when|while|until|since|where|what|who|why|how|this|that|these|those|here|there|now|then|today|tomorrow|yesterday|morning|evening|spring|summer|autumn|winter|year|month|day|hour|minute|second|previously|formerly|earlier|addition|ring|reservations|aside|later)\b/i;

const ENGLISH_SUFFIX_RE =
  /\b[a-z]{4,}(?:ing|tion|sion|ment|ness|less|ful|ous|ive|able|ible|ship|hood|ward|wise)\b/i;

const INDONESIAN_COMMON_WORDS_RE =
  /\b(?:yang|dan|atau|untuk|dengan|dari|pada|tidak|bukan|sudah|akan|masih|sedang|sangat|hanya|karena|tetapi|namun|penanda|partikel|kepemilikan|penghubung|menangis|tertawa|tersenyum|menyimpan|mempertahankan|menahan|hati|perasaan|orang|air|waktu|dunia|malam|cinta|mimpi|kenangan|jarak|teman|cerita|berkata|melihat|mendengar|berjalan|berlari|menunggu|melupakan|mengingat|percaya|berharap|kesepian|bahagia|sedih|lembut|pergi|datang|kembali|bertemu|mencari|menghilang|berubah|bunga|angin|hujan|langit|bintang|bulan|matahari|cahaya|suara|laut|gunung|pohon|jalan|pintu|tangan|kaki|mata|mulut|kepala|wajah|hidup|mati|jiwa|rindu|suka|sayang|maaf|terima|kasih|selamat|tinggal|besok|kemarin|sekarang|selamanya|dulu|pernah|mungkin|pasti|selalu|bersama|sendiri|semua|siapa|kapan|bagaimana|kenapa|mengapa|kecil|besar|panjang|pendek|tinggi|rendah|lama|baru|indah|cantik|gelap|terang|putih|hitam|merah|biru|hijau|dingin|hangat|panas)\b/i;

const INDONESIAN_AFFIX_RE =
  /\b(?:me(?:ng|ny|m|n|l|r)[a-z]{3,}|ber[a-z]{3,}|ter[a-z]{3,}|pe(?:ng|ny|m|n)[a-z]{3,}|ke[a-z]{3,}an|[a-z]{3,}nya)\b/i;

const memoryCache = new Map<string, CachedIndoEntry>();
const inFlightRequests = new Map<string, Promise<string[]>>();
let storageLoaded = false;

function ensureCacheLoaded(): void {
  if (storageLoaded) return;
  storageLoaded = true;
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const raw = window.localStorage.getItem(CACHE_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, CachedIndoEntry>;
    if (parsed && typeof parsed === 'object') {
      for (const [key, value] of Object.entries(parsed)) {
        if (value && Array.isArray(value.definitions) && value.definitions.length > 0) {
          memoryCache.set(key, value);
        }
      }
    }
  } catch {
    // Ignore corrupt cache
  }
}

function persistCache(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (memoryCache.size > MAX_CACHE_ENTRIES) {
      const sorted = Array.from(memoryCache.entries()).sort(
        (a, b) => (a[1].updatedAt ?? 0) - (b[1].updatedAt ?? 0)
      );
      const dropCount = memoryCache.size - MAX_CACHE_ENTRIES;
      for (let i = 0; i < dropCount; i++) {
        memoryCache.delete(sorted[i][0]);
      }
    }
    const obj: Record<string, CachedIndoEntry> = {};
    for (const [k, v] of memoryCache.entries()) {
      obj[k] = v;
    }
    window.localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(obj));
  } catch {
    // Quota exceeded or disabled storage
  }
}

export function getCachedIndoDefinitions(word: string, lang: 'zh' | 'ja'): string[] | null {
  ensureCacheLoaded();
  const key = `${lang}:${word.trim()}`;
  const hit = memoryCache.get(key);
  return hit ? hit.definitions : null;
}

export function setCachedIndoDefinitions(
  word: string,
  lang: 'zh' | 'ja',
  definitions: string[]
): void {
  const cleaned = definitions.map((d) => d.trim()).filter(Boolean);
  if (!word.trim() || cleaned.length === 0) return;
  ensureCacheLoaded();
  memoryCache.set(`${lang}:${word.trim()}`, {
    definitions: cleaned,
    updatedAt: Date.now(),
  });
  persistCache();
}

export function clearIndoDictionaryCacheForTests(): void {
  memoryCache.clear();
  inFlightRequests.clear();
  storageLoaded = true;
}

/**
 * Strips lexicographical noise from raw CC-CEDICT / JMdict / KANJIDIC definitions
 * and normalizes English idioms before translation.
 */
export function cleanDictionaryDefinitions(rawDefs: string[], maxItems = 4): string[] {
  const cleaned: string[] = [];
  const seen = new Set<string>();
  const fallbacks: string[] = [];

  for (const raw of rawDefs) {
    if (!raw) continue;
    const normalizedSpaces = raw.replace(/\u00a0/g, ' ').trim();
    if (!normalizedSpaces) continue;

    // Split multi-clause strings joined by ';' while keeping short comma synonyms intact
    const segments = normalizedSpaces
      .split(/\s*;\s*/)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const seg of segments) {
      if (NOISE_ONLY_DEF_RE.test(seg)) continue;

      let text = seg
        // Strip CC-CEDICT classifiers, pinyin brackets, and redundant editorial tags
        .replace(/\bCL:[^;,)]+/gi, '')
        .replace(/\[[^\]]*\]/g, '')
        .replace(/\((?:coll\.|fig\.|lit\.|archaic|humble|polite|slang|Tw|idiom|derog\.|hon\.|old|dated|usu\.|esp\.|e\.g\.|etc\.)[^)]*\)/gi, '')
        .replace(/\s+/g, ' ')
        .replace(/^[,;/\-\s]+|[,;/\-\s]+$/g, '')
        .trim();

      if (!text || NOISE_ONLY_DEF_RE.test(text)) continue;

      // Apply idiom fixes before stripping leading "to "
      for (const [pattern, replacement] of ENGLISH_IDIOM_REWRITES) {
        text = text.replace(pattern, replacement);
      }

      // Strip leading English infinitive "to " so Google Translate doesn't output robotic "untuk ..."
      text = text.replace(/^to\s+(?=[a-z])/i, '').trim();

      if (!text) continue;

      const key = text.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);

      if (META_GRAMMAR_RE.test(text)) {
        fallbacks.push(text);
      } else {
        cleaned.push(text);
      }
    }
  }

  const combined = cleaned.length > 0 ? cleaned : fallbacks;
  return combined.slice(0, maxItems);
}

/**
 * Cleans up robotic machine-translation quirks in Indonesian dictionary glosses.
 */
export function polishIndonesianGloss(raw: string): string {
  let text = raw
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[,;·\-\s]+|[,;·\-\s]+$/g, '')
    .trim();

  if (!text) return '';

  // Remove awkward leading "untuk " on infinitive verb translations (e.g. "untuk menangis" -> "menangis"),
  // while preserving genuine prepositional phrases like "untuk sementara", "untuk selamanya", "untuk semua".
  if (/^untuk\s+(?:me|ber|ter|di|meng|meny|men|mem|mel|mer|per)[a-z]+/i.test(text)) {
    text = text.replace(/^untuk\s+/i, '');
  }

  // Fix occasional Google Translate literalisms
  text = text
    .replace(/\bmemiliki reservasi\b/gi, 'ragu-ragu / menahan diri')
    .replace(/\bpunya reservasi\b/gi, 'ragu-ragu / menahan diri')
    .replace(/\bmelakukan reservasi\b/gi, 'ragu-ragu / menahan diri');

  return text.trim();
}

/**
 * Heuristic to detect whether stored flashcard/dictionary definitions still look like raw English
 * (e.g., older decks created before the Indonesian dictionary upgrade).
 */
export function looksLikeEnglishDefinitions(defs: string[]): boolean {
  if (!defs || defs.length === 0) return false;
  let englishHits = 0;
  let indoHits = 0;

  for (const raw of defs) {
    const def = raw.trim();
    if (!def) continue;
    if (def.startsWith('Kana ·') || def.startsWith('Bacaan Kana:')) return true;
    if (def.startsWith('Definisi kata belum ditemukan')) return true;
    if (/^to\s+[a-z]/i.test(def)) englishHits += 2;
    if (NOISE_ONLY_DEF_RE.test(def) || META_GRAMMAR_RE.test(def)) englishHits += 2;
    if (ENGLISH_COMMON_WORDS_RE.test(def)) englishHits += 1;
    if (ENGLISH_SUFFIX_RE.test(def)) englishHits += 1;
    if (INDONESIAN_COMMON_WORDS_RE.test(def)) indoHits += 2;
    if (INDONESIAN_AFFIX_RE.test(def)) indoHits += 2;
  }

  return englishHits > indoHits;
}

/**
 * Translates structured hanzi-decomp pictophonetic hints offline immediately.
 * Example: "pictophonetic • water • meaning: 氵 • sound: 立"
 *       -> "Piktofonetik · air · makna: 氵 · bunyi: 立"
 */
export function localizeEtymologyHintOffline(hint?: string): {
  text?: string;
  needsOnlineTranslation: boolean;
} {
  if (!hint) return { text: undefined, needsOnlineTranslation: false };
  const normalized = hint.replace(/\u00a0/g, ' ').trim();
  if (!normalized) return { text: undefined, needsOnlineTranslation: false };

  const pictoMatch = normalized.match(
    /^pictophonetic\s*[•·]\s*([^•·]+?)\s*[•·]\s*meaning:\s*([^•·]+?)\s*[•·]\s*sound:\s*(.+)$/i
  );
  if (pictoMatch) {
    const rawConcept = pictoMatch[1].trim();
    const meaningPart = pictoMatch[2].trim();
    const soundPart = pictoMatch[3].trim();
    const radicalIndo =
      KANGXI_RADICAL_MEANINGS_ID[meaningPart] ??
      translateKnownConceptOffline(rawConcept) ??
      rawConcept;
    return {
      text: `Piktofonetik · ${radicalIndo} · makna: ${meaningPart} · bunyi: ${soundPart}`,
      needsOnlineTranslation: !KANGXI_RADICAL_MEANINGS_ID[meaningPart] && !translateKnownConceptOffline(rawConcept),
    };
  }

  // Other structured prefix labels ("ideographic • ...", "pictographic • ...")
  const labeled = normalized
    .replace(/^ideographic\s*[•·]\s*/i, 'Ideografis · ')
    .replace(/^pictographic\s*[•·]\s*/i, 'Piktografis · ')
    .replace(/^pictophonetic\s*[•·]\s*/i, 'Piktofonetik · ');

  return {
    text: labeled,
    needsOnlineTranslation: /[a-zA-Z]{3,}/.test(labeled.replace(/^(?:Ideografis|Piktografis|Piktofonetik)\s*·\s*/i, '')),
  };
}

const OFFLINE_CONCEPT_MAP: Record<string, string> = {
  person: 'orang',
  water: 'air',
  fire: 'api',
  heart: 'hati / perasaan',
  hand: 'tangan',
  mouth: 'mulut',
  eye: 'mata',
  ear: 'telinga',
  foot: 'kaki',
  tree: 'pohon / kayu',
  wood: 'kayu',
  grass: 'rumput / tumbuhan',
  earth: 'tanah',
  mountain: 'gunung',
  sun: 'matahari / hari',
  moon: 'bulan',
  rain: 'hujan',
  wind: 'angin',
  metal: 'logam / emas',
  gold: 'emas / logam',
  silk: 'sutra / benang',
  speech: 'ucapan / kata',
  words: 'kata-kata',
  walk: 'berjalan',
  walking: 'berjalan',
  woman: 'perempuan',
  child: 'anak',
  roof: 'atap / rumah',
  house: 'rumah',
  door: 'pintu',
  knife: 'pisau',
  stone: 'batu',
  bird: 'burung',
  fish: 'ikan',
  dog: 'anjing',
  horse: 'kuda',
  animal: 'hewan',
  food: 'makanan',
  clothes: 'pakaian',
  clothing: 'pakaian',
  vehicle: 'kendaraan',
  boat: 'perahu',
  bamboo: 'bambu',
  grain: 'padi / gandum',
  rice: 'beras',
  jade: 'giok',
  shell: 'kerang / uang',
  money: 'uang',
  sickness: 'penyakit',
  illness: 'penyakit',
  ice: 'es / dingin',
  flesh: 'daging / tubuh',
  meat: 'daging',
  body: 'tubuh',
  head: 'kepala',
  insect: 'serangga',
  field: 'sawah / ladang',
  stand: 'berdiri',
};

function translateKnownConceptOffline(concept: string): string | undefined {
  return OFFLINE_CONCEPT_MAP[concept.trim().toLowerCase()];
}

async function fetchGoogleTranslate(params: {
  text: string;
  sl: string;
  tl?: string;
  includeAlternatives?: boolean;
}): Promise<{ main: string; alternatives: string[] }> {
  const url = new URL(TRANSLATE_URL);
  url.searchParams.set('client', 'gtx');
  url.searchParams.set('sl', params.sl);
  url.searchParams.set('tl', params.tl ?? 'id');
  url.searchParams.append('dt', 't');
  if (params.includeAlternatives) {
    url.searchParams.append('dt', 'at');
  }
  url.searchParams.set('q', params.text);

  const res = await fetch(url.toString());
  if (!res.ok) {
    throw new Error(`Translate failed (${res.status})`);
  }
  const data = (await res.json()) as unknown[];
  const segments = Array.isArray(data?.[0]) ? (data[0] as unknown[][]) : [];
  const main = segments
    .map((seg) => (typeof seg?.[0] === 'string' ? seg[0] : ''))
    .join('');

  const alternatives: string[] = [];
  if (params.includeAlternatives && Array.isArray(data?.[5])) {
    for (const group of data[5] as unknown[]) {
      if (!Array.isArray(group) || !Array.isArray(group[2])) continue;
      for (const alt of group[2] as unknown[]) {
        if (Array.isArray(alt) && typeof alt[0] === 'string' && alt[0].trim()) {
          alternatives.push(alt[0].trim());
        }
      }
    }
  }

  return { main, alternatives };
}

async function translateEnglishLinesToIndo(lines: string[]): Promise<string[]> {
  if (lines.length === 0) return [];
  const joined = lines.map((l) => l.replace(/\r?\n/g, ' ').trim()).join('\n');
  try {
    const { main } = await fetchGoogleTranslate({ text: joined, sl: 'en', tl: 'id' });
    const rawParts = main.split(/\r?\n/).map((s) => polishIndonesianGloss(s));
    if (rawParts.length === lines.length) {
      return rawParts;
    }
    const nonEmpty = rawParts.filter(Boolean);
    if (nonEmpty.length === lines.length) {
      return nonEmpty;
    }
    // Partial fallback: pad with originals if line count shifted
    return lines.map((orig, idx) => rawParts[idx] || orig);
  } catch {
    return lines;
  }
}

function mergeDistinctDefinitions(groups: string[][], maxItems = 4): string[] {
  const result: string[] = [];
  const seen = new Set<string>();

  for (const group of groups) {
    for (const raw of group) {
      const polished = polishIndonesianGloss(raw);
      if (!polished) continue;
      // Drop robotic imperative duplicates from dt=at like "menangislah", "ingatlah"
      const key = polished.toLowerCase();
      if (key.endsWith('lah') && seen.has(key.slice(0, -3))) continue;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(polished);
      if (result.length >= maxItems) return result;
    }
  }
  return result;
}

/**
 * Synchronous, zero-latency Indonesian enrichment using curated entries,
 * cached translations, and Indonesian Kangxi radical meanings.
 */
export function getInstantIndoDefinitions(
  word: string,
  rawDefs: string[],
  lang: 'zh' | 'ja',
  options?: { assumeSourceEnglish?: boolean }
): { definitions: string[]; isIndonesian: boolean } {
  const trimmed = word.trim();
  const curated = CURATED_INDO_WORDS[lang][trimmed];
  if (curated && curated.length > 0) {
    return { definitions: curated, isIndonesian: true };
  }

  const cached = getCachedIndoDefinitions(trimmed, lang);
  if (cached && cached.length > 0) {
    return { definitions: cached, isIndonesian: true };
  }

  // Single-char Kangxi radical fallback when offline
  if (Array.from(trimmed).length === 1 && KANGXI_RADICAL_MEANINGS_ID[trimmed]) {
    return { definitions: [KANGXI_RADICAL_MEANINGS_ID[trimmed]], isIndonesian: true };
  }

  const cleaned = cleanDictionaryDefinitions(rawDefs, 4);
  if (cleaned.length === 0) {
    return {
      definitions: rawDefs,
      isIndonesian: false,
    };
  }
  if (options?.assumeSourceEnglish) {
    return {
      definitions: cleaned,
      isIndonesian: false,
    };
  }
  return {
    definitions: cleaned,
    isIndonesian: !looksLikeEnglishDefinitions(cleaned),
  };
}

/**
 * Applies instant offline Indonesian radical & etymology translations to a WordDetail
 * so the UI shows Bahasa Indonesia immediately with zero flicker before network enrichment finishes.
 */
export function localizeWordDetailOffline(
  detail: WordDetail,
  lang: 'zh' | 'ja'
): { detail: WordDetail; needsOnline: boolean } {
  const instant = getInstantIndoDefinitions(detail.word, detail.definitions, lang, {
    assumeSourceEnglish: true,
  });
  const isFallbackPhrase = Boolean(detail.isFallback && Array.from(detail.word.trim()).length >= 2);
  let needsOnline = !instant.isIndonesian || isFallbackPhrase;

  const localizedChars: CharBreakdown[] = detail.characters.map((ch) => {
    const radicalMeaning = getRadicalMeaningId(ch.radical, ch.radicalMeaning);
    const cachedCharDefs = getCachedIndoDefinitions(ch.char, lang);
    const curatedChar = CURATED_INDO_WORDS[lang][ch.char];
    const hasOfflineCharIndo = Boolean(
      curatedChar?.[0] || cachedCharDefs?.[0] || KANGXI_RADICAL_MEANINGS_ID[ch.char]
    );
    const instantCharMeaning =
      curatedChar?.[0] ??
      cachedCharDefs?.[0] ??
      KANGXI_RADICAL_MEANINGS_ID[ch.char] ??
      (ch.meaning ? cleanDictionaryDefinitions([ch.meaning], 2).join('; ') : undefined);

    if (instantCharMeaning && !hasOfflineCharIndo) {
      needsOnline = true;
    }

    const localizedComponents = ch.components.map((comp) => {
      const hasOfflineCompIndo = Boolean(
        KANGXI_RADICAL_MEANINGS_ID[comp.char] ||
          CURATED_INDO_WORDS[lang][comp.char]?.[0] ||
          getCachedIndoDefinitions(comp.char, lang)?.[0]
      );
      const compIndo =
        KANGXI_RADICAL_MEANINGS_ID[comp.char] ??
        CURATED_INDO_WORDS[lang][comp.char]?.[0] ??
        getCachedIndoDefinitions(comp.char, lang)?.[0] ??
        (comp.meaning ? cleanDictionaryDefinitions([comp.meaning], 1)[0] : undefined);
      if (compIndo && !hasOfflineCompIndo) {
        needsOnline = true;
      }
      return {
        ...comp,
        meaning: compIndo,
      };
    });

    const ety = localizeEtymologyHintOffline(ch.etymologyHint);
    if (ety.needsOnlineTranslation) {
      needsOnline = true;
    }

    return {
      ...ch,
      radicalMeaning,
      meaning: instantCharMeaning,
      components: localizedComponents,
      etymologyHint: ety.text,
    };
  });

  return {
    detail: {
      ...detail,
      definitions: instant.definitions,
      isFallback: instant.isIndonesian ? false : detail.isFallback,
      characters: localizedChars,
    },
    needsOnline,
  };
}

/**
 * Translates a word's definitions into crisp, natural Bahasa Indonesia with persistent local caching.
 * Combines direct CJK/JP -> ID translation with cleaned English dictionary gloss translation.
 */
export async function translateDefinitionsToIndo(
  word: string,
  rawDefs: string[],
  lang: 'zh' | 'ja',
  options?: { forceTranslate?: boolean }
): Promise<string[]> {
  const trimmed = word.trim();
  if (!trimmed) return rawDefs;

  const curated = CURATED_INDO_WORDS[lang][trimmed];
  if (curated && curated.length > 0) return curated;

  const cached = getCachedIndoDefinitions(trimmed, lang);
  if (cached && cached.length > 0) return cached;

  const cleanedEn = cleanDictionaryDefinitions(rawDefs, 3);
  if (!options?.forceTranslate && cleanedEn.length > 0 && !looksLikeEnglishDefinitions(cleanedEn)) {
    return cleanedEn;
  }

  const inflightKey = `${lang}:${trimmed}`;
  const existing = inFlightRequests.get(inflightKey);
  if (existing) return existing;

  const promise = (async (): Promise<string[]> => {
    try {
      const sourceLang = lang === 'ja' ? 'ja' : 'zh-CN';
      const [directRes, glossesRes] = await Promise.all([
        fetchGoogleTranslate({
          text: trimmed,
          sl: sourceLang,
          tl: 'id',
          includeAlternatives: true,
        }).catch(() => ({ main: '', alternatives: [] as string[] })),
        cleanedEn.length > 0
          ? translateEnglishLinesToIndo(cleanedEn)
          : Promise.resolve([] as string[]),
      ]);

      const directPrimary = directRes.main.trim() ? [directRes.main.trim()] : [];
      // Only keep short, natural alternatives when dictionary glosses are scarce
      const directAlts =
        glossesRes.length === 0 ? directRes.alternatives.slice(0, 2) : [];

      const merged = mergeDistinctDefinitions(
        [directPrimary, glossesRes, directAlts],
        4
      );

      if (merged.length > 0) {
        setCachedIndoDefinitions(trimmed, lang, merged);
        return merged;
      }
      return cleanedEn.length > 0 ? cleanedEn : rawDefs;
    } finally {
      inFlightRequests.delete(inflightKey);
    }
  })();

  inFlightRequests.set(inflightKey, promise);
  return promise;
}

/**
 * Full Indonesian enrichment for WordInspector:
 * translates word definitions, character meanings, component meanings, radicals, and etymology hints
 * using at most 2 parallel lightweight requests (and 0 requests once cached).
 */
export async function translateWordDetailToIndo(
  detail: WordDetail,
  lang: 'zh' | 'ja'
): Promise<WordDetail> {
  const { detail: offlineDetail, needsOnline } = localizeWordDetailOffline(detail, lang);
  if (!needsOnline) return offlineDetail;

  const trimmed = detail.word.trim();
  const curated = CURATED_INDO_WORDS[lang][trimmed];
  const cachedMain = getCachedIndoDefinitions(trimmed, lang);
  const hasOfflineSingleRadical =
    Array.from(trimmed).length === 1 && Boolean(KANGXI_RADICAL_MEANINGS_ID[trimmed]);
  const isFallbackPhrase = Boolean(detail.isFallback && Array.from(trimmed).length >= 2);
  const needMainDef = !curated && !cachedMain && !hasOfflineSingleRadical;

  // Collect all English snippets (word glosses + char meanings + component meanings + etymology)
  // into ONE single batched en->id request so inspection stays super fast!
  const batchInputs: string[] = [];
  const pushBatch = (str: string): number => {
    const idx = batchInputs.length;
    batchInputs.push(str);
    return idx;
  };

  // For fallback multi-character dragged phrases (e.g. "我確實"), skip raw per-char "我: I" lines
  // so the direct CJK/JP -> ID phrase translation produces a clean unified Indonesian meaning.
  const mainEnDefs =
    needMainDef && !isFallbackPhrase
      ? cleanDictionaryDefinitions(detail.definitions, 3)
      : [];
  const mainDefIndices = mainEnDefs.map((d) => pushBatch(d));

  const charMeaningIdx = new Map<number, number>();
  const compMeaningIdx = new Map<string, number>();
  const etyIdx = new Map<number, { prefix: string; batchIndex: number }>();

  offlineDetail.characters.forEach((ch, cIdx) => {
    const hasOfflineCharIndo = Boolean(
      CURATED_INDO_WORDS[lang][ch.char]?.[0] ||
        getCachedIndoDefinitions(ch.char, lang)?.[0] ||
        KANGXI_RADICAL_MEANINGS_ID[ch.char]
    );
    if (ch.meaning && !hasOfflineCharIndo) {
      charMeaningIdx.set(cIdx, pushBatch(ch.meaning));
    }
    ch.components.forEach((comp, kIdx) => {
      const hasOfflineCompIndo = Boolean(
        KANGXI_RADICAL_MEANINGS_ID[comp.char] ||
          CURATED_INDO_WORDS[lang][comp.char]?.[0] ||
          getCachedIndoDefinitions(comp.char, lang)?.[0]
      );
      if (comp.meaning && !hasOfflineCompIndo) {
        compMeaningIdx.set(`${cIdx}:${kIdx}`, pushBatch(comp.meaning));
      }
    });
    if (ch.etymologyHint) {
      const prefixMatch = ch.etymologyHint.match(/^(Ideografis|Piktografis|Piktofonetik)\s*·\s*(.+)$/i);
      const body = prefixMatch ? prefixMatch[2] : ch.etymologyHint;
      if (/[a-zA-Z]{3,}/.test(body)) {
        etyIdx.set(cIdx, {
          prefix: prefixMatch ? `${prefixMatch[1]} · ` : '',
          batchIndex: pushBatch(body),
        });
      }
    }
  });

  const sourceLang = lang === 'ja' ? 'ja' : 'zh-CN';
  const [directRes, batchTranslated] = await Promise.all([
    needMainDef
      ? fetchGoogleTranslate({
          text: trimmed,
          sl: sourceLang,
          tl: 'id',
          includeAlternatives: true,
        }).catch(() => ({ main: '', alternatives: [] as string[] }))
      : Promise.resolve({ main: '', alternatives: [] as string[] }),
    batchInputs.length > 0
      ? translateEnglishLinesToIndo(batchInputs)
      : Promise.resolve([] as string[]),
  ]);

  let finalDefinitions = offlineDetail.definitions;
  if (needMainDef) {
    const directPrimary = directRes.main.trim() ? [directRes.main.trim()] : [];
    const glosses = mainDefIndices.map((idx) => batchTranslated[idx] ?? '').filter(Boolean);
    const directAlts = glosses.length === 0 ? directRes.alternatives.slice(0, 2) : [];
    const merged = mergeDistinctDefinitions([directPrimary, glosses, directAlts], 4);
    if (merged.length > 0) {
      finalDefinitions = merged;
      setCachedIndoDefinitions(trimmed, lang, merged);
    }
  }

  const finalChars: CharBreakdown[] = offlineDetail.characters.map((ch, cIdx) => {
    const mIdx = charMeaningIdx.get(cIdx);
    const translatedCharMeaning =
      mIdx !== undefined && batchTranslated[mIdx] ? batchTranslated[mIdx] : ch.meaning;

    if (mIdx !== undefined && translatedCharMeaning && !looksLikeEnglishDefinitions([translatedCharMeaning])) {
      setCachedIndoDefinitions(ch.char, lang, [translatedCharMeaning]);
    }

    const updatedComponents = ch.components.map((comp, kIdx) => {
      const idx = compMeaningIdx.get(`${cIdx}:${kIdx}`);
      const translatedComp =
        idx !== undefined && batchTranslated[idx] ? batchTranslated[idx] : comp.meaning;
      if (idx !== undefined && translatedComp && !looksLikeEnglishDefinitions([translatedComp])) {
        setCachedIndoDefinitions(comp.char, lang, [translatedComp]);
      }
      return {
        ...comp,
        meaning: translatedComp,
      };
    });

    const eMeta = etyIdx.get(cIdx);
    const translatedEty =
      eMeta && batchTranslated[eMeta.batchIndex]
        ? `${eMeta.prefix}${batchTranslated[eMeta.batchIndex]}`
        : ch.etymologyHint;

    return {
      ...ch,
      meaning: translatedCharMeaning,
      components: updatedComponents,
      etymologyHint: translatedEty,
    };
  });

  return {
    ...offlineDetail,
    definitions: finalDefinitions,
    isFallback: false,
    characters: finalChars,
  };
}

/**
 * Batch-translates a list of vocabulary candidates (e.g. in DeckBuilderModal)
 * using compact chunked requests (~12 words per request) and populates the shared cache.
 */
export async function batchTranslateWordsToIndo(
  items: Array<{ word: string; definitions: string[] }>,
  lang: 'zh' | 'ja',
  options?: {
    signal?: { cancelled: boolean };
    onChunkTranslated?: (partial: Map<string, string[]>) => void;
  }
): Promise<Map<string, string[]>> {
  const result = new Map<string, string[]>();
  const toTranslate: Array<{ word: string; cleaned: string[] }> = [];

  for (const item of items) {
    const trimmed = item.word.trim();
    if (!trimmed) continue;
    const instant = getInstantIndoDefinitions(trimmed, item.definitions, lang, {
      assumeSourceEnglish: true,
    });
    if (instant.isIndonesian) {
      result.set(trimmed, instant.definitions);
    } else {
      toTranslate.push({
        word: trimmed,
        cleaned: cleanDictionaryDefinitions(item.definitions, 2),
      });
    }
  }

  if (toTranslate.length === 0) return result;

  const CHUNK_SIZE = 12;
  const sourceLang = lang === 'ja' ? 'ja' : 'zh-CN';

  for (let i = 0; i < toTranslate.length; i += CHUNK_SIZE) {
    if (options?.signal?.cancelled) break;
    const chunk = toTranslate.slice(i, i + CHUNK_SIZE);
    const wordsJoined = chunk.map((c) => c.word).join('\n');
    const enSlots: Array<{ wordIdx: number; text: string }> = [];
    chunk.forEach((c, idx) => {
      for (const def of c.cleaned) {
        enSlots.push({ wordIdx: idx, text: def });
      }
    });

    const [directBlock, enTranslated] = await Promise.all([
      fetchGoogleTranslate({ text: wordsJoined, sl: sourceLang, tl: 'id' })
        .then((r) => r.main.split(/\r?\n/).map((s) => polishIndonesianGloss(s)))
        .catch(() => [] as string[]),
      enSlots.length > 0
        ? translateEnglishLinesToIndo(enSlots.map((s) => s.text))
        : Promise.resolve([] as string[]),
    ]);

    if (options?.signal?.cancelled) break;

    const perWordGlosses: string[][] = chunk.map(() => []);
    enSlots.forEach((slot, sIdx) => {
      const translated = enTranslated[sIdx];
      if (translated) perWordGlosses[slot.wordIdx].push(translated);
    });

    const chunkMap = new Map<string, string[]>();
    chunk.forEach((c, idx) => {
      const direct = directBlock.length === chunk.length && directBlock[idx] ? [directBlock[idx]] : [];
      const merged = mergeDistinctDefinitions([direct, perWordGlosses[idx]], 3);
      if (merged.length > 0) {
        setCachedIndoDefinitions(c.word, lang, merged);
        result.set(c.word, merged);
        chunkMap.set(c.word, merged);
      }
    });
    if (chunkMap.size > 0) {
      options?.onChunkTranslated?.(chunkMap);
    }
  }

  return result;
}
