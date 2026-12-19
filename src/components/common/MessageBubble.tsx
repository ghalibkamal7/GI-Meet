import { useRef, useState } from 'react';
import { Star, Paperclip } from 'lucide-react';
import type { Message } from '../../features/chat/chatTypes';

export interface MessageTranslationInfo {
  /** Text displayed when showing translation mode (for incoming messages) */
  displayText: string;
  /** Original text (for incoming messages: raw decrypted text; for outgoing: what sender typed) */
  originalText: string;
  /** Small status label e.g. "Translated from Tamil" or "Sent in Tamil" */
  label: string;
  /** Whether the message is outgoing (changes toggle wording) */
  isOutgoing?: boolean;
}

interface Props {
  message: Message;
  isOwn: boolean;
  currentUid: string;
  onReply: (message: Message) => void;
  onDelete: (messageId: string) => void;
  onEdit?: (message: Message) => void;
  onForward?: (message: Message) => void;
  onToggleReaction?: (message: Message, emoji: string) => void;
  onToggleStar?: (message: Message) => void;
  onTogglePin?: (message: Message) => void;
  isPinned?: boolean;
  translation?: MessageTranslationInfo;
  isSelected?: boolean;
  selectionActive?: boolean;
  onSelect?: (message: Message) => void;
}

const LONG_PRESS_MS = 400;
const MOVE_CANCEL_PX = 8;

