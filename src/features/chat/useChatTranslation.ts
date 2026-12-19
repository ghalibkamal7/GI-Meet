import { useCallback, useEffect, useState } from 'react';
import type { Message } from './chatTypes';
import type { MessageTranslationInfo } from '../../components/common/MessageBubble';
import {
  loadChatTranslationSettings,
  saveChatTranslationSettings,
  translateText,
  getCachedTranslation,
  getLanguageName,
  saveSentOriginalText,
  getSentOriginalText,
  type ChatTranslationSettings,
  type TranslationResult,
} from './translationService';

export function useChatTranslation(
  uid: string | undefined,
  scopeId: string | undefined,
  messages: Message[]
) {
  const [settings, setSettings] = useState<ChatTranslationSettings>({
    enabled: false,
    myLanguage: 'hi',
    recipientLanguage: 'en',
  });
  const [translatedMap, setTranslatedMap] = useState<Record<string, TranslationResult>>({});

  useEffect(() => {
    if (!uid || !scopeId) return;
    setSettings(loadChatTranslationSettings(uid, scopeId));
    setTranslatedMap({});
  }, [uid, scopeId]);

  useEffect(() => {
    if (!uid || !settings.enabled || !settings.myLanguage) return;
    let cancelled = false;
    const targetLang = settings.myLanguage;

    const incoming = messages.filter(
      (m) => !m.deleted && m.senderId !== uid && m.text.trim().length > 0
    );

    const immediateHits: Record<string, TranslationResult> = {};
    const toFetch: Message[] = [];

    for (const m of incoming) {
      const cacheKey = `${m.id}:${targetLang}:${m.text}`;
      const cached = getCachedTranslation(m.text, targetLang, 'auto');
      if (cached) {
        immediateHits[cacheKey] = cached;
      } else {
        toFetch.push(m);
      }
    }

    if (Object.keys(immediateHits).length > 0) {
      setTranslatedMap((prev) => ({ ...prev, ...immediateHits }));
    }

    if (toFetch.length === 0) return;

    Promise.all(
      toFetch.map(async (m) => {
        try {
          const result = await translateText(m.text, targetLang, 'auto');
          return { key: `${m.id}:${targetLang}:${m.text}`, result };
        } catch {
          return null;
        }
      })
    ).then((results) => {
      if (cancelled) return;
      const updates: Record<string, TranslationResult> = {};
      for (const entry of results) {
        if (entry) updates[entry.key] = entry.result;
      }
      if (Object.keys(updates).length > 0) {
        setTranslatedMap((prev) => ({ ...prev, ...updates }));
      }
    });

    return () => {
      cancelled = true;
    };
  }, [messages, uid, settings.enabled, settings.myLanguage]);

  const updateSettings = useCallback(
    (next: ChatTranslationSettings) => {
      setSettings(next);
      if (uid && scopeId) {
        saveChatTranslationSettings(uid, scopeId, next);
      }
    },
    [uid, scopeId]
  );

  const prepareOutgoingText = useCallback(
    async (text: string, onFallback?: (targetLangName: string) => void): Promise<string> => {
      if (!uid || !scopeId || !settings.enabled || !settings.recipientLanguage) {
        return text;
      }
      try {
        const result = await translateText(text, settings.recipientLanguage, 'auto');
        if (result.translatedText.trim() && result.translatedText.trim() !== text.trim()) {
          saveSentOriginalText(uid, scopeId, result.translatedText, text, settings.recipientLanguage);
          return result.translatedText;
        }
      } catch {
        onFallback?.(getLanguageName(settings.recipientLanguage));
      }
      return text;
    },
    [uid, scopeId, settings.enabled, settings.recipientLanguage]
  );

  const getMessageTranslation = useCallback(
    (message: Message): MessageTranslationInfo | undefined => {
      if (!uid || !scopeId || message.deleted || !message.text.trim()) return undefined;
      const isOwn = message.senderId === uid;

      if (isOwn) {
        const saved = getSentOriginalText(uid, scopeId, message.text);
        if (!saved || saved.originalText.trim() === message.text.trim()) return undefined;
        return {
          displayText: message.text,
          originalText: saved.originalText,
          label: `Sent in ${getLanguageName(saved.targetLang)}`,
          isOutgoing: true,
        };
      }

      if (!settings.enabled || !settings.myLanguage) return undefined;
      const cacheKey = `${message.id}:${settings.myLanguage}:${message.text}`;
      const result = translatedMap[cacheKey];
      if (!result) return undefined;
      if (result.translatedText.trim().toLowerCase() === message.text.trim().toLowerCase()) return undefined;

      const sourceLabel = result.detectedSourceLang ? ` from ${getLanguageName(result.detectedSourceLang)}` : '';
      return {
        displayText: result.translatedText,
        originalText: message.text,
        label: `Translated${sourceLabel}`,
        isOutgoing: false,
      };
    },
    [uid, scopeId, settings.enabled, settings.myLanguage, translatedMap]
  );

  return {
    settings,
    updateSettings,
    prepareOutgoingText,
    getMessageTranslation,
  };
}
