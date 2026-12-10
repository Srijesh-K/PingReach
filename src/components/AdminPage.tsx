import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { User, signInWithPopup } from 'firebase/auth';
import { collection, getDocs, limit, query, Timestamp } from 'firebase/firestore';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Globe,
  History,
  Info,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  Megaphone,
  MessageSquare,
  Monitor,
  Pencil,
  PhoneCall,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Smartphone,
  Terminal,
  Trash2,
  Unlock,
  UserCheck,
  UserPlus,
  Users,
  Video,
  X,
  XCircle,
} from 'lucide-react';
import { auth, db, googleProvider } from '../firebase';
import {
  AdminDashboardSnapshot,
  AdminDeletedMessageRecord,
  AdminUserRecord,
  clearSystemBroadcast,
  ensureAdminFirestoreSession,
  loadAllAdminData,
  publishSystemBroadcast,
  revokeAdminFirestoreSession,
  subscribeAdminDirectMessages,
  subscribeAdminGroupMessages,
  tsToMillis,
  writeAdminAuditLog,
} from '../services/adminService';
import { lookupPersonByIdentifier } from '../services/chatService';
import {
  AVATAR_PALETTE,
  AdminAuditEntry,
  ChatMessage,
  DirectChat,
  DirectoryEntry,
  GroupChat,
  GroupMessage,
  LoginEventType,
  PublicProfile,
  SystemBroadcast,
  VALIDATION_RULES,
} from '../types/chat';
import { DataPacketCard } from './DataPacketCard';
import { VoiceNotePlayer } from './VoiceNotePlayer';

interface AdminPageProps {
  onNavigateHome: () => void;
  currentUser?: PublicProfile | null;
  firebaseUser?: User | null;
  onSelectUserForChat?: (user: DirectoryEntry) => void;
}

type AdminTab =
  | 'overview'
  | 'conversations'
  | 'deleted'
  | 'users'
  | 'calls'
  | 'broadcast'
  | 'logs';

type ConversationSelection =
  | { scope: 'direct'; id: string }
  | { scope: 'group'; id: string }
  | null;

const ADMIN_SECRET_CODE = 'admin@123';
const ADMIN_STORAGE_KEY = 'pingreach_admin_authenticated';
const BROADCAST_STORAGE_KEY = 'pingreach_system_announcement';

