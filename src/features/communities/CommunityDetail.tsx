import { useEffect, useMemo, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Megaphone, Plus, Globe, Lock, Settings2, Languages } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  getCommunity,
  subscribeToCommunityAnnouncements,
  postCommunityAnnouncement,
  leaveCommunity,
  makeCommunityAdmin,
  createSubGroup,
} from './communityService';
import { getGroup } from '../groups/groupService';
import type { Community, CommunityAnnouncement } from './communityTypes';
import type { Group } from '../groups/groupTypes';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { ChatTranslationModal } from '../chat/ChatTranslationModal';
import { useChatTranslation } from '../chat/useChatTranslation';
import { getLanguageName } from '../chat/translationService';
import type { Message } from '../chat/chatTypes';

export function CommunityDetail() {
  const { communityId } = useParams<{ communityId: string }>();
  const navigate = useNavigate();
  const { profile } = useAuth();
  const [community, setCommunity] = useState<Community | null>(null);
  const [subGroups, setSubGroups] = useState<Group[]>([]);
  const [announcements, setAnnouncements] = useState<CommunityAnnouncement[]>([]);
  const [loading, setLoading] = useState(true);
  const [announceText, setAnnounceText] = useState('');
  const [showNewGroup, setShowNewGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
  const [showMembers, setShowMembers] = useState(false);
  const [showTranslationModal, setShowTranslationModal] = useState(false);
  const [showOriginalAnnouncements, setShowOriginalAnnouncements] = useState<Record<string, boolean>>({});

  const announcementMessages = useMemo<Message[]>(
    () =>
      announcements.map((a) => ({
        id: a.id,
        chatId: communityId ?? '',
        senderId: a.postedBy,
        text: a.text,
        createdAt: a.createdAt,
        editedAt: null,
        readBy: [],
        replyTo: null,
        forwardedFrom: null,
        deleted: false,
        attachment: null,
        reactions: {},
        starredBy: [],
        encrypted: false,
        iv: null,
      })),
    [announcements, communityId]
  );

  const {
    settings: translationSettings,
    updateSettings: updateTranslationSettings,
    prepareOutgoingText,
    getMessageTranslation,
  } = useChatTranslation(profile?.uid, communityId ? `community:${communityId}` : undefined, announcementMessages);

  useEffect(() => {
    if (!communityId) return;
    getCommunity(communityId).then((c) => {
      setCommunity(c);
      setLoading(false);
    });
    return subscribeToCommunityAnnouncements(communityId, setAnnouncements);
  }, [communityId]);

  useEffect(() => {
    if (!community) return;
    Promise.all(community.groupIds.map((id) => getGroup(id))).then((groups) => {
      setSubGroups(groups.filter((g): g is Group => g !== null));
    });
  }, [community]);

  if (loading) return <LoadingSpinner label="Loading community…" />;
  if (!community || !profile) return <div style={{ padding: 24 }}>Community not found.</div>;

  const isAdmin = community.admins.includes(profile.uid);

  async function handlePostAnnouncement() {
    if (!announceText.trim()) return;
    const textToPost = await prepareOutgoingText(announceText);
    await postCommunityAnnouncement(communityId!, profile!.uid, profile!.displayName, textToPost);
    setAnnounceText('');
  }

  async function handleCreateSubGroup() {
    if (!newGroupName.trim()) return;
    const groupId = await createSubGroup(communityId!, {
      name: newGroupName,
      description: '',
      createdBy: profile!.uid,
      creatorInfo: { displayName: profile!.displayName, photoURL: profile!.photoURL },
    });
    setNewGroupName('');
    setShowNewGroup(false);
    navigate(`/groups/${groupId}`);
  }

  async function handleLeave() {
    await leaveCommunity(communityId!, profile!.uid);
    navigate('/groups');
  }

  return (
    <div className="rb-page rb-page--narrow rb-community-detail">
      <header className="rb-community-header">
        <div className="rb-community-header__avatar">
          {community.name.charAt(0).toUpperCase()}
        </div>
        <div className="rb-community-header__body">
          <span className="rb-eyebrow">Community</span>
          <h1>{community.name}</h1>
          <p>{community.description}</p>
          <div className="rb-community-header__meta">
            <span>
              {community.isPublic ? <Globe size={12} strokeWidth={1.75} /> : <Lock size={12} strokeWidth={1.75} />}
              {community.isPublic ? 'Public' : 'Private'}
            </span>
            <button onClick={() => setShowMembers(true)}>
              {community.members.length} members
            </button>
            <span>{subGroups.length} groups</span>
          </div>
        </div>
      </header>

      <section className="rb-card rb-community-announcements">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
          <h2 className="rb-section-title" style={{ margin: 0 }}>
            <Megaphone size={16} strokeWidth={1.75} /> Announcements
          </h2>
          <button
            type="button"
            className="rb-btn rb-btn--outline"
            onClick={() => setShowTranslationModal(true)}
            style={{
              fontSize: 12,
              padding: '4px 10px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              ...(translationSettings.enabled
                ? { borderColor: 'var(--color-brand-600)', color: 'var(--color-brand-600)', background: 'var(--color-brand-50)' }
                : {}),
            }}
          >
            <Languages size={14} strokeWidth={1.75} />
            {translationSettings.enabled ? `Translate: ${getLanguageName(translationSettings.myLanguage)}` : 'Translate'}
          </button>
        </div>
        {isAdmin && (
          <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
            <input className="rb-input" placeholder="Post to the whole community..." value={announceText} onChange={(e) => setAnnounceText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handlePostAnnouncement()} />
            <button className="rb-btn rb-btn--primary" style={{ fontSize: 13 }} onClick={handlePostAnnouncement}>Post</button>
          </div>
        )}
        {announcements.length === 0 && <p style={{ fontSize: 13, color: 'var(--color-text-muted)' }}>No announcements yet.</p>}
        {announcementMessages.map((msg, idx) => {
          const a = announcements[idx];
          const translation = getMessageTranslation(msg);
          const showOrig = Boolean(showOriginalAnnouncements[a.id]);
          const displayText = translation ? (showOrig ? translation.originalText : translation.displayText) : a.text;
          return (
            <div key={a.id} style={{ padding: '8px 0', borderTop: '1px solid var(--color-border)', fontSize: 13 }}>
              <strong>{a.postedByName}</strong> · <span style={{ color: 'var(--color-text-muted)', fontSize: 11 }}>{new Date(a.createdAt).toLocaleDateString()}</span>
              <div>{displayText}</div>
              {translation && (
                <div style={{ fontSize: 11, color: 'var(--color-text-muted)', marginTop: 3, display: 'flex', gap: 6 }}>
                  <span>{translation.label}</span>
                  <span>·</span>
                  <button
                    type="button"
                    onClick={() => setShowOriginalAnnouncements((prev) => ({ ...prev, [a.id]: !prev[a.id] }))}
                    style={{ background: 'none', border: 'none', padding: 0, fontSize: 11, color: 'var(--color-brand-600)', textDecoration: 'underline', cursor: 'pointer' }}
                  >
                    {showOrig ? (translation.isOutgoing ? 'Show sent' : 'Show translation') : 'Show original'}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </section>

      {showTranslationModal && (
        <ChatTranslationModal
          otherName={community.name}
          settings={translationSettings}
          onSave={updateTranslationSettings}
          onClose={() => setShowTranslationModal(false)}
        />
      )}

      <div className="rb-section-heading rb-community-groups-heading">
        <h2>Groups in this community <span>{subGroups.length}</span></h2>
        <button className="rb-btn rb-btn--outline" onClick={() => setShowNewGroup(true)}>
          <Plus size={13} strokeWidth={1.75} /> New group
        </button>
      </div>

      {showNewGroup && (
        <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
          <input className="rb-input" placeholder="Group name" value={newGroupName} onChange={(e) => setNewGroupName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handleCreateSubGroup()} autoFocus />
          <button className="rb-btn rb-btn--primary" style={{ fontSize: 13 }} onClick={handleCreateSubGroup}>Add</button>
        </div>
      )}

      {subGroups.map((g) => (
        <button
          key={g.id}
          onClick={() => navigate(`/groups/${g.id}`)}
          className="rb-community-group-row"
        >
          <div className="rb-community-group-row__avatar">
            {g.name.charAt(0).toUpperCase()}
          </div>
          <div className="rb-community-group-row__body">
            <div className="rb-community-group-row__title">{g.name}</div>
            <div className="rb-community-group-row__meta">{g.members.length} members</div>
          </div>
        </button>
      ))}

      <button className="rb-btn rb-btn--outline rb-community-leave" onClick={() => setShowLeaveConfirm(true)}>
        Leave community
      </button>

      {showMembers && (
        <div style={overlayStyle} onClick={() => setShowMembers(false)}>
          <div className="rb-card rb-modal-card" role="dialog" aria-modal="true" aria-label="Community members" style={{ width: 340, padding: 20, maxHeight: '70vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginBottom: 12, display: 'flex', alignItems: 'center', gap: 8 }}><Settings2 size={16} strokeWidth={1.75} /> Members</h3>
            {community.members.map((uid) => {
              const info = community.memberInfo[uid];
              const memberIsAdmin = community.admins.includes(uid);
              return (
                <div key={uid} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0' }}>
                  <span style={{ fontSize: 14 }}>{info?.displayName ?? uid} {memberIsAdmin && <em style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>(admin)</em>}</span>
                  {isAdmin && !memberIsAdmin && (
                    <button className="rb-btn rb-btn--outline" style={{ padding: '3px 8px', fontSize: 11 }} onClick={() => makeCommunityAdmin(communityId!, uid)}>
                      Make admin
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {showLeaveConfirm && (
        <ConfirmDialog
          title="Leave this community?"
          message="You'll be removed from the community and its announcement group. You can rejoin later if it's public, or with a new invite if it's private."
          confirmLabel="Leave community"
          danger
          onConfirm={handleLeave}
          onCancel={() => setShowLeaveConfirm(false)}
        />
      )}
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
  zIndex: 150,
};
