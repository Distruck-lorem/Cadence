const KANA_DIGRAPHS: Record<string, string> = {
  // Hiragana yoon
  きゃ: 'kya', きゅ: 'kyu', きょ: 'kyo',
  しゃ: 'sha', しゅ: 'shu', しょ: 'sho',
  ちゃ: 'cha', ちゅ: 'chu', ちょ: 'cho',
  にゃ: 'nya', にゅ: 'nyu', にょ: 'nyo',
  ひゃ: 'hya', ひゅ: 'hyu', ひょ: 'hyo',
  みゃ: 'mya', みゅ: 'myu', みょ: 'myo',
  りゃ: 'rya', りゅ: 'ryu', りょ: 'ryo',
  ぎゃ: 'gya', ぎゅ: 'gyu', ぎょ: 'gyo',
  じゃ: 'ja',  じゅ: 'ju',  じょ: 'jo',
  ぢゃ: 'ja',  ぢゅ: 'ju',  ぢょ: 'jo',
  びゃ: 'bya', びゅ: 'byu', びょ: 'byo',
  ぴゃ: 'pya', ぴゅ: 'pyu', ぴょ: 'pyo',
  // Extended hiragana combinations
  ふぁ: 'fa',  ふぃ: 'fi',  ふぇ: 'fe',  ふぉ: 'fo',
  てぃ: 'ti',  でぃ: 'di',  とぅ: 'tu',  どぅ: 'du',
  うぃ: 'wi',  うぇ: 'we',  うぉ: 'wo',
  しぇ: 'she', じぇ: 'je',  ちぇ: 'che',
  つぁ: 'tsa', つぃ: 'tsi', つぇ: 'tse', つぉ: 'tso',
  ゔぁ: 'va',  ゔぃ: 'vi',  ゔぇ: 've',  ゔぉ: 'vo',

  // Katakana yoon & extended combinations
  キャ: 'kya', キュ: 'kyu', キョ: 'kyo',
  シャ: 'sha', シュ: 'shu', ショ: 'sho',
  チャ: 'cha', チュ: 'chu', チョ: 'cho',
  ニャ: 'nya', ニュ: 'nyu', ニョ: 'nyo',
  ヒャ: 'hya', ヒュ: 'hyu', ヒョ: 'hyo',
  ミャ: 'mya', ミュ: 'myu', ミョ: 'myo',
  リャ: 'rya', リュ: 'ryu', リョ: 'ryo',
  ギャ: 'gya', ギュ: 'gyu', ギョ: 'gyo',
  ジャ: 'ja',  ジュ: 'ju',  ジョ: 'jo',
  ヂャ: 'ja',  ヂュ: 'ju',  ヂョ: 'jo',
  ビャ: 'bya', ビュ: 'byu', ビョ: 'byo',
  ピャ: 'pya', ピュ: 'pyu', ピョ: 'pyo',
  ファ: 'fa',  フィ: 'fi',  フェ: 'fe',  フォ: 'fo',  フュ: 'fyu',
  ティ: 'ti',  ディ: 'di',  トゥ: 'tu',  ドゥ: 'du',  テュ: 'tyu', デュ: 'dyu',
  ウィ: 'wi',  ウェ: 'we',  ウォ: 'wo',
  シェ: 'she', ジェ: 'je',  チェ: 'che',
  ツァ: 'tsa', ツィ: 'tsi', ツェ: 'tse', ツォ: 'tso',
  ヴァ: 'va',  ヴィ: 'vi',  ヴェ: 've',  ヴォ: 'vo',  ヴュ: 'vyu',
};

