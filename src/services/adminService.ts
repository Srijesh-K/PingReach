import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import { CallRecord } from '../types/call';
import {
  AdminAuditEntry,
  ChatMessage,
  DirectChat,
  DirectoryEntry,
  GroupChat,
  GroupMessage,
  LoginLogEntry,
  SystemBroadcast,
  UserTelemetry,
} from '../types/chat';
import { sha256Hex } from './chatService';

const BROADCAST_STORAGE_KEY = 'pingreach_system_announcement';

export interface AdminUserRecord {
  uid: string;
  displayName: string;
  handle: string;
  email: string;
  about: string;
  avatarColor: string;
  provider: string;
  emailVerified: boolean;
  accountCreatedAt: string;
  lastAuthSignInTime: string;
  lastLoginAt: Timestamp | null;
  lastActiveAt: Timestamp | null;
  loginCount: number;
  lastDevice: string;
  lastPlatform: string;
  lastUserAgent: string;
  lastTimezone: string;
  lastScreenSize: string;
  isStandaloneApp: boolean;
  isOnline: boolean;
  createdAt: Timestamp | null;
  hasTelemetry: boolean;
  totalMessagesSent: number;
  directChatCount: number;
  groupCount: number;
  deletedMessagesCount: number;
}

export interface AdminDeletedMessageRecord {
  id: string;
  scope: 'direct' | 'group';
  conversationId: string;
  conversationTitle: string;
  participantsLabel: string;
  senderId: string;
  senderName: string;
  recipientId?: string;
  recipientName?: string;
  deletionType: 'everyone' | 'for_me' | 'both';
  isDeletedForEveryone: boolean;
  deletedForUids: string[];
  deletedByUid?: string;
  deletedAt: Timestamp | null;
  sentAt: Timestamp | null;
  recoveredText: string;
  currentText: string;
  message: ChatMessage | GroupMessage;
}

export interface AdminDashboardSnapshot {
  users: AdminUserRecord[];
  loginLogs: LoginLogEntry[];
  chats: DirectChat[];
  groups: GroupChat[];
  chatMessagesMap: Record<string, ChatMessage[]>;
  groupMessagesMap: Record<string, GroupMessage[]>;
  deletedMessages: AdminDeletedMessageRecord[];
  calls: CallRecord[];
  auditLogs: AdminAuditEntry[];
  permissionErrors: string[];
  fetchedAt: Date;
}

export function tsToMillis(ts?: Timestamp | null): number {
  if (!ts) return 0;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof (ts as unknown as { seconds?: number }).seconds === 'number') {
    return (ts as unknown as { seconds: number }).seconds * 1000;
  }
  return 0;
}

export async function ensureAdminFirestoreSession(passcode: string): Promise<{
  connected: boolean;
  needsAuth: boolean;
  error?: string;
}> {
  const user = auth.currentUser;
  if (!user) {
    return { connected: false, needsAuth: true };
  }
  if (!user.emailVerified) {
    return {
      connected: false,
      needsAuth: true,
      error: 'Signed-in Firebase account email is not verified.',
    };
  }

  try {
    const passcodeHash = await sha256Hex(passcode);
    await setDoc(doc(db, 'adminSessions', user.uid), {
      uid: user.uid,
      passcodeHash,
      email: (user.email || '').slice(0, 254),
      displayName: (user.displayName || user.email || 'Admin').slice(0, 60),
      grantedAt: serverTimestamp(),
    });
    return { connected: true, needsAuth: false };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { connected: false, needsAuth: false, error: msg };
  }
}

export async function revokeAdminFirestoreSession(): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  try {
    await deleteDoc(doc(db, 'adminSessions', user.uid));
  } catch {
    // ignore cleanup failures
  }
}