function formatFullDateTime(ts?: Timestamp | string | null): string {
  if (!ts) return '—';
  let date: Date | null = null;
  if (typeof ts === 'string') {
    const parsed = new Date(ts);
    if (!Number.isNaN(parsed.getTime())) date = parsed;
  } else if (typeof ts.toDate === 'function') {
    date = ts.toDate();
  } else if (typeof (ts as unknown as { seconds?: number }).seconds === 'number') {
    date = new Date((ts as unknown as { seconds: number }).seconds * 1000);
  }
  if (!date) return '—';
  return date.toLocaleString([], {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatRelativeTime(ts?: Timestamp | string | null): string {
  let ms = 0;
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    if (!Number.isNaN(parsed)) ms = parsed;
  } else {
    ms = tsToMillis(ts);
  }
  if (!ms) return 'Never';
  const diffSec = Math.floor((Date.now() - ms) / 1000);
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return formatFullDateTime(ts);
}

function formatEventLabel(eventType: LoginEventType): {
  label: string;
  classes: string;
} {
  switch (eventType) {
    case 'signup':
      return {
        label: 'SIGNUP',
        classes: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
      };
    case 'login':
      return {
        label: 'LOGIN',
        classes: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40',
      };
    case 'logout':
      return {
        label: 'LOGOUT',
        classes: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
      };
    default:
      return {
        label: 'APP OPEN',
        classes: 'bg-slate-500/15 text-slate-300 border-slate-500/40',
      };
  }
}

export function AdminPage({
  onNavigateHome,
  currentUser,
  firebaseUser: propFirebaseUser,
  onSelectUserForChat,
}: AdminPageProps) {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => {
    return sessionStorage.getItem(ADMIN_STORAGE_KEY) === 'true';
  });
  const [passcodeInput, setPasscodeInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [liveFirebaseUser, setLiveFirebaseUser] = useState<User | null>(
    () => propFirebaseUser ?? auth.currentUser
  );

  useEffect(() => {
    setLiveFirebaseUser(propFirebaseUser ?? auth.currentUser);
  }, [propFirebaseUser]);

  // Firestore Admin Dashboard Snapshot
  const [snapshot, setSnapshot] = useState<AdminDashboardSnapshot | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [sessionState, setSessionState] = useState<{
    connected: boolean;
    needsAuth: boolean;
    error?: string;
  }>({ connected: false, needsAuth: !auth.currentUser });

  // Conversation Inspector state
  const [convSearch, setConvSearch] = useState('');
  const [convFilter, setConvFilter] = useState<'all' | 'direct' | 'group' | 'has_deleted'>('all');
  const [selectedConv, setSelectedConv] = useState<ConversationSelection>(null);
  const [liveDirectMessages, setLiveDirectMessages] = useState<ChatMessage[] | null>(null);
  const [liveGroupMessages, setLiveGroupMessages] = useState<GroupMessage[] | null>(null);
  const [transcriptSearch, setTranscriptSearch] = useState('');
  const [transcriptFilter, setTranscriptFilter] = useState<'all' | 'deleted' | 'edited' | 'media'>(
    'all'
  );
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);

  // Deleted Vault state
  const [deletedSearch, setDeletedSearch] = useState('');
  const [deletedFilter, setDeletedFilter] = useState<'all' | 'everyone' | 'for_me'>('all');

  // Users & Login History state
  const [usersSubTab, setUsersSubTab] = useState<'users' | 'logins'>('users');
  const [userSearch, setUserSearch] = useState('');
  const [loginEventFilter, setLoginEventFilter] = useState<'all' | LoginEventType>('all');
  const [selectedUserDossier, setSelectedUserDossier] = useState<AdminUserRecord | null>(null);

  // Directory Lookup state
  const [lookupQuery, setLookupQuery] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupResult, setLookupResult] = useState<DirectoryEntry | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Broadcast state
  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastMessage, setBroadcastMessage] = useState('');
  const [broadcastLevel, setBroadcastLevel] = useState<'info' | 'warning' | 'critical'>('info');
  const [activeBroadcast, setActiveBroadcast] = useState<SystemBroadcast | null>(() => {
    try {
      const stored = localStorage.getItem(BROADCAST_STORAGE_KEY);
      return stored ? (JSON.parse(stored) as SystemBroadcast) : null;
    } catch {
      return null;
    }
  });
  const [broadcastSavedFeedback, setBroadcastSavedFeedback] = useState(false);

  // Health check state
  const [testingConnection, setTestingConnection] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [connectionMessage, setConnectionMessage] = useState('');

  // Local + Firestore Audit logs
  const [localAuditLogs, setLocalAuditLogs] = useState<AdminAuditEntry[]>(() => [
    {
      id: 'boot-1',
      timestamp: new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
      action: 'Admin Command Center initialized',
      type: 'system',
    },
  ]);

  const recordAudit = useCallback(async (action: string, type: AdminAuditEntry['type']) => {
    const entry = await writeAdminAuditLog(action, type);
    setLocalAuditLogs((prev) => [entry, ...prev.slice(0, 99)]);
  }, []);

  const syncAllAdminData = useCallback(async () => {
    setLoadingData(true);
    try {
      const sessionRes = await ensureAdminFirestoreSession(ADMIN_SECRET_CODE);
      setSessionState(sessionRes);
      if (sessionRes.connected) {
        const data = await loadAllAdminData();
        setSnapshot(data);
      }
    } finally {
      setLoadingData(false);
    }
  }, []);

  // Automatically connect Firestore admin session & load data when unlocked and signed in
  useEffect(() => {
    if (!isAuthenticated) return;
    syncAllAdminData();
  }, [isAuthenticated, liveFirebaseUser?.uid, syncAllAdminData]);

  // Live listener on the selected conversation's messages
  useEffect(() => {
    if (!isAuthenticated || !sessionState.connected || !selectedConv) {
      setLiveDirectMessages(null);
      setLiveGroupMessages(null);
      return;
    }

    if (selectedConv.scope === 'direct') {
      setLiveGroupMessages(null);
      return subscribeAdminDirectMessages(selectedConv.id, (msgs) => {
        setLiveDirectMessages(msgs);
      });
    }

    setLiveDirectMessages(null);
    return subscribeAdminGroupMessages(selectedConv.id, (msgs) => {
      setLiveGroupMessages(msgs);
    });
  }, [isAuthenticated, sessionState.connected, selectedConv]);

  const handleConnectGoogleForAdmin = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      setLiveFirebaseUser(cred.user);
      if (isAuthenticated) {
        await recordAudit(`Firebase admin auth connected (${cred.user.email})`, 'auth');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setAuthError(`Google sign-in failed: ${msg}`);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (passcodeInput === ADMIN_SECRET_CODE) {
      setIsAuthenticated(true);
      sessionStorage.setItem(ADMIN_STORAGE_KEY, 'true');
      setAuthError(null);
      setPasscodeInput('');
      await recordAudit('Admin Command Center unlocked via passcode verification', 'auth');
    } else {
      setAuthError('Access denied: Invalid admin passcode. Please verify your credentials.');
      await recordAudit('Failed admin unlock attempt with invalid passcode', 'auth');
    }
  };

  const handleLogout = async () => {
    await recordAudit('Admin console locked by operator', 'auth');
    await revokeAdminFirestoreSession();
    setIsAuthenticated(false);
    sessionStorage.removeItem(ADMIN_STORAGE_KEY);
    setPasscodeInput('');
    setAuthError(null);
    setSnapshot(null);
    setSelectedConv(null);
  };

  const handleCopyText = (key: string, value: string) => {
    navigator.clipboard?.writeText(value);
    setCopiedId(key);
    window.setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 1800);
  };

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lookupQuery.trim()) return;

    setLookupLoading(true);
    setLookupError(null);
    setLookupResult(null);

    try {
      const result = await lookupPersonByIdentifier(lookupQuery);
      if (result) {
        setLookupResult(result);
        await recordAudit(
          `Directory lookup found @${result.handle} (${result.uid.slice(0, 8)}...)`,
          'lookup'
        );
      } else {
        setLookupError(`No registered user found matching "${lookupQuery.trim()}".`);
        await recordAudit(`Directory lookup yielded 0 records for "${lookupQuery.trim()}"`, 'lookup');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setLookupError(`Directory search error: ${msg}`);
      await recordAudit(`Directory search failure: ${msg}`, 'lookup');
    } finally {
      setLookupLoading(false);
    }
  };

  const handleSaveBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!broadcastTitle.trim() || !broadcastMessage.trim()) return;

    const payload: SystemBroadcast = {
      title: broadcastTitle.trim(),
      message: broadcastMessage.trim(),
      level: broadcastLevel,
      publishedAt: new Date().toISOString(),
      publishedBy: liveFirebaseUser?.email || currentUser?.handle || 'Admin',
    };

    try {
      await publishSystemBroadcast(payload);
      setActiveBroadcast(payload);
      setBroadcastTitle('');
      setBroadcastMessage('');
      setBroadcastSavedFeedback(true);
      setTimeout(() => setBroadcastSavedFeedback(false), 3000);
      await recordAudit(`System broadcast published: "${payload.title}" (${payload.level})`, 'broadcast');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setConnectionStatus('error');
      setConnectionMessage(`Broadcast sync warning: ${msg}`);
    }
  };

  const handleClearBroadcast = async () => {
    await clearSystemBroadcast();
    setActiveBroadcast(null);
    await recordAudit('System broadcast dismissed by admin', 'broadcast');
  };

  const handleTestConnection = async () => {
    setTestingConnection(true);
    setConnectionStatus('idle');
    setConnectionMessage('');

    try {
      const q = query(collection(db, 'userTelemetry'), limit(1));
      await getDocs(q);
      setConnectionStatus('success');
      setConnectionMessage('Cloud Firestore live admin connection & rules verified successfully.');
      await recordAudit('Database & admin rules diagnostic passed', 'system');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setConnectionStatus('error');
      setConnectionMessage(`Firestore ping failed: ${msg}`);
      await recordAudit(`Database diagnostic failed: ${msg}`, 'system');
    } finally {
      setTestingConnection(false);
    }
  };

  const userByUid = useMemo(() => {
    const map = new Map<string, AdminUserRecord>();
    for (const u of snapshot?.users || []) {
      map.set(u.uid, u);
    }
    return map;
  }, [snapshot?.users]);

  const resolveUserLabel = useCallback(
    (uid?: string, fallbackName?: string) => {
      if (!uid) return fallbackName || 'Unknown User';
      const u = userByUid.get(uid);
      if (u) return `${u.displayName} (@${u.handle})`;
      return fallbackName || uid.slice(0, 10);
    },
    [userByUid]
  );

  // Unified conversations list (1-to-1 + Groups)
  const unifiedConversations = useMemo(() => {
    if (!snapshot) return [];
    const items: Array<{
      scope: 'direct' | 'group';
      id: string;
      title: string;
      subtitle: string;
      preview: string;
      updatedAt: Timestamp | null;
      messageCount: number;
      deletedCount: number;
      editedCount: number;
      avatarA: { label: string; color: string };
      avatarB?: { label: string; color: string };
      rawDirect?: DirectChat;
      rawGroup?: GroupChat;
      searchBlob: string;
    }> = [];

    for (const c of snapshot.chats) {
      const msgs = snapshot.chatMessagesMap[c.chatId] || [];
      const deletedCount = msgs.filter(
        (m) => m.isDeletedForEveryone || (m.deletedFor && m.deletedFor.length > 0)
      ).length;
      const editedCount = msgs.filter((m) => m.isEdited).length;
      items.push({
        scope: 'direct',
        id: c.chatId,
        title: `${c.userOneName} ↔ ${c.userTwoName}`,
        subtitle: `@${c.userOneHandle} ↔ @${c.userTwoHandle}`,
        preview: c.lastMessagePreview || 'No messages yet',
        updatedAt: c.updatedAt,
        messageCount: msgs.length,
        deletedCount,
        editedCount,
        avatarA: { label: c.userOneName.slice(0, 2).toUpperCase(), color: c.userOneColor },
        avatarB: { label: c.userTwoName.slice(0, 2).toUpperCase(), color: c.userTwoColor },
        rawDirect: c,
        searchBlob: `${c.userOneName} ${c.userTwoName} ${c.userOneHandle} ${c.userTwoHandle} ${c.userOneId} ${c.userTwoId} ${c.lastMessagePreview}`.toLowerCase(),
      });
    }

    for (const g of snapshot.groups) {
      const msgs = snapshot.groupMessagesMap[g.groupId] || [];
      const deletedCount = msgs.filter(
        (m) => m.isDeletedForEveryone || (m.deletedFor && m.deletedFor.length > 0)
      ).length;
      const editedCount = msgs.filter((m) => m.isEdited).length;
      const memberNames = Object.values(g.memberNames || {}).join(' ');
      items.push({
        scope: 'group',
        id: g.groupId,
        title: g.name,
        subtitle: `Group · ${g.memberIds.length} members`,
        preview: g.lastMessagePreview || 'Group created',
        updatedAt: g.updatedAt,
        messageCount: msgs.length,
        deletedCount,
        editedCount,
        avatarA: { label: g.name.slice(0, 2).toUpperCase(), color: g.avatarColor || '#008069' },
        rawGroup: g,
        searchBlob: `${g.name} ${g.description} ${memberNames} ${g.groupId} ${g.lastMessagePreview}`.toLowerCase(),
      });
    }

    items.sort((a, b) => tsToMillis(b.updatedAt) - tsToMillis(a.updatedAt));

    const q = convSearch.trim().toLowerCase();
    return items.filter((item) => {
      if (convFilter === 'direct' && item.scope !== 'direct') return false;
      if (convFilter === 'group' && item.scope !== 'group') return false;
      if (convFilter === 'has_deleted' && item.deletedCount === 0) return false;
      if (!q) return true;
      return item.searchBlob.includes(q);
    });
  }, [snapshot, convSearch, convFilter]);

  const activeConvMeta = useMemo(() => {
    if (!selectedConv) return null;
    return unifiedConversations.find(
      (c) => c.scope === selectedConv.scope && c.id === selectedConv.id
    ) || null;
  }, [selectedConv, unifiedConversations]);

  const activeTranscriptMessages = useMemo(() => {
    if (!selectedConv) return [];
    const baseList: Array<ChatMessage | GroupMessage> =
      selectedConv.scope === 'direct'
        ? liveDirectMessages ?? snapshot?.chatMessagesMap[selectedConv.id] ?? []
        : liveGroupMessages ?? snapshot?.groupMessagesMap[selectedConv.id] ?? [];

    const q = transcriptSearch.trim().toLowerCase();
    return baseList.filter((m) => {
      const isDeleted = Boolean(m.isDeletedForEveryone || (m.deletedFor && m.deletedFor.length > 0));
      if (transcriptFilter === 'deleted' && !isDeleted) return false;
      if (transcriptFilter === 'edited' && !m.isEdited) return false;
      if (transcriptFilter === 'media' && m.kind === 'text') return false;
      if (!q) return true;
      return (
        m.text.toLowerCase().includes(q) ||
        (m.originalText?.toLowerCase().includes(q) ?? false) ||
        (m.deletedText?.toLowerCase().includes(q) ?? false) ||
        m.senderName.toLowerCase().includes(q) ||
        (m.dataPacket?.title?.toLowerCase().includes(q) ?? false) ||
        (m.dataPacket?.payloadBody?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [
    selectedConv,
    liveDirectMessages,
    liveGroupMessages,
    snapshot,
    transcriptSearch,
    transcriptFilter,
  ]);

  const totalMessagesCount = useMemo(() => {
    if (!snapshot) return 0;
    const direct = Object.values(snapshot.chatMessagesMap).reduce((s, list) => s + list.length, 0);
    const group = Object.values(snapshot.groupMessagesMap).reduce((s, list) => s + list.length, 0);
    return direct + group;
  }, [snapshot]);

  const filteredDeletedMessages = useMemo(() => {
    const list = snapshot?.deletedMessages || [];
    const q = deletedSearch.trim().toLowerCase();
    return list.filter((item) => {
      if (deletedFilter === 'everyone' && !item.isDeletedForEveryone) return false;
      if (deletedFilter === 'for_me' && item.deletedForUids.length === 0) return false;
      if (!q) return true;
      return (
        item.recoveredText.toLowerCase().includes(q) ||
        item.senderName.toLowerCase().includes(q) ||
        (item.recipientName?.toLowerCase().includes(q) ?? false) ||
        item.conversationTitle.toLowerCase().includes(q)
      );
    });
  }, [snapshot?.deletedMessages, deletedSearch, deletedFilter]);

  const filteredUsers = useMemo(() => {
    const list = snapshot?.users || [];
    const q = userSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (u) =>
        u.displayName.toLowerCase().includes(q) ||
        u.handle.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q) ||
        u.lastDevice.toLowerCase().includes(q) ||
        u.lastTimezone.toLowerCase().includes(q)
    );
  }, [snapshot?.users, userSearch]);

  const filteredLoginLogs = useMemo(() => {
    const list = snapshot?.loginLogs || [];
    const q = userSearch.trim().toLowerCase();
    return list.filter((log) => {
      if (loginEventFilter !== 'all' && log.eventType !== loginEventFilter) return false;
      if (!q) return true;
      return (
        log.displayName.toLowerCase().includes(q) ||
        log.handle.toLowerCase().includes(q) ||
        log.email.toLowerCase().includes(q) ||
        log.deviceSummary.toLowerCase().includes(q) ||
        log.timezone.toLowerCase().includes(q) ||
        log.provider.toLowerCase().includes(q)
      );
    });
  }, [snapshot?.loginLogs, userSearch, loginEventFilter]);

  const combinedAuditLogs = useMemo(() => {
    const remote = snapshot?.auditLogs || [];
    const merged = [...localAuditLogs, ...remote];
    const seen = new Set<string>();
    return merged.filter((item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
  }, [localAuditLogs, snapshot?.auditLogs]);

  const jumpToConversation = async (
    scope: 'direct' | 'group',
    conversationId: string,
    messageId?: string
  ) => {
    setActiveTab('conversations');
    setSelectedConv({ scope, id: conversationId });
    setTranscriptFilter('all');
    setTranscriptSearch('');
    setHighlightedMsgId(messageId || null);
    await recordAudit(`Inspected ${scope} conversation ${conversationId}`, 'surveillance');
  };

  const handleExportTranscript = () => {
    if (!activeConvMeta || activeTranscriptMessages.length === 0) return;
    const lines = [
      `PingReach Admin Transcript Export`,
      `Conversation: ${activeConvMeta.title} (${activeConvMeta.subtitle})`,
      `ID: ${activeConvMeta.id}`,
      `Exported At: ${new Date().toISOString()}`,
      `Total Messages: ${activeTranscriptMessages.length}`,
      '='.repeat(72),
      '',
    ];

    for (const m of activeTranscriptMessages) {
      const sentTime = formatFullDateTime(m.createdAt);
      const isEveryone = Boolean(m.isDeletedForEveryone);
      const deletedFor = m.deletedFor || [];
      const flags: string[] = [];
      if (isEveryone) flags.push('DELETED FOR EVERYONE');
      if (deletedFor.length > 0) {
        flags.push(`DELETED FOR ME BY: ${deletedFor.map((u) => resolveUserLabel(u)).join(', ')}`);
      }
      if (m.isEdited) flags.push('EDITED');

      lines.push(
        `[${sentTime}] ${m.senderName} (${m.senderId})${flags.length ? ` [${flags.join(' | ')}]` : ''}`
      );
      if (isEveryone) {
        lines.push(`  Current Display: ${m.text}`);
        lines.push(`  Recovered Original: ${m.deletedText || m.originalText || '(not preserved)'}`);
      } else {
        lines.push(`  Message: ${m.text}`);
        if (m.isEdited && m.originalText && m.originalText !== m.text) {
          lines.push(`  Original Before Edit: ${m.originalText}`);
        }
      }
      if (m.dataPacket) {
        lines.push(`  Attachment/Packet: ${JSON.stringify(m.dataPacket)}`);
      }
      lines.push('');
    }

    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `admin-transcript-${activeConvMeta.id}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // =========================================================================
  // PASSCODE LOCKSCREEN
  // =========================================================================
  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-[#0b141a] text-[#e9edef] flex flex-col justify-center items-center p-4">
        <div className="w-full max-w-md bg-[#111b21] border border-[#222e35] rounded-2xl p-8 shadow-2xl relative overflow-hidden">
          <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-[#00a884] via-[#008069] to-cyan-500" />

          <div className="flex flex-col items-center text-center mb-6">
            <div className="w-16 h-16 rounded-2xl bg-[#202c33] border border-[#00a884]/35 flex items-center justify-center text-[#00a884] shadow-lg mb-4">
              <ShieldAlert className="w-8 h-8" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-[#e9edef]">
              PingReach Command Center
            </h1>
            <p className="text-xs text-[#8696a0] mt-1.5 flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-[#00a884]" />
              Conversations, Deleted Vault &amp; Login Telemetry
            </p>
          </div>

          {/* Firebase Auth Status Pill */}
          <div className="mb-5 p-3 rounded-xl bg-[#182229] border border-[#2a3942] flex items-center justify-between gap-3">
            {liveFirebaseUser ? (
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-[#e9edef] truncate">
                    Firebase Connected
                  </p>
                  <p className="text-[10px] text-[#8696a0] truncate">{liveFirebaseUser.email}</p>
                </div>
              </div>
            ) : (
              <>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-amber-300">
                    Google Sign-In Needed for Live DB
                  </p>
                  <p className="text-[10px] text-[#8696a0]">
                    Connect any verified Google account
                  </p>
                </div>
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={handleConnectGoogleForAdmin}
                  className="px-2.5 py-1.5 bg-[#202c33] hover:bg-[#2a3942] text-[#00a884] border border-[#00a884]/40 rounded-lg text-[11px] font-semibold shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {authBusy ? 'Connecting...' : 'Sign In'}
                </button>
              </>
            )}
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#8696a0] uppercase tracking-wider mb-2">
                Admin Passcode
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[#8696a0]">
                  <KeyRound className="w-4 h-4" />
                </div>
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={passcodeInput}
                  onChange={(e) => {
                    setPasscodeInput(e.target.value);
                    if (authError) setAuthError(null);
                  }}
                  placeholder="Enter admin passcode"
                  autoFocus
                  className="w-full pl-10 pr-10 py-3 bg-[#202c33] border border-[#2a3942] focus:border-[#00a884] focus:outline-none rounded-xl text-sm text-[#e9edef] placeholder-[#8696a0] transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute inset-y-0 right-0 pr-3 flex items-center text-[#8696a0] hover:text-[#e9edef] transition-colors cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {authError && (
              <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-xs text-rose-300 flex items-start gap-2">
                <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{authError}</span>
              </div>
            )}

            <button
              type="submit"
              className="w-full py-3 px-4 bg-[#008069] hover:bg-[#00a884] active:scale-[0.99] text-white font-semibold rounded-xl text-sm transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer"
            >
              <Unlock className="w-4 h-4" />
              <span>Unlock Command Center</span>
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-[#222e35] flex items-center justify-between text-xs text-[#8696a0]">
            <button
              onClick={onNavigateHome}
              className="inline-flex items-center gap-1.5 text-[#8696a0] hover:text-[#00a884] transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Return to Messenger</span>
            </button>
            <span className="font-mono text-[11px] text-[#8696a0]/60">PingReach Admin v2.0</span>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // AUTHENTICATED ADMIN DASHBOARD
  // =========================================================================
  const onlineUsersCount = (snapshot?.users || []).filter((u) => u.isOnline).length;
  const deletedCount = snapshot?.deletedMessages.length || 0;

  return (
    <div className="min-h-screen bg-[#0b141a] text-[#e9edef] flex flex-col">
      {/* Top Header */}
      <header className="h-16 bg-[#111b21] border-b border-[#222e35] px-4 lg:px-6 flex items-center justify-between gap-3 shrink-0 sticky top-0 z-30">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#202c33] border border-[#00a884]/40 flex items-center justify-center text-[#00a884] shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="font-bold text-sm tracking-tight text-[#e9edef] truncate">
                PingReach Command Center
              </h1>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                  sessionState.connected
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                    : 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                }`}
              >
                {sessionState.connected ? 'Live DB Connected' : 'Auth / Rules Pending'}
              </span>
            </div>
            <p className="text-[11px] text-[#8696a0] truncate">
              {snapshot
                ? `${snapshot.users.length} users · ${snapshot.chats.length + snapshot.groups.length} chats · ${totalMessagesCount} msgs · ${deletedCount} deleted · Synced ${snapshot.fetchedAt.toLocaleTimeString()}`
                : 'Surveillance, Message Recovery & Session Telemetry'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={syncAllAdminData}
            disabled={loadingData}
            className="px-3 py-1.5 text-xs bg-[#202c33] hover:bg-[#2a3942] text-[#e9edef] border border-[#2a3942] rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#00a884] ${loadingData ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">{loadingData ? 'Syncing...' : 'Sync Data'}</span>
          </button>

          <button
            type="button"
            onClick={onNavigateHome}
            className="px-3 py-1.5 text-xs text-[#8696a0] hover:text-[#e9edef] hover:bg-[#202c33] rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Messenger</span>
          </button>

          <button
            type="button"
            onClick={handleLogout}
            className="px-3 py-1.5 text-xs bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Lock</span>
          </button>
        </div>
      </header>

      {/* Connection / Rules Action Banners */}
      {!liveFirebaseUser && (
        <div className="bg-amber-500/10 border-b border-amber-500/30 px-4 lg:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">Firebase Authentication Required to Query Live Database</p>
              <p className="text-[11px] text-amber-200/80">
                Sign in with your verified Google account to load all conversations, deleted messages, and user login logs.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={authBusy}
            onClick={handleConnectGoogleForAdmin}
            className="px-3.5 py-2 bg-[#008069] hover:bg-[#00a884] text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>{authBusy ? 'Connecting...' : 'Sign in with Google'}</span>
          </button>
        </div>
      )}

      {(sessionState.error || (snapshot && snapshot.permissionErrors.length > 0)) && (
        <div className="bg-rose-500/10 border-b border-rose-500/30 px-4 lg:px-6 py-3 flex items-start gap-2.5 text-xs text-rose-200">
          <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-semibold">Firestore Rules Update Required</p>
            <p className="text-[11px] text-rose-200/80">
              {sessionState.error ||
                `Permission denied on: ${snapshot?.permissionErrors.slice(0, 4).join(', ')}. Deploy the updated firestore.rules in Firebase Console so the Admin Command Center can read all chats, deleted messages, and login telemetry.`}
            </p>
          </div>
        </div>
      )}

      {/* Main Layout */}
      <div className="flex-1 max-w-[1600px] w-full mx-auto p-4 lg:p-6 flex flex-col lg:flex-row gap-5 min-h-0">
        {/* Sidebar Navigation */}
        <nav className="w-full lg:w-60 shrink-0 flex lg:flex-col gap-1.5 overflow-x-auto pb-1 lg:pb-0">
          {[
            { id: 'overview' as const, label: 'Overview & Pulse', icon: Activity },
            {
              id: 'conversations' as const,
              label: 'Chats & Messages',
              icon: MessageSquare,
              badge: snapshot ? snapshot.chats.length + snapshot.groups.length : undefined,
            },
            {
              id: 'deleted' as const,
              label: 'Deleted Vault',
              icon: Trash2,
              badge: deletedCount > 0 ? deletedCount : undefined,
              badgeTone: 'rose',
            },
            {
              id: 'users' as const,
              label: 'Users & Logins',
              icon: Users,
              badge: snapshot ? snapshot.users.length : undefined,
            },
            {
              id: 'calls' as const,
              label: 'Calls History',
              icon: PhoneCall,
              badge: snapshot?.calls.length || undefined,
            },
            { id: 'broadcast' as const, label: 'Broadcast & Lookup', icon: Megaphone },
            { id: 'logs' as const, label: 'Admin Audit Logs', icon: Terminal },
          ].map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`px-3.5 py-2.5 rounded-xl text-xs font-medium flex items-center justify-between gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-[#008069] text-white shadow-sm'
                    : 'bg-[#111b21] lg:bg-transparent text-[#8696a0] hover:bg-[#202c33] hover:text-[#e9edef] border border-[#222e35] lg:border-0'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {item.badge !== undefined && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                      isActive
                        ? 'bg-white/20 text-white'
                        : item.badgeTone === 'rose'
                          ? 'bg-rose-500/20 text-rose-300'
                          : 'bg-[#202c33] text-[#00a884]'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Main Panel */}
        <main className="flex-1 min-w-0">
          {/* =============================================================== */}
          {/* TAB 1: OVERVIEW & PULSE                                         */}
          {/* =============================================================== */}
          {activeTab === 'overview' && (
            <div className="space-y-6">
              {/* KPI Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('users');
                    setUsersSubTab('users');
                  }}
                  className="text-left bg-[#111b21] hover:border-[#00a884]/50 border border-[#222e35] p-4 rounded-2xl transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-[#8696a0]">Registered Users</span>
                    <Users className="w-4 h-4 text-[#00a884]" />
                  </div>
                  <div className="text-2xl font-bold text-[#e9edef] mt-2 tabular-nums">
                    {snapshot ? snapshot.users.length : '—'}
                  </div>
                  <div className="text-[11px] text-emerald-400 mt-1 flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                    <span>{onlineUsersCount} currently online</span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('conversations')}
                  className="text-left bg-[#111b21] hover:border-[#00a884]/50 border border-[#222e35] p-4 rounded-2xl transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-[#8696a0]">Conversations &amp; Messages</span>
                    <MessageSquare className="w-4 h-4 text-cyan-400" />
                  </div>
                  <div className="text-2xl font-bold text-[#e9edef] mt-2 tabular-nums">
                    {snapshot ? totalMessagesCount : '—'}
                  </div>
                  <div className="text-[11px] text-[#8696a0] mt-1">
                    {snapshot
                      ? `${snapshot.chats.length} direct chats · ${snapshot.groups.length} groups`
                      : 'Loading conversations...'}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('deleted')}
                  className="text-left bg-[#111b21] hover:border-rose-500/50 border border-[#222e35] p-4 rounded-2xl transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-[#8696a0]">Deleted Messages Captured</span>
                    <Trash2 className="w-4 h-4 text-rose-400" />
                  </div>
                  <div className="text-2xl font-bold text-[#e9edef] mt-2 tabular-nums">
                    {snapshot ? deletedCount : '—'}
                  </div>
                  <div className="text-[11px] text-rose-300 mt-1">
                    {snapshot
                      ? `${snapshot.deletedMessages.filter((d) => d.isDeletedForEveryone).length} deleted for everyone · ${snapshot.deletedMessages.filter((d) => d.deletedForUids.length > 0).length} deleted for me`
                      : 'Inspect deleted content'}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('users');
                    setUsersSubTab('logins');
                  }}
                  className="text-left bg-[#111b21] hover:border-[#00a884]/50 border border-[#222e35] p-4 rounded-2xl transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-[#8696a0]">Login &amp; Session Events</span>
                    <History className="w-4 h-4 text-amber-400" />
                  </div>
                  <div className="text-2xl font-bold text-[#e9edef] mt-2 tabular-nums">
                    {snapshot ? snapshot.loginLogs.length : '—'}
                  </div>
                  <div className="text-[11px] text-[#8696a0] mt-1">
                    Full auth timestamps, devices &amp; timezones
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('calls')}
                  className="text-left bg-[#111b21] hover:border-[#00a884]/50 border border-[#222e35] p-4 rounded-2xl transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-[#8696a0]">Audio &amp; Video Calls</span>
                    <PhoneCall className="w-4 h-4 text-teal-400" />
                  </div>
                  <div className="text-2xl font-bold text-[#e9edef] mt-2 tabular-nums">
                    {snapshot ? snapshot.calls.length : '—'}
                  </div>
                  <div className="text-[11px] text-[#8696a0] mt-1">
                    WebRTC call signaling records
                  </div>
                </button>

                <div className="bg-[#111b21] border border-[#222e35] p-4 rounded-2xl">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-[#8696a0]">Current Operator</span>
                    <UserCheck className="w-4 h-4 text-[#00a884]" />
                  </div>
                  <div className="text-lg font-bold text-[#e9edef] mt-2 truncate">
                    {currentUser
                      ? `@${currentUser.handle}`
                      : liveFirebaseUser?.email || 'Local Operator'}
                  </div>
                  <div className="text-[11px] text-[#8696a0] mt-1 truncate">
                    {liveFirebaseUser ? liveFirebaseUser.email : 'Passcode unlocked'}
                  </div>
                </div>
              </div>

              {/* 3-Column Live Digest */}
              <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
                {/* Recent Logins */}
                <div className="bg-[#111b21] border border-[#222e35] rounded-2xl p-5 flex flex-col">
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="text-sm font-semibold text-[#e9edef] flex items-center gap-2">
                      <LogIn className="w-4 h-4 text-cyan-400" />
                      <span>Latest Logins</span>
                    </h2>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('users');
                        setUsersSubTab('logins');
                      }}
                      className="text-[11px] text-[#00a884] hover:underline cursor-pointer"
                    >
                      View all
                    </button>
                  </div>
                  <div className="space-y-2.5 flex-1">
                    {(snapshot?.loginLogs || []).slice(0, 5).map((log) => {
                      const badge = formatEventLabel(log.eventType);
                      return (
                        <div
                          key={log.id}
                          className="p-2.5 rounded-xl bg-[#182229] border border-[#222e35] flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-[#e9edef] truncate">
                                {log.displayName}
                              </span>
                              <span
                                className={`px-1.5 py-0.2 rounded text-[9px] font-bold border ${badge.classes}`}
                              >
                                {badge.label}
                              </span>
                            </div>
                            <p className="text-[10px] text-[#8696a0] truncate mt-0.5">
                              {log.email} · {log.deviceSummary}
                            </p>
                          </div>
                          <span className="text-[10px] font-mono text-[#8696a0] shrink-0">
                            {formatRelativeTime(log.createdAt)}
                          </span>
                        </div>
                      );
                    })}
                    {(!snapshot || snapshot.loginLogs.length === 0) && (
                      <p className="text-xs text-[#8696a0] py-4 text-center">
                        No login events recorded yet. Events record automatically when users sign in or open the app.
                      </p>
                    )}
                  </div>
                </div>

                {/* Latest Active Conversations */}
                <div className="bg-[#111b21] border border-[#222e35] rounded-2xl p-5 flex flex-col">
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="text-sm font-semibold text-[#e9edef] flex items-center gap-2">
                      <MessageSquare className="w-4 h-4 text-[#00a884]" />
                      <span>Active Conversations</span>
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('conversations')}
                      className="text-[11px] text-[#00a884] hover:underline cursor-pointer"
                    >
                      Inspect all
                    </button>
                  </div>
                  <div className="space-y-2.5 flex-1">
                    {unifiedConversations.slice(0, 5).map((conv) => (
                      <button
                        key={`${conv.scope}_${conv.id}`}
                        type="button"
                        onClick={() => jumpToConversation(conv.scope, conv.id)}
                        className="w-full text-left p-2.5 rounded-xl bg-[#182229] hover:bg-[#202c33] border border-[#222e35] flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-[#e9edef] truncate">{conv.title}</p>
                          <p className="text-[11px] text-[#8696a0] truncate mt-0.5">
                            {conv.preview}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <span className="text-[10px] font-mono text-[#00a884] block">
                            {conv.messageCount} msgs
                          </span>
                          {conv.deletedCount > 0 && (
                            <span className="text-[10px] text-rose-400 block">
                              {conv.deletedCount} del
                            </span>
                          )}
                        </div>
                      </button>
                    ))}
                    {unifiedConversations.length === 0 && (
                      <p className="text-xs text-[#8696a0] py-4 text-center">
                        No conversations found yet.
                      </p>
                    )}
                  </div>
                </div>

                {/* Recently Deleted Messages */}
                <div className="bg-[#111b21] border border-[#222e35] rounded-2xl p-5 flex flex-col">
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="text-sm font-semibold text-[#e9edef] flex items-center gap-2">
                      <Trash2 className="w-4 h-4 text-rose-400" />
                      <span>Deleted Messages</span>
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('deleted')}
                      className="text-[11px] text-rose-300 hover:underline cursor-pointer"
                    >
                      Open vault
                    </button>
                  </div>
                  <div className="space-y-2.5 flex-1">
                    {(snapshot?.deletedMessages || []).slice(0, 5).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => jumpToConversation(item.scope, item.conversationId, item.id)}
                        className="w-full text-left p-2.5 rounded-xl bg-rose-500/5 hover:bg-rose-500/10 border border-rose-500/20 text-xs transition-colors cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-rose-200 truncate">
                            {item.conversationTitle}
                          </span>
                          <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 shrink-0">
                            {item.isDeletedForEveryone ? 'Everyone' : 'For Me'}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#d1d7db] truncate mt-1">
                          &ldquo;{item.recoveredText}&rdquo;
                        </p>
                      </button>
                    ))}
                    {(!snapshot || snapshot.deletedMessages.length === 0) && (
                      <p className="text-xs text-[#8696a0] py-4 text-center">
                        No deleted messages captured yet.
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Live Connectivity Diagnostic */}
              <div className="bg-[#111b21] border border-[#222e35] rounded-2xl p-5">
                <div className="flex items-center justify-between gap-3 mb-3">
                  <div>
                    <h2 className="text-sm font-semibold text-[#e9edef]">
                      Live Backend &amp; Rules Diagnostic
                    </h2>
                    <p className="text-xs text-[#8696a0] mt-0.5">
                      Verify Cloud Firestore read capabilities and admin session authorization.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleTestConnection}
                    disabled={testingConnection}
                    className="px-3 py-1.5 bg-[#202c33] hover:bg-[#2a3942] text-xs text-[#e9edef] font-medium rounded-lg border border-[#2a3942] transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${testingConnection ? 'animate-spin' : ''}`} />
                    <span>Run Health Ping</span>
                  </button>
                </div>

                {connectionStatus === 'success' && (
                  <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl text-xs text-emerald-300 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>{connectionMessage}</span>
                  </div>
                )}

                {connectionStatus === 'error' && (
                  <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-xs text-rose-300 flex items-center gap-2">
                    <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                    <span>{connectionMessage}</span>
                  </div>
                )}

                {connectionStatus === 'idle' && (
                  <p className="text-xs text-[#8696a0]">
                    Click &ldquo;Run Health Ping&rdquo; to test live Firestore admin telemetry queries.
                  </p>
                )}
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* TAB 2: CONVERSATIONS & MESSAGES INSPECTOR                       */}
          {/* =============================================================== */}
          {activeTab === 'conversations' && (
            <div className="bg-[#111b21] border border-[#222e35] rounded-2xl overflow-hidden flex flex-col lg:flex-row h-[calc(100vh-11rem)] min-h-[540px]">
              {/* Left Column: Conversation Pairs List */}
              <div
                className={`w-full lg:w-96 shrink-0 border-r border-[#222e35] flex flex-col min-h-0 ${
                  selectedConv ? 'hidden lg:flex' : 'flex'
                }`}
              >
                <div className="p-4 border-b border-[#222e35] space-y-3 bg-[#182229]">
                  <div className="relative">
                    <Search className="w-4 h-4 absolute left-3 top-2.5 text-[#8696a0]" />
                    <input
                      type="text"
                      value={convSearch}
                      onChange={(e) => setConvSearch(e.target.value)}
                      placeholder="Search people, @handle, group or message..."
                      className="w-full pl-9 pr-3 py-2 bg-[#202c33] border border-[#2a3942] focus:border-[#00a884] focus:outline-none rounded-xl text-xs text-[#e9edef] placeholder-[#8696a0]"
                    />
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {(
                      [
                        { id: 'all', label: 'All' },
                        { id: 'direct', label: '1-to-1' },
                        { id: 'group', label: 'Groups' },
                        { id: 'has_deleted', label: 'Has Deleted' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setConvFilter(f.id)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-medium cursor-pointer transition-colors ${
                          convFilter === f.id
                            ? 'bg-[#008069] text-white'
                            : 'bg-[#202c33] text-[#8696a0] hover:text-[#e9edef]'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto divide-y divide-[#222e35]/70">
                  {unifiedConversations.length === 0 ? (
                    <div className="p-8 text-center text-xs text-[#8696a0]">
                      No conversations match your filter.
                    </div>
                  ) : (
                    unifiedConversations.map((conv) => {
                      const isSelected =
                        selectedConv?.scope === conv.scope && selectedConv?.id === conv.id;
                      return (
                        <button
                          key={`${conv.scope}_${conv.id}`}
                          type="button"
                          onClick={() => {
                            setSelectedConv({ scope: conv.scope, id: conv.id });
                            setHighlightedMsgId(null);
                          }}
                          className={`w-full p-3.5 text-left flex items-start gap-3 transition-colors cursor-pointer ${
                            isSelected ? 'bg-[#202c33]' : 'hover:bg-[#182229]'
                          }`}
                        >
                          {/* Paired Avatars */}
                          <div className="relative w-11 h-10 shrink-0">
                            <div
                              className="w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-bold text-white border-2 border-[#111b21]"
                              style={{ backgroundColor: conv.avatarA.color }}
                            >
                              {conv.avatarA.label}
                            </div>
                            {conv.avatarB && (
                              <div
                                className="w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-bold text-white border-2 border-[#111b21] absolute bottom-0 right-0"
                                style={{ backgroundColor: conv.avatarB.color }}
                              >
                                {conv.avatarB.label}
                              </div>
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-[#e9edef] truncate">
                                {conv.title}
                              </span>
                              <span className="text-[10px] text-[#8696a0] shrink-0">
                                {formatRelativeTime(conv.updatedAt)}
                              </span>
                            </div>
                            <p className="text-[10px] text-[#00a884] font-mono truncate">
                              {conv.subtitle}
                            </p>
                            <div className="flex items-center justify-between gap-2 mt-1">
                              <p className="text-[11px] text-[#8696a0] truncate">{conv.preview}</p>
                              <div className="flex items-center gap-1 shrink-0">
                                <span className="px-1.5 py-0.5 rounded bg-[#0b141a] text-[10px] font-mono text-[#e9edef]">
                                  {conv.messageCount}
                                </span>
                                {conv.deletedCount > 0 && (
                                  <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-[10px] font-mono text-rose-300">
                                    {conv.deletedCount} del
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Right Column: Full Live Transcript Viewer */}
              <div
                className={`flex-1 flex flex-col min-w-0 min-h-0 ${
                  selectedConv ? 'flex' : 'hidden lg:flex'
                }`}
              >
                {!activeConvMeta ? (
                  <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                    <div className="w-14 h-14 rounded-2xl bg-[#202c33] border border-[#2a3942] flex items-center justify-center text-[#00a884] mb-4">
                      <MessageSquare className="w-7 h-7" />
                    </div>
                    <h3 className="text-sm font-semibold text-[#e9edef]">
                      Select a Conversation to Inspect
                    </h3>
                    <p className="text-xs text-[#8696a0] max-w-md mt-1.5 leading-relaxed">
                      Choose any 1-to-1 pair or group on the left to read every message exchanged, inspect shared files &amp; voice notes, and view deleted or edited messages.
                    </p>
                  </div>
                ) : (
                  <>
                    {/* Transcript Header */}
                    <div className="p-4 border-b border-[#222e35] bg-[#182229] space-y-3 shrink-0">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <button
                            type="button"
                            onClick={() => setSelectedConv(null)}
                            className="lg:hidden p-1.5 rounded-lg bg-[#202c33] text-[#e9edef] cursor-pointer"
                          >
                            <ArrowLeft className="w-4 h-4" />
                          </button>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="text-sm font-bold text-[#e9edef] truncate">
                                {activeConvMeta.title}
                              </h3>
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#202c33] text-[#00a884] border border-[#00a884]/30">
                                {activeConvMeta.scope === 'group' ? 'Group Chat' : 'Direct 1-to-1'}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#8696a0] font-mono truncate">
                              {activeConvMeta.subtitle} · {activeConvMeta.messageCount} total ·{' '}
                              {activeConvMeta.deletedCount} deleted · {activeConvMeta.editedCount} edited
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={handleExportTranscript}
                          className="px-3 py-1.5 bg-[#202c33] hover:bg-[#2a3942] text-xs font-medium text-[#e9edef] border border-[#2a3942] rounded-lg flex items-center gap-1.5 shrink-0 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5 text-[#00a884]" />
                          <span className="hidden sm:inline">Export .txt</span>
                        </button>
                      </div>

                      {/* Transcript Search & Filters */}
                      <div className="flex flex-col sm:flex-row gap-2">
                        <div className="relative flex-1">
                          <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[#8696a0]" />
                          <input
                            type="text"
                            value={transcriptSearch}
                            onChange={(e) => setTranscriptSearch(e.target.value)}
                            placeholder="Search inside this conversation..."
                            className="w-full pl-8 pr-3 py-1.5 bg-[#202c33] border border-[#2a3942] focus:border-[#00a884] focus:outline-none rounded-lg text-xs text-[#e9edef] placeholder-[#8696a0]"
                          />
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {(
                            [
                              { id: 'all', label: 'All' },
                              { id: 'deleted', label: 'Deleted' },
                              { id: 'edited', label: 'Edited' },
                              { id: 'media', label: 'Files / Links' },
                            ] as const
                          ).map((f) => (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() => setTranscriptFilter(f.id)}
                              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium cursor-pointer transition-colors ${
                                transcriptFilter === f.id
                                  ? 'bg-[#008069] text-white'
                                  : 'bg-[#202c33] text-[#8696a0] hover:text-[#e9edef]'
                              }`}
                            >
                              {f.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Messages List */}
                    <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#0b141a]">
                      {activeTranscriptMessages.length === 0 ? (
                        <div className="text-center py-12 text-xs text-[#8696a0]">
                          No messages match the current filter in this conversation.
                        </div>
                      ) : (
                        activeTranscriptMessages.map((msg) => {
                          const isDeletedEveryone = Boolean(msg.isDeletedForEveryone);
                          const deletedForList = msg.deletedFor || [];
                          const isDeletedForMe = deletedForList.length > 0;
                          const isHighlighted = highlightedMsgId === msg.id;
                          const recoveredOriginal =
                            msg.deletedText || msg.originalText || '';
                          const isVoice =
                            msg.kind === 'file_packet' &&
                            msg.dataPacket?.category === 'Voice Note' &&
                            Boolean(msg.dataPacket.fieldOneValue);

                          return (
                            <div
                              key={msg.id}
                              className={`rounded-xl p-3.5 border transition-all ${
                                isHighlighted
                                  ? 'ring-2 ring-amber-400 border-amber-500/60 bg-amber-500/5'
                                  : isDeletedEveryone
                                    ? 'bg-rose-950/25 border-rose-500/40'
                                    : isDeletedForMe
                                      ? 'bg-amber-950/20 border-amber-500/40'
                                      : 'bg-[#111b21] border-[#222e35]'
                              }`}
                            >
                              {/* Message Top Meta */}
                              <div className="flex items-start justify-between gap-3 mb-2">
                                <div className="flex items-center gap-2 flex-wrap min-w-0">
                                  <span className="text-xs font-bold text-[#e9edef]">
                                    {msg.senderName}
                                  </span>
                                  <span className="text-[10px] font-mono text-[#00a884]">
                                    ({resolveUserLabel(msg.senderId, msg.senderName)})
                                  </span>
                                  {'recipientId' in msg && msg.recipientId && (
                                    <span className="text-[10px] text-[#8696a0]">
                                      → {resolveUserLabel(msg.recipientId)}
                                    </span>
                                  )}
                                  <span className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-[#202c33] text-[#8696a0] uppercase">
                                    {msg.kind}
                                  </span>
                                  {'deliveryStatus' in msg && (
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase ${
                                        msg.deliveryStatus === 'read'
                                          ? 'bg-sky-500/15 text-sky-300'
                                          : 'bg-slate-500/15 text-slate-300'
                                      }`}
                                    >
                                      {msg.deliveryStatus}
                                    </span>
                                  )}
                                </div>

                                <span className="text-[10px] font-mono text-[#8696a0] shrink-0">
                                  {formatFullDateTime(msg.createdAt)}
                                </span>
                              </div>

                              {/* Forensic Deletion / Edit Badges */}
                              {(isDeletedEveryone || isDeletedForMe || msg.isEdited) && (
                                <div className="flex flex-wrap items-center gap-1.5 mb-2">
                                  {isDeletedEveryone && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-rose-500/20 text-rose-300 border border-rose-500/40">
                                      <Ban className="w-3 h-3" />
                                      DELETED FOR EVERYONE
                                      {msg.deletedAt ? ` · ${formatFullDateTime(msg.deletedAt)}` : ''}
                                    </span>
                                  )}
                                  {isDeletedForMe && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40">
                                      <Trash2 className="w-3 h-3" />
                                      DELETED FOR ME BY:{' '}
                                      {deletedForList.map((u) => resolveUserLabel(u)).join(', ')}
                                    </span>
                                  )}
                                  {msg.isEdited && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-cyan-500/20 text-cyan-300 border border-cyan-500/40">
                                      <Pencil className="w-3 h-3" />
                                      EDITED
                                      {msg.editedAt ? ` · ${formatFullDateTime(msg.editedAt)}` : ''}
                                    </span>
                                  )}
                                </div>
                              )}

                              {/* Reply Quote */}
                              {msg.replyToText && (
                                <div className="mb-2 px-2.5 py-1.5 rounded-lg bg-[#182229] border border-[#2a3942] text-[11px] text-[#8696a0]">
                                  <span className="font-semibold text-[#00a884]">
                                    Replying to {msg.replyToSender || 'User'}:{' '}
                                  </span>
                                  <span>{msg.replyToText}</span>
                                </div>
                              )}

                              {/* Message Body (with Deleted Recovery) */}
                              {isDeletedEveryone ? (
                                <div className="space-y-2">
                                  <div className="p-3 rounded-lg bg-[#182229] border border-rose-500/30">
                                    <p className="text-[10px] font-bold uppercase tracking-wider text-rose-300 mb-1">
                                      Recovered Original Content
                                    </p>
                                    {recoveredOriginal ? (
                                      <p className="text-xs text-[#e9edef] whitespace-pre-wrap break-words">
                                        {recoveredOriginal}
                                      </p>
                                    ) : (
                                      <p className="text-xs italic text-[#8696a0]">
                                        Deleted before forensic content preservation was enabled (display text: &ldquo;{msg.text}&rdquo;).
                                      </p>
                                    )}
                                  </div>
                                  {msg.dataPacket && (
                                    <div className="text-[#111B21]">
                                      {isVoice ? (
                                        <div className="bg-white rounded-xl p-2 inline-block">
                                          <VoiceNotePlayer
                                            audioUrl={msg.dataPacket.fieldOneValue!}
                                            durationLabel={
                                              msg.dataPacket.fieldTwoLabel === 'Duration'
                                                ? msg.dataPacket.fieldTwoValue
                                                : undefined
                                            }
                                            isMine={false}
                                          />
                                        </div>
                                      ) : (
                                        <DataPacketCard kind={msg.kind} packet={msg.dataPacket} />
                                      )}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <div className="space-y-2">
                                  <p className="text-xs text-[#e9edef] whitespace-pre-wrap break-words leading-relaxed">
                                    {msg.text}
                                  </p>
                                  {msg.isEdited &&
                                    msg.originalText &&
                                    msg.originalText !== msg.text && (
                                      <div className="p-2.5 rounded-lg bg-[#182229] border border-cyan-500/30 text-[11px]">
                                        <span className="font-semibold text-cyan-300">
                                          Original before edit:{' '}
                                        </span>
                                        <span className="text-[#d1d7db]">{msg.originalText}</span>
                                      </div>
                                    )}
                                  {msg.dataPacket && msg.kind !== 'text' && (
                                    <div className="text-[#111B21] max-w-md">
                                      {isVoice ? (
                                        <div className="bg-white rounded-xl p-2 inline-block">
                                          <VoiceNotePlayer
                                            audioUrl={msg.dataPacket.fieldOneValue!}
                                            durationLabel={
                                              msg.dataPacket.fieldTwoLabel === 'Duration'
                                                ? msg.dataPacket.fieldTwoValue
                                                : undefined
                                            }
                                            isMine={false}
                                          />
                                        </div>
                                      ) : (
                                        <DataPacketCard kind={msg.kind} packet={msg.dataPacket} />
                                      )}
                                    </div>
                                  )}
                                </div>
                              )}

                              {/* Reactions */}
                              {msg.reactions && Object.keys(msg.reactions).length > 0 && (
                                <div className="mt-2 flex flex-wrap gap-1.5">
                                  {Object.entries(msg.reactions).map(([uid, emoji]) => (
                                    <span
                                      key={uid}
                                      className="px-2 py-0.5 rounded-full bg-[#202c33] border border-[#2a3942] text-[10px] text-[#e9edef]"
                                    >
                                      {emoji} {resolveUserLabel(uid)}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* TAB 3: DELETED MESSAGES VAULT                                   */}
          {/* =============================================================== */}
          {activeTab === 'deleted' && (
            <div className="space-y-4">
              <div className="bg-[#111b21] border border-[#222e35] rounded-2xl p-5">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4">
                  <div>
                    <h2 className="text-base font-bold text-[#e9edef] flex items-center gap-2">
                      <Trash2 className="w-4 h-4 text-rose-400" />
                      <span>Deleted Messages Vault</span>
                    </h2>
                    <p className="text-xs text-[#8696a0] mt-0.5">
                      Every message deleted &ldquo;for everyone&rdquo; or &ldquo;for me&rdquo; across all 1-to-1 and group chats.
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    {(
                      [
                        { id: 'all', label: `All (${snapshot?.deletedMessages.length || 0})` },
                        {
                          id: 'everyone',
                          label: `For Everyone (${
                            (snapshot?.deletedMessages || []).filter((d) => d.isDeletedForEveryone)
                              .length
                          })`,
                        },
                        {
                          id: 'for_me',
                          label: `For Me (${
                            (snapshot?.deletedMessages || []).filter(
                              (d) => d.deletedForUids.length > 0
                            ).length
                          })`,
                        },
                      ] as const
                    ).map((pill) => (
                      <button
                        key={pill.id}
                        type="button"
                        onClick={() => setDeletedFilter(pill.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                          deletedFilter === pill.id
                            ? 'bg-rose-600 text-white'
                            : 'bg-[#202c33] text-[#8696a0] hover:text-[#e9edef]'
                        }`}
                      >
                        {pill.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="relative mb-4">
                  <Search className="w-4 h-4 absolute left-3 top-2.5 text-[#8696a0]" />
                  <input
                    type="text"
                    value={deletedSearch}
                    onChange={(e) => setDeletedSearch(e.target.value)}
                    placeholder="Search deleted message content, sender, recipient, or conversation..."
                    className="w-full pl-9 pr-4 py-2 bg-[#202c33] border border-[#2a3942] focus:border-[#00a884] focus:outline-none rounded-xl text-xs text-[#e9edef] placeholder-[#8696a0]"
                  />
                </div>

                {filteredDeletedMessages.length === 0 ? (
                  <div className="py-12 text-center border border-dashed border-[#2a3942] rounded-xl">
                    <Trash2 className="w-8 h-8 text-[#8696a0]/50 mx-auto mb-2" />
                    <p className="text-sm font-semibold text-[#e9edef]">
                      No deleted messages found
                    </p>
                    <p className="text-xs text-[#8696a0] mt-1">
                      When any user deletes a message for themselves or for everyone, its original text and metadata appear here.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredDeletedMessages.map((item: AdminDeletedMessageRecord) => {
                      const isVoice =
                        item.message.kind === 'file_packet' &&
                        item.message.dataPacket?.category === 'Voice Note' &&
                        Boolean(item.message.dataPacket.fieldOneValue);

                      return (
                        <div
                          key={`${item.conversationId}_${item.id}`}
                          className={`p-4 rounded-xl border ${
                            item.isDeletedForEveryone
                              ? 'bg-rose-950/20 border-rose-500/35'
                              : 'bg-amber-950/15 border-amber-500/35'
                          }`}
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span
                                className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                                  item.isDeletedForEveryone
                                    ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                                    : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                                }`}
                              >
                                {item.deletionType === 'everyone'
                                  ? 'Deleted for Everyone'
                                  : item.deletionType === 'both'
                                    ? 'Deleted for Everyone & Me'
                                    : 'Deleted for Me'}
                              </span>
                              <span className="text-xs font-bold text-[#e9edef]">
                                {item.conversationTitle}
                              </span>
                              <span className="text-[11px] font-mono text-[#00a884]">
                                ({item.participantsLabel})
                              </span>
                            </div>

                            <button
                              type="button"
                              onClick={() =>
                                jumpToConversation(item.scope, item.conversationId, item.id)
                              }
                              className="px-2.5 py-1 bg-[#202c33] hover:bg-[#2a3942] text-xs text-[#00a884] rounded-lg border border-[#2a3942] inline-flex items-center gap-1.5 self-start sm:self-auto cursor-pointer"
                            >
                              <ExternalLink className="w-3 h-3" />
                              <span>View in Chat</span>
                            </button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-[#8696a0] mb-3 bg-[#111b21]/80 p-2.5 rounded-lg border border-[#222e35]">
                            <div>
                              <span className="block text-[10px] uppercase">Sender</span>
                              <span className="text-[#e9edef] font-medium">{item.senderName}</span>
                            </div>
                            <div>
                              <span className="block text-[10px] uppercase">Deleted By</span>
                              <span className="text-[#e9edef] font-medium">
                                {item.isDeletedForEveryone
                                  ? resolveUserLabel(item.deletedByUid || item.senderId)
                                  : item.deletedForUids.map((u) => resolveUserLabel(u)).join(', ')}
                              </span>
                            </div>
                            <div>
                              <span className="block text-[10px] uppercase">
                                Sent / Deleted Time
                              </span>
                              <span className="text-[#e9edef] font-mono text-[10px]">
                                {formatFullDateTime(item.sentAt)} → {formatFullDateTime(item.deletedAt)}
                              </span>
                            </div>
                          </div>

                          <div className="p-3 rounded-lg bg-[#182229] border border-[#2a3942]">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#8696a0] mb-1">
                              Original Message Content
                            </p>
                            <p className="text-xs text-[#e9edef] whitespace-pre-wrap break-words">
                              {item.recoveredText}
                            </p>

                            {item.message.dataPacket && (
                              <div className="mt-2.5 text-[#111B21] max-w-md">
                                {isVoice ? (
                                  <div className="bg-white rounded-xl p-2 inline-block">
                                    <VoiceNotePlayer
                                      audioUrl={item.message.dataPacket.fieldOneValue!}
                                      durationLabel={
                                        item.message.dataPacket.fieldTwoLabel === 'Duration'
                                          ? item.message.dataPacket.fieldTwoValue
                                          : undefined
                                      }
                                      isMine={false}
                                    />
                                  </div>
                                ) : (
                                  <DataPacketCard
                                    kind={item.message.kind}
                                    packet={item.message.dataPacket}
                                  />
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* TAB 4: USERS & LOGIN HISTORY                                    */}
          {/* =============================================================== */}
          {activeTab === 'users' && (
            <div className="space-y-4">
              <div className="bg-[#111b21] border border-[#222e35] rounded-2xl p-5">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4">
                  <div>
                    <h2 className="text-base font-bold text-[#e9edef] flex items-center gap-2">
                      <Users className="w-4 h-4 text-[#00a884]" />
                      <span>Users Directory &amp; Login Telemetry</span>
                    </h2>
                    <p className="text-xs text-[#8696a0] mt-0.5">
                      Complete account profiles, sign-in timestamps, devices, platforms, timezones, and login history.
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 bg-[#182229] p-1 rounded-xl border border-[#222e35]">
                    <button
                      type="button"
                      onClick={() => setUsersSubTab('users')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                        usersSubTab === 'users'
                          ? 'bg-[#008069] text-white'
                          : 'text-[#8696a0] hover:text-[#e9edef]'
                      }`}
                    >
                      Registered Users ({filteredUsers.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setUsersSubTab('logins')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                        usersSubTab === 'logins'
                          ? 'bg-[#008069] text-white'
                          : 'text-[#8696a0] hover:text-[#e9edef]'
                      }`}
                    >
                      Login Timeline ({filteredLoginLogs.length})
                    </button>
                  </div>
                </div>

                {/* Search & Filter Row */}
                <div className="flex flex-col sm:flex-row gap-3 mb-4">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 absolute left-3 top-2.5 text-[#8696a0]" />
                    <input
                      type="text"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Search by name, @handle, email, UID, device, or timezone..."
                      className="w-full pl-9 pr-4 py-2 bg-[#202c33] border border-[#2a3942] focus:border-[#00a884] focus:outline-none rounded-xl text-xs text-[#e9edef] placeholder-[#8696a0]"
                    />
                  </div>
                  {usersSubTab === 'logins' && (
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {(
                        [
                          { id: 'all', label: 'All' },
                          { id: 'login', label: 'Logins' },
                          { id: 'signup', label: 'Signups' },
                          { id: 'session_active', label: 'App Opens' },
                          { id: 'logout', label: 'Logouts' },
                        ] as const
                      ).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setLoginEventFilter(f.id)}
                          className={`px-2.5 py-2 rounded-xl text-[11px] font-medium cursor-pointer transition-colors ${
                            loginEventFilter === f.id
                              ? 'bg-[#008069] text-white'
                              : 'bg-[#202c33] text-[#8696a0] hover:text-[#e9edef]'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Sub-Tab A: Registered Users */}
                {usersSubTab === 'users' && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-[#222e35] text-[#8696a0]">
                          <th className="py-2.5 pr-3 font-medium">User</th>
                          <th className="py-2.5 px-3 font-medium">Email &amp; Provider</th>
                          <th className="py-2.5 px-3 font-medium">Last Login Time</th>
                          <th className="py-2.5 px-3 font-medium">Logins</th>
                          <th className="py-2.5 px-3 font-medium">Device &amp; Timezone</th>
                          <th className="py-2.5 px-3 font-medium">Activity</th>
                          <th className="py-2.5 pl-3 font-medium text-right">Details</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#222e35]/70">
                        {filteredUsers.map((u) => (
                          <tr
                            key={u.uid}
                            onClick={() => setSelectedUserDossier(u)}
                            className="hover:bg-[#182229] transition-colors cursor-pointer"
                          >
                            <td className="py-3 pr-3">
                              <div className="flex items-center gap-2.5">
                                <div className="relative shrink-0">
                                  <div
                                    className="w-9 h-9 rounded-full flex items-center justify-center font-bold text-white text-xs"
                                    style={{ backgroundColor: u.avatarColor }}
                                  >
                                    {u.displayName.slice(0, 2).toUpperCase()}
                                  </div>
                                  <span
                                    className={`w-2.5 h-2.5 rounded-full border-2 border-[#111b21] absolute bottom-0 right-0 ${
                                      u.isOnline ? 'bg-emerald-400' : 'bg-slate-500'
                                    }`}
                                    title={u.isOnline ? 'Online' : 'Offline'}
                                  />
                                </div>
                                <div className="min-w-0">
                                  <p className="font-semibold text-[#e9edef] truncate">
                                    {u.displayName}
                                  </p>
                                  <p className="text-[11px] font-mono text-[#00a884] truncate">
                                    @{u.handle}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-3">
                              <p className="text-[#e9edef] truncate max-w-[200px]">{u.email}</p>
                              <p className="text-[10px] font-mono text-[#8696a0] uppercase">
                                {u.provider}
                              </p>
                            </td>
                            <td className="py-3 px-3 font-mono text-[11px]">
                              <p className="text-[#e9edef]">
                                {u.lastLoginAt
                                  ? formatFullDateTime(u.lastLoginAt)
                                  : u.lastAuthSignInTime
                                    ? formatFullDateTime(u.lastAuthSignInTime)
                                    : formatFullDateTime(u.createdAt)}
                              </p>
                              <p className="text-[10px] text-[#8696a0]">
                                Active: {formatRelativeTime(u.lastActiveAt || u.createdAt)}
                              </p>
                            </td>
                            <td className="py-3 px-3 font-mono font-bold text-[#00a884]">
                              {u.loginCount}
                            </td>
                            <td className="py-3 px-3">
                              <p className="text-[#e9edef] flex items-center gap-1">
                                {u.isStandaloneApp ? (
                                  <Smartphone className="w-3.5 h-3.5 text-[#00a884]" />
                                ) : (
                                  <Monitor className="w-3.5 h-3.5 text-[#8696a0]" />
                                )}
                                <span>{u.lastDevice}</span>
                              </p>
                              <p className="text-[10px] text-[#8696a0] flex items-center gap-1">
                                <Globe className="w-3 h-3" />
                                <span>
                                  {u.lastTimezone} ({u.lastScreenSize})
                                </span>
                              </p>
                            </td>
                            <td className="py-3 px-3 font-mono text-[11px]">
                              <span className="text-[#e9edef] block">
                                {u.totalMessagesSent} msgs
                              </span>
                              <span className="text-[10px] text-[#8696a0]">
                                {u.directChatCount} chats · {u.groupCount} groups
                              </span>
                            </td>
                            <td className="py-3 pl-3 text-right">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedUserDossier(u);
                                }}
                                className="px-2.5 py-1 rounded-lg bg-[#202c33] hover:bg-[#008069] text-[#e9edef] text-[11px] font-medium transition-colors cursor-pointer"
                              >
                                Dossier
                              </button>
                            </td>
                          </tr>
                        ))}
                        {filteredUsers.length === 0 && (
                          <tr>
                            <td colSpan={7} className="py-10 text-center text-[#8696a0]">
                              No users match your search.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Sub-Tab B: Login & Session Timeline */}
                {usersSubTab === 'logins' && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-[#222e35] text-[#8696a0]">
                          <th className="py-2.5 pr-3 font-medium">Exact Timestamp</th>
                          <th className="py-2.5 px-3 font-medium">Event</th>
                          <th className="py-2.5 px-3 font-medium">User</th>
                          <th className="py-2.5 px-3 font-medium">Email &amp; Auth</th>
                          <th className="py-2.5 px-3 font-medium">Device &amp; Platform</th>
                          <th className="py-2.5 pl-3 font-medium">Timezone / Screen</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#222e35]/70">
                        {filteredLoginLogs.map((log) => {
                          const badge = formatEventLabel(log.eventType);
                          return (
                            <tr key={log.id} className="hover:bg-[#182229] transition-colors">
                              <td className="py-2.5 pr-3 font-mono text-[11px] text-[#e9edef] whitespace-nowrap">
                                {formatFullDateTime(log.createdAt)}
                              </td>
                              <td className="py-2.5 px-3">
                                <span
                                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${badge.classes}`}
                                >
                                  {badge.label}
                                </span>
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="flex items-center gap-2">
                                  <div
                                    className="w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-bold text-white shrink-0"
                                    style={{ backgroundColor: log.avatarColor || '#008069' }}
                                  >
                                    {log.displayName.slice(0, 2).toUpperCase()}
                                  </div>
                                  <div className="min-w-0">
                                    <p className="font-semibold text-[#e9edef] truncate">
                                      {log.displayName}
                                    </p>
                                    <p className="text-[10px] font-mono text-[#00a884]">
                                      @{log.handle}
                                    </p>
                                  </div>
                                </div>
                              </td>
                              <td className="py-2.5 px-3">
                                <p className="text-[#e9edef]">{log.email || '—'}</p>
                                <p className="text-[10px] font-mono text-[#8696a0]">
                                  {log.provider}
                                </p>
                              </td>
                              <td className="py-2.5 px-3">
                                <p className="text-[#e9edef]">{log.deviceSummary}</p>
                                <p className="text-[10px] text-[#8696a0]">{log.platform}</p>
                              </td>
                              <td className="py-2.5 pl-3 text-[11px] text-[#8696a0]">
                                <p className="text-[#e9edef]">{log.timezone}</p>
                                <p className="text-[10px] font-mono">
                                  {log.screenSize} · {log.language}
                                </p>
                              </td>
                            </tr>
                          );
                        })}
                        {filteredLoginLogs.length === 0 && (
                          <tr>
                            <td colSpan={6} className="py-10 text-center text-[#8696a0]">
                              No login events match your filter.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* TAB 5: CALLS HISTORY                                            */}
          {/* =============================================================== */}
          {activeTab === 'calls' && (
            <div className="bg-[#111b21] border border-[#222e35] rounded-2xl p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-base font-bold text-[#e9edef] flex items-center gap-2">
                    <PhoneCall className="w-4 h-4 text-[#00a884]" />
                    <span>Audio &amp; Video Call Records</span>
                  </h2>
                  <p className="text-xs text-[#8696a0] mt-0.5">
                    Complete WebRTC call signaling log across all users.
                  </p>
                </div>
                <span className="text-xs font-mono text-[#8696a0]">
                  {snapshot?.calls.length || 0} calls
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[#222e35] text-[#8696a0]">
                      <th className="py-2.5 pr-3 font-medium">Started At</th>
                      <th className="py-2.5 px-3 font-medium">Type</th>
                      <th className="py-2.5 px-3 font-medium">Caller</th>
                      <th className="py-2.5 px-3 font-medium">Receiver</th>
                      <th className="py-2.5 px-3 font-medium">Status</th>
                      <th className="py-2.5 pl-3 font-medium">Ended / Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#222e35]/70">
                    {(snapshot?.calls || []).map((call) => (
                      <tr key={call.id} className="hover:bg-[#182229] transition-colors">
                        <td className="py-2.5 pr-3 font-mono text-[11px] text-[#e9edef]">
                          {formatFullDateTime(call.createdAt)}
                        </td>
                        <td className="py-2.5 px-3">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#202c33] text-[#00a884] text-[10px] font-semibold uppercase">
                            {call.callType === 'video' ? (
                              <Video className="w-3 h-3" />
                            ) : (
                              <PhoneCall className="w-3 h-3" />
                            )}
                            {call.callType}
                          </span>
                        </td>
                        <td className="py-2.5 px-3">
                          <p className="font-semibold text-[#e9edef]">{call.callerName}</p>
                          <p className="text-[10px] font-mono text-[#8696a0]">
                            @{call.callerHandle}
                          </p>
                        </td>
                        <td className="py-2.5 px-3">
                          <p className="font-semibold text-[#e9edef]">{call.receiverName}</p>
                          <p className="text-[10px] font-mono text-[#8696a0]">
                            @{call.receiverHandle}
                          </p>
                        </td>
                        <td className="py-2.5 px-3">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase bg-[#202c33] text-[#e9edef]">
                            {call.status}
                          </span>
                        </td>
                        <td className="py-2.5 pl-3 text-[11px] text-[#8696a0]">
                          {call.endedAt ? formatFullDateTime(call.endedAt) : '—'}{' '}
                          {call.endReason ? `(${call.endReason})` : ''}
                        </td>
                      </tr>
                    ))}
                    {(!snapshot || snapshot.calls.length === 0) && (
                      <tr>
                        <td colSpan={6} className="py-10 text-center text-[#8696a0]">
                          No call records found.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* TAB 6: BROADCAST, LOOKUP & PLATFORM RULES                       */}
          {/* =============================================================== */}
          {activeTab === 'broadcast' && (
            <div className="space-y-6">
              {/* Broadcast Dispatcher */}
              <div className="bg-[#111b21] border border-[#222e35] rounded-2xl p-5">
                <h2 className="text-sm font-semibold text-[#e9edef] mb-1">
                  Global System Broadcast Dispatcher
                </h2>
                <p className="text-xs text-[#8696a0] mb-4">
                  Publish a live banner message across all PingReach user sessions.
                </p>

                <form onSubmit={handleSaveBroadcast} className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-[#8696a0] mb-1.5">
                      Alert Level
                    </label>
                    <div className="flex gap-3">
                      {(['info', 'warning', 'critical'] as const).map((level) => (
                        <button
                          key={level}
                          type="button"
                          onClick={() => setBroadcastLevel(level)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition-all cursor-pointer ${
                            broadcastLevel === level
                              ? level === 'info'
                                ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/50'
                                : level === 'warning'
                                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50'
                                  : 'bg-rose-500/20 text-rose-300 border border-rose-500/50'
                              : 'bg-[#202c33] text-[#8696a0] hover:text-[#e9edef]'
                          }`}
                        >
                          {level}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-[#8696a0] mb-1.5">
                        Announcement Title
                      </label>
                      <input
                        type="text"
                        value={broadcastTitle}
                        onChange={(e) => setBroadcastTitle(e.target.value)}
                        placeholder="e.g. Scheduled System Maintenance"
                        className="w-full px-3.5 py-2.5 bg-[#202c33] border border-[#2a3942] focus:border-[#00a884] focus:outline-none rounded-xl text-xs text-[#e9edef] placeholder-[#8696a0]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#8696a0] mb-1.5">
                        Message Content
                      </label>
                      <input
                        type="text"
                        value={broadcastMessage}
                        onChange={(e) => setBroadcastMessage(e.target.value)}
                        placeholder="Describe the update or notice for users..."
                        className="w-full px-3.5 py-2.5 bg-[#202c33] border border-[#2a3942] focus:border-[#00a884] focus:outline-none rounded-xl text-xs text-[#e9edef] placeholder-[#8696a0]"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="submit"
                      disabled={!broadcastTitle.trim() || !broadcastMessage.trim()}
                      className="px-4 py-2 bg-[#008069] hover:bg-[#00a884] text-white text-xs font-medium rounded-xl transition-colors disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                    >
                      <Megaphone className="w-3.5 h-3.5" />
                      <span>Publish Broadcast</span>
                    </button>

                    {broadcastSavedFeedback && (
                      <span className="text-xs text-emerald-400 flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Broadcast Published!
                      </span>
                    )}
                  </div>
                </form>

                {activeBroadcast && (
                  <div className="mt-5 pt-4 border-t border-[#222e35]">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8696a0]">
                        Active Banner
                      </span>
                      <button
                        type="button"
                        onClick={handleClearBroadcast}
                        className="text-xs text-rose-400 hover:text-rose-300 cursor-pointer"
                      >
                        Dismiss / Remove
                      </button>
                    </div>
                    <div className="p-3.5 rounded-xl bg-[#182229] border border-[#2a3942] flex items-start gap-3">
                      <Info className="w-4 h-4 text-[#00a884] shrink-0 mt-0.5" />
                      <div>
                        <p className="text-xs font-semibold text-[#e9edef]">
                          {activeBroadcast.title}
                        </p>
                        <p className="text-xs text-[#d1d7db] mt-0.5">{activeBroadcast.message}</p>
                        <p className="text-[10px] font-mono text-[#8696a0] mt-1">
                          Published: {new Date(activeBroadcast.publishedAt).toLocaleString()}
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Exact User Lookup */}
              <div className="bg-[#111b21] border border-[#222e35] rounded-2xl p-5">
                <h2 className="text-sm font-semibold text-[#e9edef] mb-1">
                  Exact Directory Lookup
                </h2>
                <p className="text-xs text-[#8696a0] mb-4">
                  Query by exact @handle or email address (SHA-256 hash lookup).
                </p>

                <form onSubmit={handleLookup} className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 absolute left-3 top-2.5 text-[#8696a0]" />
                    <input
                      type="text"
                      value={lookupQuery}
                      onChange={(e) => setLookupQuery(e.target.value)}
                      placeholder="Search @handle or email..."
                      className="w-full pl-9 pr-4 py-2 bg-[#202c33] border border-[#2a3942] focus:border-[#00a884] focus:outline-none rounded-xl text-xs text-[#e9edef] placeholder-[#8696a0]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={lookupLoading || !lookupQuery.trim()}
                    className="px-4 py-2 bg-[#008069] hover:bg-[#00a884] text-white text-xs font-medium rounded-xl transition-colors disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                  >
                    {lookupLoading ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Search className="w-3.5 h-3.5" />
                    )}
                    <span>Inspect</span>
                  </button>
                </form>

                {lookupError && (
                  <div className="mt-4 p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl text-xs text-amber-300 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
                    <span>{lookupError}</span>
                  </div>
                )}

                {lookupResult && (
                  <div className="mt-4 p-4 bg-[#182229] border border-[#2a3942] rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <div
                        className="w-11 h-11 rounded-full flex items-center justify-center font-bold text-white"
                        style={{ backgroundColor: lookupResult.avatarColor }}
                      >
                        {lookupResult.displayName.charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-[#e9edef]">
                          {lookupResult.displayName}
                        </p>
                        <p className="text-xs font-mono text-[#00a884]">@{lookupResult.handle}</p>
                        <p className="text-[11px] font-mono text-[#8696a0] mt-0.5">
                          UID: {lookupResult.uid}
                        </p>
                      </div>
                    </div>
                    {onSelectUserForChat && (
                      <button
                        type="button"
                        onClick={() => onSelectUserForChat(lookupResult)}
                        className="px-3 py-1.5 bg-[#008069] hover:bg-[#00a884] text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-center"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Open Chat</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Validation Blueprint */}
              <div className="bg-[#111b21] border border-[#222e35] rounded-2xl p-5">
                <h2 className="text-sm font-semibold text-[#e9edef] mb-3 flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-[#00a884]" />
                  <span>Platform Validation Rules &amp; Palette</span>
                </h2>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs font-mono">
                  <div className="p-3 rounded-xl bg-[#182229] border border-[#222e35]">
                    <span className="text-[10px] text-[#8696a0] block">HANDLE</span>
                    <span className="text-[#00a884] font-bold">
                      {VALIDATION_RULES.HANDLE_MIN_LENGTH}-{VALIDATION_RULES.HANDLE_MAX_LENGTH} chars
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-[#182229] border border-[#222e35]">
                    <span className="text-[10px] text-[#8696a0] block">MESSAGE MAX</span>
                    <span className="text-[#00a884] font-bold">
                      {VALIDATION_RULES.MESSAGE_TEXT_MAX} chars
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-[#182229] border border-[#222e35]">
                    <span className="text-[10px] text-[#8696a0] block">PACKET PAYLOAD</span>
                    <span className="text-[#00a884] font-bold">
                      {VALIDATION_RULES.PACKET_PAYLOAD_MAX} chars
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-[#182229] border border-[#222e35]">
                    <span className="text-[10px] text-[#8696a0] block">GROUP MEMBERS</span>
                    <span className="text-[#00a884] font-bold">
                      Max {VALIDATION_RULES.GROUP_MEMBERS_MAX}
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-[#182229] border border-[#222e35]">
                    <span className="text-[10px] text-[#8696a0] block">PALETTE</span>
                    <div className="flex gap-1 mt-1">
                      {AVATAR_PALETTE.map((c) => (
                        <span
                          key={c}
                          className="w-3 h-3 rounded-full"
                          style={{ backgroundColor: c }}
                          title={c}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* TAB 7: AUDIT LOGS                                               */}
          {/* =============================================================== */}
          {activeTab === 'logs' && (
            <div className="bg-[#111b21] border border-[#222e35] rounded-2xl p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-sm font-semibold text-[#e9edef] flex items-center gap-2">
                    <Terminal className="w-4 h-4 text-[#00a884]" />
                    <span>Admin Audit Trail</span>
                  </h2>
                  <p className="text-xs text-[#8696a0] mt-0.5">
                    Persistent &amp; session-level administrative operations log.
                  </p>
                </div>
                <span className="text-xs font-mono text-[#8696a0]">
                  {combinedAuditLogs.length} events
                </span>
              </div>

              <div className="space-y-2">
                {combinedAuditLogs.map((log) => (
                  <div
                    key={log.id}
                    className="p-3 bg-[#182229] border border-[#222e35] rounded-xl flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Clock className="w-3.5 h-3.5 text-[#8696a0] shrink-0" />
                      <span className="text-[#e9edef] truncate">{log.action}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {log.actorLabel && (
                        <span className="hidden sm:inline text-[10px] text-[#8696a0]">
                          {log.actorLabel}
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-[#111b21] text-[#00a884] uppercase">
                        {log.type}
                      </span>
                      <span className="font-mono text-[10px] text-[#8696a0]">
                        {log.createdAt ? formatFullDateTime(log.createdAt) : log.timestamp}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* =================================================================== */}
      {/* USER DOSSIER MODAL (Full User Info, Logins & Conversations)         */}
      {/* =================================================================== */}
      {selectedUserDossier && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#111b21] border border-[#2a3942] rounded-2xl max-w-3xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
            {/* Header */}
            <div className="p-5 bg-[#182229] border-b border-[#222e35] flex items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <div
                  className="w-12 h-12 rounded-full flex items-center justify-center font-bold text-white text-base shrink-0"
                  style={{ backgroundColor: selectedUserDossier.avatarColor }}
                >
                  {selectedUserDossier.displayName.slice(0, 2).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-bold text-[#e9edef] truncate">
                      {selectedUserDossier.displayName}
                    </h3>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                        selectedUserDossier.isOnline
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-slate-500/20 text-slate-300'
                      }`}
                    >
                      {selectedUserDossier.isOnline ? 'Online' : 'Offline'}
                    </span>
                  </div>
                  <p className="text-xs font-mono text-[#00a884]">
                    @{selectedUserDossier.handle} · {selectedUserDossier.email}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedUserDossier(null)}
                className="p-2 rounded-lg text-[#8696a0] hover:text-[#e9edef] hover:bg-[#202c33] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
              {/* Identity & Telemetry Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 rounded-xl bg-[#182229] border border-[#222e35]">
                  <span className="text-[10px] text-[#8696a0] uppercase block">User ID (UID)</span>
                  <div className="flex items-center justify-between gap-2 mt-1 font-mono text-[11px] text-[#e9edef]">
                    <span className="truncate">{selectedUserDossier.uid}</span>
                    <button
                      type="button"
                      onClick={() => handleCopyText('dossier-uid', selectedUserDossier.uid)}
                      className="text-[#00a884] hover:opacity-80 cursor-pointer shrink-0"
                    >
                      {copiedId === 'dossier-uid' ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-[#182229] border border-[#222e35]">
                  <span className="text-[10px] text-[#8696a0] uppercase block">
                    Auth Provider &amp; Verification
                  </span>
                  <p className="mt-1 font-mono text-[#e9edef]">
                    {selectedUserDossier.provider} ·{' '}
                    {selectedUserDossier.emailVerified ? 'Verified' : 'Unverified'}
                  </p>
                </div>

                <div className="p-3 rounded-xl bg-[#182229] border border-[#222e35]">
                  <span className="text-[10px] text-[#8696a0] uppercase block">
                    Account Created
                  </span>
                  <p className="mt-1 font-mono text-[#e9edef]">
                    {selectedUserDossier.accountCreatedAt
                      ? formatFullDateTime(selectedUserDossier.accountCreatedAt)
                      : formatFullDateTime(selectedUserDossier.createdAt)}
                  </p>
                </div>

                <div className="p-3 rounded-xl bg-[#182229] border border-[#222e35]">
                  <span className="text-[10px] text-[#8696a0] uppercase block">
                    Last Sign-In &amp; Count
                  </span>
                  <p className="mt-1 font-mono text-[#e9edef]">
                    {formatFullDateTime(
                      selectedUserDossier.lastLoginAt || selectedUserDossier.lastAuthSignInTime
                    )}{' '}
                    ({selectedUserDossier.loginCount} logins)
                  </p>
                </div>

                <div className="p-3 rounded-xl bg-[#182229] border border-[#222e35]">
                  <span className="text-[10px] text-[#8696a0] uppercase block">
                    Last Device &amp; Platform
                  </span>
                  <p className="mt-1 text-[#e9edef]">
                    {selectedUserDossier.lastDevice} · {selectedUserDossier.lastPlatform} (
                    {selectedUserDossier.lastScreenSize})
                  </p>
                </div>

                <div className="p-3 rounded-xl bg-[#182229] border border-[#222e35]">
                  <span className="text-[10px] text-[#8696a0] uppercase block">
                    Timezone &amp; Bio
                  </span>
                  <p className="mt-1 text-[#e9edef]">
                    {selectedUserDossier.lastTimezone} · &ldquo;
                    {selectedUserDossier.about || 'No bio'}&rdquo;
                  </p>
                </div>
              </div>

              {selectedUserDossier.lastUserAgent && (
                <div className="p-3 rounded-xl bg-[#182229] border border-[#222e35]">
                  <span className="text-[10px] text-[#8696a0] uppercase block mb-1">
                    Last User-Agent String
                  </span>
                  <p className="font-mono text-[10px] text-[#d1d7db] break-all">
                    {selectedUserDossier.lastUserAgent}
                  </p>
                </div>
              )}

              {/* User's Conversations */}
              <div>
                <h4 className="text-xs font-semibold text-[#e9edef] mb-2">
                  Conversations Participated In
                </h4>
                <div className="space-y-2">
                  {(snapshot?.chats || [])
                    .filter(
                      (c) =>
                        c.userOneId === selectedUserDossier.uid ||
                        c.userTwoId === selectedUserDossier.uid
                    )
                    .map((c) => (
                      <button
                        key={c.chatId}
                        type="button"
                        onClick={() => {
                          setSelectedUserDossier(null);
                          jumpToConversation('direct', c.chatId);
                        }}
                        className="w-full text-left p-2.5 rounded-xl bg-[#182229] hover:bg-[#202c33] border border-[#222e35] flex items-center justify-between cursor-pointer"
                      >
                        <div>
                          <span className="font-semibold text-[#e9edef]">
                            {c.userOneName} ↔ {c.userTwoName}
                          </span>
                          <span className="block text-[11px] text-[#8696a0] truncate">
                            {c.lastMessagePreview || 'No messages yet'}
                          </span>
                        </div>
                        <span className="text-[10px] font-mono text-[#00a884]">
                          {(snapshot?.chatMessagesMap[c.chatId] || []).length} msgs →
                        </span>
                      </button>
                    ))}

                  {(snapshot?.groups || [])
                    .filter((g) => g.memberIds.includes(selectedUserDossier.uid))
                    .map((g) => (
                      <button
                        key={g.groupId}
                        type="button"
                        onClick={() => {
                          setSelectedUserDossier(null);
                          jumpToConversation('group', g.groupId);
                        }}
                        className="w-full text-left p-2.5 rounded-xl bg-[#182229] hover:bg-[#202c33] border border-[#222e35] flex items-center justify-between cursor-pointer"
                      >
                        <div>
                          <span className="font-semibold text-[#e9edef]">Group: {g.name}</span>
                          <span className="block text-[11px] text-[#8696a0] truncate">
                            {g.lastMessagePreview || 'Group created'}
                          </span>
                        </div>
                        <span className="text-[10px] font-mono text-[#00a884]">
                          {(snapshot?.groupMessagesMap[g.groupId] || []).length} msgs →
                        </span>
                      </button>
                    ))}
                </div>
              </div>

              {/* User's Specific Login History */}
              <div>
                <h4 className="text-xs font-semibold text-[#e9edef] mb-2">
                  User Login &amp; Session History
                </h4>
                <div className="space-y-1.5 max-h-52 overflow-y-auto">
                  {(snapshot?.loginLogs || [])
                    .filter((l) => l.uid === selectedUserDossier.uid)
                    .map((l) => {
                      const badge = formatEventLabel(l.eventType);
                      return (
                        <div
                          key={l.id}
                          className="p-2.5 rounded-xl bg-[#182229] border border-[#222e35] flex items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[9px] font-bold border ${badge.classes}`}
                            >
                              {badge.label}
                            </span>
                            <span className="text-[#e9edef] truncate">{l.deviceSummary}</span>
                            <span className="text-[10px] text-[#8696a0] hidden sm:inline">
                              ({l.timezone})
                            </span>
                          </div>
                          <span className="font-mono text-[10px] text-[#8696a0] shrink-0">
                            {formatFullDateTime(l.createdAt)}
                          </span>
                        </div>
                      );
                    })}
                  {(snapshot?.loginLogs || []).filter((l) => l.uid === selectedUserDossier.uid)
                    .length === 0 && (
                    <p className="text-xs text-[#8696a0] py-2">
                      No login log entries recorded for this user yet.
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="p-4 bg-[#182229] border-t border-[#222e35] flex items-center justify-end gap-2">
              {onSelectUserForChat && (
                <button
                  type="button"
                  onClick={() => {
                    const target = selectedUserDossier;
                    setSelectedUserDossier(null);
                    onSelectUserForChat({
                      uid: target.uid,
                      handle: target.handle,
                      displayName: target.displayName,
                      about: target.about,
                      avatarColor: target.avatarColor,
                      createdAt: target.createdAt,
                      updatedAt: target.createdAt,
                    });
                  }}
                  className="px-3.5 py-2 bg-[#008069] hover:bg-[#00a884] text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>Message User</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedUserDossier(null)}
                className="px-3.5 py-2 bg-[#202c33] hover:bg-[#2a3942] text-[#e9edef] text-xs font-medium rounded-lg cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
