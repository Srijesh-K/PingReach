import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  AVATAR_PALETTE,
  BlockedUserEntry,
  ChatMessage,
  ContactEntry,
  DataPacket,
  DirectChat,
  DirectoryEntry,
  GroupChat,
  GroupMessage,
  LoginEventType,
  MessageKind,
  PinDuration,
  PrivateUserInfo,
  PublicProfile,
  SystemBroadcast,
  TypingStatusEntry,
  UserTelemetry,
  VALIDATION_RULES,
} from '../types/chat';

export async function sha256Hex(value: string): Promise<string> {
  const normalized = value.trim().toLowerCase();
  const encoded = new TextEncoder().encode(normalized);
  const hashBuffer = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function clampString(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

function deriveBaseHandle(displayName: string, email: string, uid: string): string {
  const source = (email.split('@')[0] || displayName || 'user')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');

  const uidSuffix = uid
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 4);

  const core = source.length >= 3 ? source.slice(0, 30) : `member_${uidSuffix || '01'}`;
  return core.slice(0, VALIDATION_RULES.HANDLE_MAX_LENGTH);
}

function pickColorForUid(uid: string): string {
  let sum = 0;
  for (let i = 0; i < uid.length; i += 1) {
    sum = (sum + uid.charCodeAt(i)) % AVATAR_PALETTE.length;
  }
  return AVATAR_PALETTE[sum];
}

export function buildCanonicalChatId(uidA: string, uidB: string): {
  chatId: string;
  userOneId: string;
  userTwoId: string;
} {
  // Standard ASCII code-point '<' matches Firestore CEL string '<'
  const userOneId = uidA < uidB ? uidA : uidB;
  const userTwoId = uidA < uidB ? uidB : uidA;
  return {
    chatId: `${userOneId}__${userTwoId}`,
    userOneId,
    userTwoId,
  };
}

export async function ensureUserAccount(user: User): Promise<{
  profile: PublicProfile | null;
  privateInfo: PrivateUserInfo | null;
  needsVerification: boolean;
}> {
  if (!user.emailVerified || !user.email) {
    return {
      profile: null,
      privateInfo: null,
      needsVerification: true,
    };
  }

  const publicPath = `users/${user.uid}/public/profile`;
  const privatePath = `users/${user.uid}/private/info`;

  let publicSnap;
  let privateSnap;
  try {
    [publicSnap, privateSnap] = await Promise.all([
      getDoc(doc(db, 'users', user.uid, 'public', 'profile')),
      getDoc(doc(db, 'users', user.uid, 'private', 'info')),
    ]);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, publicPath);
  }

  if (publicSnap.exists() && privateSnap.exists()) {
    return {
      profile: publicSnap.data() as PublicProfile,
      privateInfo: privateSnap.data() as PrivateUserInfo,
      needsVerification: false,
    };
  }

  const emailHash = await sha256Hex(user.email);
  const publicData = publicSnap.exists() ? (publicSnap.data() as PublicProfile) : null;
  const privateData = privateSnap.exists() ? (privateSnap.data() as PrivateUserInfo) : null;

  const rawName = user.displayName || user.email.split('@')[0] || 'WhatsConnect User';
  const displayName = publicData?.displayName || clampString(rawName, VALIDATION_RULES.DISPLAY_NAME_MAX) || 'User';
  const avatarColor = publicData?.avatarColor || pickColorForUid(user.uid);
  const about = publicData?.about || 'Available on WhatsConnect';

  // Ensure handle uniqueness via exact getDoc check
  let candidateHandle = publicData?.handle || deriveBaseHandle(displayName, user.email, user.uid);
  let existingHandleSnap;
  try {
    existingHandleSnap = await getDoc(doc(db, 'handles', candidateHandle));
    if (existingHandleSnap.exists() && existingHandleSnap.data()?.uid !== user.uid) {
      const suffix = user.uid
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')
        .slice(0, 6);
      candidateHandle = `${candidateHandle.slice(0, 30)}_${suffix || '1'}`;
      existingHandleSnap = await getDoc(doc(db, 'handles', candidateHandle));
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `handles/${candidateHandle}`);
  }

  let existingLookupSnap;
  try {
    existingLookupSnap = await getDoc(doc(db, 'lookupHashes', emailHash));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `lookupHashes/${emailHash}`);
  }

  try {
    const batch = writeBatch(db);
    const now = serverTimestamp();
    let writeCount = 0;

    if (!publicSnap.exists()) {
      batch.set(doc(db, 'users', user.uid, 'public', 'profile'), {
        uid: user.uid,
        displayName,
        handle: candidateHandle,
        about,
        avatarColor,
        createdAt: now,
        updatedAt: now,
      });
      writeCount += 1;
    }

    if (!privateSnap.exists()) {
      batch.set(doc(db, 'users', user.uid, 'private', 'info'), {
        uid: user.uid,
        email: user.email.slice(0, VALIDATION_RULES.EMAIL_MAX),
        emailHash,
        createdAt: now,
        updatedAt: now,
      });
      writeCount += 1;
    }

    if (!existingHandleSnap?.exists()) {
      batch.set(doc(db, 'handles', candidateHandle), {
        uid: user.uid,
        handle: candidateHandle,
        displayName,
        about,
        avatarColor,
        createdAt: now,
        updatedAt: now,
      });
      writeCount += 1;
    }

    if (!existingLookupSnap?.exists()) {
      batch.set(doc(db, 'lookupHashes', emailHash), {
        uid: user.uid,
        handle: candidateHandle,
        displayName,
        about,
        avatarColor,
        createdAt: now,
        updatedAt: now,
      });
      writeCount += 1;
    }

    if (writeCount > 0) {
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, privatePath);
  }

  const nowTs = Timestamp.now();
  return {
    profile: {
      uid: user.uid,
      displayName,
      handle: candidateHandle,
      about,
      avatarColor,
      createdAt: publicData?.createdAt || nowTs,
      updatedAt: nowTs,
    },
    privateInfo: {
      uid: user.uid,
      email: user.email,
      emailHash,
      createdAt: privateData?.createdAt || nowTs,
      updatedAt: nowTs,
    },
    needsVerification: false,
  };
}

