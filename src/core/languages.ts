import type { LanguageCode } from '../types/alignment';

export interface LanguageMeta {
  code: LanguageCode;
  label: string;
  nativeLabel: string;
  bcp47: string;
  volcCode: string;
  googleCode: string;
  isCJK: boolean;
  isSpaceDelimited: boolean;
}

export const LANGUAGES: LanguageMeta[] = [
  {
    code: 'auto',
    label: '自动检测',
    nativeLabel: 'Auto',
    bcp47: 'en',
    volcCode: 'auto',
    googleCode: 'auto',
    isCJK: false,
    isSpaceDelimited: true,
  },
  {
    code: 'zh-Hans',
    label: '简体中文',
    nativeLabel: '中文',
    bcp47: 'zh-Hans',
    volcCode: 'zh',
    googleCode: 'zh-CN',
    isCJK: true,
    isSpaceDelimited: false,
  },
  {
    code: 'zh-Hant',
    label: '繁體中文',
    nativeLabel: '繁體',
    bcp47: 'zh-Hant',
    volcCode: 'zh-Hant',
    googleCode: 'zh-TW',
    isCJK: true,
    isSpaceDelimited: false,
  },
  {
    code: 'en',
    label: '英语',
    nativeLabel: 'English',
    bcp47: 'en',
    volcCode: 'en',
    googleCode: 'en',
    isCJK: false,
    isSpaceDelimited: true,
  },
  {
    code: 'ja',
    label: '日语',
    nativeLabel: '日本語',
    bcp47: 'ja',
    volcCode: 'ja',
    googleCode: 'ja',
    isCJK: true,
    isSpaceDelimited: false,
  },
  {
    code: 'ko',
    label: '韩语',
    nativeLabel: '한국어',
    bcp47: 'ko',
    volcCode: 'ko',
    googleCode: 'ko',
    isCJK: false,
    isSpaceDelimited: true,
  },
  {
    code: 'fr',
    label: '法语',
    nativeLabel: 'Français',
    bcp47: 'fr',
    volcCode: 'fr',
    googleCode: 'fr',
    isCJK: false,
    isSpaceDelimited: true,
  },
  {
    code: 'de',
    label: '德语',
    nativeLabel: 'Deutsch',
    bcp47: 'de',
    volcCode: 'de',
    googleCode: 'de',
    isCJK: false,
    isSpaceDelimited: true,
  },
  {
    code: 'es',
    label: '西班牙语',
    nativeLabel: 'Español',
    bcp47: 'es',
    volcCode: 'es',
    googleCode: 'es',
    isCJK: false,
    isSpaceDelimited: true,
  },
  {
    code: 'ru',
    label: '俄语',
    nativeLabel: 'Русский',
    bcp47: 'ru',
    volcCode: 'ru',
    googleCode: 'ru',
    isCJK: false,
    isSpaceDelimited: true,
  },
  {
    code: 'pt',
    label: '葡萄牙语',
    nativeLabel: 'Português',
    bcp47: 'pt',
    volcCode: 'pt',
    googleCode: 'pt',
    isCJK: false,
    isSpaceDelimited: true,
  },
  {
    code: 'it',
    label: '意大利语',
    nativeLabel: 'Italiano',
    bcp47: 'it',
    volcCode: 'it',
    googleCode: 'it',
    isCJK: false,
    isSpaceDelimited: true,
  },
  {
    code: 'ar',
    label: '阿拉伯语',
    nativeLabel: 'العربية',
    bcp47: 'ar',
    volcCode: 'ar',
    googleCode: 'ar',
    isCJK: false,
    isSpaceDelimited: true,
  },
  {
    code: 'vi',
    label: '越南语',
    nativeLabel: 'Tiếng Việt',
    bcp47: 'vi',
    volcCode: 'vi',
    googleCode: 'vi',
    isCJK: false,
    isSpaceDelimited: true,
  },
  {
    code: 'th',
    label: '泰语',
    nativeLabel: 'ไทย',
    bcp47: 'th',
    volcCode: 'th',
    googleCode: 'th',
    isCJK: false,
    isSpaceDelimited: false,
  },
];

export function getLanguageMeta(code: LanguageCode): LanguageMeta {
  return LANGUAGES.find((l) => l.code === code) ?? LANGUAGES[2];
}

export function isCJKLang(code: LanguageCode): boolean {
  return getLanguageMeta(code).isCJK;
}

export function detectTextLanguage(text: string): Exclude<LanguageCode, 'auto'> {
  const sample = text.slice(0, 500);
  const hiraganaKatakana = (sample.match(/[\u3040-\u30ff]/g) ?? []).length;
  const hangul = (sample.match(/[\uac00-\ud7af]/g) ?? []).length;
  const cjk = (sample.match(/[\u4e00-\u9fff]/g) ?? []).length;
  const cyrillic = (sample.match(/[\u0400-\u04ff]/g) ?? []).length;
  const thai = (sample.match(/[\u0e00-\u0e7f]/g) ?? []).length;
  const arabic = (sample.match(/[\u0600-\u06ff]/g) ?? []).length;
  const latin = (sample.match(/[A-Za-zÀ-ÿ]/g) ?? []).length;

  if (hiraganaKatakana >= 2) return 'ja';
  if (hangul >= 2 && hangul >= cjk) return 'ko';
  if (cjk > 0 && cjk >= latin * 0.4) {
    // Simple heuristic for traditional vs simplified
    const tradChars = (sample.match(/[體國語學為與這說時會對發經過還點後們]/g) ?? []).length;
    const simpChars = (sample.match(/[体国语学为与这说时会对发经过还点后们]/g) ?? []).length;
    return tradChars > simpChars ? 'zh-Hant' : 'zh-Hans';
  }
  if (cyrillic >= 2) return 'ru';
  if (thai >= 2) return 'th';
  if (arabic >= 2) return 'ar';
  return 'en';
}

export function normalizeEdgeLang(lang: string | undefined): Exclude<LanguageCode, 'auto'> {
  if (!lang) return 'en';
  const lower = lang.toLowerCase();
  if (lower.startsWith('zh-hant') || lower === 'zh-tw' || lower === 'zh-hk') return 'zh-Hant';
  if (lower.startsWith('zh')) return 'zh-Hans';
  const base = lower.split('-')[0];
  const found = LANGUAGES.find(
    (l) =>
      l.code.toLowerCase() === base ||
      l.volcCode.toLowerCase() === lower ||
      l.googleCode.toLowerCase() === lower
  );
  return (found && found.code !== 'auto' ? found.code : 'en') as Exclude<LanguageCode, 'auto'>;
}