const KANA_MONOGRAPHS: Record<string, string> = {
  // Hiragana
  あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o',
  か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko',
  さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so',
  た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to',
  な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no',
  は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho',
  ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo',
  や: 'ya', ゆ: 'yu', よ: 'yo',
  ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro',
  わ: 'wa', ゐ: 'wi', ゑ: 'we', を: 'o', ん: 'n',
  が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go',
  ざ: 'za', じ: 'ji', ず: 'zu', ぜ: 'ze', ぞ: 'zo',
  だ: 'da', ぢ: 'ji', づ: 'zu', で: 'de', ど: 'do',
  ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo',
  ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po',
  ゔ: 'vu',
  ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o',
  ゃ: 'ya', ゅ: 'yu', ょ: 'yo', ゎ: 'wa',

  // Katakana
  ア: 'a', イ: 'i', ウ: 'u', エ: 'e', オ: 'o',
  カ: 'ka', キ: 'ki', ク: 'ku', ケ: 'ke', コ: 'ko',
  サ: 'sa', シ: 'shi', ス: 'su', セ: 'se', ソ: 'so',
  タ: 'ta', チ: 'chi', ツ: 'tsu', テ: 'te', ト: 'to',
  ナ: 'na', ニ: 'ni', ヌ: 'nu', ネ: 'ne', ノ: 'no',
  ハ: 'ha', ヒ: 'hi', フ: 'fu', ヘ: 'he', ホ: 'ho',
  マ: 'ma', ミ: 'mi', ム: 'mu', メ: 'me', モ: 'mo',
  ヤ: 'ya', ユ: 'yu', ヨ: 'yo',
  ラ: 'ra', リ: 'ri', ル: 'ru', レ: 're', ロ: 'ro',
  ワ: 'wa', ヰ: 'wi', ヱ: 'we', ヲ: 'o', ン: 'n',
  ガ: 'ga', ギ: 'gi', グ: 'gu', ゲ: 'ge', ゴ: 'go',
  ザ: 'za', ジ: 'ji', ズ: 'zu', ゼ: 'ze', ゾ: 'zo',
  ダ: 'da', ヂ: 'ji', ヅ: 'zu', デ: 'de', ド: 'do',
  バ: 'ba', ビ: 'bi', ブ: 'bu', ベ: 'be', ボ: 'bo',
  パ: 'pa', ピ: 'pi', プ: 'pu', ペ: 'pe', ポ: 'po',
  ヴ: 'vu',
  ァ: 'a', ィ: 'i', ゥ: 'u', ェ: 'e', ォ: 'o',
  ャ: 'ya', ュ: 'yu', ョ: 'yo', ヮ: 'wa',
};

const STANDALONE_PARTICLES: Record<string, string> = {
  は: 'wa',
  へ: 'e',
  を: 'o',
};

export function katakanaToHiragana(input: string): string {
  let out = '';
  for (const ch of input) {
    const code = ch.codePointAt(0) ?? 0;
    if (code >= 0x30a1 && code <= 0x30f6) {
      out += String.fromCodePoint(code - 0x60);
    } else {
      out += ch;
    }
  }
  return out;
}

/**
 * Converts Hiragana/Katakana text to readable Hepburn Romaji for lyric learning.
 */
export function kanaToRomaji(input: string, opts: { asToken?: boolean } = {}): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  if (opts.asToken && STANDALONE_PARTICLES[trimmed]) {
    return STANDALONE_PARTICLES[trimmed];
  }

  const chars = Array.from(trimmed);
  let out = '';
  let geminate = false;
  let prevVowel = '';

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];

    // Small tsu doubles next consonant
    if (ch === 'っ' || ch === 'ッ') {
      geminate = true;
      continue;
    }

    // Long vowel mark extends preceding vowel
    if (ch === 'ー') {
      if (prevVowel) {
        out += prevVowel;
      }
      geminate = false;
      continue;
    }

    let roma: string | undefined;
    let step = 1;

    if (i + 1 < chars.length) {
      const pair = ch + chars[i + 1];
      if (KANA_DIGRAPHS[pair]) {
        roma = KANA_DIGRAPHS[pair];
        step = 2;
      }
    }

    if (!roma) {
      roma = KANA_MONOGRAPHS[ch];
    }

    if (!roma) {
      out += ch;
      geminate = false;
      prevVowel = '';
      continue;
    }

    if (geminate && roma.length > 0) {
      const firstChar = roma[0];
      if (/^[a-z]$/.test(firstChar) && !'aeiou'.includes(firstChar)) {
        out += roma.startsWith('ch') ? 't' : firstChar;
      }
      geminate = false;
    }

    // Disambiguate syllabic 'n' before vowels or 'y' (e.g., shin'ai, ren'ai)
    if (out.endsWith('n') && (roma.startsWith('y') || /^[aeiou]/.test(roma))) {
      // Only insert apostrophe when the previous emitted char was syllabic ん/ン
      const prevCh = i > 0 ? chars[i - 1] : '';
      if (prevCh === 'ん' || prevCh === 'ン') {
        out += "'";
      }
    }

    out += roma;
    const lastChar = roma[roma.length - 1];
    prevVowel = 'aeiou'.includes(lastChar) ? lastChar : '';
    if (step === 2) i += 1;
  }

  return out;
}
