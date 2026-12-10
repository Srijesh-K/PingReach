import { getStorage, ref, uploadBytesResumable, getDownloadURL } from 'firebase/storage';
import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { auth, db } from '../firebase';

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const storage = getStorage(app);

const FIRESTORE_MEDIA_PREFIX = 'firestore-media://';
const MAX_FIRESTORE_FILE_BYTES = 5 * 1024 * 1024; // 5 MB max when using Firestore media chunks
const CHUNK_CHAR_SIZE = 450_000;

const resolvedUrlCache = new Map<string, { url: string; mimeType?: string; fileName?: string }>();
const pendingResolutions = new Map<string, Promise<{ url: string; mimeType?: string; fileName?: string }>>();
let storageBucketUnavailable = false;

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      if (commaIdx === -1) {
        reject(new Error('Failed to encode file data.'));
        return;
      }
      resolve(result.slice(commaIdx + 1));
    };
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType || 'application/octet-stream' });
}

async function uploadToFirestoreMedia(
  file: File,
  targetId: string,
  scope: 'chats' | 'groups',
  onProgress?: (percent: number) => void
): Promise<string> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('You must be signed in to upload files.');
  }
  if (file.size > MAX_FIRESTORE_FILE_BYTES) {
    throw new Error(
      `File is ${formatFileSize(file.size)}. Maximum inline upload size without Firebase Storage is 5 MB.`
    );
  }

  onProgress?.(15);
  const base64 = await fileToBase64(file);
  const totalChunks = Math.max(1, Math.ceil(base64.length / CHUNK_CHAR_SIZE));
  if (totalChunks > 20) {
    throw new Error('File exceeds maximum allowed chunk count.');
  }

  const mediaRef = doc(collection(db, scope, targetId, 'media'));
  const mediaId = mediaRef.id;
  const cleanName = (file.name || 'file').slice(0, 160);
  const cleanMime = (file.type || 'application/octet-stream').split(';')[0].slice(0, 100);

  onProgress?.(40);
  const batch = writeBatch(db);
  batch.set(mediaRef, {
    senderId: currentUser.uid,
    fileName: cleanName,
    mimeType: cleanMime,
    totalChunks,
    createdAt: serverTimestamp(),
  });

  for (let i = 0; i < totalChunks; i++) {
    const chunkSlice = base64.slice(i * CHUNK_CHAR_SIZE, (i + 1) * CHUNK_CHAR_SIZE);
    const chunkId = String(i).padStart(4, '0');
    batch.set(doc(db, scope, targetId, 'media', mediaId, 'chunks', chunkId), {
      senderId: currentUser.uid,
      index: i,
      data: chunkSlice,
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'permission-denied') {
      throw new Error(
        'Firestore permission denied for media upload. Please deploy the latest firestore.rules.'
      );
    }
    throw err;
  }
  onProgress?.(100);
  const mediaRefUrl = `${FIRESTORE_MEDIA_PREFIX}${scope}/${targetId}/${mediaId}`;
  resolvedUrlCache.set(mediaRefUrl, {
    url: URL.createObjectURL(file),
    mimeType: cleanMime,
    fileName: cleanName,
  });
  return mediaRefUrl;
}

/**
 * Upload any file (images, videos, voice notes, audio, documents).
 * 1) Uploads to Firebase Storage if enabled.
 * 2) Falls back seamlessly to chunked Firestore media storage when the Storage bucket is not provisioned.
 */
export async function uploadChatFile(
  file: File,
  chatId: string,
  onProgress?: (percent: number) => void,
  scope: 'chats' | 'groups' = 'chats'
): Promise<string> {
  if (storageBucketUnavailable) {
    return await uploadToFirestoreMedia(file, chatId, scope, onProgress);
  }

  const sanitizedName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const path = `chat_uploads/${chatId}/${Date.now()}_${sanitizedName}`;
  const storageRef = ref(storage, path);

  try {
    const uploadTask = uploadBytesResumable(storageRef, file, {
      contentType: file.type || 'application/octet-stream',
      contentDisposition: `attachment; filename="${sanitizedName}"`,
    });

    await new Promise<void>((resolve, reject) => {
      uploadTask.on(
        'state_changed',
        (snapshot) => {
          if (snapshot.totalBytes > 0) {
            const pct = Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 90);
            onProgress?.(pct);
          }
        },
        (error) => reject(error),
        () => resolve()
      );
    });

    const downloadUrl = await getDownloadURL(uploadTask.snapshot.ref);
    onProgress?.(100);
    return downloadUrl;
  } catch (storageError) {
    storageBucketUnavailable = true;
    console.warn(
      'Firebase Storage unavailable, storing media directly in Firestore:',
      storageError
    );
    return await uploadToFirestoreMedia(file, chatId, scope, onProgress);
  }
}

/**
 * Resolves either a standard HTTPS URL or an internal `firestore-media://` reference
 * into a playable/downloadable browser URL (`blob:...`).
 */
export async function resolveMediaUrl(
  urlOrRef: string
): Promise<{ url: string; mimeType?: string; fileName?: string }> {
  if (!urlOrRef) {
    throw new Error('Missing media reference.');
  }
  if (!urlOrRef.startsWith(FIRESTORE_MEDIA_PREFIX)) {
    return { url: urlOrRef };
  }

  const cached = resolvedUrlCache.get(urlOrRef);
  if (cached) return cached;

  const inflight = pendingResolutions.get(urlOrRef);
  if (inflight) return inflight;

  const promise = (async () => {
    const stripped = urlOrRef.slice(FIRESTORE_MEDIA_PREFIX.length);
    const parts = stripped.split('/');
    if (parts.length !== 3 || (parts[0] !== 'chats' && parts[0] !== 'groups')) {
      throw new Error('Invalid media reference format.');
    }

    const [scope, targetId, mediaId] = parts as ['chats' | 'groups', string, string];
    const metaSnap = await getDoc(doc(db, scope, targetId, 'media', mediaId));
    if (!metaSnap.exists()) {
      throw new Error('Media payload not found.');
    }

    const meta = metaSnap.data() as {
      fileName?: string;
      mimeType?: string;
      totalChunks?: number;
    };

    const chunksSnap = await getDocs(collection(db, scope, targetId, 'media', mediaId, 'chunks'));
    const sorted = chunksSnap.docs
      .map((d) => d.data() as { index: number; data: string })
      .sort((a, b) => a.index - b.index);

    if (sorted.length === 0 || (meta.totalChunks && sorted.length < meta.totalChunks)) {
      throw new Error('Media chunks are incomplete or missing.');
    }

    const fullBase64 = sorted.map((c) => c.data).join('');
    const blob = base64ToBlob(fullBase64, meta.mimeType || 'application/octet-stream');
    if (blob.size === 0) {
      throw new Error('Resolved media payload is empty.');
    }
    const objectUrl = URL.createObjectURL(blob);

    const result = {
      url: objectUrl,
      mimeType: meta.mimeType,
      fileName: meta.fileName,
    };
    resolvedUrlCache.set(urlOrRef, result);
    return result;
  })();

  pendingResolutions.set(urlOrRef, promise);
  try {
    return await promise;
  } finally {
    pendingResolutions.delete(urlOrRef);
  }
}