export async function loadAllAdminData(): Promise<AdminDashboardSnapshot> {
  const permissionErrors: string[] = [];

  const safeGetDocs = async <T>(colPath: string): Promise<T[]> => {
    try {
      const snap = await getDocs(collection(db, colPath));
      return snap.docs.map((d) => ({ id: d.id, ...(d.data() as object) }) as unknown as T);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('insufficient')) {
        permissionErrors.push(colPath);
      }
      console.warn(`Admin fetch skipped for ${colPath}:`, msg);
      return [];
    }
  };

  const [telemetryList, handlesList, loginLogsRaw, chatsRaw, groupsRaw, callsRaw, auditRaw] =
    await Promise.all([
      safeGetDocs<UserTelemetry>('userTelemetry'),
      safeGetDocs<DirectoryEntry>('handles'),
      safeGetDocs<LoginLogEntry>('loginLogs'),
      safeGetDocs<DirectChat>('chats'),
      safeGetDocs<GroupChat>('groups'),
      safeGetDocs<CallRecord>('calls'),
      safeGetDocs<AdminAuditEntry>('adminAuditLogs'),
    ]);

  const chats = [...chatsRaw].sort((a, b) => tsToMillis(b.updatedAt) - tsToMillis(a.updatedAt));
  const groups = [...groupsRaw].sort((a, b) => tsToMillis(b.updatedAt) - tsToMillis(a.updatedAt));
  const loginLogs = [...loginLogsRaw].sort(
    (a, b) => tsToMillis(b.createdAt) - tsToMillis(a.createdAt)
  );
  const calls = [...callsRaw].sort((a, b) => tsToMillis(b.createdAt) - tsToMillis(a.createdAt));
  const auditLogs = [...auditRaw].sort((a, b) => tsToMillis(b.createdAt) - tsToMillis(a.createdAt));

  // Fetch all messages for all direct chats and groups in parallel
  const chatMessagesMap: Record<string, ChatMessage[]> = {};
  const groupMessagesMap: Record<string, GroupMessage[]> = {};

  await Promise.all([
    ...chats.map(async (chat) => {
      try {
        const snap = await getDocs(collection(db, 'chats', chat.chatId, 'messages'));
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMessage, 'id'>) }))
          .sort((a, b) => tsToMillis(a.createdAt) - tsToMillis(b.createdAt));
        chatMessagesMap[chat.chatId] = list;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.toLowerCase().includes('permission')) {
          permissionErrors.push(`chats/${chat.chatId}/messages`);
        }
        chatMessagesMap[chat.chatId] = [];
      }
    }),
    ...groups.map(async (group) => {
      try {
        const snap = await getDocs(collection(db, 'groups', group.groupId, 'messages'));
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<GroupMessage, 'id'>) }))
          .sort((a, b) => tsToMillis(a.createdAt) - tsToMillis(b.createdAt));
        groupMessagesMap[group.groupId] = list;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.toLowerCase().includes('permission')) {
          permissionErrors.push(`groups/${group.groupId}/messages`);
        }
        groupMessagesMap[group.groupId] = [];
      }
    }),
  ]);

  // Build user directory merged from userTelemetry + handles + chat participants
  const userMap = new Map<string, AdminUserRecord>();

  for (const h of handlesList) {
    userMap.set(h.uid, {
      uid: h.uid,
      displayName: h.displayName,
      handle: h.handle,
      email: 'Hidden until next login',
      about: h.about || '',
      avatarColor: h.avatarColor || '#008069',
      provider: 'unknown',
      emailVerified: true,
      accountCreatedAt: '',
      lastAuthSignInTime: '',
      lastLoginAt: null,
      lastActiveAt: null,
      loginCount: 0,
      lastDevice: 'Not recorded yet',
      lastPlatform: '-',
      lastUserAgent: '',
      lastTimezone: '-',
      lastScreenSize: '-',
      isStandaloneApp: false,
      isOnline: false,
      createdAt: h.createdAt,
      hasTelemetry: false,
      totalMessagesSent: 0,
      directChatCount: 0,
      groupCount: 0,
      deletedMessagesCount: 0,
    });
  }

  for (const t of telemetryList) {
    userMap.set(t.uid, {
      uid: t.uid,
      displayName: t.displayName,
      handle: t.handle,
      email: t.email || '-',
      about: t.about || '',
      avatarColor: t.avatarColor || '#008069',
      provider: t.provider || 'google.com',
      emailVerified: Boolean(t.emailVerified),
      accountCreatedAt: t.accountCreatedAt || '',
      lastAuthSignInTime: t.lastAuthSignInTime || '',
      lastLoginAt: t.lastLoginAt || null,
      lastActiveAt: t.lastActiveAt || null,
      loginCount: t.loginCount || 1,
      lastDevice: t.lastDevice || 'Browser',
      lastPlatform: t.lastPlatform || '-',
      lastUserAgent: t.lastUserAgent || '',
      lastTimezone: t.lastTimezone || '-',
      lastScreenSize: t.lastScreenSize || '-',
      isStandaloneApp: Boolean(t.isStandaloneApp),
      isOnline: Boolean(t.isOnline),
      createdAt: t.createdAt || null,
      hasTelemetry: true,
      totalMessagesSent: 0,
      directChatCount: 0,
      groupCount: 0,
      deletedMessagesCount: 0,
    });
  }

  // Ensure any chat participants missing from handles/telemetry also appear
  for (const c of chats) {
    if (!userMap.has(c.userOneId)) {
      userMap.set(c.userOneId, {
        uid: c.userOneId,
        displayName: c.userOneName,
        handle: c.userOneHandle,
        email: '-',
        about: '',
        avatarColor: c.userOneColor || '#008069',
        provider: 'unknown',
        emailVerified: true,
        accountCreatedAt: '',
        lastAuthSignInTime: '',
        lastLoginAt: null,
        lastActiveAt: null,
        loginCount: 0,
        lastDevice: 'Not recorded yet',
        lastPlatform: '-',
        lastUserAgent: '',
        lastTimezone: '-',
        lastScreenSize: '-',
        isStandaloneApp: false,
        isOnline: false,
        createdAt: c.createdAt,
        hasTelemetry: false,
        totalMessagesSent: 0,
        directChatCount: 0,
        groupCount: 0,
        deletedMessagesCount: 0,
      });
    }
    if (!userMap.has(c.userTwoId)) {
      userMap.set(c.userTwoId, {
        uid: c.userTwoId,
        displayName: c.userTwoName,
        handle: c.userTwoHandle,
        email: '-',
        about: '',
        avatarColor: c.userTwoColor || '#0F766E',
        provider: 'unknown',
        emailVerified: true,
        accountCreatedAt: '',
        lastAuthSignInTime: '',
        lastLoginAt: null,
        lastActiveAt: null,
        loginCount: 0,
        lastDevice: 'Not recorded yet',
        lastPlatform: '-',
        lastUserAgent: '',
        lastTimezone: '-',
        lastScreenSize: '-',
        isStandaloneApp: false,
        isOnline: false,
        createdAt: c.createdAt,
        hasTelemetry: false,
        totalMessagesSent: 0,
        directChatCount: 0,
        groupCount: 0,
        deletedMessagesCount: 0,
      });
    }

    const u1 = userMap.get(c.userOneId);
    const u2 = userMap.get(c.userTwoId);
    if (u1) u1.directChatCount += 1;
    if (u2) u2.directChatCount += 1;
  }

  for (const g of groups) {
    for (const mid of g.memberIds || []) {
      const u = userMap.get(mid);
      if (u) u.groupCount += 1;
    }
  }

  // Aggregate deleted messages & per-user message counts
  const deletedMessages: AdminDeletedMessageRecord[] = [];

  for (const chat of chats) {
    const msgs = chatMessagesMap[chat.chatId] || [];
    const nameForUid = (uid: string) => {
      if (uid === chat.userOneId) return `${chat.userOneName} (@${chat.userOneHandle})`;
      if (uid === chat.userTwoId) return `${chat.userTwoName} (@${chat.userTwoHandle})`;
      return userMap.get(uid)?.displayName || uid;
    };

    for (const m of msgs) {
      const senderRecord = userMap.get(m.senderId);
      if (senderRecord) senderRecord.totalMessagesSent += 1;

      const isEveryone = Boolean(m.isDeletedForEveryone);
      const deletedForUids = m.deletedFor || [];
      const isForMe = deletedForUids.length > 0;

      if (isEveryone || isForMe) {
        if (senderRecord) senderRecord.deletedMessagesCount += 1;

        const recoveredText =
          m.deletedText ||
          m.originalText ||
          (m.dataPacket?.title
            ? `[${m.dataPacket.category || m.kind}] ${m.dataPacket.title}`
            : m.text);

        deletedMessages.push({
          id: m.id,
          scope: 'direct',
          conversationId: chat.chatId,
          conversationTitle: `${chat.userOneName} ↔ ${chat.userTwoName}`,
          participantsLabel: `@${chat.userOneHandle} ↔ @${chat.userTwoHandle}`,
          senderId: m.senderId,
          senderName: nameForUid(m.senderId),
          recipientId: m.recipientId,
          recipientName: nameForUid(m.recipientId),
          deletionType: isEveryone && isForMe ? 'both' : isEveryone ? 'everyone' : 'for_me',
          isDeletedForEveryone: isEveryone,
          deletedForUids,
          deletedByUid: m.deletedBy || (isEveryone ? m.senderId : deletedForUids[0]),
          deletedAt: m.deletedAt || m.updatedAt || m.createdAt,
          sentAt: m.createdAt,
          recoveredText,
          currentText: m.text,
          message: m,
        });
      }
    }
  }

  for (const group of groups) {
    const msgs = groupMessagesMap[group.groupId] || [];
    for (const m of msgs) {
      const senderRecord = userMap.get(m.senderId);
      if (senderRecord) senderRecord.totalMessagesSent += 1;

      const isEveryone = Boolean(m.isDeletedForEveryone);
      const deletedForUids = m.deletedFor || [];
      const isForMe = deletedForUids.length > 0;

      if (isEveryone || isForMe) {
        if (senderRecord) senderRecord.deletedMessagesCount += 1;

        const recoveredText =
          m.deletedText ||
          m.originalText ||
          (m.dataPacket?.title
            ? `[${m.dataPacket.category || m.kind}] ${m.dataPacket.title}`
            : m.text);

        deletedMessages.push({
          id: m.id,
          scope: 'group',
          conversationId: group.groupId,
          conversationTitle: group.name,
          participantsLabel: `Group · ${group.memberIds.length} members`,
          senderId: m.senderId,
          senderName: `${m.senderName}`,
          deletionType: isEveryone && isForMe ? 'both' : isEveryone ? 'everyone' : 'for_me',
          isDeletedForEveryone: isEveryone,
          deletedForUids,
          deletedByUid: m.deletedBy || (isEveryone ? m.senderId : deletedForUids[0]),
          deletedAt: m.deletedAt || m.updatedAt || m.createdAt,
          sentAt: m.createdAt,
          recoveredText,
          currentText: m.text,
          message: m,
        });
      }
    }
  }

  deletedMessages.sort(
    (a, b) => tsToMillis(b.deletedAt || b.sentAt) - tsToMillis(a.deletedAt || a.sentAt)
  );

  const users = Array.from(userMap.values()).sort((a, b) => {
    if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
    const aActive = Math.max(tsToMillis(a.lastActiveAt), tsToMillis(a.lastLoginAt), tsToMillis(a.createdAt));
    const bActive = Math.max(tsToMillis(b.lastActiveAt), tsToMillis(b.lastLoginAt), tsToMillis(b.createdAt));
    return bActive - aActive;
  });

  return {
    users,
    loginLogs,
    chats,
    groups,
    chatMessagesMap,
    groupMessagesMap,
    deletedMessages,
    calls,
    auditLogs,
    permissionErrors: Array.from(new Set(permissionErrors)),
    fetchedAt: new Date(),
  };
}

