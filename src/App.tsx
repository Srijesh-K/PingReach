/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, sendEmailVerification, signOut, User } from 'firebase/auth';
import { Timestamp } from 'firebase/firestore';
import {
  ArrowLeft,
  Ban,
  Check,
  CheckCheck,
  Copy,
  Download,
  ExternalLink,
  Link2,
  LogOut,
  MailCheck,
  MessageSquare,
  MessageSquarePlus,
  Mic,
  MoreVertical,
  Info,
  Loader2,
  Paperclip,
  Pencil,
  Phone,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Reply,
  Save,
  Search,
  Send,
  Settings,
  Shield,
  Smartphone,
  Smile,
  Star,
  Trash2,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import { auth } from './firebase';
import { AdminPage } from './components/AdminPage';
import { AuthScreen } from './components/AuthScreen';
import { DataPacketCard } from './components/DataPacketCard';
import { ErrorBoundary } from './components/ErrorBoundary';
import { NewChatModal } from './components/NewChatModal';
import { NewGroupModal } from './components/NewGroupModal';
import { ProfileDrawer } from './components/ProfileDrawer';
import { IncomingCallModal } from './components/IncomingCallModal';
import { ActiveCallOverlay } from './components/ActiveCallOverlay';
import { VoiceNotePlayer } from './components/VoiceNotePlayer';
import Dock from './components/reactbits/Dock';
import SpotlightCard from './components/reactbits/SpotlightCard';
import { webrtcService } from './services/webrtcService';
import type { ActiveCallState, CallRecord, CallType } from './types/call';
import {
  blockUser,
  deleteGroupMessageForEveryone,
  deleteGroupMessageForMe,
  deleteMessageForEveryone,
  deleteMessageForMe,
  deleteSavedContact,
  editSentMessage,
  ensureDirectChat,
  ensureUserAccount,
  markChatAndMessagesRead,
  markGroupRead,
  pinConversationMessage,
  recordUserLoginAndTelemetry,
  recordUserLogout,
  savePersonToContacts,
  sendChatMessage,
  sendGroupMessage,
  setTypingStatus,
  subscribeToBlockedByUser,
  subscribeToBlockedUsers,
  subscribeToChatMessages,
  subscribeToContacts,
  subscribeToGroupMessages,
  subscribeToMyChats,
  subscribeToMyGroups,
  subscribeToSystemBroadcast,
  subscribeToTypingStatus,
  toggleGroupMessageReaction,
  toggleMessageReaction,
  toggleMessageStar,
  unblockUser,
  unpinConversationMessage,
  updateMyProfile,
} from './services/chatService';
import {
  AVATAR_PALETTE,
  BlockedUserEntry,
  ChatMessage,
  ContactEntry,
  DirectChat,
  GroupChat,
  GroupMessage,
  PinDuration,
  PrivateUserInfo,
  PublicProfile,
  TypingStatusEntry,
  VALIDATION_RULES,
} from './types/chat';
import emptyChatImg from './assets/images/empty_chat_workspace_1792852724615.jpg';
import { uploadChatFile, formatFileSize } from './services/fileUploadService';
import {
  startVoiceCapture,
  listAudioInputDevices,
  ActiveVoiceCapture,
  AudioInputOption,
} from './services/voiceRecorderService';

function formatShortTime(ts: Timestamp | null): string {
  if (!ts || typeof ts.toDate !== 'function') return '';
  const date = ts.toDate();
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (sameDay) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function formatBubbleTime(ts: Timestamp | null): string {
  if (!ts || typeof ts.toDate !== 'function') return '';
  return ts.toDate().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatVoiceDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function normalizeSafeHttpUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withScheme = /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function renderMessageTextWithLinks(text: string): React.ReactNode {
  const urlRegex = /(https?:\/\/[^\s<>()]+[^\s<>().,!?;:'"])/gi;
  const parts = text.split(urlRegex);
  if (parts.length === 1) return text;
  return parts.map((part, idx) => {
    if (/^https?:\/\//i.test(part)) {
      return (
        <a
          key={idx}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="text-[#0284C7] underline hover:opacity-80 break-all"
        >
          {part}
        </a>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

const QUICK_REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏'] as const;
const EXTRA_REACTION_EMOJIS = [
  '🔥', '👏', '🎉', '😍', '🤔', '😎',
  '🤯', '💯', '✨', '🤝', '🙌', '🥳',
  '😭', '👀', '💀', '🫡', '🫶', '⚡',
  '💡', '🚀', '✅', '❌', '🥹', '💔',
] as const;

function extractFirstEmojiGrapheme(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  const SegmenterCtor = (
    Intl as unknown as {
      Segmenter?: new (
        loc?: string,
        opts?: { granularity: string }
      ) => { segment: (s: string) => Iterable<{ segment: string }> };
    }
  ).Segmenter;
  if (SegmenterCtor) {
    const segmenter = new SegmenterCtor(undefined, { granularity: 'grapheme' });
    for (const { segment } of segmenter.segment(trimmed)) {
      if (segment.trim()) return segment;
    }
  }
  return Array.from(trimmed)[0] || '';
}

function getPartnerFromChat(chat: DirectChat, myUid: string, contacts: ContactEntry[]) {
  const isMeOne = chat.userOneId === myUid;
  const partnerUid = isMeOne ? chat.userTwoId : chat.userOneId;
  const rawName = isMeOne ? chat.userTwoName : chat.userOneName;
  const partnerHandle = isMeOne ? chat.userTwoHandle : chat.userOneHandle;
  const partnerColor = isMeOne ? chat.userTwoColor : chat.userOneColor;
  const unreadCount = isMeOne ? chat.unreadForUserOne : chat.unreadForUserTwo;

  const saved = contacts.find((c) => c.contactUid === partnerUid);
  return {
    uid: partnerUid,
    displayName: saved?.nickname || rawName,
    rawName,
    handle: partnerHandle,
    avatarColor: partnerColor,
    unreadCount,
    isSavedContact: Boolean(saved),
  };
}

function getRoute(): string {
  if (typeof window === 'undefined') return '/';
  const path = window.location.pathname.toLowerCase();
  const hash = window.location.hash.toLowerCase();
  const search = new URLSearchParams(window.location.search);
  if (
    path === '/admin' ||
    path.startsWith('/admin') ||
    hash === '#/admin' ||
    hash === '#admin' ||
    search.get('page') === 'admin' ||
    search.get('route') === 'admin' ||
    search.get('admin') !== null
  ) {
    return '/admin';
  }
  return '/';
}

function WorkspaceApp() {
  const [currentRoute, setCurrentRoute] = useState<string>(getRoute);
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [needsVerification, setNeedsVerification] = useState(false);
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [privateInfo, setPrivateInfo] = useState<PrivateUserInfo | null>(null);
  const [bootError, setBootError] = useState<Error | null>(null);

  const [activeAnnouncement, setActiveAnnouncement] = useState<{
    title: string;
    message: string;
    level: 'info' | 'warning' | 'critical';
  } | null>(() => {
    try {
      const stored = localStorage.getItem('pingreach_system_announcement');
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  });

  const navigateTo = (path: string) => {
    if (window.location.pathname !== path) {
      window.history.pushState({}, '', path);
    }
    setCurrentRoute(path);
  };

  useEffect(() => {
    const handlePopState = () => {
      setCurrentRoute(getRoute());
    };
    window.addEventListener('popstate', handlePopState);
    window.addEventListener('hashchange', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('hashchange', handlePopState);
    };
  }, []);

  const [chats, setChats] = useState<DirectChat[]>([]);
  const [groups, setGroups] = useState<GroupChat[]>([]);
  const [contacts, setContacts] = useState<ContactEntry[]>([]);
  const [blockedUsers, setBlockedUsers] = useState<BlockedUserEntry[]>([]);
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [groupMessages, setGroupMessages] = useState<GroupMessage[]>([]);

  // Sidebar & Search controls
  const [sidebarTab, setSidebarTab] = useState<'all' | 'groups' | 'unread' | 'contacts' | 'settings'>('all');
  const [sidebarSearch, setSidebarSearch] = useState('');
  const [inChatSearchOpen, setInChatSearchOpen] = useState(false);
  const [inChatQuery, setInChatQuery] = useState('');
  const [starredOnlyInChat, setStarredOnlyInChat] = useState(false);

  // Embedded Settings Tab State
  const [settingsName, setSettingsName] = useState('');
  const [settingsAbout, setSettingsAbout] = useState('');
  const [settingsColor, setSettingsColor] = useState('');
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsNotice, setSettingsNotice] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  // Composer & Modals
  const [draftText, setDraftText] = useState('');
  const [replyTo, setReplyTo] = useState<{ text: string; senderName: string } | null>(null);
  const [editingMessage, setEditingMessage] = useState<ChatMessage | GroupMessage | null>(null);
  const [sendingMessage, setSendingMessage] = useState(false);
  const [showNewChatModal, setShowNewChatModal] = useState(false);
  const [showNewGroupModal, setShowNewGroupModal] = useState(false);
  const [showGroupInfoModal, setShowGroupInfoModal] = useState(false);
  const [showProfileDrawer, setShowProfileDrawer] = useState(false);
  const [showLinkComposer, setShowLinkComposer] = useState(false);
  const [linkUrlInput, setLinkUrlInput] = useState('');
  const [linkTitleInput, setLinkTitleInput] = useState('');
  const [linkNoteInput, setLinkNoteInput] = useState('');
  const [sendingLink, setSendingLink] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [copiedOwnId, setCopiedOwnId] = useState(false);
  const [verificationSent, setVerificationSent] = useState(false);
  const [emptyImgBroken, setEmptyImgBroken] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [voiceRecordSeconds, setVoiceRecordSeconds] = useState(0);
  const [voiceMicLevel, setVoiceMicLevel] = useState(0);
  const [voiceMicLabel, setVoiceMicLabel] = useState('');
  const [audioInputs, setAudioInputs] = useState<AudioInputOption[]>([]);
  const [selectedMicDeviceId, setSelectedMicDeviceId] = useState('');
  const [sendingVoiceNote, setSendingVoiceNote] = useState(false);
  const voiceCaptureRef = useRef<ActiveVoiceCapture | null>(null);
  const voiceTimerRef = useRef<number | null>(null);
  const voiceDurationRef = useRef<number>(0);

  // WebRTC Audio & Video Calling States
  const [activeCallState, setActiveCallState] = useState<ActiveCallState | null>(null);
  const [incomingCall, setIncomingCall] = useState<CallRecord | null>(null);

  // Chat Actions Menu & Toast
  const [chatMenuOpen, setChatMenuOpen] = useState(false);
  const [showClearModal, setShowClearModal] = useState(false);
  const [blockTarget, setBlockTarget] = useState<{
    uid: string;
    handle: string;
    displayName: string;
    avatarColor: string;
    isBlocked: boolean;
  } | null>(null);
  const [blockingBusy, setBlockingBusy] = useState(false);
  const [clearedAtMap, setClearedAtMap] = useState<Record<string, number>>({});
  const [toastNotice, setToastNotice] = useState<string | null>(null);
  const chatMenuRef = useRef<HTMLDivElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const getClearedTimestamp = (chatId: string, uid: string): number => {
    try {
      const val = localStorage.getItem(`pingreach_cleared_${chatId}_${uid}`);
      return val ? parseInt(val, 10) : 0;
    } catch {
      return 0;
    }
  };

  const [deleteTarget, setDeleteTarget] = useState<{
    message: ChatMessage | GroupMessage;
    mode: 'me' | 'everyone';
  } | null>(null);
  const [deletedMsgIds, setDeletedMsgIds] = useState<Set<string>>(new Set());

  // Pin Message States (1 hr / 24 hrs / Never)
  const [pinModalMessage, setPinModalMessage] = useState<ChatMessage | GroupMessage | null>(null);
  const [pinDurationChoice, setPinDurationChoice] = useState<PinDuration>('24h');
  const [pinBusy, setPinBusy] = useState(false);
  const [pinnedCycleIndex, setPinnedCycleIndex] = useState(0);
  const [pinNowMs, setPinNowMs] = useState(() => Date.now());
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const messageRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const highlightTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (profile?.uid) {
      try {
        const raw = localStorage.getItem(`pingreach_deleted_msgs_${profile.uid}`);
        if (raw) {
          setDeletedMsgIds(new Set(JSON.parse(raw)));
        }
      } catch {
        // ignore
      }
    }
  }, [profile?.uid]);

  const showToast = (message: string) => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToastNotice(message);
    toastTimerRef.current = window.setTimeout(() => {
      setToastNotice(null);
    }, 3000);
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (chatMenuRef.current && !chatMenuRef.current.contains(e.target as Node)) {
        setChatMenuOpen(false);
      }
    };
    if (chatMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [chatMenuOpen]);

  // Message Context Menu (Right Click)
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    message: ChatMessage | GroupMessage;
  } | null>(null);
  const contextMenuRef = useRef<HTMLDivElement | null>(null);
  const [showCustomEmojiPicker, setShowCustomEmojiPicker] = useState(false);
  const [customEmojiInput, setCustomEmojiInput] = useState('');
  const customEmojiInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!contextMenu) {
      setShowCustomEmojiPicker(false);
      setCustomEmojiInput('');
    }
  }, [contextMenu]);

  useEffect(() => {
    const handleContextMenuOutside = (e: MouseEvent) => {
      if (contextMenuRef.current && !contextMenuRef.current.contains(e.target as Node)) {
        setContextMenu(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setContextMenu(null);
      }
    };
    if (contextMenu) {
      document.addEventListener('mousedown', handleContextMenuOutside);
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('mousedown', handleContextMenuOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [contextMenu]);

  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const chatInputRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // 1. Track Firebase Auth state & provision split profile on login
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setProfile(null);
        setPrivateInfo(null);
        setNeedsVerification(false);
        setChats([]);
        setContacts([]);
        setBlockedUsers([]);
        setSelectedChatId(null);
        setMessages([]);
        setAuthReady(true);
        return;
      }

      try {
        const res = await ensureUserAccount(user);
        setNeedsVerification(res.needsVerification);
        setProfile(res.profile);
        setPrivateInfo(res.privateInfo);
        if (!res.needsVerification && res.profile && res.privateInfo) {
          recordUserLoginAndTelemetry(user, res.profile, res.privateInfo).catch(() => {});
        }
      } catch (err) {
        setBootError(err instanceof Error ? err : new Error(String(err)));
      } finally {
        setAuthReady(true);
      }
    });

    return () => unsub();
  }, []);

  useEffect(() => {
    if (!authReady || !profile || needsVerification) return;

    const unsubBroadcast = subscribeToSystemBroadcast((broadcast) => {
      setActiveAnnouncement(broadcast);
    });
    return () => unsubBroadcast();
  }, [authReady, profile?.uid, needsVerification]);

  // 2. Attach real-time chats, groups & contacts listeners once authenticated & verified
  useEffect(() => {
    if (!authReady || !profile || needsVerification) return;

    let unsubChats = () => {};
    let unsubGroups = () => {};
    let unsubContacts = () => {};
    let unsubBlocked = () => {};

    try {
      unsubChats = subscribeToMyChats(profile.uid, (nextChats) => {
        setChats(nextChats);
      });
      unsubGroups = subscribeToMyGroups(profile.uid, (nextGroups) => {
        setGroups(nextGroups);
      });
      unsubContacts = subscribeToContacts(profile.uid, (nextContacts) => {
        setContacts(nextContacts);
      });
      unsubBlocked = subscribeToBlockedUsers(profile.uid, (nextBlocked) => {
        setBlockedUsers(nextBlocked);
      });
    } catch (err) {
      setBootError(err instanceof Error ? err : new Error(String(err)));
    }

    return () => {
      unsubChats();
      unsubGroups();
      unsubContacts();
      unsubBlocked();
    };
  }, [authReady, profile?.uid, needsVerification]);

  // 3. Attach real-time messages listener for the active direct conversation
  useEffect(() => {
    if (!selectedChatId || !profile || needsVerification) {
      setMessages([]);
      return;
    }

    const unsubMessages = subscribeToChatMessages(selectedChatId, profile.uid, (nextMessages) => {
      setMessages(nextMessages);
    });

    return () => unsubMessages();
  }, [selectedChatId, profile?.uid, needsVerification]);

  // 3b. Attach real-time messages listener for active group conversation
  useEffect(() => {
    if (!selectedGroupId || !profile || needsVerification) {
      setGroupMessages([]);
      return;
    }

    const unsubGroupMsgs = subscribeToGroupMessages(selectedGroupId, (nextGroupMsgs) => {
      setGroupMessages(nextGroupMsgs);
    });

    return () => unsubGroupMsgs();
  }, [selectedGroupId, profile?.uid, needsVerification]);

  const activeChat = useMemo(
    () => chats.find((c) => c.chatId === selectedChatId) || null,
    [chats, selectedChatId]
  );

  const activeGroup = useMemo(
    () => groups.find((g) => g.groupId === selectedGroupId) || null,
    [groups, selectedGroupId]
  );

  const activePartner = useMemo(
    () => (activeChat && profile ? getPartnerFromChat(activeChat, profile.uid, contacts) : null),
    [activeChat, profile, contacts]
  );

  const blockedUidSet = useMemo(
    () => new Set(blockedUsers.map((entry) => entry.blockedUid)),
    [blockedUsers]
  );

  const blockedUidSetRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    blockedUidSetRef.current = blockedUidSet;
  }, [blockedUidSet]);

  const isActivePartnerBlocked = activePartner ? blockedUidSet.has(activePartner.uid) : false;
  const [isBlockedByActivePartner, setIsBlockedByActivePartner] = useState(false);
  const [typingUsers, setTypingUsers] = useState<TypingStatusEntry[]>([]);
  const [typingNowMs, setTypingNowMs] = useState(() => Date.now());
  const typingStopTimerRef = useRef<number | null>(null);
  const lastTypingSentAtRef = useRef<number>(0);
  const isTypingSentRef = useRef<boolean>(false);

  // Listen in real time if the active chat partner has blocked the current user
  useEffect(() => {
    if (!profile?.uid || !activePartner?.uid || needsVerification) {
      setIsBlockedByActivePartner(false);
      return;
    }

    const unsub = subscribeToBlockedByUser(profile.uid, activePartner.uid, (blockedByPartner) => {
      setIsBlockedByActivePartner(blockedByPartner);
    });

    return () => unsub();
  }, [profile?.uid, activePartner?.uid, needsVerification]);

  // Listen in real time for typing indicators in the active direct chat or group
  useEffect(() => {
    if (!profile?.uid || needsVerification || (!selectedChatId && !selectedGroupId)) {
      setTypingUsers([]);
      return;
    }

    const collectionName: 'chats' | 'groups' = selectedChatId ? 'chats' : 'groups';
    const targetId = selectedChatId || selectedGroupId!;

    const unsub = subscribeToTypingStatus({
      collectionName,
      targetId,
      myUid: profile.uid,
      onTypingUsers: (users) => {
        setTypingUsers(users);
        setTypingNowMs(Date.now());
      },
    });

    return () => {
      unsub();
      setTypingUsers([]);
      if (typingStopTimerRef.current) {
        window.clearTimeout(typingStopTimerRef.current);
        typingStopTimerRef.current = null;
      }
      if (isTypingSentRef.current) {
        isTypingSentRef.current = false;
        lastTypingSentAtRef.current = 0;
        setTypingStatus({
          collectionName,
          targetId,
          me: profile,
          isTyping: false,
        }).catch(() => {});
      }
    };
  }, [selectedChatId, selectedGroupId, profile?.uid, needsVerification]);

  // Expire stale typing indicators automatically after 10 seconds
  useEffect(() => {
    if (typingUsers.length === 0) return;
    const interval = window.setInterval(() => {
      setTypingNowMs(Date.now());
    }, 2000);
    return () => window.clearInterval(interval);
  }, [typingUsers.length]);

  const activeTypingUsers = useMemo(() => {
    if (activeChat && (isActivePartnerBlocked || isBlockedByActivePartner)) {
      return [];
    }
    return typingUsers.filter((entry) => {
      if (!entry.updatedAt || typeof entry.updatedAt.toMillis !== 'function') {
        return true;
      }
      return typingNowMs - entry.updatedAt.toMillis() < 10000;
    });
  }, [typingUsers, typingNowMs, activeChat, isActivePartnerBlocked, isBlockedByActivePartner]);

  // 4. Listen to WebRTC Call State & Incoming Calls
  useEffect(() => {
    const unsub = webrtcService.subscribeCallState((state) => {
      setActiveCallState(state);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!profile?.uid || needsVerification) return;
    const unsub = webrtcService.listenForIncomingCalls(profile.uid, (call) => {
      if (blockedUidSetRef.current.has(call.callerId)) {
        webrtcService.declineCall(call.id, 'user_declined');
        return;
      }
      if (webrtcService.getCurrentState()) {
        webrtcService.declineCall(call.id, 'busy');
        return;
      }
      setIncomingCall(call);
    });
    return unsub;
  }, [profile?.uid, needsVerification]);

  // 4. Mark unread incoming messages as read when viewing activeChat or activeGroup
  useEffect(() => {
    if (activeChat && profile) {
      markChatAndMessagesRead(activeChat, messages, profile.uid).catch((err) => {
        console.error('Failed marking chat read:', err);
      });
    }
    if (activeGroup && profile) {
      markGroupRead(activeGroup, profile.uid).catch((err) => {
        console.error('Failed marking group read:', err);
      });
    }
  }, [activeChat, messages, activeGroup, groupMessages.length, profile?.uid]);

  // Auto-scroll to newest message inside the messages container (never scroll document/header)
  useEffect(() => {
    const container = messagesContainerRef.current;
    if (!container) return;
    container.scrollTo({
      top: container.scrollHeight,
      behavior: 'smooth',
    });
  }, [messages.length, groupMessages.length, selectedChatId, selectedGroupId]);

  const filteredChats = useMemo(() => {
    if (!profile) return [];
    const q = sidebarSearch.trim().toLowerCase();

    return chats.filter((chat) => {
      const partner = getPartnerFromChat(chat, profile.uid, contacts);
      if (sidebarTab === 'unread' && partner.unreadCount === 0) {
        return false;
      }
      if (!q) return true;
      return (
        partner.displayName.toLowerCase().includes(q) ||
        partner.handle.toLowerCase().includes(q) ||
        chat.lastMessagePreview.toLowerCase().includes(q)
      );
    });
  }, [chats, contacts, profile, sidebarSearch, sidebarTab]);

  const filteredGroups = useMemo(() => {
    if (!profile) return [];
    const q = sidebarSearch.trim().toLowerCase();

    return groups.filter((group) => {
      const unread = group.unreadCounts?.[profile.uid] || 0;
      if (sidebarTab === 'unread' && unread === 0) return false;
      if (!q) return true;
      return (
        group.name.toLowerCase().includes(q) ||
        (group.description || '').toLowerCase().includes(q) ||
        (group.lastMessagePreview || '').toLowerCase().includes(q)
      );
    });
  }, [groups, profile, sidebarSearch, sidebarTab]);

  const filteredContacts = useMemo(() => {
    const q = sidebarSearch.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) =>
        (c.nickname || c.contactName).toLowerCase().includes(q) ||
        c.contactHandle.toLowerCase().includes(q)
    );
  }, [contacts, sidebarSearch]);

  const visibleMessages = useMemo(() => {
    if (!profile) return [];
    const q = inChatQuery.trim().toLowerCase();
    const currentList: Array<ChatMessage | GroupMessage> = activeGroup ? groupMessages : messages;
    const conversationId = activeChat ? activeChat.chatId : activeGroup?.groupId;
    const chatClearedAt = conversationId
      ? (clearedAtMap[conversationId] ?? getClearedTimestamp(conversationId, profile.uid))
      : 0;

    return currentList.filter((m) => {
      // Filter out messages deleted for this user
      if (m.deletedFor?.includes(profile.uid) || deletedMsgIds.has(m.id)) {
        return false;
      }
      if (chatClearedAt && m.createdAt?.toMillis) {
        if (m.createdAt.toMillis() <= chatClearedAt) return false;
      }
      const isStarred = (m as ChatMessage).starredBySender || (m as ChatMessage).starredByRecipient;
      if (starredOnlyInChat && !isStarred) return false;
      if (!q) return true;
      return (
        m.text.toLowerCase().includes(q) ||
        (m.dataPacket?.title.toLowerCase().includes(q) ?? false) ||
        (m.dataPacket?.payloadBody?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [messages, groupMessages, inChatQuery, starredOnlyInChat, profile, activeChat, activeGroup, clearedAtMap, deletedMsgIds]);

  const isMessageActivelyPinned = (msg: ChatMessage | GroupMessage, nowMs: number): boolean => {
    if (!msg.isPinned || msg.isDeletedForEveryone || msg.dataPacket?.title === 'block_event') {
      return false;
    }
    if (msg.pinnedUntil && typeof msg.pinnedUntil.toMillis === 'function') {
      return msg.pinnedUntil.toMillis() > nowMs;
    }
    return true;
  };

  const activePinnedMessages = useMemo(() => {
    const pinned = visibleMessages.filter((m) => isMessageActivelyPinned(m, pinNowMs));
    return pinned.sort((a, b) => {
      const aMs = a.pinnedAt?.toMillis?.() ?? a.updatedAt?.toMillis?.() ?? 0;
      const bMs = b.pinnedAt?.toMillis?.() ?? b.updatedAt?.toMillis?.() ?? 0;
      return bMs - aMs;
    });
  }, [visibleMessages, pinNowMs]);

  useEffect(() => {
    setPinnedCycleIndex(0);
  }, [selectedChatId, selectedGroupId, activePinnedMessages.length]);

  useEffect(() => {
    const hasExpiringPin = visibleMessages.some(
      (m) => m.isPinned && m.pinnedUntil && typeof m.pinnedUntil.toMillis === 'function'
    );
    if (!hasExpiringPin) return;
    const interval = window.setInterval(() => {
      setPinNowMs(Date.now());
    }, 30000);
    return () => window.clearInterval(interval);
  }, [visibleMessages]);

  const handleStartChatWithPerson = async (person: {
    uid: string;
    handle: string;
    displayName: string;
    avatarColor: string;
  }) => {
    if (!profile) return;
    const chat = await ensureDirectChat(profile, person);
    setSelectedChatId(chat.chatId);
    setSelectedGroupId(null);
    setSidebarTab('all');
  };

  const clearMyTypingStatus = () => {
    if (typingStopTimerRef.current) {
      window.clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = null;
    }
    if (!isTypingSentRef.current || !profile || (!activeChat && !activeGroup)) return;
    isTypingSentRef.current = false;
    lastTypingSentAtRef.current = 0;
    const collectionName: 'chats' | 'groups' = activeChat ? 'chats' : 'groups';
    const targetId = activeChat ? activeChat.chatId : activeGroup!.groupId;
    setTypingStatus({
      collectionName,
      targetId,
      me: profile,
      isTyping: false,
    }).catch(() => {});
  };

  const emitTypingActivity = (nextValue: string) => {
    if (!profile || (!activeChat && !activeGroup)) return;
    if (activeChat && (isActivePartnerBlocked || isBlockedByActivePartner)) return;

    if (!nextValue.trim()) {
      clearMyTypingStatus();
      return;
    }

    const now = Date.now();
    const collectionName: 'chats' | 'groups' = activeChat ? 'chats' : 'groups';
    const targetId = activeChat ? activeChat.chatId : activeGroup!.groupId;

    if (!isTypingSentRef.current || now - lastTypingSentAtRef.current > 2500) {
      isTypingSentRef.current = true;
      lastTypingSentAtRef.current = now;
      setTypingStatus({
        collectionName,
        targetId,
        me: profile,
        isTyping: true,
      }).catch(() => {});
    }

    if (typingStopTimerRef.current) {
      window.clearTimeout(typingStopTimerRef.current);
    }
    typingStopTimerRef.current = window.setTimeout(() => {
      clearMyTypingStatus();
    }, 3000);
  };

  const stopVoiceResources = () => {
    if (voiceTimerRef.current) {
      window.clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    if (voiceCaptureRef.current) {
      const cap = voiceCaptureRef.current;
      voiceCaptureRef.current = null;
      cap.stop(true).catch(() => {});
    }
    setIsRecordingVoice(false);
    setVoiceRecordSeconds(0);
    setVoiceMicLevel(0);
    setVoiceMicLabel('');
    voiceDurationRef.current = 0;
  };

  // Clear in-progress message edit and active voice recording when switching conversations
  useEffect(() => {
    setEditingMessage(null);
    stopVoiceResources();
  }, [selectedChatId, selectedGroupId]);

  useEffect(() => {
    return () => {
      stopVoiceResources();
    };
  }, []);

  const canEditMessage = (msg: ChatMessage | GroupMessage): boolean => {
    if (!profile) return false;
    return (
      msg.senderId === profile.uid &&
      !msg.isDeletedForEveryone &&
      msg.kind === 'text' &&
      msg.dataPacket?.title !== 'block_event'
    );
  };

  const startEditingMessage = (msg: ChatMessage | GroupMessage) => {
    if (!canEditMessage(msg)) return;
    setReplyTo(null);
    setEditingMessage(msg);
    setDraftText(msg.text);
    setContextMenu(null);
    window.setTimeout(() => {
      chatInputRef.current?.focus();
    }, 0);
  };

  const cancelEditingMessage = () => {
    setEditingMessage(null);
    setDraftText('');
    clearMyTypingStatus();
  };

  const openPinDurationModal = (msg: ChatMessage | GroupMessage) => {
    if (msg.isDeletedForEveryone || msg.dataPacket?.title === 'block_event') return;
    setPinDurationChoice('24h');
    setPinModalMessage(msg);
    setContextMenu(null);
  };

  const handleConfirmPinMessage = async () => {
    if (!pinModalMessage || !profile || pinBusy) return;
    const targetId = activeChat ? activeChat.chatId : activeGroup?.groupId;
    if (!targetId) return;
    const collectionName: 'chats' | 'groups' = activeChat ? 'chats' : 'groups';

    setPinBusy(true);
    try {
      await pinConversationMessage({
        collectionName,
        targetId,
        messageId: pinModalMessage.id,
        me: profile,
        duration: pinDurationChoice,
      });
      setPinNowMs(Date.now());
      const durationText =
        pinDurationChoice === '1h'
          ? '1 hour'
          : pinDurationChoice === '24h'
            ? '24 hours'
            : 'forever';
      showToast(`Pinned message (${durationText})`);
      setPinModalMessage(null);
    } catch (err) {
      console.error('Failed to pin message:', err);
      const msg = err instanceof Error ? err.message : '';
      showToast(
        msg.toLowerCase().includes('permission')
          ? 'Pinning requires deploying updated firestore.rules.'
          : 'Could not pin message. Please try again.'
      );
    } finally {
      setPinBusy(false);
    }
  };

  const handleUnpinMessage = async (msg: ChatMessage | GroupMessage) => {
    const targetId = activeChat ? activeChat.chatId : activeGroup?.groupId;
    if (!targetId) return;
    const collectionName: 'chats' | 'groups' = activeChat ? 'chats' : 'groups';
    setContextMenu(null);
    try {
      await unpinConversationMessage({
        collectionName,
        targetId,
        messageId: msg.id,
      });
      showToast('Message unpinned');
    } catch (err) {
      console.error('Failed to unpin message:', err);
      showToast('Could not unpin message.');
    }
  };

  const scrollToPinnedMessage = (msgId: string) => {
    const el = messageRefs.current[msgId];
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(msgId);
    if (highlightTimerRef.current) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedMsgId(null);
    }, 1600);
  };

  const formatPinRemainingLabel = (msg: ChatMessage | GroupMessage): string => {
    if (!msg.pinnedUntil || msg.pinDuration === 'never') {
      return 'Pinned · Always';
    }
    const msLeft = Math.max(0, msg.pinnedUntil.toMillis() - pinNowMs);
    const minsLeft = Math.ceil(msLeft / 60000);
    if (minsLeft >= 60) {
      const hrs = Math.floor(minsLeft / 60);
      const remMins = minsLeft % 60;
      return remMins > 0 ? `Expires in ${hrs}h ${remMins}m` : `Expires in ${hrs}h`;
    }
    return `Expires in ${Math.max(1, minsLeft)}m`;
  };

  const handleSendText = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if ((!activeChat && !activeGroup) || !profile || !draftText.trim() || sendingMessage) return;
    if (activeChat && isActivePartnerBlocked) {
      showToast('Unblock this contact to send messages');
      return;
    }
    if (activeChat && isBlockedByActivePartner) {
      showToast(`You are blocked by ${activePartner?.displayName || 'this user'}`);
      return;
    }

    clearMyTypingStatus();
    const textToSend = draftText;

    if (editingMessage) {
      const targetMsg = editingMessage;
      const collectionName: 'chats' | 'groups' = activeChat ? 'chats' : 'groups';
      const targetId = activeChat ? activeChat.chatId : activeGroup!.groupId;
      setEditingMessage(null);
      setDraftText('');
      setSendingMessage(true);
      chatInputRef.current?.focus();

      try {
        await editSentMessage({
          collectionName,
          targetId,
          message: targetMsg,
          uid: profile.uid,
          newText: textToSend,
        });
        if (textToSend.trim() !== targetMsg.text.trim()) {
          showToast('Message edited');
        }
      } catch (err) {
        setEditingMessage(targetMsg);
        setDraftText(textToSend);
        showToast(err instanceof Error ? err.message : 'Failed to edit message.');
      } finally {
        setSendingMessage(false);
        chatInputRef.current?.focus();
      }
      return;
    }

    const replySnapshot = replyTo;
    setDraftText('');
    setReplyTo(null);
    setSendingMessage(true);

    // Keep mobile keyboard open & focused immediately without dismissing
    chatInputRef.current?.focus();

    try {
      if (activeChat) {
        await sendChatMessage({
          chat: activeChat,
          me: profile,
          kind: 'text',
          text: textToSend,
          replyTo: replySnapshot,
        });
      } else if (activeGroup) {
        await sendGroupMessage({
          group: activeGroup,
          me: profile,
          kind: 'text',
          text: textToSend,
          replyTo: replySnapshot,
        });
      }
    } catch (err) {
      setDraftText(textToSend);
      setReplyTo(replySnapshot);
      const msg = err instanceof Error ? err.message : '';
      showToast(
        msg.toLowerCase().includes('permission')
          ? 'Message could not be delivered (blocked or restricted)'
          : 'Failed to send message. Please try again.'
      );
    } finally {
      setSendingMessage(false);
      // Ensure focus remains intact after async completion
      chatInputRef.current?.focus();
    }
  };

  const openLinkComposer = () => {
    setLinkUrlInput('');
    setLinkTitleInput('');
    setLinkNoteInput('');
    setLinkError(null);
    setShowLinkComposer(true);
  };

  const handleSendLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!activeChat && !activeGroup) || !profile || sendingLink) return;
    if (activeChat && isActivePartnerBlocked) {
      setLinkError('Unblock this contact to send links.');
      return;
    }
    if (activeChat && isBlockedByActivePartner) {
      setLinkError(`You are blocked by ${activePartner?.displayName || 'this user'}.`);
      return;
    }

    const safeUrl = normalizeSafeHttpUrl(linkUrlInput);
    if (!safeUrl || safeUrl.length > VALIDATION_RULES.PACKET_VALUE_MAX) {
      setLinkError('Enter a valid http:// or https:// URL.');
      return;
    }

    let fallbackTitle = 'Shared Link';
    try {
      fallbackTitle = new URL(safeUrl).hostname || 'Shared Link';
    } catch {
      fallbackTitle = 'Shared Link';
    }
    const cleanTitle =
      linkTitleInput.trim().slice(0, VALIDATION_RULES.PACKET_TITLE_MAX) || fallbackTitle;
    const cleanNote = linkNoteInput.trim().slice(0, VALIDATION_RULES.PACKET_VALUE_MAX);

    const linkPacket = {
      title: cleanTitle,
      category: 'Web Link',
      fieldOneLabel: 'Redirect URL',
      fieldOneValue: safeUrl,
      ...(cleanNote ? { fieldTwoLabel: 'Note', fieldTwoValue: cleanNote } : {}),
    };

    setSendingLink(true);
    setLinkError(null);
    try {
      const displayText = cleanNote ? `${cleanTitle} — ${cleanNote}` : cleanTitle;
      if (activeChat) {
        await sendChatMessage({
          chat: activeChat,
          me: profile,
          kind: 'data_record',
          text: displayText,
          replyTo,
          dataPacket: linkPacket,
        });
      } else if (activeGroup) {
        await sendGroupMessage({
          group: activeGroup,
          me: profile,
          kind: 'data_record',
          text: displayText,
          replyTo,
          dataPacket: linkPacket,
        });
      }
      setReplyTo(null);
      setShowLinkComposer(false);
      showToast('Link sent');
    } catch (err) {
      setLinkError(err instanceof Error ? err.message : 'Could not send link.');
    } finally {
      setSendingLink(false);
    }
  };

  const uploadAndSendFilePacket = async (
    file: File,
    options?: {
      categoryOverride?: 'Voice Note';
      titleOverride?: string;
      textOverride?: string;
      durationLabel?: string;
    }
  ) => {
    const targetId = activeChat ? activeChat.chatId : activeGroup?.groupId;
    if (!targetId || !profile) return;

    const downloadUrl = await uploadChatFile(
      file,
      targetId,
      undefined,
      activeChat ? 'chats' : 'groups'
    );
    const mime = file.type || '';
    const fname = file.name.toLowerCase();
    const isImg = mime.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(fname);
    const isAud = mime.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac)$/i.test(fname);
    const isVid = !isAud && (mime.startsWith('video/') || /\.(mp4|webm|mov|mkv|avi)$/i.test(fname));
    const category =
      options?.categoryOverride || (isImg ? 'Image' : isVid ? 'Video' : isAud ? 'Audio' : 'File');

    const filePacketData = {
      title: (options?.titleOverride || file.name).slice(0, VALIDATION_RULES.PACKET_TITLE_MAX),
      category,
      fileName: file.name.slice(0, VALIDATION_RULES.PACKET_FILENAME_MAX),
      fileMimeType: (file.type || 'application/octet-stream').slice(
        0,
        VALIDATION_RULES.PACKET_MIMETYPE_MAX
      ),
      fieldOneLabel: 'File URL',
      fieldOneValue: downloadUrl.slice(0, VALIDATION_RULES.PACKET_VALUE_MAX),
      fieldTwoLabel: options?.durationLabel ? 'Duration' : 'Size',
      fieldTwoValue: options?.durationLabel || formatFileSize(file.size),
      ...(options?.durationLabel
        ? { fieldThreeLabel: 'Size', fieldThreeValue: formatFileSize(file.size) }
        : {}),
    };

    const messageText = options?.textOverride || `[${category}] ${file.name}`;
    const replySnapshot = replyTo;

    if (activeChat) {
      await sendChatMessage({
        chat: activeChat,
        me: profile,
        kind: 'file_packet',
        text: messageText,
        replyTo: replySnapshot,
        dataPacket: filePacketData,
      });
    } else if (activeGroup) {
      await sendGroupMessage({
        group: activeGroup,
        me: profile,
        kind: 'file_packet',
        text: messageText,
        replyTo: replySnapshot,
        dataPacket: filePacketData,
      });
    }
    setReplyTo(null);
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetId = activeChat ? activeChat.chatId : activeGroup?.groupId;
    if (!file || !targetId || !profile) return;
    e.target.value = '';
    if (activeChat && isActivePartnerBlocked) {
      showToast('Unblock this contact to share files');
      return;
    }
    if (activeChat && isBlockedByActivePartner) {
      showToast(`You are blocked by ${activePartner?.displayName || 'this user'}`);
      return;
    }

    setUploadingFile(true);
    try {
      await uploadAndSendFilePacket(file);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'File upload failed. Please try again.');
    } finally {
      setUploadingFile(false);
      chatInputRef.current?.focus();
    }
  };

  const uploadVoiceBlob = async (blob: Blob, mime: string, ext: string, durationSecs: number) => {
    const durationLabel = formatVoiceDuration(Math.max(1, durationSecs));
    const voiceFile = new File([blob], `voice-note-${Date.now()}.${ext}`, { type: mime });

    setSendingVoiceNote(true);
    try {
      await uploadAndSendFilePacket(voiceFile, {
        categoryOverride: 'Voice Note',
        titleOverride: `Voice Note (${durationLabel})`,
        textOverride: `Voice note (${durationLabel})`,
        durationLabel,
      });
      showToast('Voice note sent');
    } catch (err) {
      console.error('Voice note upload error:', err);
      showToast(err instanceof Error ? err.message : 'Failed to send voice note.');
    } finally {
      setSendingVoiceNote(false);
    }
  };

  const beginVoiceSession = async (overrideDeviceId?: string) => {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    let audioContext: AudioContext | null = null;
    if (AudioCtx) {
      try {
        audioContext = new AudioCtx();
        if (audioContext.state === 'suspended') {
          audioContext.resume().catch(() => {});
        }
      } catch {
        audioContext = null;
      }
    }

    try {
      const targetDevice = overrideDeviceId ?? selectedMicDeviceId;
      const capture = await startVoiceCapture({
        deviceId: targetDevice || undefined,
        audioContext,
        onLevel: (lvl) => setVoiceMicLevel(lvl),
      });
      voiceCaptureRef.current = capture;
      voiceDurationRef.current = 0;
      setVoiceMicLabel(capture.micLabel);
      if (!targetDevice && capture.deviceId) {
        setSelectedMicDeviceId(capture.deviceId);
      }
      setVoiceMicLevel(0);
      setVoiceRecordSeconds(0);
      setIsRecordingVoice(true);

      listAudioInputDevices().then((list) => {
        setAudioInputs(list);
      });

      voiceTimerRef.current = window.setInterval(() => {
        voiceDurationRef.current += 1;
        setVoiceRecordSeconds(voiceDurationRef.current);
        if (voiceDurationRef.current >= 120) {
          sendVoiceRecording();
        }
      }, 1000);
    } catch (err) {
      if (audioContext && audioContext.state !== 'closed') {
        audioContext.close().catch(() => {});
      }
      stopVoiceResources();
      showToast(
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Microphone permission denied. Please allow mic access.'
          : err instanceof Error
            ? err.message
            : 'Could not access microphone.'
      );
    }
  };

  const startVoiceRecording = async () => {
    if ((!activeChat && !activeGroup) || !profile || isRecordingVoice || sendingVoiceNote) return;
    if (activeChat && isActivePartnerBlocked) {
      showToast('Unblock this contact to send voice notes');
      return;
    }
    if (activeChat && isBlockedByActivePartner) {
      showToast(`You are blocked by ${activePartner?.displayName || 'this user'}`);
      return;
    }
    await beginVoiceSession();
  };

  const switchRecordingMic = async (nextDeviceId: string) => {
    setSelectedMicDeviceId(nextDeviceId);
    stopVoiceResources();
    await beginVoiceSession(nextDeviceId);
  };

  const cancelVoiceRecording = () => {
    stopVoiceResources();
  };

  const sendVoiceRecording = async () => {
    if (!voiceCaptureRef.current) return;
    const cap = voiceCaptureRef.current;
    const durationSecs = voiceDurationRef.current;
    voiceCaptureRef.current = null;
    if (voiceTimerRef.current) {
      window.clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    setIsRecordingVoice(false);
    setVoiceRecordSeconds(0);
    setVoiceMicLevel(0);
    setVoiceMicLabel('');
    voiceDurationRef.current = 0;

    try {
      const result = await cap.stop(false);
      if (!result) {
        showToast('Recording was empty. Please try again.');
        return;
      }
      await uploadVoiceBlob(result.blob, result.mime, result.ext, durationSecs);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to process voice note.');
    }
  };

  const handleExportChat = () => {
    setChatMenuOpen(false);
    if ((!activeChat || !activePartner) && !activeGroup) return;
    if (visibleMessages.length === 0) {
      showToast('No messages to export');
      return;
    }

    const exportDate = new Date();
    const dateFormatted = exportDate.toLocaleString();
    const myName = profile?.displayName || 'You';
    const partnerName = activeGroup ? activeGroup.name : (activePartner?.displayName || 'Chat');
    const partnerHandle = activeGroup ? `${activeGroup.memberIds.length} members` : `@${activePartner?.handle || 'user'}`;

    const header = [
      `======================================================================`,
      `PingReach Export: ${partnerName} (${partnerHandle})`,
      `Exported by: ${myName} (@${profile?.handle})`,
      `Exported on: ${dateFormatted}`,
      `Total Messages: ${visibleMessages.length}`,
      `======================================================================`,
      '',
    ];

    const body = visibleMessages.map((m) => {
      const isMine = m.senderId === profile?.uid;
      const sender = isMine ? myName : (activeGroup ? (m as GroupMessage).senderName || 'Member' : partnerName);
      const time = m.createdAt?.toDate ? m.createdAt.toDate().toLocaleString() : 'Recent';

      if (m.isDeletedForEveryone) {
        return `[${time}] ${sender}: [This message was deleted]`;
      }

      let line = `[${time}] ${sender}: ${m.text}`;
      if (m.dataPacket) {
        line += `\n  Attachment (${m.kind}): ${m.dataPacket.title || m.dataPacket.fileName || ''}`;
        if (m.dataPacket.payloadBody) {
          line += `\n  Payload/URL: ${m.dataPacket.payloadBody}`;
        }
      }
      return line;
    });

    const fullText = [...header, ...body].join('\n\n');
    const blob = new Blob([fullText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safePartner = (activeGroup ? activeGroup.name : (activePartner?.handle || 'chat')).replace(/[^a-zA-Z0-9_-]/g, '_');
    const fileDate = exportDate.toISOString().slice(0, 10);
    a.download = `Chat_with_${safePartner}_${fileDate}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    showToast('Chat exported successfully!');
  };

  const handleConfirmClearChat = () => {
    const targetId = activeChat ? activeChat.chatId : activeGroup?.groupId;
    if (!targetId || !profile) return;
    const now = Date.now();
    try {
      localStorage.setItem(`pingreach_cleared_${targetId}_${profile.uid}`, now.toString());
    } catch (e) {
      console.warn('Failed saving clear chat timestamp', e);
    }
    setClearedAtMap((prev) => ({
      ...prev,
      [targetId]: now,
    }));
    setShowClearModal(false);
    showToast('Chat cleared');
  };

  const handleMessageContextMenu = (e: React.MouseEvent, msg: ChatMessage | GroupMessage) => {
    e.preventDefault();
    e.stopPropagation();
    const menuWidth = 272;
    const menuHeight = 320;
    const x = Math.max(10, Math.min(e.clientX, window.innerWidth - menuWidth - 10));
    const y = Math.max(10, Math.min(e.clientY, window.innerHeight - menuHeight - 10));
    setShowCustomEmojiPicker(false);
    setCustomEmojiInput('');
    setContextMenu({ x, y, message: msg });
  };

  const handleReactionClick = async (msg: ChatMessage | GroupMessage, emoji: string) => {
    if ((!activeChat && !activeGroup) || !profile) return;
    setContextMenu(null);

    if (activeChat) {
      // Optimistic local update
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== msg.id) return m;
          const current = { ...(m.reactions || {}) };
          if (current[profile.uid] === emoji) {
            delete current[profile.uid];
          } else {
            current[profile.uid] = emoji;
          }
          return { ...m, reactions: current };
        })
      );
      try {
        await toggleMessageReaction(activeChat.chatId, msg as ChatMessage, profile.uid, emoji);
      } catch (err) {
        console.warn('Reaction update error:', err);
      }
    } else if (activeGroup) {
      setGroupMessages((prev) =>
        prev.map((m) => {
          if (m.id !== msg.id) return m;
          const current = { ...(m.reactions || {}) };
          if (current[profile.uid] === emoji) {
            delete current[profile.uid];
          } else {
            current[profile.uid] = emoji;
          }
          return { ...m, reactions: current };
        })
      );
      try {
        await toggleGroupMessageReaction(activeGroup.groupId, msg as GroupMessage, profile.uid, emoji);
      } catch (err) {
        console.warn('Group reaction update error:', err);
      }
    }
  };

  const handleConfirmDeleteMessage = async () => {
    if (!deleteTarget || (!activeChat && !activeGroup) || !profile) return;
    const { message, mode } = deleteTarget;
    setDeleteTarget(null);

    if (mode === 'me') {
      const nextSet = new Set(deletedMsgIds);
      nextSet.add(message.id);
      setDeletedMsgIds(nextSet);
      try {
        localStorage.setItem(
          `pingreach_deleted_msgs_${profile.uid}`,
          JSON.stringify(Array.from(nextSet))
        );
      } catch (e) {
        console.warn('Failed saving deleted msg to localStorage', e);
      }
      showToast('Message deleted for you');
      try {
        if (activeChat) {
          await deleteMessageForMe(activeChat.chatId, message as ChatMessage, profile.uid);
        } else if (activeGroup) {
          await deleteGroupMessageForMe(activeGroup.groupId, message as GroupMessage, profile.uid);
        }
      } catch (err) {
        console.warn('Could not sync delete for me to firestore', err);
      }
    } else {
      // mode === 'everyone'
      if (activeChat) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === message.id
              ? {
                  ...m,
                  isDeletedForEveryone: true,
                  text: 'This message was deleted',
                  reactions: {},
                  dataPacket: undefined,
                }
              : m
          )
        );
      } else if (activeGroup) {
        setGroupMessages((prev) =>
          prev.map((m) =>
            m.id === message.id
              ? {
                  ...m,
                  isDeletedForEveryone: true,
                  text: 'This message was deleted',
                  reactions: {},
                  dataPacket: undefined,
                }
              : m
          )
        );
      }
      showToast('Message deleted for everyone');
      try {
        if (activeChat) {
          await deleteMessageForEveryone(activeChat.chatId, message as ChatMessage, profile.uid);
        } else if (activeGroup) {
          await deleteGroupMessageForEveryone(activeGroup.groupId, message as GroupMessage, profile.uid);
        }
      } catch (err) {
        console.warn('Failed to delete for everyone in firestore', err);
      }
    }
  };

  const handleCopyConnectCard = async () => {
    if (!profile || !privateInfo) return;
    try {
      await navigator.clipboard.writeText(
        `Message me on WhatsConnect: @${profile.handle} or ${privateInfo.email}`
      );
      setCopiedOwnId(true);
      window.setTimeout(() => setCopiedOwnId(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  useEffect(() => {
    if (profile) {
      setSettingsName(profile.displayName);
      setSettingsAbout(profile.about);
      setSettingsColor(profile.avatarColor);
    }
  }, [profile]);

  const handleSaveSidebarSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !privateInfo || !settingsName.trim() || settingsSaving) return;
    setSettingsSaving(true);
    setSettingsError(null);
    setSettingsNotice(false);

    const cleanColor = settingsColor || profile.avatarColor;
    try {
      await updateMyProfile({
        uid: profile.uid,
        handle: profile.handle,
        emailHash: privateInfo.emailHash,
        displayName: settingsName,
        about: settingsAbout,
        avatarColor: cleanColor,
        activeChats: chats,
      });

      setProfile({
        ...profile,
        displayName: settingsName.trim().slice(0, VALIDATION_RULES.DISPLAY_NAME_MAX),
        about: settingsAbout.trim().slice(0, VALIDATION_RULES.ABOUT_MAX),
        avatarColor: cleanColor,
      });
      setSettingsNotice(true);
      window.setTimeout(() => setSettingsNotice(false), 2500);
    } catch (err) {
      setSettingsError(err instanceof Error ? err.message : 'Unable to update profile.');
    } finally {
      setSettingsSaving(false);
    }
  };

  const handleQuickSavePartner = async () => {
    if (!activeChat || !profile) return;
    const partner = getPartnerFromChat(activeChat, profile.uid, contacts);
    await savePersonToContacts({
      ownerId: profile.uid,
      person: {
        uid: partner.uid,
        handle: partner.handle,
        displayName: partner.rawName,
        about: 'Connected on WhatsConnect',
        avatarColor: partner.avatarColor,
        createdAt: null,
        updatedAt: null,
      },
      nickname: '',
    });
  };

  // WebRTC Audio & Video Calling Handlers
  const handleStartCall = async (callType: CallType) => {
    if (!activePartner || !profile) return;
    if (isActivePartnerBlocked) {
      showToast(`Unblock ${activePartner.displayName} to place a call`);
      return;
    }
    if (isBlockedByActivePartner) {
      showToast(`You are blocked by ${activePartner.displayName}`);
      return;
    }
    try {
      await webrtcService.startCall({
        receiverId: activePartner.uid,
        receiverName: activePartner.displayName,
        receiverHandle: activePartner.handle,
        receiverAvatarColor: activePartner.avatarColor,
        callType,
        chatId: activeChat?.chatId,
      });
    } catch (err) {
      console.error('Failed to start call:', err);
      const msg = err instanceof Error ? err.message : '';
      showToast(
        msg.toLowerCase().includes('permission')
          ? 'Could not start call. You may be blocked by this user.'
          : msg || 'Could not start call. Check microphone/camera permissions.'
      );
    }
  };

  const handleConfirmBlockToggle = async () => {
    if (!profile || !blockTarget || blockingBusy) return;
    setBlockingBusy(true);
    try {
      if (blockTarget.isBlocked) {
        await unblockUser(profile.uid, blockTarget.uid, profile);
        showToast(`Unblocked ${blockTarget.displayName}`);
      } else {
        await blockUser({
          ownerId: profile.uid,
          me: profile,
          target: {
            uid: blockTarget.uid,
            handle: blockTarget.handle,
            displayName: blockTarget.displayName,
            avatarColor: blockTarget.avatarColor,
          },
        });
        showToast(`Blocked ${blockTarget.displayName}`);
      }
      setBlockTarget(null);
    } catch (err) {
      console.error('Failed to update block status:', err);
      showToast('Could not update block status. Check permissions.');
    } finally {
      setBlockingBusy(false);
    }
  };

  const handleUnblockByUid = async (blockedUid: string, displayName: string) => {
    if (!profile || blockingBusy) return;
    setBlockingBusy(true);
    try {
      await unblockUser(profile.uid, blockedUid, profile);
      showToast(`Unblocked ${displayName}`);
    } catch (err) {
      console.error('Failed to unblock user:', err);
      showToast('Could not unblock user. Check permissions.');
    } finally {
      setBlockingBusy(false);
    }
  };

  const handleAcceptIncomingCall = async () => {
    if (!incomingCall) return;
    const call = incomingCall;
    setIncomingCall(null);
    try {
      await webrtcService.acceptCall(call);
    } catch (err) {
      console.error('Failed to accept call:', err);
      showToast('Could not establish call connection');
    }
  };

  const handleDeclineIncomingCall = async () => {
    if (!incomingCall) return;
    const callId = incomingCall.id;
    setIncomingCall(null);
    await webrtcService.declineCall(callId, 'user_declined');
  };

  const handleEndActiveCall = async () => {
    await webrtcService.endCall('user_hungup');
  };

  // Priority Route: /admin (accessible with passcode admin@123)
  if (currentRoute === '/admin') {
    return (
      <AdminPage
        onNavigateHome={() => navigateTo('/')}
        currentUser={profile}
        firebaseUser={firebaseUser}
        onSelectUserForChat={async (user) => {
          navigateTo('/');
          if (profile) {
            await handleStartChatWithPerson(user);
          }
        }}
      />
    );
  }

  // Rethrow fatal Firestore errors inside render for main workspace
  if (bootError) {
    throw bootError;
  }

  // Loading Skeleton State
  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F4F6F5] flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-white border border-neutral-200 rounded-xl p-8 space-y-4">
          <div className="h-5 w-40 bg-neutral-200 rounded animate-pulse" />
          <div className="h-3.5 w-64 bg-neutral-100 rounded animate-pulse" />
          <div className="pt-2 space-y-2.5">
            <div className="h-11 bg-neutral-100 rounded-lg animate-pulse" />
            <div className="h-11 bg-neutral-100 rounded-lg animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  // Unauthenticated -> Google / Account Creation Screen
  if (!firebaseUser) {
    return <AuthScreen onOpenAdmin={() => navigateTo('/admin')} />;
  }

  // Email verification required (if user signed up via Email/Password instead of Google)
  if (needsVerification) {
    return (
      <div className="min-h-screen bg-[#F4F6F5] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-neutral-200 rounded-xl p-8 space-y-5">
          <div className="w-11 h-11 rounded-lg bg-[#E6F3F0] text-[#008069] flex items-center justify-center">
            <MailCheck className="w-5 h-5" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-bold text-[#111B21]">Verify your email address</h1>
            <p className="text-sm text-neutral-600 leading-relaxed">
              We sent a verification link to{' '}
              <span className="font-semibold text-[#111B21]">{firebaseUser.email}</span>. Click the
              link in your inbox, then refresh below—or sign in with Google for instant verified
              access.
            </p>
          </div>

          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={async () => {
                await firebaseUser.reload();
                if (auth.currentUser?.emailVerified) {
                  const res = await ensureUserAccount(auth.currentUser);
                  setNeedsVerification(res.needsVerification);
                  setProfile(res.profile);
                  setPrivateInfo(res.privateInfo);
                  if (!res.needsVerification && res.profile && res.privateInfo) {
                    recordUserLoginAndTelemetry(auth.currentUser, res.profile, res.privateInfo).catch(() => {});
                  }
                }
              }}
              className="w-full py-2.5 px-4 bg-[#008069] hover:bg-[#006D59] text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>I Have Verified — Continue</span>
            </button>

            <button
              type="button"
              onClick={async () => {
                await sendEmailVerification(firebaseUser);
                setVerificationSent(true);
              }}
              className="w-full py-2.5 px-4 bg-neutral-100 hover:bg-neutral-200 text-[#111B21] text-xs font-semibold rounded-lg transition-colors cursor-pointer"
            >
              {verificationSent ? 'Verification Email Sent' : 'Resend Verification Email'}
            </button>

            <button
              type="button"
              onClick={() => signOut(auth)}
              className="w-full py-2 px-4 text-xs font-medium text-neutral-600 hover:text-red-700 inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign out and use Google instead</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!profile || !privateInfo) {
    return null;
  }

  const totalUnreadChats = chats.reduce((acc, chat) => {
    const count =
      chat.userOneId === profile.uid ? chat.unreadForUserOne : chat.unreadForUserTwo;
    return acc + (count > 0 ? 1 : 0);
  }, 0);

  return (
    <div className="fixed inset-0 h-dvh w-full overflow-hidden bg-[#EAE6DF] flex flex-col">
      {/* Top Emerald Accent Strip (WhatsApp Web signature framing) */}
      <div className="h-3 bg-[#008069] shrink-0 hidden lg:block" />

      {/* Global Broadcast Announcement (if published by Admin) */}
      {activeAnnouncement && (
        <div
          className={`shrink-0 px-4 py-2 text-xs flex items-center justify-between border-b ${
            activeAnnouncement.level === 'warning'
              ? 'bg-amber-500/10 border-amber-500/20 text-amber-900'
              : activeAnnouncement.level === 'critical'
              ? 'bg-rose-500/10 border-rose-500/20 text-rose-900'
              : 'bg-emerald-500/10 border-emerald-500/20 text-emerald-900'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Info className="w-4 h-4 shrink-0 text-[#008069]" />
            <span className="font-semibold shrink-0">{activeAnnouncement.title}:</span>
            <span className="truncate">{activeAnnouncement.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setActiveAnnouncement(null)}
            className="text-neutral-500 hover:text-neutral-800 p-1 cursor-pointer ml-2 shrink-0"
            title="Dismiss announcement"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="flex-1 min-h-0 w-full max-w-[1560px] mx-auto bg-white lg:border-x lg:border-neutral-200 flex overflow-hidden">
        {/* LEFT PANE: Conversations & Contacts Sidebar */}
        <aside
          className={`w-full md:w-[370px] lg:w-[400px] shrink-0 min-h-0 overflow-hidden border-r border-neutral-200 bg-white flex flex-col ${
            (activeChat || activeGroup) ? 'hidden md:flex' : 'flex'
          }`}
        >
          {/* Sidebar Header */}
          <div className="px-4 py-3 bg-[#F0F2F5] border-b border-neutral-200 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setSidebarTab(sidebarTab === 'settings' ? 'all' : 'settings')}
              className="flex items-center gap-3 min-w-0 text-left hover:opacity-90 transition-opacity cursor-pointer"
            >
              <div
                className="w-10 h-10 rounded-full text-white text-xs font-bold flex items-center justify-center shrink-0"
                style={{ backgroundColor: profile.avatarColor }}
              >
                {profile.displayName.slice(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-[#111B21] truncate">{profile.displayName}</p>
                <p className="text-[11px] text-neutral-500 truncate">@{profile.handle}</p>
              </div>
            </button>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setShowNewChatModal(true)}
                title="Start New Chat"
                className="px-2.5 py-1.5 bg-[#008069] hover:bg-[#006D59] text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <MessageSquarePlus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Chat</span>
              </button>
              <button
                type="button"
                onClick={() => setShowNewGroupModal(true)}
                title="Create Group with Friends"
                className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-[#008069] text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <Users className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Group</span>
              </button>
              <button
                type="button"
                onClick={() => setSidebarTab(sidebarTab === 'settings' ? 'all' : 'settings')}
                title="Profile & Settings"
                aria-label="Profile and Settings"
                className={`p-2 rounded-lg transition-colors cursor-pointer ${
                  sidebarTab === 'settings'
                    ? 'text-[#008069] bg-[#008069]/10'
                    : 'text-neutral-600 hover:text-[#111B21] hover:bg-neutral-200/70'
                }`}
              >
                <Settings className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => navigateTo('/admin')}
                title="Admin Portal (/admin)"
                aria-label="Admin Portal"
                className="p-2 text-neutral-600 hover:text-[#008069] hover:bg-neutral-200/70 rounded-lg transition-colors cursor-pointer"
              >
                <Shield className="w-4 h-4" />
              </button>
              <a
                href="https://github.com/Srijesh-K/PingReach/releases/tag/app-latest"
                target="_blank"
                rel="noopener noreferrer"
                title="Download Android App (APK)"
                aria-label="Download Android App (APK)"
                className="p-2 text-neutral-600 hover:text-[#008069] hover:bg-neutral-200/70 rounded-lg transition-colors cursor-pointer"
              >
                <Smartphone className="w-4 h-4" />
              </a>
            </div>
          </div>

          {/* Search & Interactive Segmented Filter */}
          <div className="p-3 border-b border-neutral-200 space-y-2.5 bg-white">
            <div className="relative">
              <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={sidebarSearch}
                onChange={(e) => setSidebarSearch(e.target.value)}
                placeholder="Search chats, @handles, or messages..."
                className="w-full pl-9 pr-8 py-2 text-xs bg-[#F0F2F5] rounded-lg focus:outline-none focus:bg-white focus:ring-1 focus:ring-[#008069]"
              />
              {sidebarSearch && (
                <button
                  type="button"
                  onClick={() => setSidebarSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-5 gap-1 p-1 bg-[#F0F2F5] rounded-lg">
              <button
                type="button"
                onClick={() => setSidebarTab('all')}
                className={`py-1.5 px-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer text-center ${
                  sidebarTab === 'all'
                    ? 'bg-white text-[#111B21] shadow-xs'
                    : 'text-neutral-600 hover:text-[#111B21]'
                }`}
              >
                Chats ({chats.length})
              </button>
              <button
                type="button"
                onClick={() => setSidebarTab('groups')}
                className={`py-1.5 px-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer text-center ${
                  sidebarTab === 'groups'
                    ? 'bg-white text-[#111B21] shadow-xs'
                    : 'text-neutral-600 hover:text-[#111B21]'
                }`}
              >
                Groups ({groups.length})
              </button>
              <button
                type="button"
                onClick={() => setSidebarTab('unread')}
                className={`py-1.5 px-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap tabular-nums cursor-pointer text-center ${
                  sidebarTab === 'unread'
                    ? 'bg-white text-[#111B21] shadow-xs'
                    : 'text-neutral-600 hover:text-[#111B21]'
                }`}
              >
                Unread
              </button>
              <button
                type="button"
                onClick={() => setSidebarTab('contacts')}
                className={`py-1.5 px-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap tabular-nums cursor-pointer text-center ${
                  sidebarTab === 'contacts'
                    ? 'bg-white text-[#111B21] shadow-xs'
                    : 'text-neutral-600 hover:text-[#111B21]'
                }`}
              >
                Contacts ({contacts.length})
              </button>
              <button
                type="button"
                onClick={() => setSidebarTab('settings')}
                className={`py-1.5 px-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer text-center ${
                  sidebarTab === 'settings'
                    ? 'bg-white text-[#111B21] shadow-xs'
                    : 'text-neutral-600 hover:text-[#111B21]'
                }`}
              >
                Settings
              </button>
            </div>
          </div>

          {/* Conversation, Contact List, or Settings Panel */}
          <div className="flex-1 overflow-y-auto divide-y divide-neutral-100">
            {sidebarTab === 'settings' ? (
              <div className="p-4 space-y-4">
                <div className="flex items-center gap-3.5 pb-3 border-b border-neutral-100">
                  <div
                    className="w-14 h-14 rounded-full text-white text-lg font-bold flex items-center justify-center shrink-0 shadow-sm"
                    style={{ backgroundColor: settingsColor || profile.avatarColor }}
                  >
                    {(settingsName || profile.displayName).slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-[#111B21] truncate">{profile.displayName}</p>
                    <p className="text-xs text-neutral-500 truncate">{privateInfo.email}</p>
                    <button
                      type="button"
                      onClick={handleCopyConnectCard}
                      className="mt-1 text-xs font-semibold text-[#008069] hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedOwnId ? <Check className="w-3 h-3 text-[#008069]" /> : <Copy className="w-3 h-3" />}
                      <span>@{profile.handle}</span>
                    </button>
                  </div>
                </div>

                <form onSubmit={handleSaveSidebarSettings} className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                      Avatar Color
                    </label>
                    <div className="flex items-center gap-2 flex-wrap">
                      {AVATAR_PALETTE.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => setSettingsColor(hex)}
                          aria-label={`Select color ${hex}`}
                          className={`w-6 h-6 rounded-full transition-transform cursor-pointer ${
                            (settingsColor || profile.avatarColor) === hex
                              ? 'ring-2 ring-offset-2 ring-[#008069] scale-110'
                              : 'hover:scale-105'
                          }`}
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">
                      Display Name
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={VALIDATION_RULES.DISPLAY_NAME_MAX}
                      value={settingsName}
                      onChange={(e) => setSettingsName(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-[#F8FAF9] border border-neutral-300 rounded-lg focus:outline-none focus:border-[#008069]"
                      placeholder="Your name"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">
                      About / Status
                    </label>
                    <input
                      type="text"
                      maxLength={VALIDATION_RULES.ABOUT_MAX}
                      value={settingsAbout}
                      onChange={(e) => setSettingsAbout(e.target.value)}
                      placeholder="Available on PingReach"
                      className="w-full px-3 py-2 text-xs bg-[#F8FAF9] border border-neutral-300 rounded-lg focus:outline-none focus:border-[#008069]"
                    />
                  </div>

                  {settingsError && (
                    <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">
                      {settingsError}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={settingsSaving || !settingsName.trim()}
                    className="w-full py-2.5 px-4 bg-[#008069] hover:bg-[#006D59] text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-60 shadow-xs"
                  >
                    {settingsNotice ? (
                      <>
                        <Check className="w-4 h-4" />
                        <span>Changes Saved</span>
                      </>
                    ) : (
                      <>
                        <Save className="w-4 h-4" />
                        <span>{settingsSaving ? 'Saving...' : 'Save Profile Changes'}</span>
                      </>
                    )}
                  </button>
                </form>

                {/* Blocked Users Management */}
                <div className="pt-3 border-t border-neutral-200 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-[#111B21] flex items-center gap-1.5">
                      <Ban className="w-3.5 h-3.5 text-red-600" />
                      <span>Blocked Users ({blockedUsers.length})</span>
                    </p>
                  </div>
                  {blockedUsers.length === 0 ? (
                    <p className="text-[11px] text-neutral-500">
                      You have not blocked any contacts.
                    </p>
                  ) : (
                    <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                      {blockedUsers.map((entry) => (
                        <div
                          key={entry.blockedUid}
                          className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[#F8FAF9] border border-neutral-200"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <div
                              className="w-7 h-7 rounded-full text-white text-[10px] font-bold flex items-center justify-center shrink-0"
                              style={{ backgroundColor: entry.avatarColor || '#374151' }}
                            >
                              {entry.blockedName.slice(0, 2).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-[#111B21] truncate">
                                {entry.blockedName}
                              </p>
                              <p className="text-[10px] text-neutral-500 truncate">
                                @{entry.blockedHandle}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={blockingBusy}
                            onClick={() => handleUnblockByUid(entry.blockedUid, entry.blockedName)}
                            className="px-2.5 py-1 text-[11px] font-semibold text-[#008069] bg-white border border-[#008069]/30 hover:bg-emerald-50 rounded-md transition-colors shrink-0 cursor-pointer disabled:opacity-50"
                          >
                            Unblock
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-neutral-200 space-y-2">
                  <button
                    type="button"
                    onClick={() => navigateTo('/admin')}
                    className="w-full py-2 px-3 bg-neutral-50 hover:bg-neutral-100 text-neutral-700 text-xs font-medium rounded-lg border border-neutral-200 transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Shield className="w-3.5 h-3.5 text-[#008069]" />
                    <span>Open Admin Portal</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await recordUserLogout(profile, privateInfo);
                      await signOut(auth);
                    }}
                    className="w-full py-2 px-3 bg-neutral-50 hover:bg-red-50 text-neutral-700 hover:text-red-700 text-xs font-medium rounded-lg border border-neutral-200 transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </div>
            ) : sidebarTab === 'contacts' ? (
              filteredContacts.length === 0 ? (
                <div className="p-8 text-center space-y-3">
                  <p className="text-sm font-semibold text-[#111B21]">No saved contacts yet</p>
                  <p className="text-xs text-neutral-500 leading-relaxed">
                    Add friends or teammates by their Google email address or @handle to message
                    them anytime.
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowNewChatModal(true)}
                    className="px-4 py-2 bg-[#008069] hover:bg-[#006D59] text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Find & Save Contact
                  </button>
                </div>
              ) : (
                filteredContacts.map((contact) => {
                  const isContactBlocked = blockedUidSet.has(contact.contactUid);
                  const displayName = contact.nickname || contact.contactName;
                  return (
                    <div
                      key={contact.contactUid}
                      className="px-4 py-3 flex items-center gap-3 hover:bg-[#F5F6F6] transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          handleStartChatWithPerson({
                            uid: contact.contactUid,
                            handle: contact.contactHandle,
                            displayName,
                            avatarColor: contact.avatarColor,
                          })
                        }
                        className="flex-1 flex items-center gap-3 min-w-0 text-left cursor-pointer"
                      >
                        <div
                          className="w-11 h-11 rounded-full text-white text-xs font-bold flex items-center justify-center shrink-0"
                          style={{ backgroundColor: contact.avatarColor }}
                        >
                          {displayName.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <p className="text-sm font-semibold text-[#111B21] truncate">
                              {displayName}
                            </p>
                            {isContactBlocked && (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-red-100 text-red-700 uppercase tracking-wider shrink-0">
                                Blocked
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-neutral-500 truncate">
                            @{contact.contactHandle} · {contact.about || 'Available'}
                          </p>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setBlockTarget({
                            uid: contact.contactUid,
                            handle: contact.contactHandle,
                            displayName,
                            avatarColor: contact.avatarColor,
                            isBlocked: isContactBlocked,
                          })
                        }
                        title={isContactBlocked ? 'Unblock contact' : 'Block contact'}
                        aria-label={isContactBlocked ? 'Unblock contact' : 'Block contact'}
                        className={`p-2 rounded-lg transition-colors cursor-pointer ${
                          isContactBlocked
                            ? 'text-red-600 bg-red-50 hover:bg-red-100'
                            : 'text-neutral-400 hover:text-red-600 hover:bg-red-50'
                        }`}
                      >
                        <Ban className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteSavedContact(profile.uid, contact.contactUid)}
                        title="Remove contact"
                        aria-label="Remove contact"
                        className="p-2 text-neutral-400 hover:text-red-600 rounded-lg hover:bg-red-50 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })
              )
            ) : sidebarTab === 'groups' ? (
              filteredGroups.length === 0 ? (
                <div className="p-8 text-center space-y-3">
                  <p className="text-sm font-semibold text-[#111B21]">No groups yet</p>
                  <p className="text-xs text-neutral-500 leading-relaxed">
                    Create a group with your friends and teammates to talk and share data together.
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowNewGroupModal(true)}
                    className="px-4 py-2 bg-[#008069] hover:bg-[#006D59] text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>Create Your First Group</span>
                  </button>
                </div>
              ) : (
                filteredGroups.map((group) => {
                  const isSelected = group.groupId === selectedGroupId;
                  const myUnread = group.unreadCounts?.[profile.uid] || 0;
                  const isLastFromMe = group.lastSenderId === profile.uid;

                  return (
                    <button
                      key={group.groupId}
                      type="button"
                      onClick={() => {
                        setSelectedGroupId(group.groupId);
                        setSelectedChatId(null);
                        setReplyTo(null);
                        setInChatSearchOpen(false);
                        setInChatQuery('');
                      }}
                      className={`w-full px-4 py-3.5 flex items-center gap-3.5 text-left transition-colors cursor-pointer ${
                        isSelected ? 'bg-[#F0F2F5]' : 'hover:bg-[#F8F9FA]'
                      }`}
                    >
                      <div
                        className="w-11 h-11 rounded-full text-white text-xs font-bold flex items-center justify-center shrink-0"
                        style={{ backgroundColor: group.avatarColor || '#008069' }}
                      >
                        {group.name.slice(0, 2).toUpperCase()}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <p className="text-sm font-semibold text-[#111B21] truncate">
                              {group.name}
                            </p>
                            <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-emerald-100 text-emerald-800 uppercase tracking-wider shrink-0">
                              Group
                            </span>
                          </div>
                          <span
                            className={`text-[11px] tabular-nums shrink-0 ${
                              myUnread > 0
                                ? 'text-[#008069] font-semibold'
                                : 'text-neutral-500'
                            }`}
                          >
                            {formatShortTime(group.updatedAt)}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2 mt-0.5">
                          <p className="text-xs text-neutral-500 truncate">
                            {group.lastMessagePreview
                              ? `${isLastFromMe ? 'You' : group.lastSenderName}: ${group.lastMessagePreview}`
                              : `${group.memberIds.length} members`}
                          </p>

                          {myUnread > 0 && (
                            <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#00A884] text-white text-[11px] font-bold flex items-center justify-center tabular-nums shrink-0">
                              {myUnread}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })
              )
            ) : (filteredChats.length === 0 && filteredGroups.length === 0) ? (
              <div className="p-8 text-center space-y-3">
                <p className="text-sm font-semibold text-[#111B21]">
                  {sidebarTab === 'unread' ? 'All caught up' : 'No conversations yet'}
                </p>
                <p className="text-xs text-neutral-500 leading-relaxed">
                  {sidebarTab === 'unread'
                    ? 'You have zero unread messages across your conversations.'
                    : 'Start a 1-to-1 chat or create a group with friends to send messages and data.'}
                </p>
                {sidebarTab !== 'unread' && (
                  <div className="flex items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowNewChatModal(true)}
                      className="px-4 py-2 bg-[#008069] hover:bg-[#006D59] text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      Start First Chat
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowNewGroupModal(true)}
                      className="px-4 py-2 bg-emerald-50 hover:bg-emerald-100 text-[#008069] border border-emerald-300 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      + Create Group
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <>
                {/* Render Groups section in All / Unread tab */}
                {filteredGroups.map((group) => {
                  const isSelected = group.groupId === selectedGroupId;
                  const myUnread = group.unreadCounts?.[profile.uid] || 0;
                  const isLastFromMe = group.lastSenderId === profile.uid;

                  return (
                    <button
                      key={group.groupId}
                      type="button"
                      onClick={() => {
                        setSelectedGroupId(group.groupId);
                        setSelectedChatId(null);
                        setReplyTo(null);
                        setInChatSearchOpen(false);
                        setInChatQuery('');
                      }}
                      className={`w-full px-4 py-3.5 flex items-center gap-3.5 text-left transition-colors cursor-pointer border-b border-neutral-100 ${
                        isSelected ? 'bg-[#F0F2F5]' : 'hover:bg-[#F8F9FA]'
                      }`}
                    >
                      <div
                        className="w-11 h-11 rounded-full text-white text-xs font-bold flex items-center justify-center shrink-0"
                        style={{ backgroundColor: group.avatarColor || '#008069' }}
                      >
                        {group.name.slice(0, 2).toUpperCase()}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <p className="text-sm font-semibold text-[#111B21] truncate">
                              {group.name}
                            </p>
                            <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-emerald-100 text-emerald-800 uppercase tracking-wider shrink-0">
                              Group
                            </span>
                          </div>
                          <span
                            className={`text-[11px] tabular-nums shrink-0 ${
                              myUnread > 0
                                ? 'text-[#008069] font-semibold'
                                : 'text-neutral-500'
                            }`}
                          >
                            {formatShortTime(group.updatedAt)}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2 mt-0.5">
                          <p className="text-xs text-neutral-500 truncate">
                            {group.lastMessagePreview
                              ? `${isLastFromMe ? 'You' : group.lastSenderName}: ${group.lastMessagePreview}`
                              : `${group.memberIds.length} members`}
                          </p>

                          {myUnread > 0 && (
                            <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#00A884] text-white text-[11px] font-bold flex items-center justify-center tabular-nums shrink-0">
                              {myUnread}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}

                {/* Render Direct Chats */}
                {filteredChats.map((chat) => {
                  const partner = getPartnerFromChat(chat, profile.uid, contacts);
                  const isSelected = chat.chatId === selectedChatId;
                  const isLastFromMe = chat.lastSenderId === profile.uid;
                  const isPartnerBlocked = blockedUidSet.has(partner.uid);

                  return (
                    <button
                      key={chat.chatId}
                      type="button"
                      onClick={() => {
                        setSelectedChatId(chat.chatId);
                        setSelectedGroupId(null);
                        setReplyTo(null);
                        setInChatSearchOpen(false);
                        setInChatQuery('');
                      }}
                      className={`w-full px-4 py-3.5 flex items-center gap-3.5 text-left transition-colors cursor-pointer ${
                        isSelected ? 'bg-[#F0F2F5]' : 'hover:bg-[#F8F9FA]'
                      }`}
                    >
                      <div
                        className="w-11 h-11 rounded-full text-white text-xs font-bold flex items-center justify-center shrink-0"
                        style={{ backgroundColor: partner.avatarColor }}
                      >
                        {partner.displayName.slice(0, 2).toUpperCase()}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <p className="text-sm font-semibold text-[#111B21] truncate">
                              {partner.displayName}
                            </p>
                            {isPartnerBlocked && (
                              <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-red-100 text-red-700 uppercase tracking-wider shrink-0">
                                Blocked
                              </span>
                            )}
                          </div>
                          <span
                            className={`text-[11px] tabular-nums shrink-0 ${
                              partner.unreadCount > 0
                                ? 'text-[#008069] font-semibold'
                                : 'text-neutral-500'
                            }`}
                          >
                            {formatShortTime(chat.updatedAt)}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2 mt-0.5">
                          <p className="text-xs text-neutral-500 truncate">
                            {chat.lastMessagePreview === '[Blocked]'
                              ? isLastFromMe
                                ? 'You blocked this contact'
                                : 'You are blocked by them'
                              : chat.lastMessagePreview === '[Unblocked]'
                                ? isLastFromMe
                                  ? 'You unblocked this contact'
                                  : 'You are unblocked by them'
                                : chat.lastMessagePreview
                                  ? `${isLastFromMe ? 'You: ' : ''}${chat.lastMessagePreview}`
                                  : `Connected with @${partner.handle}`}
                          </p>

                          {partner.unreadCount > 0 && (
                            <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#00A884] text-white text-[11px] font-bold flex items-center justify-center tabular-nums shrink-0">
                              {partner.unreadCount}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </>
            )}
          </div>

          {/* Compact Connect ID Footer */}
          <div className="px-4 py-3 bg-[#F8FAF9] border-t border-neutral-200 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] text-neutral-500 truncate">
                Your ID: <span className="font-mono text-[#111B21]">@{profile.handle}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopyConnectCard}
              className="text-xs font-semibold text-[#008069] hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedOwnId ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedOwnId ? 'Copied' : 'Share ID'}</span>
            </button>
          </div>
        </aside>

        {/* RIGHT PANE: Active Conversation or Welcome Canvas */}
        <main
          className={`flex-1 flex flex-col bg-[#EFEAE2] min-w-0 min-h-0 overflow-hidden ${
            (activeChat || activeGroup) ? 'flex' : 'hidden md:flex'
          }`}
        >
          {(!activeChat && !activeGroup) ? (
            /* Empty Workspace State - clicking anywhere directs directly to messages */
            <div
              onClick={() => {
                if (chats.length > 0) {
                  setSelectedChatId(chats[0].chatId);
                  setSelectedGroupId(null);
                } else if (groups.length > 0) {
                  setSelectedGroupId(groups[0].groupId);
                  setSelectedChatId(null);
                } else {
                  setShowNewChatModal(true);
                }
              }}
              title="Click anywhere to open your messages"
              className="flex-1 bg-[#F8FAF9] flex flex-col items-center justify-center p-8 text-center cursor-pointer select-none group"
            >
              <div
                className="max-w-md w-full space-y-6"
                onClick={(e) => {
                  // Keep child actions functioning while allowing empty card click
                }}
              >
                <div className="relative w-48 h-48 mx-auto flex items-center justify-center">
                  {/* Static Feature Badges with smooth hover lift */}
                  <div
                    className="w-9 h-9 rounded-xl bg-white border border-neutral-200 shadow-md flex items-center justify-center text-[#008069] absolute -top-1 -left-2 z-10 transition-transform group-hover:-translate-y-1"
                    aria-hidden="true"
                  >
                    <MessageSquare className="w-4 h-4" />
                  </div>
                  <div
                    className="w-9 h-9 rounded-xl bg-[#008069] shadow-md flex items-center justify-center text-white absolute -top-2 -right-2 z-10 transition-transform group-hover:-translate-y-1"
                    aria-hidden="true"
                  >
                    <Mic className="w-4 h-4" />
                  </div>
                  <div
                    className="w-8 h-8 rounded-full bg-white border border-neutral-200 shadow-md flex items-center justify-center text-emerald-600 absolute bottom-2 -left-3 z-10 transition-transform group-hover:translate-y-0.5"
                    aria-hidden="true"
                  >
                    <Video className="w-4 h-4" />
                  </div>
                  <div
                    className="w-8 h-8 rounded-full bg-white border border-neutral-200 shadow-md flex items-center justify-center text-amber-500 absolute bottom-1 -right-2 z-10 transition-transform group-hover:translate-y-0.5"
                    aria-hidden="true"
                  >
                    <Smile className="w-4 h-4" />
                  </div>

                  <div className="w-40 h-40 rounded-2xl overflow-hidden border border-neutral-200 bg-white group-hover:shadow-lg transition-all group-hover:scale-[1.03]">
                    {!emptyImgBroken ? (
                      <img
                        src={emptyChatImg}
                        alt="Minimalist linen correspondence card and matte green pen"
                        referrerPolicy="no-referrer"
                        onError={() => setEmptyImgBroken(true)}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full bg-[#E6F3F0] flex items-center justify-center">
                        <MessageSquarePlus className="w-10 h-10 text-[#008069]" />
                      </div>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <h2
                    className="text-2xl font-bold text-[#111B21] group-hover:text-[#008069] transition-colors"
                    style={{ textWrap: 'balance' } as React.CSSProperties}
                  >
                    PingReach Web
                  </h2>
                  <p className="text-sm text-neutral-600 leading-relaxed">
                    {chats.length > 0
                      ? 'Click anywhere to jump directly into your latest conversation.'
                      : 'Send and receive real-time messages, media, and files between accounts.'}
                  </p>
                  <div className="pt-1">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#008069]/10 text-[#008069] group-hover:bg-[#008069] group-hover:text-white transition-all">
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>
                        {chats.length > 0
                          ? `Open Messages (${chats.length} chat${chats.length === 1 ? '' : 's'})`
                          : 'Start Messaging'}
                      </span>
                    </span>
                  </div>
                </div>

                <SpotlightCard
                  className="p-4 rounded-xl bg-white border border-neutral-200 text-left space-y-2 shadow-xs"
                  onClick={(e) => e.stopPropagation()}
                >
                  <p className="text-xs font-semibold text-[#111B21]">
                    How another person can message you:
                  </p>
                  <p className="text-xs text-neutral-600">
                    Share your handle{' '}
                    <span className="font-mono font-semibold text-[#008069]">
                      @{profile.handle}
                    </span>{' '}
                    or your Google email{' '}
                    <span className="font-mono text-[#111B21]">{privateInfo.email}</span>.
                  </p>
                </SpotlightCard>

                <div
                  className="flex items-center justify-center gap-3"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (chats.length > 0) {
                        setSelectedChatId(chats[0].chatId);
                      } else {
                        setShowNewChatModal(true);
                      }
                    }}
                    className="px-5 py-2.5 bg-[#008069] hover:bg-[#006D59] text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer shadow-sm"
                  >
                    <MessageSquarePlus className="w-4 h-4" />
                    <span>{chats.length > 0 ? 'Go to Messages' : 'Start New Chat'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyConnectCard}
                    className="px-4 py-2.5 bg-white border border-neutral-300 hover:border-[#008069] text-[#111B21] text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
                  >
                    {copiedOwnId ? (
                      <Check className="w-4 h-4 text-[#008069]" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                    <span>{copiedOwnId ? 'Copied Connect ID' : 'Copy My Connect ID'}</span>
                  </button>
                </div>

                <div
                  className="flex justify-center pt-1"
                  onClick={(e) => e.stopPropagation()}
                >
                  <Dock
                    items={[
                      {
                        id: 'dock-new-chat',
                        label: 'New Chat',
                        icon: <MessageSquarePlus className="w-4 h-4" />,
                        onClick: () => setShowNewChatModal(true),
                      },
                      {
                        id: 'dock-new-group',
                        label: 'New Group',
                        icon: <Users className="w-4 h-4" />,
                        onClick: () => setShowNewGroupModal(true),
                      },
                      {
                        id: 'dock-copy-id',
                        label: 'Copy Connect ID',
                        icon: <Copy className="w-4 h-4" />,
                        onClick: handleCopyConnectCard,
                      },
                      {
                        id: 'dock-settings',
                        label: 'Profile & Settings',
                        icon: <Settings className="w-4 h-4" />,
                        onClick: () => setShowProfileDrawer(true),
                      },
                    ]}
                  />
                </div>
              </div>
            </div>
          ) : (
            /* Active Chat or Group Window */
            <>
              {/* Active Header */}
              <div className="sticky top-0 z-20 px-3 sm:px-6 py-2.5 sm:py-3 bg-[#F0F2F5] border-b border-neutral-200 flex items-center justify-between gap-2 sm:gap-4 shrink-0">
                <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedChatId(null);
                      setSelectedGroupId(null);
                      setInChatSearchOpen(false);
                      setInChatQuery('');
                      setChatMenuOpen(false);
                    }}
                    aria-label="Back to conversations"
                    title="Back to conversations"
                    className="md:hidden p-2 -ml-1.5 text-[#111B21] hover:bg-neutral-200 active:bg-neutral-300 rounded-lg cursor-pointer shrink-0 inline-flex items-center justify-center"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>

                  <div
                    className="w-9 h-9 sm:w-10 sm:h-10 rounded-full text-white text-xs font-bold flex items-center justify-center shrink-0"
                    style={{ backgroundColor: activeGroup ? (activeGroup.avatarColor || '#008069') : (activePartner?.avatarColor || '#008069') }}
                  >
                    {activeGroup
                      ? activeGroup.name.slice(0, 2).toUpperCase()
                      : (activePartner?.displayName || 'User').slice(0, 2).toUpperCase()}
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <h2 className="text-sm font-bold text-[#111B21] truncate">
                        {activeGroup ? activeGroup.name : activePartner?.displayName}
                      </h2>
                      {activePartner && isActivePartnerBlocked && (
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-red-100 text-red-700 uppercase tracking-wider shrink-0">
                          Blocked
                        </span>
                      )}
                      {activePartner && !isActivePartnerBlocked && isBlockedByActivePartner && (
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-100 text-amber-800 uppercase tracking-wider shrink-0">
                          Blocked You
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] sm:text-xs text-neutral-500 truncate">
                      {activeTypingUsers.length > 0 ? (
                        <span className="text-[#008069] font-semibold">
                          {activeGroup
                            ? activeTypingUsers.length === 1
                              ? `${activeTypingUsers[0].displayName} is typing...`
                              : `${activeTypingUsers.length} people are typing...`
                            : 'typing...'}
                        </span>
                      ) : activeGroup ? (
                        `${activeGroup.memberIds.length} members · Group`
                      ) : isActivePartnerBlocked ? (
                        `@${activePartner?.handle} · Blocked`
                      ) : isBlockedByActivePartner ? (
                        `@${activePartner?.handle} · You are blocked`
                      ) : (
                        `@${activePartner?.handle} · Direct Conversation`
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-0.5 sm:gap-1.5 shrink-0">
                  {/* WebRTC Voice & Video Call Buttons (Direct Conversation) */}
                  {activePartner && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleStartCall('audio')}
                        title={
                          isActivePartnerBlocked
                            ? 'Unblock to call'
                            : isBlockedByActivePartner
                              ? 'You are blocked by this user'
                              : 'Start Voice Call'
                        }
                        aria-label="Start Voice Call"
                        className={`p-2 rounded-lg transition-colors cursor-pointer ${
                          isActivePartnerBlocked || isBlockedByActivePartner
                            ? 'text-neutral-400 hover:bg-neutral-200/50'
                            : 'text-neutral-600 hover:text-[#008069] hover:bg-neutral-200/70'
                        }`}
                      >
                        <Phone className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleStartCall('video')}
                        title={
                          isActivePartnerBlocked
                            ? 'Unblock to video call'
                            : isBlockedByActivePartner
                              ? 'You are blocked by this user'
                              : 'Start Video Call'
                        }
                        aria-label="Start Video Call"
                        className={`p-2 rounded-lg transition-colors cursor-pointer ${
                          isActivePartnerBlocked || isBlockedByActivePartner
                            ? 'text-neutral-400 hover:bg-neutral-200/50'
                            : 'text-neutral-600 hover:text-[#008069] hover:bg-neutral-200/70'
                        }`}
                      >
                        <Video className="w-4 h-4" />
                      </button>
                    </>
                  )}

                  {activePartner && !activePartner.isSavedContact && (
                    <button
                      type="button"
                      onClick={handleQuickSavePartner}
                      className="px-3 py-1.5 bg-white border border-neutral-300 hover:border-[#008069] text-xs font-semibold text-[#111B21] rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5 text-[#008069]" />
                      <span className="hidden sm:inline">Save Contact</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setStarredOnlyInChat((prev) => !prev)}
                    title="Filter starred messages"
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors inline-flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                      starredOnlyInChat
                        ? 'bg-amber-100 text-amber-900'
                        : 'text-neutral-600 hover:bg-neutral-200/70'
                    }`}
                  >
                    <Star className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Starred</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setInChatSearchOpen((prev) => !prev);
                      if (inChatSearchOpen) setInChatQuery('');
                    }}
                    title="Search in conversation"
                    aria-label="Search in conversation"
                    className={`p-2 rounded-lg transition-colors cursor-pointer ${
                      inChatSearchOpen
                        ? 'bg-[#008069] text-white'
                        : 'text-neutral-600 hover:bg-neutral-200/70'
                    }`}
                  >
                    <Search className="w-4 h-4" />
                  </button>

                  {/* Chat Options Menu */}
                  <div ref={chatMenuRef} className="relative">
                    <button
                      type="button"
                      onClick={() => setChatMenuOpen((prev) => !prev)}
                      title="Chat options"
                      aria-label="Chat options"
                      className={`p-2 rounded-lg transition-colors cursor-pointer ${
                        chatMenuOpen
                          ? 'bg-[#008069] text-white'
                          : 'text-neutral-600 hover:bg-neutral-200/70'
                      }`}
                    >
                      <MoreVertical className="w-4 h-4" />
                    </button>

                    {chatMenuOpen && (
                      <div className="absolute right-0 mt-1 w-48 bg-white rounded-xl shadow-lg border border-neutral-200 py-1.5 z-40 text-xs">
                        <button
                          type="button"
                          onClick={handleExportChat}
                          className="w-full px-3.5 py-2 text-left text-neutral-700 hover:bg-[#F5F6F6] flex items-center gap-2.5 cursor-pointer transition-colors"
                        >
                          <Download className="w-4 h-4 text-[#008069]" />
                          <span>Export Chat</span>
                        </button>
                        {activePartner && (
                          <>
                            <div className="my-1 border-t border-neutral-100" />
                            <button
                              type="button"
                              onClick={() => {
                                setChatMenuOpen(false);
                                setBlockTarget({
                                  uid: activePartner.uid,
                                  handle: activePartner.handle,
                                  displayName: activePartner.displayName,
                                  avatarColor: activePartner.avatarColor,
                                  isBlocked: isActivePartnerBlocked,
                                });
                              }}
                              className={`w-full px-3.5 py-2 text-left flex items-center gap-2.5 cursor-pointer transition-colors ${
                                isActivePartnerBlocked
                                  ? 'text-[#008069] hover:bg-emerald-50'
                                  : 'text-red-600 hover:bg-red-50'
                              }`}
                            >
                              <Ban className="w-4 h-4 shrink-0" />
                              <span className="truncate">
                                {isActivePartnerBlocked
                                  ? `Unblock ${activePartner.displayName}`
                                  : `Block ${activePartner.displayName}`}
                              </span>
                            </button>
                          </>
                        )}
                        <div className="my-1 border-t border-neutral-100" />
                        <button
                          type="button"
                          onClick={() => {
                            setChatMenuOpen(false);
                            setShowClearModal(true);
                          }}
                          className="w-full px-3.5 py-2 text-left text-red-600 hover:bg-red-50 flex items-center gap-2.5 cursor-pointer transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                          <span>Clear Chat</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Optional In-Chat Search Bar */}
              {inChatSearchOpen && (
                <div className="px-4 sm:px-6 py-2.5 bg-white border-b border-neutral-200 flex items-center gap-2 shrink-0">
                  <Search className="w-4 h-4 text-neutral-400 shrink-0" />
                  <input
                    type="text"
                    autoFocus
                    value={inChatQuery}
                    onChange={(e) => setInChatQuery(e.target.value)}
                    placeholder="Filter messages or data packets in this chat..."
                    className="flex-1 text-xs bg-transparent focus:outline-none"
                  />
                  {inChatQuery && (
                    <button
                      type="button"
                      onClick={() => setInChatQuery('')}
                      className="text-xs text-neutral-500 hover:text-neutral-800 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
              )}

              {/* Always-on-Top Pinned Message Banner */}
              {activePinnedMessages.length > 0 && (() => {
                const safeIdx = pinnedCycleIndex % activePinnedMessages.length;
                const currentPin = activePinnedMessages[safeIdx];
                const pinSenderLabel =
                  currentPin.senderId === profile.uid
                    ? 'You'
                    : activeGroup
                      ? (currentPin as GroupMessage).senderName || 'Member'
                      : activePartner?.displayName || 'User';

                return (
                  <div className="px-3 sm:px-6 py-2 bg-white/95 border-b border-emerald-200/80 flex items-center justify-between gap-3 shrink-0 shadow-2xs z-10">
                    <button
                      type="button"
                      onClick={() => {
                        scrollToPinnedMessage(currentPin.id);
                        if (activePinnedMessages.length > 1) {
                          setPinnedCycleIndex((prev) => (prev + 1) % activePinnedMessages.length);
                        }
                      }}
                      className="flex-1 min-w-0 flex items-center gap-2.5 text-left cursor-pointer group"
                      title={
                        activePinnedMessages.length > 1
                          ? 'Click to jump to pinned message & cycle pins'
                          : 'Click to jump to pinned message'
                      }
                    >
                      <div className="w-7 h-7 rounded-lg bg-[#008069]/10 text-[#008069] flex items-center justify-center shrink-0">
                        <Pin className="w-3.5 h-3.5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-[11px] font-semibold text-[#008069]">
                          <span>
                            Pinned {activePinnedMessages.length > 1 ? `(${safeIdx + 1}/${activePinnedMessages.length})` : 'Message'}
                          </span>
                          <span className="text-neutral-400 font-normal">·</span>
                          <span className="text-[10px] font-medium text-neutral-500 truncate">
                            {formatPinRemainingLabel(currentPin)}
                          </span>
                        </div>
                        <p className="text-xs text-[#111B21] truncate group-hover:text-[#008069] transition-colors">
                          <span className="font-semibold">{pinSenderLabel}: </span>
                          {currentPin.text}
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleUnpinMessage(currentPin)}
                      title="Unpin message"
                      aria-label="Unpin message"
                      className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-neutral-600 hover:text-red-600 hover:bg-red-50 transition-colors inline-flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <PinOff className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Unpin</span>
                    </button>
                  </div>
                );
              })()}

              {/* Messages Stream */}
              <div
                ref={messagesContainerRef}
                className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-8 py-6 space-y-3"
              >
                {visibleMessages.length === 0 ? (
                  <div className="max-w-md mx-auto my-12 p-5 rounded-xl bg-white/90 border border-neutral-200 text-center space-y-2">
                    <p className="text-xs font-semibold text-[#111B21]">
                      {inChatQuery || starredOnlyInChat
                        ? 'No matching messages in this conversation'
                        : `Start messaging ${activeGroup ? activeGroup.name : (activePartner?.displayName || 'Chat')}`}
                    </p>
                    <p className="text-xs text-neutral-500 leading-relaxed">
                      {inChatQuery || starredOnlyInChat
                        ? 'Try clearing your active filter above.'
                        : 'Type a message below, attach a file, share a link, or record a voice note.'}
                    </p>
                  </div>
                ) : (
                  visibleMessages.map((msg) => {
                    const isMine = msg.senderId === profile.uid;
                    const isStarred = isMine ? (msg as ChatMessage).starredBySender : (msg as ChatMessage).starredByRecipient;

                    // Small centered system pill for block / unblock events
                    if (msg.kind === 'text' && msg.dataPacket?.title === 'block_event') {
                      const isBlockEvent = msg.dataPacket.category === 'system_block';
                      const partnerLabel = activePartner?.displayName || 'them';
                      const pillLabel = isBlockEvent
                        ? isMine
                          ? `You blocked ${partnerLabel}`
                          : `You are blocked by ${partnerLabel}`
                        : isMine
                          ? `You unblocked ${partnerLabel}`
                          : `You are unblocked by ${partnerLabel}`;

                      return (
                        <div key={msg.id} className="flex justify-center my-2">
                          <div
                            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-medium border shadow-2xs select-none ${
                              isBlockEvent
                                ? 'bg-red-50/95 border-red-200 text-red-700'
                                : 'bg-emerald-50/95 border-emerald-200 text-[#008069]'
                            }`}
                          >
                            <Ban className="w-3 h-3 shrink-0" />
                            <span>{pillLabel}</span>
                            <span className="text-[10px] opacity-70 tabular-nums ml-1">
                              {formatBubbleTime(msg.createdAt)}
                            </span>
                          </div>
                        </div>
                      );
                    }

                    const isPinnedActive = isMessageActivelyPinned(msg, pinNowMs);

                    return (
                      <div
                        key={msg.id}
                        ref={(el) => {
                          messageRefs.current[msg.id] = el;
                        }}
                        className={`flex ${isMine ? 'justify-end' : 'justify-start'} group`}
                      >
                        <div
                          onContextMenu={(e) => handleMessageContextMenu(e, msg as ChatMessage)}
                          className={`relative max-w-[88%] sm:max-w-[72%] rounded-xl px-3.5 py-2.5 border transition-all cursor-default select-text ${
                            highlightedMsgId === msg.id ? 'ring-2 ring-[#008069] shadow-md' : ''
                          } ${
                            msg.isDeletedForEveryone
                              ? 'bg-neutral-100/90 border-neutral-200 text-neutral-500'
                              : isMine
                                ? 'bg-[#D9FDD3] border-[#B9EAB0] text-[#111B21]'
                                : 'bg-white border-neutral-200/90 text-[#111B21]'
                          }`}
                        >
                          {/* Group sender name for incoming group messages */}
                          {activeGroup && !isMine && !msg.isDeletedForEveryone && (
                            <p
                              className="text-xs font-bold mb-1 truncate"
                              style={{
                                color:
                                  (msg as GroupMessage).senderColor ||
                                  activeGroup.memberColors?.[msg.senderId] ||
                                  '#008069',
                              }}
                            >
                              {(msg as GroupMessage).senderName || activeGroup.memberNames?.[msg.senderId] || 'Member'}
                            </p>
                          )}

                          {/* Quoted Reply Box (clean all-around border, zero thick left stripe) */}
                          {!msg.isDeletedForEveryone && msg.replyToText && (
                            <div className="mb-2 px-2.5 py-1.5 rounded-md bg-black/5 border border-black/10 text-xs">
                              <p className="font-semibold text-[#008069] truncate">
                                {msg.replyToSender || 'Quoted Message'}
                              </p>
                              <p className="text-neutral-600 truncate">{msg.replyToText}</p>
                            </div>
                          )}

                          {/* Primary Text, Voice Note, or Deleted Message indicator */}
                          {msg.isDeletedForEveryone ? (
                            <p className="text-sm italic text-neutral-500 inline-flex items-center gap-1.5 py-0.5 select-none">
                              <Ban className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                              <span>{isMine ? 'You deleted this message' : 'This message was deleted'}</span>
                            </p>
                          ) : msg.kind === 'file_packet' &&
                            msg.dataPacket?.category === 'Voice Note' &&
                            msg.dataPacket.fieldOneValue ? (
                            <VoiceNotePlayer
                              audioUrl={msg.dataPacket.fieldOneValue}
                              durationLabel={
                                msg.dataPacket.fieldTwoLabel === 'Duration'
                                  ? msg.dataPacket.fieldTwoValue
                                  : undefined
                              }
                              isMine={isMine}
                            />
                          ) : (
                            <>
                              <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">
                                {renderMessageTextWithLinks(msg.text)}
                              </p>

                              {/* Structured Data Packet Card */}
                              {msg.dataPacket && msg.kind !== 'text' && (
                                <DataPacketCard kind={msg.kind} packet={msg.dataPacket} />
                              )}
                            </>
                          )}

                          {/* Reactions Summary Badges */}
                          {!msg.isDeletedForEveryone && msg.reactions && Object.keys(msg.reactions).length > 0 && (
                            <div className="flex items-center gap-1 mt-1.5 flex-wrap">
                              {(() => {
                                const counts: Record<string, number> = {};
                                let myReaction: string | undefined;
                                Object.entries(msg.reactions).forEach(([uid, emoji]) => {
                                  counts[emoji] = (counts[emoji] || 0) + 1;
                                  if (uid === profile.uid) myReaction = emoji;
                                });
                                return Object.entries(counts).map(([emoji, count]) => {
                                  const isMineReaction = myReaction === emoji;
                                  return (
                                    <button
                                      key={emoji}
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleReactionClick(msg, emoji);
                                      }}
                                      title={isMineReaction ? `Remove ${emoji}` : `React ${emoji}`}
                                      className={`px-1.5 py-0.5 rounded-full text-xs flex items-center gap-1 border transition-all cursor-pointer ${
                                        isMineReaction
                                          ? 'bg-[#008069]/15 border-[#008069]/40 text-[#008069] font-medium'
                                          : 'bg-white/90 border-neutral-300 text-neutral-700 hover:bg-neutral-100'
                                      }`}
                                    >
                                      <span>{emoji}</span>
                                      {count > 1 && (
                                        <span className="text-[10px] tabular-nums font-semibold">
                                          {count}
                                        </span>
                                      )}
                                    </button>
                                  );
                                });
                              })()}
                            </div>
                          )}

                          {/* Bubble Footer: Actions, Timestamp & Read Receipt */}
                          <div className="mt-1.5 flex items-center justify-end gap-2 text-[11px] text-neutral-500">
                            {!msg.isDeletedForEveryone && (
                              <>
                                {/* Quick React Smile Button */}
                                <button
                                  type="button"
                                  onClick={(e) => handleMessageContextMenu(e, msg)}
                                  title="React"
                                  className="opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity hover:text-[#008069] inline-flex items-center gap-0.5 cursor-pointer"
                                >
                                  <Smile className="w-3.5 h-3.5" />
                                </button>

                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingMessage(null);
                                    setReplyTo({
                                      text: msg.text,
                                      senderName: isMine
                                        ? 'You'
                                        : activeGroup
                                          ? (msg as GroupMessage).senderName || 'Member'
                                          : activePartner?.displayName || 'User',
                                    });
                                  }}
                                  title="Reply"
                                  className="opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity hover:text-[#111B21] inline-flex items-center gap-0.5 cursor-pointer"
                                >
                                  <Reply className="w-3 h-3" />
                                  <span>Reply</span>
                                </button>

                                {canEditMessage(msg) && (
                                  <button
                                    type="button"
                                    onClick={() => startEditingMessage(msg)}
                                    title="Edit message"
                                    className="opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity hover:text-[#008069] inline-flex items-center gap-0.5 cursor-pointer"
                                  >
                                    <Pencil className="w-3 h-3" />
                                    <span>Edit</span>
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() =>
                                    isPinnedActive ? handleUnpinMessage(msg) : openPinDurationModal(msg)
                                  }
                                  title={isPinnedActive ? 'Unpin message' : 'Pin message'}
                                  className={`transition-opacity cursor-pointer inline-flex items-center gap-0.5 ${
                                    isPinnedActive
                                      ? 'text-[#008069] opacity-100'
                                      : 'opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-[#008069]'
                                  }`}
                                >
                                  <Pin className="w-3 h-3" />
                                </button>

                                {activeChat && (
                                  <button
                                    type="button"
                                    onClick={() => toggleMessageStar(activeChat.chatId, msg as ChatMessage, profile.uid)}
                                    title={isStarred ? 'Unstar message' : 'Star message'}
                                    className={`transition-opacity cursor-pointer ${
                                      isStarred
                                        ? 'text-amber-600 opacity-100'
                                        : 'opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-amber-600'
                                    }`}
                                  >
                                    <Star className="w-3 h-3 fill-current" />
                                  </button>
                                )}
                              </>
                            )}

                            {msg.isEdited && !msg.isDeletedForEveryone && (
                              <span className="italic text-[10px] text-neutral-500">Edited</span>
                            )}

                            <span className="tabular-nums">{formatBubbleTime(msg.createdAt)}</span>

                            {isMine && 'deliveryStatus' in msg && (
                              <span
                                className="inline-flex items-center gap-0.5"
                                title={msg.deliveryStatus === 'read' ? 'Read' : 'Sent'}
                              >
                                {msg.deliveryStatus === 'read' ? (
                                  <>
                                    <CheckCheck className="w-3.5 h-3.5 text-[#0284C7]" />
                                    <span className="text-[10px] font-medium text-[#0284C7]">
                                      Read
                                    </span>
                                  </>
                                ) : (
                                  <>
                                    <Check className="w-3.5 h-3.5 text-neutral-500" />
                                    <span className="text-[10px]">Sent</span>
                                  </>
                                )}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                {activeTypingUsers.length > 0 && (
                  <div className="flex justify-start">
                    <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border border-neutral-200/90 text-xs text-neutral-600 shadow-2xs">
                      <span className="inline-flex items-center gap-1" aria-hidden="true">
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-[#008069] animate-bounce"
                          style={{ animationDelay: '0ms' }}
                        />
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-[#008069] animate-bounce"
                          style={{ animationDelay: '150ms' }}
                        />
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-[#008069] animate-bounce"
                          style={{ animationDelay: '300ms' }}
                        />
                      </span>
                      <span className="font-medium text-[#008069]">
                        {activeGroup
                          ? activeTypingUsers.length === 1
                            ? `${activeTypingUsers[0].displayName} is typing...`
                            : `${activeTypingUsers.length} people are typing...`
                          : 'typing...'}
                      </span>
                    </div>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Editing Message Banner */}
              {editingMessage && (
                <div className="px-4 sm:px-6 py-2 bg-[#F8FAF9] border-t border-neutral-200 flex items-center justify-between gap-3 shrink-0">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-7 h-7 rounded-full bg-[#008069]/10 text-[#008069] flex items-center justify-center shrink-0">
                      <Pencil className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#008069]">
                        Editing message
                      </p>
                      <p className="text-xs text-neutral-600 truncate">{editingMessage.text}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={cancelEditingMessage}
                    aria-label="Cancel editing"
                    className="p-1 text-neutral-500 hover:text-neutral-900 rounded cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Reply Context Banner */}
              {replyTo && !editingMessage && (
                <div className="px-4 sm:px-6 py-2 bg-[#F8FAF9] border-t border-neutral-200 flex items-center justify-between gap-3 shrink-0">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#008069]">
                      Replying to {replyTo.senderName}
                    </p>
                    <p className="text-xs text-neutral-600 truncate">{replyTo.text}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyTo(null)}
                    aria-label="Cancel reply"
                    className="p-1 text-neutral-500 hover:text-neutral-900 rounded cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Message & Data Packet Composer Bar (or Blocked Banner) */}
              {activeChat && activePartner && isActivePartnerBlocked ? (
                <div className="px-4 sm:px-6 py-3 bg-[#F0F2F5] border-t border-neutral-200 flex items-center justify-between gap-3 shrink-0">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-red-100 text-red-600 flex items-center justify-center shrink-0">
                      <Ban className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#111B21] truncate">
                        You blocked {activePartner.displayName}
                      </p>
                      <p className="text-[11px] text-neutral-500 truncate">
                        Unblock to send messages or place calls.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={blockingBusy}
                    onClick={() => handleUnblockByUid(activePartner.uid, activePartner.displayName)}
                    className="px-3.5 py-2 bg-[#008069] hover:bg-[#006D59] text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    Unblock
                  </button>
                </div>
              ) : activeChat && activePartner && isBlockedByActivePartner ? (
                <div className="px-4 sm:px-6 py-3 bg-[#F0F2F5] border-t border-neutral-200 flex items-center justify-center gap-2.5 shrink-0">
                  <div className="w-7 h-7 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                    <Ban className="w-3.5 h-3.5" />
                  </div>
                  <p className="text-xs font-medium text-neutral-700 text-center">
                    You are blocked by <span className="font-semibold text-[#111B21]">{activePartner.displayName}</span>. You cannot send messages or place calls.
                  </p>
                </div>
              ) : isRecordingVoice ? (
                <div className="px-3 sm:px-5 py-2.5 sm:py-3 bg-[#F0F2F5] border-t border-neutral-200 flex items-center justify-between gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={cancelVoiceRecording}
                    title="Cancel recording"
                    aria-label="Cancel voice recording"
                    className="p-2.5 bg-white border border-neutral-300 hover:border-red-300 text-neutral-600 hover:text-red-600 rounded-full transition-colors cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>

                  <div className="flex-1 min-w-0 bg-white border border-red-200 rounded-2xl px-3.5 py-2 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse shrink-0" />
                      <div className="min-w-0">
                        <span className="block text-xs font-semibold text-[#111B21] truncate">
                          Recording voice note...
                        </span>
                        {audioInputs.length > 1 ? (
                          <select
                            aria-label="Select microphone"
                            value={selectedMicDeviceId}
                            onChange={(e) => switchRecordingMic(e.target.value)}
                            className="mt-0.5 max-w-[170px] sm:max-w-[240px] text-[10px] text-neutral-600 bg-neutral-100 rounded px-1.5 py-0.5 truncate cursor-pointer outline-none"
                          >
                            {audioInputs.map((d) => (
                              <option key={d.deviceId} value={d.deviceId}>
                                {d.label}
                              </option>
                            ))}
                          </select>
                        ) : voiceMicLabel ? (
                          <span className="block text-[10px] text-neutral-500 truncate">
                            Mic: {voiceMicLabel}
                          </span>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-0.5 h-4 shrink-0" aria-hidden="true">
                        {[0.35, 0.7, 1, 0.65, 0.4].map((weight, idx) => (
                          <span
                            key={idx}
                            className="w-1 rounded-full bg-[#008069] transition-all duration-75"
                            style={{
                              height: `${Math.max(25, Math.min(100, Math.round(voiceMicLevel * weight * 100)))}%`,
                            }}
                          />
                        ))}
                      </div>
                    </div>
                    <span className="text-xs font-mono font-bold text-red-600 tabular-nums shrink-0">
                      {formatVoiceDuration(voiceRecordSeconds)}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={sendVoiceRecording}
                    title="Send voice note"
                    aria-label="Send voice note"
                    className="w-10 h-10 sm:w-auto sm:h-auto sm:px-4 sm:py-2.5 bg-[#008069] hover:bg-[#006D59] text-white text-xs font-semibold rounded-full sm:rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                    <span className="hidden sm:inline">Send Voice</span>
                  </button>
                </div>
              ) : (
                <form
                  onSubmit={handleSendText}
                  className="px-2.5 sm:px-5 py-2 sm:py-3 bg-[#F0F2F5] border-t border-neutral-200 flex items-end gap-2 sm:gap-2.5 shrink-0"
                >
                {/* Hidden file input for all media and document types */}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="*/*"
                  onChange={handleFileSelected}
                  className="hidden"
                />

                {/* Desktop / Tablet Attach & Send Link Buttons */}
                <button
                  type="button"
                  disabled={uploadingFile || sendingMessage}
                  onClick={() => fileInputRef.current?.click()}
                  title="Send any file (images, videos, audio, documents)"
                  aria-label="Attach file"
                  className="hidden sm:inline-flex p-2.5 bg-white border border-neutral-300 hover:border-[#008069] text-neutral-600 hover:text-[#008069] rounded-lg transition-colors items-center justify-center shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {uploadingFile ? (
                    <Loader2 className="w-4 h-4 animate-spin text-[#008069]" />
                  ) : (
                    <Paperclip className="w-4 h-4" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={openLinkComposer}
                  title="Send a clickable link"
                  className="hidden sm:inline-flex px-3 py-2.5 bg-white border border-neutral-300 hover:border-[#008069] text-[#111B21] text-xs font-semibold rounded-lg transition-colors items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Link2 className="w-4 h-4 text-[#008069]" />
                  <span>Send Link</span>
                </button>

                {/* Input Pill (spacious on mobile with inline quick-action icons) */}
                <div className="flex-1 min-w-0 bg-white border border-neutral-300 focus-within:border-[#008069] rounded-2xl sm:rounded-lg flex items-end px-2 sm:px-0 py-0.5 sm:py-0 gap-1">
                  <textarea
                    ref={chatInputRef}
                    rows={1}
                    maxLength={VALIDATION_RULES.MESSAGE_TEXT_MAX}
                    value={draftText}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      setDraftText(nextVal);
                      emitTypingActivity(nextVal);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape' && editingMessage) {
                        e.preventDefault();
                        cancelEditingMessage();
                        return;
                      }
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        if (draftText.trim()) {
                          handleSendText(e);
                        }
                      }
                    }}
                    placeholder={
                      editingMessage
                        ? 'Edit your message...'
                        : `Message ${activeGroup ? activeGroup.name : (activePartner?.displayName || 'Chat')}`
                    }
                    className="flex-1 min-w-0 min-h-[38px] sm:min-h-[40px] max-h-32 px-2 sm:px-4 py-2 text-sm leading-5 bg-transparent rounded-2xl sm:rounded-lg resize-none focus:outline-none placeholder:truncate"
                  />

                  {/* Mobile inline quick actions inside the input pill */}
                  <div className="flex sm:hidden items-center gap-0.5 pb-1 pr-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={openLinkComposer}
                      title="Send a clickable link"
                      aria-label="Send link"
                      className="p-1.5 text-[#008069] hover:bg-neutral-100 rounded-full transition-colors cursor-pointer"
                    >
                      <Link2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={uploadingFile || sendingMessage}
                      onClick={() => fileInputRef.current?.click()}
                      title="Send any file (images, videos, audio, documents)"
                      aria-label="Attach file"
                      className="p-1.5 text-neutral-600 hover:text-[#008069] hover:bg-neutral-100 rounded-full transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {uploadingFile ? (
                        <Loader2 className="w-4 h-4 animate-spin text-[#008069]" />
                      ) : (
                        <Paperclip className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Desktop / Tablet: Voice Note button always visible alongside Send */}
                {!editingMessage && (
                  <button
                    type="button"
                    disabled={sendingVoiceNote || uploadingFile || sendingMessage}
                    onClick={startVoiceRecording}
                    title="Record voice note"
                    aria-label="Record voice note"
                    className="hidden sm:inline-flex p-2.5 bg-white border border-neutral-300 hover:border-[#008069] text-[#008069] rounded-lg transition-colors items-center justify-center shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    {sendingVoiceNote ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Mic className="w-4 h-4" />
                    )}
                  </button>
                )}

                {/* Desktop / Tablet Send/Save button always visible */}
                <button
                  type="submit"
                  disabled={!draftText.trim() || sendingMessage}
                  aria-label={editingMessage ? 'Save edited message' : 'Send message'}
                  onMouseDown={(e) => {
                    e.preventDefault();
                  }}
                  className="hidden sm:inline-flex px-4 py-2.5 bg-[#008069] hover:bg-[#006D59] text-white text-xs font-semibold rounded-lg transition-colors items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {editingMessage ? <Check className="w-4 h-4" /> : <Send className="w-4 h-4" />}
                  <span>{editingMessage ? 'Save' : 'Send'}</span>
                </button>

                {/* Mobile: Smart Mic (when empty) / Send (when typing) */}
                {draftText.trim() || editingMessage ? (
                  <button
                    type="submit"
                    disabled={!draftText.trim() || sendingMessage}
                    aria-label={editingMessage ? 'Save edited message' : 'Send message'}
                    onMouseDown={(e) => {
                      // Prevent button click from taking focus away from textarea
                      e.preventDefault();
                    }}
                    onTouchStart={(e) => {
                      // Prevent mobile keyboard from closing when tapping Send
                      e.preventDefault();
                      if (draftText.trim() && !sendingMessage) {
                        handleSendText();
                      }
                    }}
                    className="sm:hidden w-10 h-10 bg-[#008069] hover:bg-[#006D59] text-white rounded-full transition-colors inline-flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    {editingMessage ? <Check className="w-4 h-4" /> : <Send className="w-4 h-4" />}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={sendingVoiceNote || uploadingFile || sendingMessage}
                    onClick={startVoiceRecording}
                    title="Record voice note"
                    aria-label="Record voice note"
                    className="sm:hidden w-10 h-10 bg-[#008069] hover:bg-[#006D59] text-white rounded-full transition-colors inline-flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    {sendingVoiceNote ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Mic className="w-4 h-4" />
                    )}
                  </button>
                )}
              </form>
              )}
            </>
          )}
        </main>
      </div>

      {/* Modals & Drawers */}
      {showNewChatModal && (
        <NewChatModal
          me={profile}
          myEmail={privateInfo.email}
          contacts={contacts}
          onClose={() => setShowNewChatModal(false)}
          onStartChatWithPerson={handleStartChatWithPerson}
        />
      )}

      {showNewGroupModal && (
        <NewGroupModal
          me={profile}
          contacts={contacts}
          directory={[]}
          onClose={() => setShowNewGroupModal(false)}
          onGroupCreated={(groupId) => {
            setSelectedGroupId(groupId);
            setSelectedChatId(null);
            setSidebarTab('all');
          }}
        />
      )}

      {showProfileDrawer && (
        <ProfileDrawer
          profile={profile}
          privateInfo={privateInfo}
          activeChats={chats}
          onProfileUpdated={(next) => setProfile(next)}
          onClose={() => setShowProfileDrawer(false)}
        />
      )}

      {showLinkComposer && (activeChat || activeGroup) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-neutral-200 overflow-hidden">
            <div className="px-5 py-4 bg-[#F0F2F5] border-b border-neutral-200 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#008069]/10 text-[#008069] flex items-center justify-center">
                  <Link2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#111B21]">Send Link</h3>
                  <p className="text-[11px] text-neutral-500">
                    Share a clickable redirect card with{' '}
                    {activeGroup ? activeGroup.name : activePartner?.displayName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowLinkComposer(false)}
                aria-label="Close send link modal"
                className="p-1.5 text-neutral-500 hover:text-neutral-900 rounded-lg hover:bg-neutral-200/70 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSendLink} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-neutral-700 mb-1">
                  Link URL <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  autoFocus
                  required
                  value={linkUrlInput}
                  onChange={(e) => {
                    setLinkUrlInput(e.target.value);
                    if (linkError) setLinkError(null);
                  }}
                  placeholder="https://example.com/resource"
                  className="w-full px-3 py-2 text-xs font-mono bg-[#F8FAF9] border border-neutral-300 rounded-lg focus:outline-none focus:border-[#008069]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 mb-1">
                  Title (optional)
                </label>
                <input
                  type="text"
                  maxLength={VALIDATION_RULES.PACKET_TITLE_MAX}
                  value={linkTitleInput}
                  onChange={(e) => setLinkTitleInput(e.target.value)}
                  placeholder="e.g. Project Demo, Meeting Link"
                  className="w-full px-3 py-2 text-xs bg-[#F8FAF9] border border-neutral-300 rounded-lg focus:outline-none focus:border-[#008069]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 mb-1">
                  Note (optional)
                </label>
                <input
                  type="text"
                  maxLength={VALIDATION_RULES.PACKET_VALUE_MAX}
                  value={linkNoteInput}
                  onChange={(e) => setLinkNoteInput(e.target.value)}
                  placeholder="Short description for the receiver"
                  className="w-full px-3 py-2 text-xs bg-[#F8FAF9] border border-neutral-300 rounded-lg focus:outline-none focus:border-[#008069]"
                />
              </div>

              {linkError && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">
                  {linkError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowLinkComposer(false)}
                  className="px-4 py-2 text-xs font-semibold text-neutral-700 bg-neutral-100 hover:bg-neutral-200 rounded-lg cursor-pointer transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={sendingLink || !linkUrlInput.trim()}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#008069] hover:bg-[#006D59] rounded-lg cursor-pointer transition-colors inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>{sendingLink ? 'Sending...' : 'Send Link'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Right Click Message Context Menu */}
      {contextMenu && (activePartner || activeGroup) && profile && (
        <div
          ref={contextMenuRef}
          style={{ top: contextMenu.y, left: contextMenu.x }}
          className="fixed z-50 w-[272px] max-h-[calc(100dvh-20px)] overflow-y-auto bg-white rounded-2xl shadow-2xl border border-neutral-200 py-1.5 text-xs select-none animate-in fade-in zoom-in-95 duration-100"
        >
          {/* Reaction Buttons + Device Emoji Picker Toggle */}
          <div className="px-2 py-2 mb-1 border-b border-neutral-100 bg-[#F8FAF9] rounded-t-xl space-y-2">
            <div className="flex items-center justify-between gap-0.5">
              {QUICK_REACTION_EMOJIS.map((emoji) => {
                const isCurrentReaction =
                  contextMenu.message.reactions?.[profile.uid] === emoji;
                return (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => handleReactionClick(contextMenu.message, emoji)}
                    className={`w-8 h-8 rounded-full flex items-center justify-center text-lg transition-transform hover:scale-125 cursor-pointer ${
                      isCurrentReaction
                        ? 'bg-[#008069]/20 ring-2 ring-[#008069]'
                        : 'hover:bg-neutral-200/60'
                    }`}
                    title={`React ${emoji}`}
                  >
                    {emoji}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  setShowCustomEmojiPicker((prev) => {
                    const next = !prev;
                    if (next) {
                      window.setTimeout(() => customEmojiInputRef.current?.focus(), 0);
                    }
                    return next;
                  });
                }}
                aria-label="Pick any emoji from your device"
                title="More emojis / device keyboard"
                className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  showCustomEmojiPicker
                    ? 'bg-[#008069] text-white'
                    : 'bg-neutral-200/70 hover:bg-neutral-300/80 text-neutral-700'
                }`}
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            {showCustomEmojiPicker && (
              <div className="pt-1.5 border-t border-neutral-200/80 space-y-2">
                <input
                  ref={customEmojiInputRef}
                  type="text"
                  value={customEmojiInput}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCustomEmojiInput(val);
                    const picked = extractFirstEmojiGrapheme(val);
                    if (picked) {
                      handleReactionClick(contextMenu.message, picked);
                    }
                  }}
                  placeholder="Tap & pick any device emoji..."
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-neutral-300 rounded-lg focus:outline-none focus:border-[#008069]"
                />
                <div className="grid grid-cols-6 gap-1 max-h-28 overflow-y-auto">
                  {EXTRA_REACTION_EMOJIS.map((emoji) => {
                    const isCurrentReaction =
                      contextMenu.message.reactions?.[profile.uid] === emoji;
                    return (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => handleReactionClick(contextMenu.message, emoji)}
                        className={`w-8 h-8 rounded-lg flex items-center justify-center text-base transition-transform hover:scale-110 cursor-pointer ${
                          isCurrentReaction
                            ? 'bg-[#008069]/20 ring-1 ring-[#008069]'
                            : 'hover:bg-neutral-200/70'
                        }`}
                        title={`React ${emoji}`}
                      >
                        {emoji}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setReplyTo({
                text: contextMenu.message.text,
                senderName:
                  contextMenu.message.senderId === profile.uid
                    ? 'You'
                    : activeGroup
                      ? (contextMenu.message as GroupMessage).senderName || 'Member'
                      : activePartner?.displayName || 'User',
              });
              setEditingMessage(null);
              setContextMenu(null);
            }}
            className="w-full px-3.5 py-2 text-left text-neutral-700 hover:bg-[#F5F6F6] flex items-center gap-2.5 cursor-pointer transition-colors"
          >
            <Reply className="w-4 h-4 text-neutral-500" />
            <span>Reply</span>
          </button>

          {canEditMessage(contextMenu.message) && (
            <button
              type="button"
              onClick={() => startEditingMessage(contextMenu.message)}
              className="w-full px-3.5 py-2 text-left text-neutral-700 hover:bg-[#F5F6F6] flex items-center gap-2.5 cursor-pointer transition-colors"
            >
              <Pencil className="w-4 h-4 text-[#008069]" />
              <span>Edit Message</span>
            </button>
          )}

          {!contextMenu.message.isDeletedForEveryone && (
            <button
              type="button"
              onClick={() =>
                isMessageActivelyPinned(contextMenu.message, pinNowMs)
                  ? handleUnpinMessage(contextMenu.message)
                  : openPinDurationModal(contextMenu.message)
              }
              className="w-full px-3.5 py-2 text-left text-neutral-700 hover:bg-[#F5F6F6] flex items-center gap-2.5 cursor-pointer transition-colors"
            >
              {isMessageActivelyPinned(contextMenu.message, pinNowMs) ? (
                <>
                  <PinOff className="w-4 h-4 text-red-500" />
                  <span>Unpin Message</span>
                </>
              ) : (
                <>
                  <Pin className="w-4 h-4 text-[#008069]" />
                  <span>Pin Message</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              navigator.clipboard.writeText(contextMenu.message.text);
              setContextMenu(null);
              showToast('Copied message to clipboard');
            }}
            className="w-full px-3.5 py-2 text-left text-neutral-700 hover:bg-[#F5F6F6] flex items-center gap-2.5 cursor-pointer transition-colors"
          >
            <Copy className="w-4 h-4 text-neutral-500" />
            <span>Copy Text</span>
          </button>

          {activeChat && (
            <button
              type="button"
              onClick={() => {
                if (activeChat) {
                  toggleMessageStar(activeChat.chatId, contextMenu.message as ChatMessage, profile.uid);
                }
                setContextMenu(null);
              }}
              className="w-full px-3.5 py-2 text-left text-neutral-700 hover:bg-[#F5F6F6] flex items-center gap-2.5 cursor-pointer transition-colors"
            >
              <Star className="w-4 h-4 text-neutral-500" />
              <span>
                {(contextMenu.message.senderId === profile.uid
                  ? (contextMenu.message as ChatMessage).starredBySender
                  : (contextMenu.message as ChatMessage).starredByRecipient)
                  ? 'Unstar Message'
                  : 'Star Message'}
              </span>
            </button>
          )}

          <div className="my-1 border-t border-neutral-100" />

          {/* Delete Options */}
          <button
            type="button"
            onClick={() => {
              setDeleteTarget({ message: contextMenu.message, mode: 'me' });
              setContextMenu(null);
            }}
            className="w-full px-3.5 py-2 text-left text-neutral-700 hover:bg-neutral-100 flex items-center gap-2.5 cursor-pointer transition-colors"
          >
            <Trash2 className="w-4 h-4 text-neutral-500" />
            <span>Delete for me</span>
          </button>

          {contextMenu.message.senderId === profile.uid && !contextMenu.message.isDeletedForEveryone && (
            <button
              type="button"
              onClick={() => {
                setDeleteTarget({ message: contextMenu.message, mode: 'everyone' });
                setContextMenu(null);
              }}
              className="w-full px-3.5 py-2 text-left text-red-600 hover:bg-red-50 flex items-center gap-2.5 cursor-pointer transition-colors"
            >
              <Trash2 className="w-4 h-4 text-red-500" />
              <span>Delete for everyone</span>
            </button>
          )}
        </div>
      )}

      {/* Pin Duration Modal (1 hr / 24 hrs / Never) */}
      {pinModalMessage && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-2xl border border-neutral-200 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-[#E6F3F0] flex items-center justify-center text-[#008069] shrink-0">
                <Pin className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-[#111B21]">
                  Choose how long your pin lasts
                </h3>
                <p className="text-xs text-neutral-500">
                  Pinned messages stay displayed at the top of the chat.
                </p>
              </div>
            </div>

            <div className="space-y-2">
              {[
                { value: '1h' as PinDuration, label: '1 hour', desc: 'Automatically unpins after 1 hour' },
                { value: '24h' as PinDuration, label: '24 hours', desc: 'Automatically unpins after 24 hours' },
                { value: 'never' as PinDuration, label: 'Never (Always pinned)', desc: 'Stays pinned until you unpin it' },
              ].map((opt) => (
                <label
                  key={opt.value}
                  className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                    pinDurationChoice === opt.value
                      ? 'bg-[#E6F3F0]/60 border-[#008069]'
                      : 'bg-neutral-50 border-neutral-200 hover:bg-neutral-100'
                  }`}
                >
                  <input
                    type="radio"
                    name="pinDuration"
                    value={opt.value}
                    checked={pinDurationChoice === opt.value}
                    onChange={() => setPinDurationChoice(opt.value)}
                    className="mt-0.5 accent-[#008069]"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#111B21]">{opt.label}</p>
                    <p className="text-[11px] text-neutral-500">{opt.desc}</p>
                  </div>
                </label>
              ))}
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={pinBusy}
                onClick={() => setPinModalMessage(null)}
                className="px-4 py-2 text-xs font-semibold text-neutral-700 bg-neutral-100 hover:bg-neutral-200 rounded-lg cursor-pointer transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={pinBusy}
                onClick={handleConfirmPinMessage}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#008069] hover:bg-[#006D59] rounded-lg cursor-pointer transition-colors inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Pin className="w-3.5 h-3.5" />
                <span>{pinBusy ? 'Pinning...' : 'Pin Message'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Message Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-2xl border border-neutral-200 space-y-4">
            <div className="w-10 h-10 rounded-full bg-red-100 flex items-center justify-center text-red-600">
              <Trash2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#111B21]">
                {deleteTarget.mode === 'everyone'
                  ? 'Delete message for everyone?'
                  : 'Delete message for you?'}
              </h3>
              <p className="mt-1 text-xs text-neutral-500 leading-relaxed">
                {deleteTarget.mode === 'everyone'
                  ? 'This message will be deleted for all participants in this conversation.'
                  : 'This message will be removed from your view on this device. Other participants will still be able to see it.'}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-xs font-semibold text-neutral-700 bg-neutral-100 hover:bg-neutral-200 rounded-lg cursor-pointer transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteMessage}
                className="px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg cursor-pointer transition-colors inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>
                  {deleteTarget.mode === 'everyone' ? 'Delete for everyone' : 'Delete for me'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Clear Chat Confirmation Modal */}
      {showClearModal && (activePartner || activeGroup) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-2xl border border-neutral-200 space-y-4">
            <div className="w-10 h-10 rounded-full bg-red-100 flex items-center justify-center text-red-600">
              <Trash2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#111B21]">Clear this chat?</h3>
              <p className="mt-1 text-xs text-neutral-500 leading-relaxed">
                Are you sure you want to clear messages in this chat with{' '}
                <span className="font-semibold text-[#111B21]">{activeGroup ? activeGroup.name : activePartner?.displayName}</span>?
                This will remove all current messages from your view.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowClearModal(false)}
                className="px-4 py-2 text-xs font-semibold text-neutral-700 bg-neutral-100 hover:bg-neutral-200 rounded-lg cursor-pointer transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmClearChat}
                className="px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg cursor-pointer transition-colors inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear Chat</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Block / Unblock User Confirmation Modal */}
      {blockTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-2xl border border-neutral-200 space-y-4">
            <div
              className={`w-10 h-10 rounded-full flex items-center justify-center ${
                blockTarget.isBlocked
                  ? 'bg-emerald-100 text-[#008069]'
                  : 'bg-red-100 text-red-600'
              }`}
            >
              <Ban className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#111B21]">
                {blockTarget.isBlocked
                  ? `Unblock ${blockTarget.displayName}?`
                  : `Block ${blockTarget.displayName}?`}
              </h3>
              <p className="mt-1 text-xs text-neutral-500 leading-relaxed">
                {blockTarget.isBlocked
                  ? `You and ${blockTarget.displayName} (@${blockTarget.handle}) will be able to message and call each other again.`
                  : `Blocked contacts (@${blockTarget.handle}) will no longer be able to call you or send you messages. You can unblock them anytime from Chat Options or Settings.`}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={blockingBusy}
                onClick={() => setBlockTarget(null)}
                className="px-4 py-2 text-xs font-semibold text-neutral-700 bg-neutral-100 hover:bg-neutral-200 rounded-lg cursor-pointer transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={blockingBusy}
                onClick={handleConfirmBlockToggle}
                className={`px-4 py-2 text-xs font-semibold text-white rounded-lg cursor-pointer transition-colors inline-flex items-center gap-1.5 disabled:opacity-50 ${
                  blockTarget.isBlocked
                    ? 'bg-[#008069] hover:bg-[#006D59]'
                    : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                <Ban className="w-3.5 h-3.5" />
                <span>
                  {blockingBusy
                    ? 'Updating...'
                    : blockTarget.isBlocked
                      ? 'Unblock'
                      : 'Block'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Universal Floating Toast */}
      {toastNotice && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2 bg-[#111B21]/95 text-white text-xs font-medium rounded-full shadow-lg flex items-center gap-2 backdrop-blur-xs transition-all pointer-events-none">
          <Check className="w-3.5 h-3.5 text-[#00A884]" />
          <span>{toastNotice}</span>
        </div>
      )}

      {/* WebRTC Incoming Call Dialog */}
      {incomingCall && (
        <IncomingCallModal
          incomingCall={incomingCall}
          onAccept={handleAcceptIncomingCall}
          onDecline={handleDeclineIncomingCall}
        />
      )}

      {/* WebRTC Active Call Stage & Overlay */}
      {activeCallState && (
        <ActiveCallOverlay
          callState={activeCallState}
          onEndCall={handleEndActiveCall}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <WorkspaceApp />
    </ErrorBoundary>
  );
}
