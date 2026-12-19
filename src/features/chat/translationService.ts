import { authedFetch } from '../../services/authedFetch';

export interface LanguageOption {
  code: string;
  name: string;
  nativeName: string;
}

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  { code: 'en', name: 'English', nativeName: 'English' },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी' },
  { code: 'ta', name: 'Tamil', nativeName: 'தமிழ்' },
  { code: 'ml', name: 'Malayalam', nativeName: 'മലയാളം' },
  { code: 'te', name: 'Telugu', nativeName: 'తెలుగు' },
  { code: 'kn', name: 'Kannada', nativeName: 'ಕನ್ನಡ' },
  { code: 'bn', name: 'Bengali', nativeName: 'বাংলা' },
  { code: 'mr', name: 'Marathi', nativeName: 'मराठी' },
  { code: 'gu', name: 'Gujarati', nativeName: 'ગુજરાતી' },
  { code: 'pa', name: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ' },
  { code: 'ur', name: 'Urdu', nativeName: 'اردو' },
  { code: 'or', name: 'Odia', nativeName: 'ଓଡ଼ିଆ' },
  { code: 'as', name: 'Assamese', nativeName: 'অসমীয়া' },
  { code: 'ar', name: 'Arabic', nativeName: 'العربية' },
  { code: 'es', name: 'Spanish', nativeName: 'Español' },
  { code: 'fr', name: 'French', nativeName: 'Français' },
  { code: 'de', name: 'German', nativeName: 'Deutsch' },
  { code: 'pt', name: 'Portuguese', nativeName: 'Português' },
  { code: 'ru', name: 'Russian', nativeName: 'Русский' },
  { code: 'ja', name: 'Japanese', nativeName: '日本語' },
  { code: 'ko', name: 'Korean', nativeName: '한국어' },
  { code: 'zh-CN', name: 'Chinese (Simplified)', nativeName: '中文' },
];

export interface ChatTranslationSettings {
  enabled: boolean;
  /** Language the current user reads incoming messages in */
  myLanguage: string;
  /** Language the current user's outgoing messages are converted into (empty = send as typed) */
  recipientLanguage: string;
}

export interface TranslationResult {
  translatedText: string;
  detectedSourceLang: string | null;
}

export interface SentOriginalRecord {
  originalText: string;
  targetLang: string;
}

const DEFAULT_SETTINGS: ChatTranslationSettings = {
  enabled: false,
  myLanguage: 'hi',
  recipientLanguage: 'en',
};

const SETTINGS_KEY_PREFIX = 'gimeet:chat-translation:';
const SENT_ORIGINALS_KEY_PREFIX = 'gimeet:sent-originals:';
const CACHE_KEY = 'gimeet:translation-cache:v1';
const MAX_CACHE_ENTRIES = 400;
const MAX_SENT_ORIGINALS = 150;

const memoryCache = new Map<string, TranslationResult>();
const inFlightRequests = new Map<string, Promise<TranslationResult>>();
let cacheLoaded = false;

export function getLanguageName(code: string | null | undefined): string {
  if (!code) return '';
  const normalized = code.toLowerCase();
  const match = SUPPORTED_LANGUAGES.find(
    (lang) => lang.code.toLowerCase() === normalized || lang.code.split('-')[0].toLowerCase() === normalized
  );
  return match ? match.name : code.toUpperCase();
}

