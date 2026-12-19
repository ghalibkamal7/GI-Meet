import { useState } from 'react';
import { Languages, X, ArrowLeftRight } from 'lucide-react';
import {
  SUPPORTED_LANGUAGES,
  getLanguageName,
  type ChatTranslationSettings,
} from './translationService';

interface Props {
  otherName: string;
  settings: ChatTranslationSettings;
  onSave: (next: ChatTranslationSettings) => void;
  onClose: () => void;
}

export function ChatTranslationModal({ otherName, settings, onSave, onClose }: Props) {
  const [enabled, setEnabled] = useState(settings.enabled);
  const [myLanguage, setMyLanguage] = useState(settings.myLanguage);
  const [recipientLanguage, setRecipientLanguage] = useState(settings.recipientLanguage);

  function handleSwap() {
    if (!recipientLanguage) return;
    const prevMy = myLanguage;
    setMyLanguage(recipientLanguage);
    setRecipientLanguage(prevMy);
  }

  function handleSave() {
    onSave({ enabled, myLanguage, recipientLanguage });
    onClose();
  }

  return (
    <div style={overlayStyle} onClick={onClose}>
      <div
        className="rb-card rb-modal-card"
        role="dialog"
        aria-modal="true"
        aria-label="Chat language translation"
        style={{ width: 'min(92vw, 380px)', padding: 20 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Languages size={18} strokeWidth={1.85} color="var(--color-brand-600)" />
            <h3 style={{ fontSize: 17, margin: 0 }}>Chat Language</h3>
          </div>
          <button
            type="button"
            className="rb-btn rb-btn--outline rb-icon-btn"
            aria-label="Close"
            onClick={onClose}
            style={{ width: 32, height: 32, minWidth: 32, padding: 0 }}
          >
            <X size={16} />
          </button>
        </div>

        <p style={{ fontSize: 13, color: 'var(--color-text-muted)', marginTop: 0, marginBottom: 14, lineHeight: 1.45 }}>
          Automatically translate messages with <strong>{otherName}</strong>. Your messages are converted before encryption so privacy stays intact.
        </p>

        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '10px 12px',
            borderRadius: 10,
            border: '1px solid var(--color-border)',
            background: enabled ? 'var(--color-brand-50)' : 'var(--color-surface-alt)',
            cursor: 'pointer',
            marginBottom: 16,
          }}
        >
          <span style={{ fontSize: 14, fontWeight: 500 }}>Auto-translate this chat</span>
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            style={{ width: 18, height: 18, cursor: 'pointer' }}
          />
        </label>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, opacity: enabled ? 1 : 0.6 }}>
          <div>
            <label htmlFor="my-lang-select" style={labelStyle}>
              My language (incoming messages)
            </label>
            <select
              id="my-lang-select"
              className="rb-input"
              value={myLanguage}
              onChange={(e) => setMyLanguage(e.target.value)}
              style={{ width: '100%' }}
            >
              {SUPPORTED_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.name} ({lang.nativeName})
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <button
              type="button"
              className="rb-btn rb-btn--outline"
              onClick={handleSwap}
              disabled={!recipientLanguage}
              style={{ fontSize: 12, padding: '4px 10px', display: 'inline-flex', alignItems: 'center', gap: 6 }}
              title="Swap languages"
            >
              <ArrowLeftRight size={13} /> Swap
            </button>
          </div>

          <div>
            <label htmlFor="recipient-lang-select" style={labelStyle}>
              {otherName}&apos;s language (my outgoing messages)
            </label>
            <select
              id="recipient-lang-select"
              className="rb-input"
              value={recipientLanguage}
              onChange={(e) => setRecipientLanguage(e.target.value)}
              style={{ width: '100%' }}
            >
              <option value="">Don&apos;t translate outgoing (send as typed)</option>
              {SUPPORTED_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.name} ({lang.nativeName})
                </option>
              ))}
            </select>
          </div>
        </div>

        {enabled && (
          <div
            style={{
              marginTop: 14,
              padding: '8px 10px',
              borderRadius: 8,
              background: 'var(--color-surface-alt)',
              fontSize: 12,
              color: 'var(--color-text-muted)',
              lineHeight: 1.4,
            }}
          >
            Incoming messages → <strong>{getLanguageName(myLanguage)}</strong>
            <br />
            Your outgoing messages →{' '}
            <strong>{recipientLanguage ? getLanguageName(recipientLanguage) : 'As typed'}</strong>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
          <button type="button" className="rb-btn rb-btn--outline" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="rb-btn rb-btn--primary" onClick={handleSave}>
            Save
          </button>
        </div>
      </div>
    </div>
  );
}

const overlayStyle: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'rgba(11, 51, 47, 0.4)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 160,
};

const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: 12.5,
  fontWeight: 500,
  color: 'var(--color-text-muted)',
  marginBottom: 5,
};
