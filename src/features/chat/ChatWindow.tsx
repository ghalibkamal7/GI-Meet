import { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { doc, getDoc, type DocumentData, type QueryDocumentSnapshot } from 'firebase/firestore';
import { db } from '../../firebase/firebaseConfig';
import { useAuth } from '../../context/AuthContext';
import {
  subscribeToMessages,
  subscribeToChat,
  sendMessage,
  loadOlderMessagePage,
  deleteMessage,
  editMessage,
  toggleReaction,
  toggleStar,
  togglePin,
  setTyping,
  markChatRead,
  isUserBlocked,
  searchMessagesLocally,
} from './chatService';
import {
  ensureDeviceKeys,
  resetDeviceKeys,
  getSharedKeyForChat,
  encryptForChat,
  decryptForChat,
  decryptAttachmentUrl,
  messageDecryptionFallback,
  DeviceEncryptionKeyError,
  DeviceEncryptionKeyStorageError,
} from './e2ee';
import { createCall } from '../calls/callService';
import type { Chat, Message } from './chatTypes';
import { MessageBubble, type MessageTranslationInfo } from '../../components/common/MessageBubble';
import { MessageSelectionBar } from '../../components/common/MessageSelectionBar';
import { MessageComposer } from '../../components/common/MessageComposer';
import { ForwardMessageModal } from '../../components/common/ForwardMessageModal';
import { ChatOptionsMenu } from '../../components/common/ChatOptionsMenu';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { downloadStorageBlob, uploadEncryptedFile } from '../../services/storageService';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';
import { usePresence } from '../../hooks/usePresence';
import { Search, BarChart3, Phone, Video, MoreVertical, Pin, Lock, ArrowLeft, Languages } from 'lucide-react';
import { subscribeToPolls, type Poll } from '../polls/pollService';
import { PollCard, CreatePollModal } from '../polls/PollComponents';
import { GiAiSummaryButton } from '../gi-ai/GiAiSummaryButton';
import { summarizeConversation } from '../gi-ai/giAiService';
import { useToast } from '../../context/ToastContext';
import { getPendingReadMark, type ReadMeta } from './readState';
import { ChatTranslationModal } from './ChatTranslationModal';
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

export function ChatWindow() {
  const { chatId } = useParams<{ chatId: string }>();
  const navigate = useNavigate();
  const { profile } = useAuth();
  const { showToast } = useToast();
  const [chat, setChat] = useState<Chat | null>(null);
  const [rawMessages, setRawMessages] = useState<Message[]>([]);
  const [olderRawMessages, setOlderRawMessages] = useState<Message[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [sharedKey, setSharedKey] = useState<CryptoKey | null>(null);
  const [encryptionReady, setEncryptionReady] = useState(false);
  const [encryptionError, setEncryptionError] = useState<string | null>(null);
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const [editingMessage, setEditingMessage] = useState<Message | null>(null);
  const [forwardingMessage, setForwardingMessage] = useState<Message | null>(null);
  const [showOptions, setShowOptions] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [blocked, setBlocked] = useState(false);
  const [loading, setLoading] = useState(true);
  const [chatError, setChatError] = useState<string | null>(null);
  const [retryVersion, setRetryVersion] = useState(0);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [polls, setPolls] = useState<Poll[]>([]);
  const [showPolls, setShowPolls] = useState(false);
  const [showCreatePoll, setShowCreatePoll] = useState(false);
  const [readMeta, setReadMeta] = useState<ReadMeta | null>(null);
  const [tabVisible, setTabVisible] = useState(() => document.visibilityState === 'visible');
  const [translationSettings, setTranslationSettings] = useState<ChatTranslationSettings>({
    enabled: false,
    myLanguage: 'hi',
    recipientLanguage: 'en',
  });
  const [showTranslationModal, setShowTranslationModal] = useState(false);
  const [translatedMessages, setTranslatedMessages] = useState<Record<string, TranslationResult>>({});
  const [showResetKeyConfirm, setShowResetKeyConfirm] = useState(false);
  const [resettingKey, setResettingKey] = useState(false);
  const [selectedMessageId, setSelectedMessageId] = useState<string | null>(null);
  const olderCursorRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const headerMenuRef = useRef<HTMLDetailsElement | null>(null);
  const activeChatIdRef = useRef<string | undefined>(chatId);
  const loadingOlderRef = useRef(false);
  const olderRequestRef = useRef<object | null>(null);
  const chatGenerationRef = useRef(0);
  const markedReadRef = useRef('');

  useEffect(() => {
    activeChatIdRef.current = chatId;
    const generation = ++chatGenerationRef.current;
    if (!chatId) {
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    setChat(null);
    setRawMessages([]);
    setOlderRawMessages([]);
    setMessages([]);
    setChatError(null);
    setEncryptionReady(false);
    setEncryptionError(null);
    setSharedKey(null);
    setReadMeta(null);
    setPolls([]);
    setSelectedMessageId(null);
    setHasOlderMessages(false);
    setLoadingOlder(false);
    loadingOlderRef.current = false;
    olderRequestRef.current = null;
    markedReadRef.current = '';
    olderCursorRef.current = null;

    getDoc(doc(db, 'chats', chatId)).then((snap) => {
      if (!active) return;
      if (!snap.exists()) {
        setChat(null);
        setChatError('This chat could not be found. Return to your chats and try opening it again.');
      } else {
        const data = snap.data();
        setChat({
          id: snap.id,
          participants: data.participants,
          participantInfo: data.participantInfo,
          lastMessage: data.lastMessage,
          lastMessageAt: data.lastMessageAt?.toMillis?.() ?? 0,
          lastMessageSenderId: data.lastMessageSenderId,
          typing: data.typing ?? {},
          pinnedMessageIds: data.pinnedMessageIds ?? [],
          mutedBy: data.mutedBy ?? [],
          archivedBy: data.archivedBy ?? [],
          hiddenFor: data.hiddenFor ?? [],
          lastReadAt: data.lastReadAt ?? {},
        });
      }
      setLoading(false);
    }).catch((error: unknown) => {
      if (!active) return;
      setChatError(error instanceof Error ? `Could not load this chat: ${error.message}` : 'Could not load this chat. Check your connection and try again.');
      setLoading(false);
    });

    const unsubscribe = subscribeToMessages(
      chatId,
      (latestMessages, page) => {
        if (!active) return;
        setRawMessages(latestMessages);
        olderCursorRef.current = page.cursor;
        setHasOlderMessages(page.hasMore);
        setLoading(false);
      },
      (error) => {
        if (!active) return;
        setChatError(error.message ? `Could not load messages: ${error.message}` : 'Could not load messages. Check your connection and try again.');
        setLoading(false);
      }
    );
    const unsubPolls = subscribeToPolls('chats', chatId, setPolls, (error) => {
      if (active) setChatError(error.message ? `Could not load chat polls: ${error.message}` : 'Could not load chat polls.');
    });
    return () => {
      active = false;
      if (chatGenerationRef.current === generation) chatGenerationRef.current += 1;
      unsubscribe();
      unsubPolls();
    };
  }, [chatId, retryVersion]);

  useEffect(() => {
    if (!chat || !profile) return;
    let cancelled = false;
    setSharedKey(null);
    setEncryptionError(null);
    setEncryptionReady(false);
    (async () => {
      try {
        const myPrivateKey = await ensureDeviceKeys(profile.uid);
        const otherUid = chat.participants.find((p) => p !== profile.uid);
        if (!otherUid) throw new DeviceEncryptionKeyError('This chat does not have a valid second participant.');
        const key = await getSharedKeyForChat(myPrivateKey, otherUid);
        if (!key) {
          throw new DeviceEncryptionKeyError(
            'Chat encryption is unavailable because the other participant has not registered an encryption key. Sending is disabled to protect your messages.'
          );
        }
        if (!cancelled) {
          setSharedKey(key);
          setEncryptionError(null);
          setEncryptionReady(true);
        }
      } catch (error) {
        if (!cancelled) {
          setSharedKey(null);
          setEncryptionError(error instanceof DeviceEncryptionKeyError || error instanceof DeviceEncryptionKeyStorageError
            ? error.message
            : 'Could not prepare encryption keys. Check your connection and try again.');
          setEncryptionReady(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [chat, profile]);

  useEffect(() => {
    if (!encryptionReady) return;
    let cancelled = false;
    const createdUrls: string[] = [];
    (async () => {
      const allMessages = mergeMessages(olderRawMessages, rawMessages);
      const decrypted = await Promise.all(
        allMessages.map(async (m) => {
          let text = m.text;
          let replyTo = m.replyTo;
          let attachment = m.attachment;

          if (m.encrypted) {
            try {
              text = await decryptForChat(sharedKey, { ciphertext: m.text, iv: m.iv ?? '' });
            } catch (error) {
              text = messageDecryptionFallback(error);
            }
          }

          if (replyTo?.iv) {
            try {
              const replyText = await decryptForChat(sharedKey, { ciphertext: replyTo.text, iv: replyTo.iv });
              replyTo = { ...replyTo, text: replyText };
            } catch (error) {
              replyTo = { ...replyTo, text: messageDecryptionFallback(error) };
            }
          }

          if (attachment?.url) {
            try {
              if (attachment.encrypted && (!attachment.iv || !sharedKey)) {
                throw new Error('The encryption key for this attachment is unavailable.');
              }
              const objectUrl = attachment.encrypted && attachment.iv && sharedKey
                ? await decryptAttachmentUrl(sharedKey, attachment.url, attachment.iv, attachment.mimeType)
                : URL.createObjectURL(await downloadStorageBlob(attachment.url));
              createdUrls.push(objectUrl);
              attachment = { ...attachment, url: objectUrl };
            } catch (error) {
              console.error('Unable to load the chat attachment through authorized storage.', error);
              attachment = null;
            }
          }

          return { ...m, text, replyTo, attachment };
        })
      );
      if (!cancelled) setMessages(decrypted);
    })();
    return () => {
      cancelled = true;
      createdUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [rawMessages, olderRawMessages, sharedKey, encryptionReady]);

  // --- Read tracking ----------------------------------------------------------
  // Mark the chat as read only while it is really on screen (tab visible), and only when a message
  // newer than MY read marker exists. The live listener means a message that arrives while the chat
  // is open is marked read AFTER we saw it, so my marker is always newer than the sender's lastMessageAt.
  const myUid = profile?.uid;

  useEffect(() => {
    if (!chatId || !myUid) return;
    setTranslationSettings(loadChatTranslationSettings(myUid, chatId));
    setTranslatedMessages({});
  }, [chatId, myUid]);

  useEffect(() => {
    if (!myUid || !translationSettings.enabled || !translationSettings.myLanguage) return;
    let cancelled = false;
    const targetLang = translationSettings.myLanguage;

    const incoming = messages.filter(
      (m) => !m.deleted && m.senderId !== myUid && m.text.trim().length > 0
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
      setTranslatedMessages((prev) => ({ ...prev, ...immediateHits }));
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
        setTranslatedMessages((prev) => ({ ...prev, ...updates }));
      }
    });

    return () => {
      cancelled = true;
    };
  }, [messages, myUid, translationSettings.enabled, translationSettings.myLanguage]);

  useEffect(() => {
    const onVisibilityChange = () => setTabVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);

  useEffect(() => {
    if (!chatId) return;
    setReadMeta(null);
    let active = true;
    const unsubscribe = subscribeToChat(
      chatId,
      (c) => {
        if (active) setReadMeta(c ? { lastMessageAt: c.lastMessageAt, lastMessageSenderId: c.lastMessageSenderId, lastReadAt: c.lastReadAt } : null);
      },
      (error) => {
        if (active) setChatError(error.message ? `Could not refresh chat state: ${error.message}` : 'Could not refresh chat state.');
      }
    );
    return () => {
      active = false;
      unsubscribe();
    };
  }, [chatId]);

  useEffect(() => {
    if (!chatId || !myUid || !tabVisible) return;
    const key = getPendingReadMark(chatId, myUid, readMeta, markedReadRef.current);
    if (!key) return;
    markedReadRef.current = key;
    markChatRead(chatId, myUid).catch(() => {
      markedReadRef.current = ''; // let the next change retry
    });
  }, [chatId, myUid, tabVisible, readMeta]);

  useEffect(() => {
    if (!chat || !profile) return;
    let active = true;
    const otherUid = chat.participants.find((p) => p !== profile.uid);
    if (otherUid) {
      isUserBlocked(profile.uid, otherUid).then((isBlocked) => {
        if (active) setBlocked(isBlocked);
      }).catch((error: unknown) => {
        if (active) setChatError(error instanceof Error ? `Could not check block status: ${error.message}` : 'Could not check block status.');
      });
    }
    return () => {
      active = false;
    };
  }, [chat, profile]);

  const presence = usePresence(chat?.participants.find((p) => p !== profile?.uid));

  if (loading) return <LoadingSpinner label="Loading chat…" />;
  if (!chat || !profile || !chatId) {
    return (
      <div style={{ padding: 24 }}>
        {chatError ?? 'Chat not found.'}
        {chatError && <button className="rb-btn rb-btn--outline" onClick={() => setRetryVersion((version) => version + 1)} style={{ marginLeft: 12 }}>Retry</button>}
      </div>
    );
  }

  async function handleLoadOlderMessages() {
    const cursor = olderCursorRef.current;
    if (!cursor || !chatId || loadingOlderRef.current) return;
    const requestChatId = chatId;
    const generation = chatGenerationRef.current;
    const requestToken = {};
    olderRequestRef.current = requestToken;
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    setChatError(null);
    try {
      const page = await loadOlderMessagePage(requestChatId, cursor);
      if (activeChatIdRef.current !== requestChatId || chatGenerationRef.current !== generation) return;
      olderCursorRef.current = page.cursor;
      setHasOlderMessages(page.hasMore);
      setOlderRawMessages((current) => mergeMessages(current, page.messages));
    } catch (error) {
      if (activeChatIdRef.current === requestChatId && chatGenerationRef.current === generation) {
        setChatError(error instanceof Error ? `Could not load older messages: ${error.message}` : 'Could not load older messages. Please try again.');
      }
    } finally {
      if (olderRequestRef.current === requestToken) {
        olderRequestRef.current = null;
        loadingOlderRef.current = false;
        if (activeChatIdRef.current === requestChatId && chatGenerationRef.current === generation) setLoadingOlder(false);
      }
    }
  }

  const otherUid = chat.participants.find((p) => p !== profile.uid) ?? '';
  const otherInfo = chat.participantInfo[otherUid];
  const isMuted = chat.mutedBy.includes(profile.uid);
  const isArchived = chat.archivedBy.includes(profile.uid);
  const pinnedMessages = messages.filter((m) => chat.pinnedMessageIds.includes(m.id));
  const searchResults = showSearch ? searchMessagesLocally(messages, searchTerm) : [];
  const selectedMessage = selectedMessageId ? messages.find((m) => m.id === selectedMessageId && !m.deleted) ?? null : null;

  async function handleResetEncryptionKey() {
    if (!profile || !chat || resettingKey) return;
    setResettingKey(true);
    try {
      const myPrivateKey = await resetDeviceKeys(profile.uid);
      const other = chat.participants.find((p) => p !== profile.uid);
      if (!other) {
        throw new DeviceEncryptionKeyError('This chat does not have a valid second participant.');
      }
      const key = await getSharedKeyForChat(myPrivateKey, other);
      if (!key) {
        throw new DeviceEncryptionKeyError(
          'Your key was reset, but the other participant has not registered an encryption key yet.'
        );
      }
      setSharedKey(key);
      setEncryptionError(null);
      setEncryptionReady(true);
      setShowResetKeyConfirm(false);
      showToast('Fresh encryption key created! You can send new messages now.', 'success');
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : 'Could not reset encryption key. Please try again.',
        'error'
      );
      setShowResetKeyConfirm(false);
    } finally {
      setResettingKey(false);
    }
  }

  async function handleSaveTranslationSettings(next: ChatTranslationSettings) {
    setTranslationSettings(next);
    if (profile && chatId) {
      saveChatTranslationSettings(profile.uid, chatId, next);
    }
    if (next.enabled) {
      const outPart = next.recipientLanguage ? ` → send in ${getLanguageName(next.recipientLanguage)}` : '';
      showToast(`Auto-translate ON: read in ${getLanguageName(next.myLanguage)}${outPart}.`, 'success');
    } else {
      showToast('Auto-translate turned off for this chat.', 'info');
    }
  }

  function getMessageTranslation(message: Message): MessageTranslationInfo | undefined {
    if (!profile || !chatId || message.deleted || !message.text.trim()) return undefined;
    const isOwn = message.senderId === profile.uid;

    if (isOwn) {
      const saved = getSentOriginalText(profile.uid, chatId, message.text);
      if (!saved || saved.originalText.trim() === message.text.trim()) return undefined;
      return {
        displayText: message.text,
        originalText: saved.originalText,
        label: `Sent in ${getLanguageName(saved.targetLang)}`,
        isOutgoing: true,
      };
    }

    if (!translationSettings.enabled || !translationSettings.myLanguage) return undefined;
    const cacheKey = `${message.id}:${translationSettings.myLanguage}:${message.text}`;
    const result = translatedMessages[cacheKey];
    if (!result) return undefined;
    if (result.translatedText.trim().toLowerCase() === message.text.trim().toLowerCase()) return undefined;

    const sourceLabel = result.detectedSourceLang ? ` from ${getLanguageName(result.detectedSourceLang)}` : '';
    return {
      displayText: result.translatedText,
      originalText: message.text,
      label: `Translated${sourceLabel}`,
      isOutgoing: false,
    };
  }

  async function handleSend(text: string) {
    if (encryptionError) throw new Error(encryptionError);
    if (!sharedKey) throw new Error('Chat encryption is not ready. Sending is disabled until the encryption key is available.');

    let outgoingText = text;
    if (!editingMessage && translationSettings.enabled && translationSettings.recipientLanguage) {
      try {
        const result = await translateText(text, translationSettings.recipientLanguage, 'auto');
        if (result.translatedText.trim() && result.translatedText.trim() !== text.trim()) {
          outgoingText = result.translatedText;
          saveSentOriginalText(
            profile!.uid,
            chatId!,
            outgoingText,
            text,
            translationSettings.recipientLanguage
          );
        }
      } catch {
        showToast(
          `Could not translate to ${getLanguageName(translationSettings.recipientLanguage)}. Sent original text.`,
          'info'
        );
      }
    }

    const enc = await encryptForChat(sharedKey, outgoingText);
    const payloadText = enc.ciphertext;
    const encrypted = true;
    const iv = enc.iv;

    if (editingMessage) {
      await editMessage(chatId!, editingMessage.id, payloadText, { encrypted: true, iv });
      setEditingMessage(null);
      return;
    }

    let replyToPayload = replyingTo
      ? { messageId: replyingTo.id, text: replyingTo.text, senderId: replyingTo.senderId }
      : undefined;
    if (replyToPayload) {
      const encReply = await encryptForChat(sharedKey, replyToPayload.text);
      replyToPayload = { ...replyToPayload, text: encReply.ciphertext, iv: encReply.iv } as typeof replyToPayload & { iv: string };
    }

    await sendMessage({
      chatId: chatId!,
      senderId: profile!.uid,
      text: payloadText,
      encrypted,
      iv,
      replyTo: replyToPayload,
    });
    setReplyingTo(null);
  }

  async function handleSendFile(file: File) {
    if (!sharedKey || encryptionError) {
      showToast(encryptionError ?? 'Chat encryption is not ready. The file was not sent.', 'error');
      return;
    }
    setUploading(true);
    try {
      const type = file.type.startsWith('image/') ? 'image' : file.type.startsWith('video/') ? 'video' : 'file';
      const result = await uploadEncryptedFile(file, `chats/${chatId}`, sharedKey);
      const encrypted = true;
      const iv = result.iv;

      await sendMessage({
        chatId: chatId!,
        senderId: profile!.uid,
        text: '',
        encrypted: true,
        attachment: { type, url: result.url, name: result.name, sizeBytes: result.sizeBytes, mimeType: result.mimeType, encrypted, iv },
      });
    } catch (err) {
      showToast(err instanceof Error ? `Upload failed: ${err.message}` : 'Upload failed. Please try again.', 'error');
    } finally {
      setUploading(false);
    }
  }

  async function handleSendVoice(blob: Blob, durationSeconds: number) {
    if (!sharedKey || encryptionError) {
      showToast(encryptionError ?? 'Chat encryption is not ready. The voice message was not sent.', 'error');
      return;
    }
    setUploading(true);
    try {
      const file = new File([blob], `voice-${Date.now()}.webm`, { type: 'audio/webm' });
      const result = await uploadEncryptedFile(file, `chats/${chatId}`, sharedKey);
      const encrypted = true;
      const iv = result.iv;

      await sendMessage({
        chatId: chatId!,
        senderId: profile!.uid,
        text: '',
        encrypted: true,
        attachment: { type: 'audio', url: result.url, name: 'Voice message', sizeBytes: result.sizeBytes, mimeType: result.mimeType, durationSeconds, encrypted, iv },
      });
    } catch (err) {
      showToast(err instanceof Error ? `Voice message failed: ${err.message}` : 'Voice message failed. Please try again.', 'error');
    } finally {
      setUploading(false);
    }
  }

  async function handleStartCall(type: 'voice' | 'video') {
    if (!profile) return;
    const callId = await createCall({
      callerUid: profile.uid,
      calleeUid: otherUid,
      callerName: profile.displayName,
      calleeName: otherInfo?.displayName ?? 'Unknown',
      type,
    });
    navigate(`/call/${callId}?role=caller`);
  }

  function handleToggleReaction(message: Message, emoji: string) {
    const already = message.reactions[emoji]?.includes(profile!.uid) ?? false;
    toggleReaction(chatId!, message.id, emoji, profile!.uid, already);
  }

  function handleToggleStar(message: Message) {
    toggleStar(chatId!, message.id, profile!.uid, message.starredBy.includes(profile!.uid));
  }

  function handleTogglePin(message: Message) {
    togglePin(chatId!, message.id, chat!.pinnedMessageIds.includes(message.id));
  }

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      {selectedMessage ? (
        <MessageSelectionBar
          message={selectedMessage}
          isOwn={selectedMessage.senderId === profile.uid}
          currentUid={profile.uid}
          displayText={getMessageTranslation(selectedMessage)?.displayText ?? selectedMessage.text}
          isPinned={chat.pinnedMessageIds.includes(selectedMessage.id)}
          onClose={() => setSelectedMessageId(null)}
          onReply={setReplyingTo}
          onDelete={(id) => deleteMessage(chatId, id)}
          onEdit={(msg) => setEditingMessage(msg)}
          onForward={(msg) => setForwardingMessage(msg)}
          onToggleReaction={handleToggleReaction}
          onToggleStar={handleToggleStar}
          onTogglePin={handleTogglePin}
        />
      ) : (
      <div className="rb-chat-header" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 20px', borderBottom: '1px solid var(--color-border)' }}>
        <button onClick={() => navigate(-1)} className="rb-desktop-hide rb-btn rb-btn--outline rb-icon-btn" aria-label="Back">
          <ArrowLeft size={17} aria-hidden="true" />
        </button>
        <div className="rb-chat-header__identity">
          <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>
            {otherInfo?.displayName ?? 'Unknown user'}
            {presence.visible && presence.isOnline && (
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--color-success)', display: 'inline-block' }} />
            )}
            {sharedKey && (
              <span title="End-to-end encrypted" style={{ display: 'flex', color: 'var(--color-brand-600)' }}>
                <Lock size={12} strokeWidth={1.75} />
              </span>
            )}
          </div>
          {chat.typing[otherUid] ? (
            <div style={{ fontSize: 12, color: 'var(--color-brand-600)' }}>typing…</div>
          ) : presence.visible ? (
            <div style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>
              {presence.isOnline ? 'Online' : presence.lastSeen ? `Last seen ${new Date(presence.lastSeen).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}
            </div>
          ) : null}
        </div>
        <div className="rb-chat-header__actions">
          <button
            className="rb-btn rb-btn--outline rb-icon-btn rb-mobile-hide"
            aria-label="Language translation"
            title={
              translationSettings.enabled
                ? `Auto-translate ON (${getLanguageName(translationSettings.myLanguage)})`
                : 'Language translation'
            }
            onClick={() => setShowTranslationModal(true)}
            style={
              translationSettings.enabled
                ? { borderColor: 'var(--color-brand-600)', color: 'var(--color-brand-600)', background: 'var(--color-brand-50)' }
                : undefined
            }
          >
            <Languages size={17} strokeWidth={1.75} />
          </button>
          <button className="rb-btn rb-btn--outline rb-icon-btn" aria-label="Voice call" title="Voice call" onClick={() => handleStartCall('voice')} disabled={blocked}><Phone size={17} strokeWidth={1.75} /></button>
          <button className="rb-btn rb-btn--outline rb-icon-btn" aria-label="Video call" title="Video call" onClick={() => handleStartCall('video')} disabled={blocked}><Video size={17} strokeWidth={1.75} /></button>
          <details
            ref={headerMenuRef}
            className="rb-chat-header-menu"
            aria-label="Chat actions"
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                headerMenuRef.current?.removeAttribute('open');
                headerMenuRef.current?.querySelector('summary')?.focus();
              }
            }}
          >
            <summary className="rb-btn rb-btn--outline rb-icon-btn" aria-label="More chat actions" title="More chat actions">
              <MoreVertical size={17} strokeWidth={1.75} />
            </summary>
            <div className="rb-chat-header-menu__panel rb-menu-surface">
              <div className="rb-chat-header-menu__label">Chat tools</div>
              <button type="button" className="rb-chat-header-menu__item" onClick={(event) => {
                setShowTranslationModal(true);
                event.currentTarget.closest('details')?.removeAttribute('open');
              }}>
                <Languages size={16} aria-hidden="true" />
                <span>{translationSettings.enabled ? 'Translation (ON)' : 'Language translation'}</span>
              </button>
              <button type="button" className="rb-chat-header-menu__item" onClick={(event) => {
                setShowSearch((visible) => !visible);
                event.currentTarget.closest('details')?.removeAttribute('open');
              }}>
                <Search size={16} aria-hidden="true" />
                <span>{showSearch ? 'Close search' : 'Search in chat'}</span>
              </button>
              <button type="button" className="rb-chat-header-menu__item" onClick={(event) => {
                setShowPolls((visible) => !visible);
                event.currentTarget.closest('details')?.removeAttribute('open');
              }}>
                <BarChart3 size={16} aria-hidden="true" />
                <span>{showPolls ? 'Close polls' : 'Polls'}</span>
              </button>
              <div className="rb-chat-header-menu__label rb-chat-header-menu__label--separated">More</div>
              <div className="rb-chat-header-menu__summary">
                <GiAiSummaryButton
                  onGenerate={() => summarizeConversation('chats', chatId)}
                  onOpen={() => headerMenuRef.current?.removeAttribute('open')}
                />
                <span>Summarize conversation</span>
              </div>
              <button type="button" className="rb-chat-header-menu__item" onClick={(event) => {
                setShowOptions(true);
                event.currentTarget.closest('details')?.removeAttribute('open');
              }}>
                <MoreVertical size={16} aria-hidden="true" />
                <span>Chat settings</span>
              </button>
            </div>
          </details>
        </div>
      </div>
      )}

      {translationSettings.enabled && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            padding: '7px 20px',
            background: 'var(--color-brand-50)',
            borderBottom: '1px solid var(--color-border)',
            fontSize: 12.5,
            color: 'var(--color-brand-900)',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
            <Languages size={14} strokeWidth={1.85} color="var(--color-brand-600)" />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              Auto-translate: read in <strong>{getLanguageName(translationSettings.myLanguage)}</strong>
              {translationSettings.recipientLanguage && (
                <> · send in <strong>{getLanguageName(translationSettings.recipientLanguage)}</strong></>
              )}
            </span>
          </span>
          <span style={{ display: 'inline-flex', gap: 10, flexShrink: 0 }}>
            <button
              type="button"
              onClick={() => setShowTranslationModal(true)}
              style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: 12, fontWeight: 600, color: 'var(--color-brand-600)' }}
            >
              Change
            </button>
            <button
              type="button"
              onClick={() => handleSaveTranslationSettings({ ...translationSettings, enabled: false })}
              style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: 12, color: 'var(--color-text-muted)' }}
            >
              Off
            </button>
          </span>
        </div>
      )}

      {showSearch && (
        <div style={{ padding: '8px 20px', borderBottom: '1px solid var(--color-border)' }}>
          <input
            className="rb-input"
            placeholder="Search in this chat..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            autoFocus
          />
          {searchTerm && (
            <p style={{ fontSize: 12, color: 'var(--color-text-muted)', marginTop: 6 }}>
              {searchResults.length} result{searchResults.length !== 1 ? 's' : ''}
            </p>
          )}
        </div>
      )}

      {pinnedMessages.length > 0 && !showSearch && (
        <div style={{ padding: '8px 20px', borderBottom: '1px solid var(--color-border)', background: 'var(--color-surface-alt)' }}>
          {pinnedMessages.map((m) => (
            <div key={m.id} style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Pin size={13} strokeWidth={1.75} /> <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.text}</span>
            </div>
          ))}
        </div>
      )}

      {showPolls && (
        <div style={{ padding: '12px 20px', borderBottom: '1px solid var(--color-border)', maxHeight: 240, overflowY: 'auto' }}>
          <button className="rb-btn rb-btn--outline" style={{ fontSize: 12, marginBottom: 10 }} onClick={() => setShowCreatePoll(true)}>+ New poll</button>
          {polls.length === 0 && <p style={{ fontSize: 13, color: 'var(--color-text-muted)' }}>No polls yet.</p>}
          {polls.map((poll) => (
            <PollCard key={poll.id} poll={poll} parentType="chats" parentId={chatId} currentUid={profile.uid} isCreator={poll.createdBy === profile.uid} />
          ))}
        </div>
      )}

      {blocked && (
        <div style={{ padding: '8px 20px', background: 'var(--color-surface-alt)', fontSize: 13, color: 'var(--color-text-muted)' }}>
          You've blocked this user. Unblock them from Settings to send messages or call.
        </div>
      )}

      {chatError && (
        <div role="alert" style={{ padding: '8px 20px', color: 'var(--color-danger)', borderBottom: '1px solid var(--color-border)' }}>
          {chatError}
          <button className="rb-btn rb-btn--outline" onClick={() => setRetryVersion((version) => version + 1)} style={{ marginLeft: 12 }}>Retry</button>
        </div>
      )}

      <div style={{ flex: 1, overflowY: 'auto', padding: 20 }}>
        {hasOlderMessages && !showSearch && (
          <div style={{ textAlign: 'center', marginBottom: 12 }}>
            <button className="rb-btn rb-btn--outline" onClick={handleLoadOlderMessages} disabled={loadingOlder}>
              {loadingOlder ? 'Loading older messages…' : 'Load older messages'}
            </button>
          </div>
        )}
        {(showSearch && searchTerm ? searchResults : messages).map((m) => (
          <MessageBubble
            key={m.id}
            message={m}
            isOwn={m.senderId === profile.uid}
            currentUid={profile.uid}
            onReply={setReplyingTo}
            onDelete={(id) => deleteMessage(chatId, id)}
            onEdit={(msg) => setEditingMessage(msg)}
            onForward={(msg) => setForwardingMessage(msg)}
            onToggleReaction={handleToggleReaction}
            onToggleStar={handleToggleStar}
            onTogglePin={handleTogglePin}
            isPinned={chat.pinnedMessageIds.includes(m.id)}
            translation={getMessageTranslation(m)}
            isSelected={selectedMessage?.id === m.id}
            selectionActive={Boolean(selectedMessage)}
            onSelect={(msg) => setSelectedMessageId((prev) => (prev === msg.id ? null : msg.id))}
          />
        ))}
        {uploading && <p style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>Uploading…</p>}
      </div>

      {editingMessage && (
        <div style={{ padding: '4px 20px', fontSize: 12, color: 'var(--color-brand-600)' }}>
          Editing message — <button onClick={() => setEditingMessage(null)} style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'inherit', textDecoration: 'underline' }}>cancel</button>
        </div>
      )}

      {encryptionError && (
        <div
          role="alert"
          style={{
            margin: '0 16px 12px',
            padding: '12px 14px',
            borderRadius: 12,
            border: '1px solid var(--color-border)',
            background: 'var(--color-surface-alt)',
          }}
        >
          <p style={{ margin: 0, color: 'var(--color-danger)', fontSize: 13, lineHeight: 1.45 }}>
            {encryptionError}
          </p>
          <button
            type="button"
            className="rb-btn rb-btn--primary"
            disabled={resettingKey}
            onClick={() => setShowResetKeyConfirm(true)}
            style={{ marginTop: 10, fontSize: 13 }}
          >
            {resettingKey ? 'Resetting key…' : 'Reset encryption key & start fresh'}
          </button>
        </div>
      )}

      {!blocked && !encryptionError && (
        <MessageComposer
          replyingTo={replyingTo}
          onCancelReply={() => setReplyingTo(null)}
          onSend={handleSend}
          onSendFile={handleSendFile}
          onSendVoice={handleSendVoice}
          onTypingChange={(isTyping) => setTyping(chatId, profile.uid, isTyping)}
          placeholder={editingMessage ? 'Edit your message...' : 'Type a message...'}
        />
      )}

      {forwardingMessage && (
        <ForwardMessageModal message={forwardingMessage} onClose={() => setForwardingMessage(null)} />
      )}

      {showCreatePoll && <CreatePollModal parentType="chats" parentId={chatId} createdBy={profile.uid} onClose={() => setShowCreatePoll(false)} />}

      {showTranslationModal && (
        <ChatTranslationModal
          otherName={otherInfo?.displayName ?? 'this user'}
          settings={translationSettings}
          onSave={handleSaveTranslationSettings}
          onClose={() => setShowTranslationModal(false)}
        />
      )}

      {showResetKeyConfirm && (
        <ConfirmDialog
          title="Reset encryption key?"
          message="This creates a fresh encryption key for your account on this device and unlocks sending new messages. Old encrypted messages from before the reset may remain unreadable."
          confirmLabel={resettingKey ? 'Resetting…' : 'Reset & start fresh'}
          danger
          onConfirm={handleResetEncryptionKey}
          onCancel={() => setShowResetKeyConfirm(false)}
        />
      )}

      {showOptions && (
        <ChatOptionsMenu
          chatId={chatId}
          currentUid={profile.uid}
          otherUid={otherUid}
          otherName={otherInfo?.displayName ?? "Unknown user"}
          isMuted={isMuted}
          isArchived={isArchived}
          onClose={() => setShowOptions(false)}
          onChatDeleted={() => navigate('/')}
          onBlocked={() => {
            setBlocked(true);
            setShowOptions(false);
          }}
        />
      )}
    </div>
  );
}

function mergeMessages(...messageLists: Message[][]): Message[] {
  const uniqueMessages = new Map<string, Message>();
  for (const list of messageLists) {
    for (const message of list) uniqueMessages.set(message.id, message);
  }
  return [...uniqueMessages.values()].sort(
    (left, right) => left.createdAt - right.createdAt || right.id.localeCompare(left.id)
  );
}