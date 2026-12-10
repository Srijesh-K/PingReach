import { getStorage, ref, uploadBytesResumable, getDownloadURL } from 'firebase/storage';
import { initializeApp, getApps, getApp } from 'firebase/app';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const storage = getStorage(app);

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Upload any file (images, videos, voice notes, audio, documents) directly to Firebase Storage.
 */
export async function uploadChatFile(
  file: File,
  chatId: string,
  onProgress?: (percent: number) => void
): Promise<string> {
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
            const pct = Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 95);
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
  } catch (error) {
    console.error('Firebase Storage upload failed:', error);
    const code = (error as { code?: string })?.code || '';
    if (code === 'storage/unauthorized') {
      throw new Error('Storage upload denied. Please publish storage.rules in Firebase Console.');
    }
    throw new Error(
      error instanceof Error
        ? `File upload failed: ${error.message}`
        : 'File upload failed. Ensure Firebase Storage is enabled.'
    );
  }
}
