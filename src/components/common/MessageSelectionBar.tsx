import { useState } from 'react';
import {
  X,
  Smile,
  Reply,
  Forward,
  Copy,
  Star,
  Pin,
  Pencil,
  Trash2,
} from 'lucide-react';
import type { Message } from '../../features/chat/chatTypes';
import { EmojiPicker } from './EmojiPicker';
import { useToast } from '../../context/ToastContext';

interface Props {
  message: Message;
  isOwn: boolean;
  currentUid: string;
  displayText?: string;
  isPinned?: boolean;
  onClose: () => void;
  onReply: (message: Message) => void;
  onDelete: (messageId: string) => void;
  onEdit?: (message: Message) => void;
  onForward?: (message: Message) => void;
  onToggleReaction?: (message: Message, emoji: string) => void;
  onToggleStar?: (message: Message) => void;
  onTogglePin?: (message: Message) => void;
}

export function MessageSelectionBar({
  message,
  isOwn,
  currentUid,
  displayText,
  isPinned,
  onClose,
  onReply,
  onDelete,
  onEdit,
  onForward,
  onToggleReaction,
  onToggleStar,
  onTogglePin,
}: Props) {
  const { showToast } = useToast();
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const isStarred = message.starredBy.includes(currentUid);
  const textToCopy = displayText ?? message.text;

  async function handleCopy() {
    if (!textToCopy) return;
    try {
      await navigator.clipboard.writeText(textToCopy);
      showToast('Message copied.', 'success');
      onClose();
    } catch {
      showToast('Clipboard access failed. Check browser permissions and try again.', 'error');
    }
  }

  return (
    <div
      className="rb-chat-header"
      role="toolbar"
      aria-label="Selected message actions"
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
        padding: '12px 16px',
        borderBottom: '1px solid var(--color-border)',
        background: 'var(--color-brand-50)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <button
          type="button"
          className="rb-btn rb-btn--outline rb-icon-btn"
          aria-label="Cancel selection"
          title="Cancel"
          onClick={onClose}
        >
          <X size={17} strokeWidth={1.85} />
        </button>
        <span style={{ fontWeight: 600, fontSize: 15 }}>1 selected</span>
      </div>

      <div className="rb-chat-header__actions" style={{ position: 'relative', flexWrap: 'wrap' }}>
        {onToggleReaction && (
          <span style={{ position: 'relative' }}>
            <button
              type="button"
              className="rb-btn rb-btn--outline rb-icon-btn"
              aria-label="React"
              title="React"
              onClick={() => setShowEmojiPicker((v) => !v)}
            >
              <Smile size={17} strokeWidth={1.75} />
            </button>
            {showEmojiPicker && (
              <div style={{ position: 'absolute', top: '100%', right: 0, zIndex: 50, marginTop: 6 }}>
                <EmojiPicker
                  onSelect={(emoji) => {
                    onToggleReaction(message, emoji);
                    setShowEmojiPicker(false);
                    onClose();
                  }}
                  onClose={() => setShowEmojiPicker(false)}
                />
              </div>
            )}
          </span>
        )}

        <button
          type="button"
          className="rb-btn rb-btn--outline rb-icon-btn"
          aria-label="Reply"
          title="Reply"
          onClick={() => {
            onReply(message);
            onClose();
          }}
        >
          <Reply size={17} strokeWidth={1.75} />
        </button>

        {onForward && (
          <button
            type="button"
            className="rb-btn rb-btn--outline rb-icon-btn"
            aria-label="Forward"
            title="Forward"
            onClick={() => {
              onForward(message);
              onClose();
            }}
          >
            <Forward size={17} strokeWidth={1.75} />
          </button>
        )}

        {textToCopy && (
          <button
            type="button"
            className="rb-btn rb-btn--outline rb-icon-btn"
            aria-label="Copy"
            title="Copy"
            onClick={handleCopy}
          >
            <Copy size={17} strokeWidth={1.75} />
          </button>
        )}

        {onToggleStar && (
          <button
            type="button"
            className="rb-btn rb-btn--outline rb-icon-btn"
            aria-label={isStarred ? 'Unstar message' : 'Star message'}
            title={isStarred ? 'Unstar' : 'Star'}
            onClick={() => {
              onToggleStar(message);
              onClose();
            }}
          >
            <Star
              size={17}
              strokeWidth={1.75}
              fill={isStarred ? 'var(--color-accent)' : 'none'}
              color={isStarred ? 'var(--color-accent)' : 'currentColor'}
            />
          </button>
        )}

        {onTogglePin && (
          <button
            type="button"
            className="rb-btn rb-btn--outline rb-icon-btn"
            aria-label={isPinned ? 'Unpin message' : 'Pin message'}
            title={isPinned ? 'Unpin' : 'Pin'}
            onClick={() => {
              onTogglePin(message);
              onClose();
            }}
          >
            <Pin
              size={17}
              strokeWidth={1.75}
              fill={isPinned ? 'var(--color-brand-600)' : 'none'}
              color={isPinned ? 'var(--color-brand-600)' : 'currentColor'}
            />
          </button>
        )}

        {isOwn && onEdit && !message.attachment && (
          <button
            type="button"
            className="rb-btn rb-btn--outline rb-icon-btn"
            aria-label="Edit message"
            title="Edit"
            onClick={() => {
              onEdit(message);
              onClose();
            }}
          >
            <Pencil size={17} strokeWidth={1.75} />
          </button>
        )}

        {isOwn && (
          <button
            type="button"
            className="rb-btn rb-btn--outline rb-icon-btn"
            aria-label="Delete message"
            title="Delete"
            style={{ color: 'var(--color-danger)' }}
            onClick={() => {
              onDelete(message.id);
              onClose();
            }}
          >
            <Trash2 size={17} strokeWidth={1.75} />
          </button>
        )}
      </div>
    </div>
  );
}