export function MessageBubble({
  message,
  isOwn,
  currentUid,
  onToggleReaction,
  translation,
  isSelected = false,
  selectionActive = false,
  onSelect,
}: Props) {
  const [showOriginal, setShowOriginal] = useState(false);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startPointRef = useRef<{ x: number; y: number } | null>(null);
  const longPressedRef = useRef(false);
  const isStarred = message.starredBy.includes(currentUid);

  const visibleText = translation
    ? showOriginal
      ? translation.originalText
      : translation.displayText
    : message.text;

  function clearHoldTimer() {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    startPointRef.current = null;
  }

  function handlePointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (message.deleted || !onSelect) return;
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    longPressedRef.current = false;
    startPointRef.current = { x: event.clientX, y: event.clientY };
    holdTimerRef.current = setTimeout(() => {
      longPressedRef.current = true;
      onSelect(message);
    }, LONG_PRESS_MS);
  }

  function handlePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (!startPointRef.current) return;
    const dx = Math.abs(event.clientX - startPointRef.current.x);
    const dy = Math.abs(event.clientY - startPointRef.current.y);
    if (dx > MOVE_CANCEL_PX || dy > MOVE_CANCEL_PX) {
      clearHoldTimer();
    }
  }

  function handleClick() {
    if (longPressedRef.current) {
      longPressedRef.current = false;
      return;
    }
    if (selectionActive && !message.deleted && onSelect) {
      onSelect(message);
    }
  }

  function handleContextMenu(event: React.MouseEvent<HTMLDivElement>) {
    if (message.deleted || !onSelect) return;
    event.preventDefault();
    onSelect(message);
  }

  const reactionEntries = Object.entries(message.reactions).filter(([, uids]) => uids.length > 0);

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={clearHoldTimer}
      onPointerCancel={clearHoldTimer}
      onPointerLeave={clearHoldTimer}
      onClick={handleClick}
      onContextMenu={handleContextMenu}
      style={{
        display: 'flex',
        justifyContent: isOwn ? 'flex-end' : 'flex-start',
        marginBottom: 10,
        padding: '3px 6px',
        marginLeft: -6,
        marginRight: -6,
        borderRadius: 12,
        background: isSelected ? 'color-mix(in srgb, var(--color-brand-600) 16%, transparent)' : 'transparent',
        transition: 'background 0.12s ease',
        userSelect: isSelected ? 'none' : undefined,
      }}
    >
      <div className="rb-message-wrap" data-own-message={isOwn}>
        <div
          className="rb-card"
          style={{
            padding: '9px 13px',
            background: isOwn ? 'var(--color-brand-700)' : 'var(--color-surface)',
            color: isOwn ? '#fff' : 'var(--color-text)',
            borderRadius: 16,
            borderBottomRightRadius: isOwn ? 4 : 16,
            borderBottomLeftRadius: isOwn ? 16 : 4,
            boxShadow: 'none',
            border: isOwn ? 'none' : '1px solid var(--color-border)',
          }}
        >
          {message.forwardedFrom && (
            <div style={{ fontSize: 11, opacity: 0.7, fontStyle: 'italic', marginBottom: 4 }}>
              Forwarded from {message.forwardedFrom.senderName}
            </div>
          )}

          {message.replyTo && (
            <div
              style={{
                borderLeft: '3px solid var(--color-accent)',
                paddingLeft: 8,
                marginBottom: 6,
                fontSize: 13,
                opacity: 0.8,
              }}
            >
              {message.replyTo.text}
            </div>
          )}

          {message.deleted ? (
            <em style={{ opacity: 0.6, fontSize: 14 }}>This message was deleted</em>
          ) : (
            <>
              {message.attachment?.type === 'image' && (
                <img
                  src={message.attachment.url}
                  alt={message.attachment.name}
                  style={{ maxWidth: '100%', borderRadius: 10, marginBottom: message.text ? 6 : 0 }}
                />
              )}
              {message.attachment?.type === 'video' && (
                <video
                  src={message.attachment.url}
                  controls
                  style={{ maxWidth: '100%', borderRadius: 10, marginBottom: message.text ? 6 : 0 }}
                />
              )}
              {message.attachment?.type === 'audio' && (
                <audio src={message.attachment.url} controls style={{ marginBottom: message.text ? 6 : 0 }} />
              )}
              {message.attachment?.type === 'file' && (
                <a
                  href={message.attachment.url}
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: 13,
                    textDecoration: 'underline',
                    marginBottom: message.text ? 6 : 0,
                  }}
                >
                  <Paperclip size={13} strokeWidth={1.75} /> {message.attachment.name}
                </a>
              )}
              {visibleText && <span style={{ fontSize: 14.5, lineHeight: 1.45 }}>{visibleText}</span>}
              {translation && (
                <div
                  style={{
                    fontSize: 11,
                    opacity: 0.78,
                    marginTop: 4,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    flexWrap: 'wrap',
                  }}
                >
                  <span>{translation.label}</span>
                  <span>·</span>
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      setShowOriginal((prev) => !prev);
                    }}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      fontSize: 11,
                      color: 'inherit',
                      textDecoration: 'underline',
                      cursor: 'pointer',
                      opacity: 0.95,
                    }}
                  >
                    {showOriginal
                      ? translation.isOutgoing
                        ? 'Show sent'
                        : 'Show translation'
                      : 'Show original'}
                  </button>
                </div>
              )}
            </>
          )}

          <div style={{ fontSize: 10.5, opacity: 0.65, marginTop: 4, textAlign: 'right', display: 'flex', justifyContent: 'flex-end', gap: 5, alignItems: 'center' }}>
            {message.editedAt && <span>edited</span>}
            {isStarred && <Star size={10} fill="currentColor" strokeWidth={0} />}
            <span>{new Date(message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
          </div>
        </div>

        {reactionEntries.length > 0 && (
          <div style={{ display: 'flex', gap: 4, marginTop: 4, flexWrap: 'wrap' }}>
            {reactionEntries.map(([emoji, uids]) => (
              <button
                type="button"
                key={emoji}
                onClick={(event) => {
                  event.stopPropagation();
                  onToggleReaction?.(message, emoji);
                }}
                aria-label={`React with ${emoji}, ${uids.length} reactions`}
                style={{
                  fontSize: 12,
                  background: uids.includes(currentUid) ? 'var(--color-brand-100)' : 'var(--color-surface-alt)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 999,
                  padding: '1px 7px',
                  cursor: 'pointer',
                }}
              >
                {emoji} {uids.length}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