export function loadChatTranslationSettings(uid: string, chatId: string): ChatTranslationSettings {
  try {
    const raw = localStorage.getItem(`${SETTINGS_KEY_PREFIX}${uid}:${chatId}`);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<ChatTranslationSettings>;
    return {
      enabled: Boolean(parsed.enabled),
      myLanguage: typeof parsed.myLanguage === 'string' && parsed.myLanguage ? parsed.myLanguage : DEFAULT_SETTINGS.myLanguage,
      recipientLanguage: typeof parsed.recipientLanguage === 'string' ? parsed.recipientLanguage : DEFAULT_SETTINGS.recipientLanguage,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveChatTranslationSettings(uid: string, chatId: string, settings: ChatTranslationSettings): void {
  try {
    localStorage.setItem(`${SETTINGS_KEY_PREFIX}${uid}:${chatId}`, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

function loadSentOriginalsMap(uid: string, chatId: string): Record<string, SentOriginalRecord> {
  try {
    const raw = localStorage.getItem(`${SENT_ORIGINALS_KEY_PREFIX}${uid}:${chatId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, SentOriginalRecord>) : {};
  } catch {
    return {};
  }
}

export function saveSentOriginalText(
  uid: string,
  chatId: string,
  translatedText: string,
  originalText: string,
  targetLang: string
): void {
  try {
    const map = loadSentOriginalsMap(uid, chatId);
    map[translatedText] = { originalText, targetLang };
    const keys = Object.keys(map);
    if (keys.length > MAX_SENT_ORIGINALS) {
      for (const oldKey of keys.slice(0, keys.length - MAX_SENT_ORIGINALS)) {
        delete map[oldKey];
      }
    }
    localStorage.setItem(`${SENT_ORIGINALS_KEY_PREFIX}${uid}:${chatId}`, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

export function getSentOriginalText(uid: string, chatId: string, translatedText: string): SentOriginalRecord | null {
  if (!translatedText) return null;
  const map = loadSentOriginalsMap(uid, chatId);
  return map[translatedText] ?? null;
}

function ensureCacheLoaded() {
  if (cacheLoaded) return;
  cacheLoaded = true;
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return;
    const entries = JSON.parse(raw) as Array<[string, TranslationResult]>;
    if (Array.isArray(entries)) {
      for (const [k, v] of entries) {
        if (typeof k === 'string' && v && typeof v.translatedText === 'string') {
          memoryCache.set(k, v);
        }
      }
    }
  } catch {
    // Ignore corrupt cache
  }
}

function persistCache() {
  try {
    const entries = Array.from(memoryCache.entries());
    const trimmed = entries.length > MAX_CACHE_ENTRIES ? entries.slice(entries.length - MAX_CACHE_ENTRIES) : entries;
    localStorage.setItem(CACHE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage errors
  }
}

function makeCacheKey(sourceLang: string, targetLang: string, text: string): string {
  return `${sourceLang}|${targetLang}|${text}`;
}

export function getCachedTranslation(
  text: string,
  targetLang: string,
  sourceLang = 'auto'
): TranslationResult | null {
  ensureCacheLoaded();
  return memoryCache.get(makeCacheKey(sourceLang, targetLang, text)) ?? null;
}

async function translateViaGooglePublic(
  text: string,
  sourceLang: string,
  targetLang: string
): Promise<TranslationResult> {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sourceLang)}&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(text)}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Translation service returned ${res.status}`);
  }
  const data = await res.json();
  const translatedText = Array.isArray(data?.[0])
    ? data[0].map((part: unknown) => (Array.isArray(part) ? String(part[0] ?? '') : '')).join('')
    : '';
  const detectedSourceLang = typeof data?.[2] === 'string' ? data[2] : null;
  if (!translatedText) {
    throw new Error('Empty translation response');
  }
  return { translatedText, detectedSourceLang };
}

async function translateViaBackend(
  text: string,
  sourceLang: string,
  targetLang: string
): Promise<TranslationResult> {
  const res = await authedFetch('/api/gi-ai/translate', {
    method: 'POST',
    body: JSON.stringify({ text, sourceLang, targetLang }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.message ?? 'Backend translation failed');
  }
  const data = await res.json();
  return {
    translatedText: data.translatedText,
    detectedSourceLang: data.detectedSourceLang ?? null,
  };
}

export async function translateText(
  text: string,
  targetLang: string,
  sourceLang = 'auto'
): Promise<TranslationResult> {
  const trimmed = text.trim();
  if (!trimmed || !targetLang) {
    return { translatedText: text, detectedSourceLang: null };
  }
  if (sourceLang !== 'auto' && sourceLang.toLowerCase() === targetLang.toLowerCase()) {
    return { translatedText: text, detectedSourceLang: sourceLang };
  }

  ensureCacheLoaded();
  const key = makeCacheKey(sourceLang, targetLang, text);
  const cached = memoryCache.get(key);
  if (cached) return cached;

  const existing = inFlightRequests.get(key);
  if (existing) return existing;

  const promise = (async () => {
    try {
      let result: TranslationResult;
      try {
        result = await translateViaGooglePublic(text, sourceLang, targetLang);
      } catch {
        result = await translateViaBackend(text, sourceLang, targetLang);
      }
      memoryCache.set(key, result);
      persistCache();
      return result;
    } finally {
      inFlightRequests.delete(key);
    }
  })();

  inFlightRequests.set(key, promise);
  return promise;
}