export function subscribeAdminDirectMessages(
  chatId: string,
  onMessages: (messages: ChatMessage[]) => void
): () => void {
  const q = query(collection(db, 'chats', chatId, 'messages'));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMessage, 'id'>) }))
        .sort((a, b) => tsToMillis(a.createdAt) - tsToMillis(b.createdAt));
      onMessages(list);
    },
    (err) => {
      console.warn('subscribeAdminDirectMessages error:', err);
    }
  );
}

export function subscribeAdminGroupMessages(
  groupId: string,
  onMessages: (messages: GroupMessage[]) => void
): () => void {
  const q = query(collection(db, 'groups', groupId, 'messages'));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<GroupMessage, 'id'>) }))
        .sort((a, b) => tsToMillis(a.createdAt) - tsToMillis(b.createdAt));
      onMessages(list);
    },
    (err) => {
      console.warn('subscribeAdminGroupMessages error:', err);
    }
  );
}

export async function publishSystemBroadcast(payload: SystemBroadcast): Promise<void> {
  try {
    localStorage.setItem(BROADCAST_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore
  }
  if (auth.currentUser) {
    await setDoc(doc(db, 'systemBroadcasts', 'active'), payload);
  }
}

export async function clearSystemBroadcast(): Promise<void> {
  try {
    localStorage.removeItem(BROADCAST_STORAGE_KEY);
  } catch {
    // ignore
  }
  if (auth.currentUser) {
    await deleteDoc(doc(db, 'systemBroadcasts', 'active')).catch(() => {});
  }
}

export async function writeAdminAuditLog(
  action: string,
  type: AdminAuditEntry['type']
): Promise<AdminAuditEntry> {
  const timestamp = new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const user = auth.currentUser;
  const entry: AdminAuditEntry = {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp,
    action,
    type,
    actorUid: user?.uid || 'local_admin',
    actorLabel: user?.email || 'Passcode Session',
  };

  if (user) {
    try {
      const ref = doc(collection(db, 'adminAuditLogs'));
      entry.id = ref.id;
      await setDoc(ref, {
        ...entry,
        createdAt: serverTimestamp(),
      });
    } catch {
      // keep local entry even if Firestore rules not yet synced
    }
  }
  return entry;
}