export async function updateMyProfile(params: {
  uid: string;
  handle: string;
  emailHash: string;
  displayName: string;
  about: string;
  avatarColor: string;
  activeChats: DirectChat[];
}): Promise<void> {
  const cleanName = clampString(params.displayName, VALIDATION_RULES.DISPLAY_NAME_MAX);
  const cleanAbout = params.about.trim().slice(0, VALIDATION_RULES.ABOUT_MAX);
  const cleanColor = VALIDATION_RULES.HEX_COLOR_PATTERN.test(params.avatarColor)
    ? params.avatarColor
    : AVATAR_PALETTE[0];

  if (!cleanName) {
    throw new Error('Display name cannot be empty.');
  }

  const path = `users/${params.uid}/public/profile`;
  try {
    const batch = writeBatch(db);
    const now = serverTimestamp();

    batch.update(doc(db, 'users', params.uid, 'public', 'profile'), {
      displayName: cleanName,
      about: cleanAbout,
      avatarColor: cleanColor,
      updatedAt: now,
    });

    batch.update(doc(db, 'handles', params.handle), {
      displayName: cleanName,
      about: cleanAbout,
      avatarColor: cleanColor,
      updatedAt: now,
    });

    batch.update(doc(db, 'lookupHashes', params.emailHash), {
      displayName: cleanName,
      about: cleanAbout,
      avatarColor: cleanColor,
      updatedAt: now,
    });

    // Sync display name and avatar color in up to 25 recent direct chats
    params.activeChats.slice(0, 25).forEach((chat) => {
      const chatRef = doc(db, 'chats', chat.chatId);
      if (chat.userOneId === params.uid) {
        batch.update(chatRef, {
          userOneName: cleanName,
          userOneColor: cleanColor,
          updatedAt: now,
        });
      } else if (chat.userTwoId === params.uid) {
        batch.update(chatRef, {
          userTwoName: cleanName,
          userTwoColor: cleanColor,
          updatedAt: now,
        });
      }
    });

    await batch.commit();

    // Best-effort sync to admin telemetry profile
    updateDoc(doc(db, 'userTelemetry', params.uid), {
      displayName: cleanName,
      about: cleanAbout,
      avatarColor: cleanColor,
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function lookupPersonByIdentifier(
  rawIdentifier: string
): Promise<DirectoryEntry | null> {
  const trimmed = rawIdentifier.trim().toLowerCase();
  if (!trimmed) return null;

  if (trimmed.includes('@') && trimmed.indexOf('@') > 0) {
    // Email lookup via privacy-preserving SHA-256 hash
    const emailHash = await sha256Hex(trimmed);
    const path = `lookupHashes/${emailHash}`;
    try {
      const snap = await getDoc(doc(db, 'lookupHashes', emailHash));
      return snap.exists() ? (snap.data() as DirectoryEntry) : null;
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }
  }

  // Handle lookup (@handle or handle)
  const cleanHandle = trimmed.replace(/^@/, '');
  if (!VALIDATION_RULES.HANDLE_PATTERN.test(cleanHandle)) {
    return null;
  }

  const path = `handles/${cleanHandle}`;
  try {
    const snap = await getDoc(doc(db, 'handles', cleanHandle));
    return snap.exists() ? (snap.data() as DirectoryEntry) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function savePersonToContacts(params: {
  ownerId: string;
  person: DirectoryEntry;
  nickname: string;
}): Promise<void> {
  if (params.ownerId === params.person.uid) {
    throw new Error('You cannot add yourself as an external contact.');
  }

  const path = `users/${params.ownerId}/contacts/${params.person.uid}`;
  const cleanNickname = clampString(params.nickname, VALIDATION_RULES.NICKNAME_MAX);

  try {
    const existingSnap = await getDoc(
      doc(db, 'users', params.ownerId, 'contacts', params.person.uid)
    );
    const now = serverTimestamp();

    if (existingSnap.exists()) {
      await updateDoc(doc(db, 'users', params.ownerId, 'contacts', params.person.uid), {
        contactName: clampString(params.person.displayName, VALIDATION_RULES.DISPLAY_NAME_MAX),
        nickname: cleanNickname,
        avatarColor: params.person.avatarColor,
        about: params.person.about.slice(0, VALIDATION_RULES.ABOUT_MAX),
        updatedAt: now,
      });
    } else {
      await setDoc(doc(db, 'users', params.ownerId, 'contacts', params.person.uid), {
        ownerId: params.ownerId,
        contactUid: params.person.uid,
        contactHandle: params.person.handle,
        contactName: clampString(params.person.displayName, VALIDATION_RULES.DISPLAY_NAME_MAX),
        nickname: cleanNickname,
        avatarColor: params.person.avatarColor,
        about: params.person.about.slice(0, VALIDATION_RULES.ABOUT_MAX),
        createdAt: now,
        updatedAt: now,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteSavedContact(ownerId: string, contactUid: string): Promise<void> {
  const path = `users/${ownerId}/contacts/${contactUid}`;
  try {
    await deleteDoc(doc(db, 'users', ownerId, 'contacts', contactUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeToContacts(
  ownerId: string,
  onContacts: (contacts: ContactEntry[]) => void
): () => void {
  const path = `users/${ownerId}/contacts`;
  const q = query(collection(db, 'users', ownerId, 'contacts'), where('ownerId', '==', ownerId));

  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => d.data() as ContactEntry);
      list.sort((a, b) =>
        (a.nickname || a.contactName).localeCompare(b.nickname || b.contactName)
      );
      onContacts(list);
    },
    (error) => {
      console.warn('subscribeToContacts error:', error);
    }
  );
}

async function sendBlockEventNotice(
  me: PublicProfile,
  targetUid: string,
  eventType: 'system_block' | 'system_unblock'
): Promise<void> {
  try {
    const { chatId } = buildCanonicalChatId(me.uid, targetUid);
    const chatSnap = await getDoc(doc(db, 'chats', chatId));
    if (!chatSnap.exists()) return;

    await sendChatMessage({
      chat: chatSnap.data() as DirectChat,
      me,
      kind: 'text',
      text: eventType === 'system_block' ? '[Blocked]' : '[Unblocked]',
      dataPacket: {
        title: 'block_event',
        category: eventType,
      },
    });
  } catch (err) {
    console.warn('Could not send block status notice:', err);
  }
}

export async function blockUser(params: {
  ownerId: string;
  me?: PublicProfile;
  target: {
    uid: string;
    handle: string;
    displayName: string;
    avatarColor: string;
  };
}): Promise<void> {
  if (params.ownerId === params.target.uid) {
    throw new Error('You cannot block yourself.');
  }

  // Send the small chat notice before creating the block document so rules allow it
  if (params.me) {
    await sendBlockEventNotice(params.me, params.target.uid, 'system_block');
  }

  const path = `users/${params.ownerId}/blocked/${params.target.uid}`;
  const normalizedHandle = params.target.handle
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .slice(0, VALIDATION_RULES.HANDLE_MAX_LENGTH);
  const safeHandle =
    normalizedHandle.length >= VALIDATION_RULES.HANDLE_MIN_LENGTH
      ? normalizedHandle
      : `user_${params.target.uid.slice(0, 6).toLowerCase()}`;
  const safeColor = VALIDATION_RULES.HEX_COLOR_PATTERN.test(params.target.avatarColor)
    ? params.target.avatarColor
    : '#008069';

  try {
    await setDoc(doc(db, 'users', params.ownerId, 'blocked', params.target.uid), {
      ownerId: params.ownerId,
      blockedUid: params.target.uid,
      blockedHandle: safeHandle,
      blockedName:
        clampString(params.target.displayName, VALIDATION_RULES.DISPLAY_NAME_MAX) || 'User',
      avatarColor: safeColor,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function unblockUser(
  ownerId: string,
  blockedUid: string,
  me?: PublicProfile
): Promise<void> {
  const path = `users/${ownerId}/blocked/${blockedUid}`;
  try {
    await deleteDoc(doc(db, 'users', ownerId, 'blocked', blockedUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }

  // Send the small unblocked chat notice after removing the block document
  if (me) {
    await sendBlockEventNotice(me, blockedUid, 'system_unblock');
  }
}

export function subscribeToBlockedUsers(
  ownerId: string,
  onBlocked: (blocked: BlockedUserEntry[]) => void
): () => void {
  const q = query(collection(db, 'users', ownerId, 'blocked'), where('ownerId', '==', ownerId));

  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => d.data() as BlockedUserEntry);
      list.sort((a, b) => a.blockedName.localeCompare(b.blockedName));
      onBlocked(list);
    },
    (error) => {
      console.warn('subscribeToBlockedUsers error:', error);
    }
  );
}

export function subscribeToBlockedByUser(
  myUid: string,
  partnerUid: string,
  onStatus: (isBlockedByPartner: boolean) => void
): () => void {
  return onSnapshot(
    doc(db, 'users', partnerUid, 'blocked', myUid),
    (snapshot) => {
      onStatus(snapshot.exists());
    },
    (error) => {
      console.warn('subscribeToBlockedByUser error:', error);
      onStatus(false);
    }
  );
}

export async function ensureDirectChat(
  me: PublicProfile,
  partner: {
    uid: string;
    handle: string;
    displayName: string;
    avatarColor: string;
  }
): Promise<DirectChat> {
  if (me.uid === partner.uid) {
    throw new Error('Select another person to start a conversation.');
  }

  const { chatId, userOneId, userTwoId } = buildCanonicalChatId(me.uid, partner.uid);
  const path = `chats/${chatId}`;
  const chatRef = doc(db, 'chats', chatId);

  try {
    const existingSnap = await getDoc(chatRef);
    if (existingSnap.exists()) {
      return existingSnap.data() as DirectChat;
    }

    const isMeOne = me.uid === userOneId;
    const now = serverTimestamp();

    const payload = {
      chatId,
      userOneId,
      userTwoId,
      userOneName: clampString(
        isMeOne ? me.displayName : partner.displayName,
        VALIDATION_RULES.DISPLAY_NAME_MAX
      ),
      userTwoName: clampString(
        isMeOne ? partner.displayName : me.displayName,
        VALIDATION_RULES.DISPLAY_NAME_MAX
      ),
      userOneHandle: isMeOne ? me.handle : partner.handle,
      userTwoHandle: isMeOne ? partner.handle : me.handle,
      userOneColor: isMeOne ? me.avatarColor : partner.avatarColor,
      userTwoColor: isMeOne ? partner.avatarColor : me.avatarColor,
      createdBy: me.uid,
      lastMessagePreview: '',
      lastMessageKind: 'none' as const,
      lastSenderId: me.uid,
      unreadForUserOne: 0,
      unreadForUserTwo: 0,
      createdAt: now,
      updatedAt: now,
    };

    await setDoc(chatRef, payload);

    const nowTs = Timestamp.now();
    return {
      ...payload,
      createdAt: nowTs,
      updatedAt: nowTs,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeToMyChats(
  uid: string,
  onChats: (chats: DirectChat[]) => void
): () => void {
  const path = 'chats';
  const mapOne = new Map<string, DirectChat>();
  const mapTwo = new Map<string, DirectChat>();

  const emitMerged = () => {
    const merged = new Map<string, DirectChat>([...mapOne, ...mapTwo]);
    const list = Array.from(merged.values());
    list.sort((a, b) => {
      const aTime = a.updatedAt?.toMillis?.() ?? 0;
      const bTime = b.updatedAt?.toMillis?.() ?? 0;
      return bTime - aTime;
    });
    onChats(list);
  };

  const qOne = query(collection(db, 'chats'), where('userOneId', '==', uid));
  const qTwo = query(collection(db, 'chats'), where('userTwoId', '==', uid));

  const unsubOne = onSnapshot(
    qOne,
    (snap) => {
      mapOne.clear();
      snap.docs.forEach((d) => {
        const data = d.data() as DirectChat;
        mapOne.set(data.chatId, data);
      });
      emitMerged();
    },
    (error) => {
      console.warn('subscribeToDirectChats (userOne) error:', error);
    }
  );

  const unsubTwo = onSnapshot(
    qTwo,
    (snap) => {
      mapTwo.clear();
      snap.docs.forEach((d) => {
        const data = d.data() as DirectChat;
        mapTwo.set(data.chatId, data);
      });
      emitMerged();
    },
    (error) => {
      console.warn('subscribeToDirectChats (userTwo) error:', error);
    }
  );

  return () => {
    unsubOne();
    unsubTwo();
  };
}

export function subscribeToChatMessages(
  chatId: string,
  uid: string,
  onMessages: (messages: ChatMessage[]) => void
): () => void {
  const path = `chats/${chatId}/messages`;
  const sentMap = new Map<string, ChatMessage>();
  const receivedMap = new Map<string, ChatMessage>();

  const emitMerged = () => {
    const merged = new Map<string, ChatMessage>([...sentMap, ...receivedMap]);
    const list = Array.from(merged.values());
    list.sort((a, b) => {
      const aTime = a.createdAt?.toMillis?.() ?? Number.MAX_SAFE_INTEGER;
      const bTime = b.createdAt?.toMillis?.() ?? Number.MAX_SAFE_INTEGER;
      return aTime - bTime;
    });
    onMessages(list);
  };

  const qSent = query(
    collection(db, 'chats', chatId, 'messages'),
    where('senderId', '==', uid)
  );
  const qReceived = query(
    collection(db, 'chats', chatId, 'messages'),
    where('recipientId', '==', uid)
  );

  const unsubSent = onSnapshot(
    qSent,
    (snap) => {
      sentMap.clear();
      snap.docs.forEach((d) => {
        sentMap.set(d.id, {
          id: d.id,
          ...(d.data() as Omit<ChatMessage, 'id'>),
        });
      });
      emitMerged();
    },
    (error) => {
      console.warn('subscribeToChatMessages (sent) error:', error);
    }
  );

  const unsubReceived = onSnapshot(
    qReceived,
    (snap) => {
      receivedMap.clear();
      snap.docs.forEach((d) => {
        receivedMap.set(d.id, {
          id: d.id,
          ...(d.data() as Omit<ChatMessage, 'id'>),
        });
      });
      emitMerged();
    },
    (error) => {
      console.warn('subscribeToChatMessages (received) error:', error);
    }
  );

  return () => {
    unsubSent();
    unsubReceived();
  };
}

export function buildSanitizedDataPacket(raw?: DataPacket): DataPacket | undefined {
  if (!raw) return undefined;
  const title = clampString(raw.title, VALIDATION_RULES.PACKET_TITLE_MAX) || 'Data Packet';
  const category = clampString(raw.category, VALIDATION_RULES.PACKET_CATEGORY_MAX) || 'Data';

  const clean: DataPacket = {
    title,
    category,
  };

  const f1Val = raw.fieldOneValue !== undefined ? clampString(raw.fieldOneValue, VALIDATION_RULES.PACKET_VALUE_MAX) : undefined;
  if (f1Val !== undefined && f1Val.length > 0) {
    clean.fieldOneLabel = clampString(raw.fieldOneLabel || 'Field 1', VALIDATION_RULES.PACKET_LABEL_MAX);
    clean.fieldOneValue = f1Val;
  }

  const f2Val = raw.fieldTwoValue !== undefined ? clampString(raw.fieldTwoValue, VALIDATION_RULES.PACKET_VALUE_MAX) : undefined;
  if (f2Val !== undefined && f2Val.length > 0) {
    clean.fieldTwoLabel = clampString(raw.fieldTwoLabel || 'Field 2', VALIDATION_RULES.PACKET_LABEL_MAX);
    clean.fieldTwoValue = f2Val;
  }

  const f3Val = raw.fieldThreeValue !== undefined ? clampString(raw.fieldThreeValue, VALIDATION_RULES.PACKET_VALUE_MAX) : undefined;
  if (f3Val !== undefined && f3Val.length > 0) {
    clean.fieldThreeLabel = clampString(raw.fieldThreeLabel || 'Field 3', VALIDATION_RULES.PACKET_LABEL_MAX);
    clean.fieldThreeValue = f3Val;
  }

  if (raw.codeLanguage !== undefined && raw.codeLanguage.trim().length > 0) {
    clean.codeLanguage = clampString(raw.codeLanguage, VALIDATION_RULES.PACKET_CODE_LANG_MAX);
  }
  if (raw.fileName !== undefined && raw.fileName.trim().length > 0) {
    clean.fileName = clampString(raw.fileName, VALIDATION_RULES.PACKET_FILENAME_MAX);
  }
  if (raw.fileMimeType !== undefined && raw.fileMimeType.trim().length > 0) {
    clean.fileMimeType = clampString(raw.fileMimeType, VALIDATION_RULES.PACKET_MIMETYPE_MAX);
  }
  if (raw.payloadBody !== undefined && raw.payloadBody.length > 0) {
    clean.payloadBody = raw.payloadBody.slice(0, VALIDATION_RULES.PACKET_PAYLOAD_MAX);
  }

  return clean;
}

export async function sendChatMessage(params: {
  chat: DirectChat;
  me: PublicProfile;
  kind: MessageKind;
  text: string;
  replyTo?: { text: string; senderName: string } | null;
  dataPacket?: DataPacket;
}): Promise<void> {
  const { chat, me, kind } = params;
  const recipientId = chat.userOneId === me.uid ? chat.userTwoId : chat.userOneId;
  const cleanText = clampString(params.text, VALIDATION_RULES.MESSAGE_TEXT_MAX);

  if (!cleanText) {
    throw new Error('Message cannot be empty.');
  }

  const messagesCol = collection(db, 'chats', chat.chatId, 'messages');
  const messageRef = doc(messagesCol);
  const path = `chats/${chat.chatId}/messages/${messageRef.id}`;

  const now = serverTimestamp();
  const messagePayload: Record<string, unknown> = {
    chatId: chat.chatId,
    senderId: me.uid,
    recipientId,
    senderName: clampString(me.displayName, VALIDATION_RULES.DISPLAY_NAME_MAX) || 'User',
    kind,
    text: cleanText,
    deliveryStatus: 'sent',
    starredBySender: false,
    starredByRecipient: false,
    createdAt: now,
    updatedAt: now,
  };

  if (params.replyTo && params.replyTo.text.trim()) {
    messagePayload.replyToText = clampString(
      params.replyTo.text,
      VALIDATION_RULES.REPLY_PREVIEW_MAX
    );
    messagePayload.replyToSender =
      clampString(params.replyTo.senderName, VALIDATION_RULES.DISPLAY_NAME_MAX) || 'User';
  }

  const sanitizedPacket = buildSanitizedDataPacket(params.dataPacket);
  if (sanitizedPacket) {
    messagePayload.dataPacket = sanitizedPacket;
  }

  const isMeUserOne = me.uid === chat.userOneId;
  const nextUnreadOne = isMeUserOne
    ? chat.unreadForUserOne
    : Math.min(9999, (chat.unreadForUserOne || 0) + 1);
  const nextUnreadTwo = isMeUserOne
    ? Math.min(9999, (chat.unreadForUserTwo || 0) + 1)
    : chat.unreadForUserTwo;

  const previewPrefix =
    kind === 'data_record'
      ? `[Record] ${sanitizedPacket?.title || cleanText}`
      : kind === 'code_snippet'
        ? `[Code] ${sanitizedPacket?.title || cleanText}`
        : kind === 'file_packet'
          ? `[File] ${sanitizedPacket?.fileName || sanitizedPacket?.title || cleanText}`
          : cleanText;

  try {
    const batch = writeBatch(db);
    batch.set(messageRef, messagePayload);
    batch.update(doc(db, 'chats', chat.chatId), {
      lastMessagePreview: clampString(previewPrefix, VALIDATION_RULES.CHAT_PREVIEW_MAX),
      lastMessageKind: kind,
      lastSenderId: me.uid,
      unreadForUserOne: nextUnreadOne,
      unreadForUserTwo: nextUnreadTwo,
      updatedAt: now,
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

const markingReadMessagesInFlight = new Set<string>();
let markingChatReadInFlight = new Set<string>();

export async function markChatAndMessagesRead(
  chat: DirectChat,
  messages: ChatMessage[],
  uid: string
): Promise<void> {
  const isUserOne = chat.userOneId === uid;
  const myUnreadCount = isUserOne ? chat.unreadForUserOne : chat.unreadForUserTwo;
  const shouldResetChatUnread =
    myUnreadCount > 0 && !markingChatReadInFlight.has(chat.chatId);

  const unreadIncoming = messages.filter(
    (m) =>
      m.recipientId === uid &&
      m.deliveryStatus === 'sent' &&
      !markingReadMessagesInFlight.has(m.id)
  );

  if (!shouldResetChatUnread && unreadIncoming.length === 0) {
    return;
  }

  const targetMessages = unreadIncoming.slice(0, 50);
  if (shouldResetChatUnread) {
    markingChatReadInFlight.add(chat.chatId);
  }
  targetMessages.forEach((m) => markingReadMessagesInFlight.add(m.id));

  const path = `chats/${chat.chatId}`;
  try {
    const batch = writeBatch(db);
    const now = serverTimestamp();

    if (shouldResetChatUnread) {
      if (isUserOne) {
        batch.update(doc(db, 'chats', chat.chatId), {
          unreadForUserOne: 0,
          updatedAt: now,
        });
      } else {
        batch.update(doc(db, 'chats', chat.chatId), {
          unreadForUserTwo: 0,
          updatedAt: now,
        });
      }
    }

    targetMessages.forEach((m) => {
      batch.update(doc(db, 'chats', chat.chatId, 'messages', m.id), {
        deliveryStatus: 'read',
        updatedAt: now,
      });
    });

    await batch.commit();
  } catch (error) {
    targetMessages.forEach((m) => markingReadMessagesInFlight.delete(m.id));
    handleFirestoreError(error, OperationType.UPDATE, path);
  } finally {
    markingChatReadInFlight.delete(chat.chatId);
  }
}

export async function toggleMessageStar(
  chatId: string,
  message: ChatMessage,
  uid: string
): Promise<void> {
  const path = `chats/${chatId}/messages/${message.id}`;
  try {
    const now = serverTimestamp();
    if (message.senderId === uid) {
      await updateDoc(doc(db, 'chats', chatId, 'messages', message.id), {
        starredBySender: !message.starredBySender,
        updatedAt: now,
      });
    } else if (message.recipientId === uid) {
      await updateDoc(doc(db, 'chats', chatId, 'messages', message.id), {
        starredByRecipient: !message.starredByRecipient,
        updatedAt: now,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleMessageReaction(
  chatId: string,
  message: ChatMessage,
  uid: string,
  emoji: string
): Promise<void> {
  const path = `chats/${chatId}/messages/${message.id}`;
  const currentReactions: Record<string, string> = { ...(message.reactions || {}) };
  if (currentReactions[uid] === emoji) {
    delete currentReactions[uid];
  } else {
    currentReactions[uid] = emoji;
  }
  try {
    const now = serverTimestamp();
    await updateDoc(doc(db, 'chats', chatId, 'messages', message.id), {
      reactions: currentReactions,
      updatedAt: now,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteMessageForMe(
  chatId: string,
  message: ChatMessage,
  uid: string
): Promise<void> {
  const existing = message.deletedFor || [];
  if (!existing.includes(uid)) {
    const updated = [...existing, uid];
    try {
      const now = serverTimestamp();
      await updateDoc(doc(db, 'chats', chatId, 'messages', message.id), {
        deletedFor: updated,
        deletedForAt: {
          ...(message.deletedForAt || {}),
          [uid]: now,
        },
        updatedAt: now,
      });
    } catch (error) {
      console.warn('Failed updating deletedFor in Firestore:', error);
    }
  }
}

export async function deleteMessageForEveryone(
  chatId: string,
  message: ChatMessage,
  uid: string
): Promise<void> {
  if (message.senderId !== uid) {
    throw new Error('You can only delete your own messages for everyone.');
  }
  const path = `chats/${chatId}/messages/${message.id}`;
  const now = serverTimestamp();
  const preservedOriginal = (message.originalText || message.text || 'Deleted message').slice(
    0,
    VALIDATION_RULES.MESSAGE_TEXT_MAX
  );
  const preservedDeleted = (message.text || 'Deleted message').slice(
    0,
    VALIDATION_RULES.MESSAGE_TEXT_MAX
  );
  try {
    await updateDoc(doc(db, 'chats', chatId, 'messages', message.id), {
      isDeletedForEveryone: true,
      originalText: preservedOriginal,
      deletedText: preservedDeleted,
      deletedBy: uid,
      deletedAt: now,
      text: 'This message was deleted',
      reactions: {},
      updatedAt: now,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// -----------------------------------------------------------------------------
// Group Chat Operations
// -----------------------------------------------------------------------------

export async function createGroupChat(params: {
  name: string;
  description?: string;
  avatarColor?: string;
  members: Array<{ uid: string; displayName: string; handle: string; avatarColor?: string }>;
  me: PublicProfile;
}): Promise<string> {
  const { name, description = '', avatarColor, members, me } = params;
  const cleanName = clampString(name, VALIDATION_RULES.GROUP_NAME_MAX);
  if (!cleanName) {
    throw new Error('Group name cannot be empty.');
  }

  const allMembersMap = new Map<string, { uid: string; displayName: string; handle: string; avatarColor: string }>();
  allMembersMap.set(me.uid, {
    uid: me.uid,
    displayName: clampString(me.displayName, VALIDATION_RULES.DISPLAY_NAME_MAX) || 'User',
    handle: me.handle,
    avatarColor: me.avatarColor || AVATAR_PALETTE[0],
  });

  for (const m of members) {
    if (m.uid && !allMembersMap.has(m.uid)) {
      allMembersMap.set(m.uid, {
        uid: m.uid,
        displayName: clampString(m.displayName, VALIDATION_RULES.DISPLAY_NAME_MAX) || 'User',
        handle: m.handle || 'user',
        avatarColor: m.avatarColor || AVATAR_PALETTE[1],
      });
    }
  }

  if (allMembersMap.size < 2) {
    throw new Error('Please select at least 1 friend to create a group.');
  }

  const memberIds: string[] = [];
  const memberNames: Record<string, string> = {};
  const memberHandles: Record<string, string> = {};
  const memberColors: Record<string, string> = {};
  const unreadCounts: Record<string, number> = {};

  allMembersMap.forEach((val, uid) => {
    memberIds.push(uid);
    memberNames[uid] = val.displayName;
    memberHandles[uid] = val.handle;
    memberColors[uid] = val.avatarColor;
    unreadCounts[uid] = 0;
  });

  const groupCol = collection(db, 'groups');
  const groupRef = doc(groupCol);
  const now = serverTimestamp();

  const groupData: Record<string, unknown> = {
    groupId: groupRef.id,
    name: cleanName,
    description: clampString(description, VALIDATION_RULES.GROUP_DESC_MAX),
    avatarColor: avatarColor && AVATAR_PALETTE.includes(avatarColor as any) ? avatarColor : AVATAR_PALETTE[0],
    createdBy: me.uid,
    createdByName: clampString(me.displayName, VALIDATION_RULES.DISPLAY_NAME_MAX) || 'User',
    memberIds,
    memberNames,
    memberHandles,
    memberColors,
    lastMessagePreview: `Group created by ${clampString(me.displayName, 30)}`,
    lastMessageKind: 'none',
    lastSenderId: me.uid,
    lastSenderName: clampString(me.displayName, VALIDATION_RULES.DISPLAY_NAME_MAX) || 'User',
    unreadCounts,
    createdAt: now,
    updatedAt: now,
  };

  try {
    await setDoc(groupRef, groupData);
    return groupRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `groups/${groupRef.id}`);
  }
}

export function subscribeToMyGroups(
  uid: string,
  onGroups: (groups: GroupChat[]) => void
): () => void {
  const path = 'groups';
  const q = query(collection(db, 'groups'), where('memberIds', 'array-contains', uid));

  return onSnapshot(
    q,
    (snap) => {
      const list: GroupChat[] = [];
      snap.forEach((d) => {
        list.push(d.data() as GroupChat);
      });
      list.sort((a, b) => {
        const aTime = a.updatedAt?.toMillis?.() ?? 0;
        const bTime = b.updatedAt?.toMillis?.() ?? 0;
        return bTime - aTime;
      });
      onGroups(list);
    },
    (error) => {
      console.warn('subscribeToMyGroups error:', error);
    }
  );
}

export function subscribeToGroupMessages(
  groupId: string,
  onMessages: (messages: GroupMessage[]) => void
): () => void {
  const path = `groups/${groupId}/messages`;
  const q = query(collection(db, 'groups', groupId, 'messages'));

  return onSnapshot(
    q,
    (snap) => {
      const list: GroupMessage[] = [];
      snap.forEach((d) => {
        list.push({
          id: d.id,
          ...(d.data() as Omit<GroupMessage, 'id'>),
        });
      });
      list.sort((a, b) => {
        const aTime = a.createdAt?.toMillis?.() ?? 0;
        const bTime = b.createdAt?.toMillis?.() ?? 0;
        return aTime - bTime;
      });
      onMessages(list);
    },
    (error) => {
      console.warn('subscribeToGroupMessages error:', error);
    }
  );
}

export async function sendGroupMessage(params: {
  group: GroupChat;
  me: PublicProfile;
  kind: MessageKind;
  text: string;
  replyTo?: { text: string; senderName: string } | null;
  dataPacket?: DataPacket;
}): Promise<void> {
  const { group, me, kind } = params;
  const cleanText = clampString(params.text, VALIDATION_RULES.MESSAGE_TEXT_MAX);

  if (!cleanText) {
    throw new Error('Message cannot be empty.');
  }

  const messagesCol = collection(db, 'groups', group.groupId, 'messages');
  const messageRef = doc(messagesCol);
  const path = `groups/${group.groupId}/messages/${messageRef.id}`;

  const now = serverTimestamp();
  const messagePayload: Record<string, unknown> = {
    groupId: group.groupId,
    senderId: me.uid,
    senderName: clampString(me.displayName, VALIDATION_RULES.DISPLAY_NAME_MAX) || 'User',
    senderColor: me.avatarColor || AVATAR_PALETTE[0],
    kind,
    text: cleanText,
    createdAt: now,
    updatedAt: now,
  };

  if (params.replyTo && params.replyTo.text.trim()) {
    messagePayload.replyToText = clampString(
      params.replyTo.text,
      VALIDATION_RULES.REPLY_PREVIEW_MAX
    );
    messagePayload.replyToSender =
      clampString(params.replyTo.senderName, VALIDATION_RULES.DISPLAY_NAME_MAX) || 'User';
  }

  const sanitizedPacket = buildSanitizedDataPacket(params.dataPacket);
  if (sanitizedPacket) {
    messagePayload.dataPacket = sanitizedPacket;
  }

  const previewPrefix =
    kind === 'data_record'
      ? `[Record] ${sanitizedPacket?.title || cleanText}`
      : kind === 'code_snippet'
        ? `[Code] ${sanitizedPacket?.title || cleanText}`
        : kind === 'file_packet'
          ? `[File] ${sanitizedPacket?.fileName || sanitizedPacket?.title || cleanText}`
          : cleanText;

  const nextUnread: Record<string, number> = { ...(group.unreadCounts || {}) };
  for (const mid of group.memberIds) {
    if (mid === me.uid) {
      nextUnread[mid] = 0;
    } else {
      nextUnread[mid] = Math.min(9999, (nextUnread[mid] || 0) + 1);
    }
  }

  try {
    const batch = writeBatch(db);
    batch.set(messageRef, messagePayload);
    batch.update(doc(db, 'groups', group.groupId), {
      lastMessagePreview: clampString(previewPrefix, VALIDATION_RULES.CHAT_PREVIEW_MAX),
      lastMessageKind: kind,
      lastSenderId: me.uid,
      lastSenderName: clampString(me.displayName, VALIDATION_RULES.DISPLAY_NAME_MAX) || 'User',
      unreadCounts: nextUnread,
      updatedAt: now,
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function markGroupRead(
  group: GroupChat,
  uid: string
): Promise<void> {
  const currentUnread = group.unreadCounts?.[uid] || 0;
  if (currentUnread === 0) return;

  const nextUnread = { ...(group.unreadCounts || {}), [uid]: 0 };
  const now = serverTimestamp();
  try {
    await updateDoc(doc(db, 'groups', group.groupId), {
      unreadCounts: nextUnread,
      updatedAt: now,
    });
  } catch (error) {
    console.warn('Failed to mark group as read:', error);
  }
}

export async function toggleGroupMessageReaction(
  groupId: string,
  message: GroupMessage,
  uid: string,
  emoji: string
): Promise<void> {
  const path = `groups/${groupId}/messages/${message.id}`;
  const reactions = { ...(message.reactions || {}) };

  if (reactions[uid] === emoji) {
    delete reactions[uid];
  } else {
    reactions[uid] = emoji;
  }

  const now = serverTimestamp();
  try {
    await updateDoc(doc(db, 'groups', groupId, 'messages', message.id), {
      reactions,
      updatedAt: now,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteGroupMessageForMe(
  groupId: string,
  message: GroupMessage,
  uid: string
): Promise<void> {
  const existing = message.deletedFor || [];
  if (!existing.includes(uid)) {
    const updated = [...existing, uid];
    try {
      const now = serverTimestamp();
      await updateDoc(doc(db, 'groups', groupId, 'messages', message.id), {
        deletedFor: updated,
        deletedForAt: {
          ...(message.deletedForAt || {}),
          [uid]: now,
        },
        updatedAt: now,
      });
    } catch (error) {
      console.warn('Failed updating group deletedFor in Firestore:', error);
    }
  }
}

export async function deleteGroupMessageForEveryone(
  groupId: string,
  message: GroupMessage,
  uid: string
): Promise<void> {
  if (message.senderId !== uid) {
    throw new Error('You can only delete your own messages for everyone.');
  }
  const path = `groups/${groupId}/messages/${message.id}`;
  const now = serverTimestamp();
  const preservedOriginal = (message.originalText || message.text || 'Deleted message').slice(
    0,
    VALIDATION_RULES.MESSAGE_TEXT_MAX
  );
  const preservedDeleted = (message.text || 'Deleted message').slice(
    0,
    VALIDATION_RULES.MESSAGE_TEXT_MAX
  );
  try {
    await updateDoc(doc(db, 'groups', groupId, 'messages', message.id), {
      isDeletedForEveryone: true,
      originalText: preservedOriginal,
      deletedText: preservedDeleted,
      deletedBy: uid,
      deletedAt: now,
      text: 'This message was deleted',
      reactions: {},
      updatedAt: now,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function editSentMessage(params: {
  collectionName: 'chats' | 'groups';
  targetId: string;
  message: ChatMessage | GroupMessage;
  uid: string;
  newText: string;
}): Promise<void> {
  if (params.message.senderId !== params.uid) {
    throw new Error('You can only edit your own messages.');
  }
  if (params.message.isDeletedForEveryone) {
    throw new Error('Cannot edit a deleted message.');
  }
  const cleanText = clampString(params.newText, VALIDATION_RULES.MESSAGE_TEXT_MAX);
  if (!cleanText) {
    throw new Error('Message cannot be empty.');
  }
  if (cleanText === params.message.text.trim()) {
    return;
  }

  const path = `${params.collectionName}/${params.targetId}/messages/${params.message.id}`;
  const now = serverTimestamp();
  const preservedOriginal = (params.message.originalText || params.message.text || cleanText).slice(
    0,
    VALIDATION_RULES.MESSAGE_TEXT_MAX
  );
  try {
    await updateDoc(doc(db, params.collectionName, params.targetId, 'messages', params.message.id), {
      text: cleanText,
      originalText: preservedOriginal,
      isEdited: true,
      editedAt: now,
      updatedAt: now,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function pinConversationMessage(params: {
  collectionName: 'chats' | 'groups';
  targetId: string;
  messageId: string;
  me: PublicProfile;
  duration: PinDuration;
}): Promise<void> {
  const path = `${params.collectionName}/${params.targetId}/messages/${params.messageId}`;
  const now = serverTimestamp();
  const durationMs =
    params.duration === '1h'
      ? 60 * 60 * 1000
      : params.duration === '24h'
        ? 24 * 60 * 60 * 1000
        : null;
  const pinnedUntil = durationMs !== null ? Timestamp.fromMillis(Date.now() + durationMs) : null;

  try {
    await updateDoc(doc(db, params.collectionName, params.targetId, 'messages', params.messageId), {
      isPinned: true,
      pinnedBy: params.me.uid,
      pinnedByName: clampString(params.me.displayName, VALIDATION_RULES.DISPLAY_NAME_MAX) || 'User',
      pinnedAt: now,
      pinnedUntil,
      pinDuration: params.duration,
      updatedAt: now,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function unpinConversationMessage(params: {
  collectionName: 'chats' | 'groups';
  targetId: string;
  messageId: string;
}): Promise<void> {
  const path = `${params.collectionName}/${params.targetId}/messages/${params.messageId}`;
  try {
    await updateDoc(doc(db, params.collectionName, params.targetId, 'messages', params.messageId), {
      isPinned: false,
      pinnedBy: null,
      pinnedByName: null,
      pinnedAt: null,
      pinnedUntil: null,
      pinDuration: null,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function setTypingStatus(params: {
  collectionName: 'chats' | 'groups';
  targetId: string;
  me: PublicProfile;
  isTyping: boolean;
}): Promise<void> {
  const typingRef = doc(db, params.collectionName, params.targetId, 'typing', params.me.uid);
  try {
    await setDoc(typingRef, {
      uid: params.me.uid,
      displayName: clampString(params.me.displayName, VALIDATION_RULES.DISPLAY_NAME_MAX) || 'User',
      isTyping: params.isTyping,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn('setTypingStatus error:', error);
  }
}

export function subscribeToTypingStatus(params: {
  collectionName: 'chats' | 'groups';
  targetId: string;
  myUid: string;
  onTypingUsers: (users: TypingStatusEntry[]) => void;
}): () => void {
  const typingCol = collection(db, params.collectionName, params.targetId, 'typing');
  return onSnapshot(
    typingCol,
    (snapshot) => {
      const active = snapshot.docs
        .map((d) => d.data() as TypingStatusEntry)
        .filter((entry) => entry.uid !== params.myUid && entry.isTyping === true);
      params.onTypingUsers(active);
    },
    (error) => {
      console.warn('subscribeToTypingStatus error:', error);
      params.onTypingUsers([]);
    }
  );
}

// -----------------------------------------------------------------------------
// Login Telemetry, Session Tracking & Global System Broadcasts
// -----------------------------------------------------------------------------

function detectClientEnvironment() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      deviceSummary: 'Unknown Device',
      platform: 'Unknown',
      userAgent: 'Server/SSR',
      timezone: 'UTC',
      language: 'en',
      screenSize: '0x0',
      isStandaloneApp: false,
    };
  }

  const ua = navigator.userAgent || '';
  const platform =
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ||
    navigator.platform ||
    'Unknown';

  let os = 'Desktop';
  if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';

  const isStandaloneApp =
    Boolean(window.matchMedia?.('(display-mode: standalone)')?.matches) ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone) ||
    document.referrer.startsWith('android-app://');

  let timezone = 'UTC';
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    timezone = 'UTC';
  }

  const screenSize =
    window.screen && window.screen.width && window.screen.height
      ? `${window.screen.width}x${window.screen.height}`
      : 'unknown';

  return {
    deviceSummary: `${os} · ${browser}${isStandaloneApp ? ' (App)' : ''}`,
    platform: platform.slice(0, 60),
    userAgent: ua.slice(0, 300),
    timezone: timezone.slice(0, 80),
    language: (navigator.language || 'en').slice(0, 20),
    screenSize,
    isStandaloneApp,
  };
}

export async function recordUserLoginAndTelemetry(
  user: User,
  profile: PublicProfile,
  privateInfo: PrivateUserInfo
): Promise<void> {
  try {
    const env = detectClientEnvironment();
    const provider = user.providerData?.[0]?.providerId || 'google.com';
    const authSignInTime = user.metadata.lastSignInTime || new Date().toUTCString();
    const accountCreatedAt = user.metadata.creationTime || new Date().toUTCString();
    const telemetryRef = doc(db, 'userTelemetry', profile.uid);

    const existingSnap = await getDoc(telemetryRef);
    const existingData = existingSnap.exists() ? (existingSnap.data() as UserTelemetry) : null;
    const isFirstTelemetryRecord = !existingData;
    const isNewAuthLogin =
      isFirstTelemetryRecord || existingData.lastAuthSignInTime !== authSignInTime;

    const sessionFlagKey = `pingreach_session_logged_${profile.uid}`;
    let alreadyLoggedThisTab = false;
    try {
      alreadyLoggedThisTab = sessionStorage.getItem(sessionFlagKey) === authSignInTime;
    } catch {
      alreadyLoggedThisTab = false;
    }

    const nextLoginCount = isFirstTelemetryRecord
      ? 1
      : isNewAuthLogin
        ? (existingData?.loginCount || 0) + 1
        : existingData?.loginCount || 1;

    const now = serverTimestamp();

    await setDoc(telemetryRef, {
      uid: profile.uid,
      displayName: clampString(profile.displayName, VALIDATION_RULES.DISPLAY_NAME_MAX) || 'User',
      handle: profile.handle,
      email: (privateInfo.email || user.email || '').slice(0, VALIDATION_RULES.EMAIL_MAX),
      about: (profile.about || '').slice(0, VALIDATION_RULES.ABOUT_MAX),
      avatarColor: VALIDATION_RULES.HEX_COLOR_PATTERN.test(profile.avatarColor)
        ? profile.avatarColor
        : AVATAR_PALETTE[0],
      provider,
      emailVerified: Boolean(user.emailVerified),
      accountCreatedAt,
      lastAuthSignInTime: authSignInTime,
      lastLoginAt: isNewAuthLogin || !existingData?.lastLoginAt ? now : existingData.lastLoginAt,
      lastActiveAt: now,
      loginCount: nextLoginCount,
      lastDevice: env.deviceSummary,
      lastPlatform: env.platform,
      lastUserAgent: env.userAgent,
      lastTimezone: env.timezone,
      lastScreenSize: env.screenSize,
      isStandaloneApp: env.isStandaloneApp,
      isOnline: true,
      createdAt: existingData?.createdAt || now,
      updatedAt: now,
    });

    if (isNewAuthLogin || !alreadyLoggedThisTab) {
      let eventType: LoginEventType = 'session_active';
      if (isFirstTelemetryRecord && accountCreatedAt === authSignInTime) {
        eventType = 'signup';
      } else if (isNewAuthLogin) {
        eventType = 'login';
      }

      const logRef = doc(collection(db, 'loginLogs'));
      await setDoc(logRef, {
        id: logRef.id,
        uid: profile.uid,
        displayName: clampString(profile.displayName, VALIDATION_RULES.DISPLAY_NAME_MAX) || 'User',
        handle: profile.handle,
        email: (privateInfo.email || user.email || '').slice(0, VALIDATION_RULES.EMAIL_MAX),
        avatarColor: VALIDATION_RULES.HEX_COLOR_PATTERN.test(profile.avatarColor)
          ? profile.avatarColor
          : AVATAR_PALETTE[0],
        provider,
        eventType,
        authSignInTime,
        deviceSummary: env.deviceSummary,
        userAgent: env.userAgent,
        platform: env.platform,
        timezone: env.timezone,
        language: env.language,
        screenSize: env.screenSize,
        isStandaloneApp: env.isStandaloneApp,
        createdAt: now,
      });

      try {
        sessionStorage.setItem(sessionFlagKey, authSignInTime);
      } catch {
        // ignore sessionStorage restriction
      }
    }
  } catch (error) {
    console.warn('recordUserLoginAndTelemetry skipped:', error);
  }
}

export async function recordUserLogout(
  profile: PublicProfile,
  privateInfo: PrivateUserInfo | null
): Promise<void> {
  try {
    const env = detectClientEnvironment();
    const now = serverTimestamp();
    const telemetryRef = doc(db, 'userTelemetry', profile.uid);

    await updateDoc(telemetryRef, {
      isOnline: false,
      lastActiveAt: now,
      updatedAt: now,
    }).catch(() => {});

    const logRef = doc(collection(db, 'loginLogs'));
    await setDoc(logRef, {
      id: logRef.id,
      uid: profile.uid,
      displayName: clampString(profile.displayName, VALIDATION_RULES.DISPLAY_NAME_MAX) || 'User',
      handle: profile.handle,
      email: (privateInfo?.email || '').slice(0, VALIDATION_RULES.EMAIL_MAX),
      avatarColor: VALIDATION_RULES.HEX_COLOR_PATTERN.test(profile.avatarColor)
        ? profile.avatarColor
        : AVATAR_PALETTE[0],
      provider: 'session',
      eventType: 'logout' as LoginEventType,
      authSignInTime: new Date().toUTCString(),
      deviceSummary: env.deviceSummary,
      userAgent: env.userAgent,
      platform: env.platform,
      timezone: env.timezone,
      language: env.language,
      screenSize: env.screenSize,
      isStandaloneApp: env.isStandaloneApp,
      createdAt: now,
    });

    try {
      sessionStorage.removeItem(`pingreach_session_logged_${profile.uid}`);
    } catch {
      // ignore
    }
  } catch (error) {
    console.warn('recordUserLogout skipped:', error);
  }
}

export function subscribeToSystemBroadcast(
  onBroadcast: (broadcast: SystemBroadcast | null) => void
): () => void {
  return onSnapshot(
    doc(db, 'systemBroadcasts', 'active'),
    (snap) => {
      if (snap.exists()) {
        onBroadcast(snap.data() as SystemBroadcast);
      } else {
        try {
          const stored = localStorage.getItem('pingreach_system_announcement');
          onBroadcast(stored ? (JSON.parse(stored) as SystemBroadcast) : null);
        } catch {
          onBroadcast(null);
        }
      }
    },
    () => {
      // Fallback to localStorage if rules haven't been published yet
      try {
        const stored = localStorage.getItem('pingreach_system_announcement');
        onBroadcast(stored ? (JSON.parse(stored) as SystemBroadcast) : null);
      } catch {
        onBroadcast(null);
      }
    }
  );
}
