import type { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type {
  AdminUserRecord,
  AuditAction,
  AuditLogRecord,
  ReleaseRecord,
  ServerUploadedFile,
  SiteSettings,
} from '../types';

export interface ReleasePayload {
  version: string;
  title: string;
  summary: string;
  category: ReleaseRecord['category'];
  changelog: string[];
  downloadUrl: string;
  storageType: ReleaseRecord['storageType'];
  serverFileName?: string;
  fileSize: string;
  sha256?: string;
  minAndroid: string;
  releaseDate: string;
  isPublished: boolean;
  isLatest: boolean;
}

export interface SiteSettingsPayload {
  appName: string;
  tagline: string;
  description: string;
  telegramChannel: string;
  telegramSupport: string;
  whatsappChannel: string;
  whatsappNumber: string;
  phoneNumber: string;
  supportEmail: string;
  instagramUrl: string;
  facebookUrl: string;
  announcement: string;
}

export async function fetchPublicReleases(): Promise<ReleaseRecord[]> {
  const path = 'releases';
  try {
    const q = query(
      collection(db, path),
      where('isPublished', '==', true),
      limit(50)
    );
    const snap = await getDocs(q);
    const list = snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<ReleaseRecord, 'id'>),
    }));
    return sortReleases(list);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllReleasesForAdmin(): Promise<ReleaseRecord[]> {
  const path = 'releases';
  try {
    const q = query(collection(db, path), limit(100));
    const snap = await getDocs(q);
    const list = snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<ReleaseRecord, 'id'>),
    }));
    return sortReleases(list);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

function sortReleases(items: ReleaseRecord[]): ReleaseRecord[] {
  return [...items].sort((a, b) => {
    if (a.isLatest !== b.isLatest) return a.isLatest ? -1 : 1;
    if (a.releaseDate !== b.releaseDate) return b.releaseDate.localeCompare(a.releaseDate);
    const aTime = a.createdAt?.toMillis?.() ?? 0;
    const bTime = b.createdAt?.toMillis?.() ?? 0;
    return bTime - aTime;
  });
}

export async function fetchSiteSettings(): Promise<SiteSettings | null> {
  const path = 'settings/public';
  try {
    const snap = await getDoc(doc(db, 'settings', 'public'));
    if (!snap.exists()) return null;
    return snap.data() as SiteSettings;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchDownloadStats(): Promise<Record<string, number>> {
  const path = 'stats';
  try {
    const q = query(collection(db, path), where('count', '>=', 0), limit(100));
    const snap = await getDocs(q);
    const map: Record<string, number> = {};
    snap.docs.forEach((d) => {
      const data = d.data() as { releaseId?: string; count?: number };
      if (typeof data.count === 'number') {
        map[d.id] = data.count;
      }
    });
    return map;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function trackReleaseDownload(releaseId: string): Promise<void> {
  const ref = doc(db, 'stats', releaseId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        releaseId,
        count: 1,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        count: increment(1),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    console.warn('Download stat update skipped:', error);
  }
}

export async function writeAuditLog(
  user: User,
  action: AuditAction,
  summary: string
): Promise<void> {
  const path = 'auditLogs';
  try {
    await addDoc(collection(db, path), {
      action,
      summary: summary.slice(0, 300),
      actorUid: user.uid,
      actorEmail: (user.email || '').slice(0, 120),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function saveRelease(
  user: User,
  payload: ReleasePayload,
  existingId?: string,
  allExisting?: ReleaseRecord[]
): Promise<string> {
  const path = 'releases';
  try {
    const batch = writeBatch(db);
    const targetRef = existingId ? doc(db, path, existingId) : doc(collection(db, path));

    // If marking this release as latest, clear isLatest from other releases atomically
    if (payload.isLatest && allExisting && allExisting.length > 0) {
      allExisting.forEach((item) => {
        if (item.id !== targetRef.id && item.isLatest) {
          batch.update(doc(db, path, item.id), {
            isLatest: false,
            updatedAt: serverTimestamp(),
          });
        }
      });
    }

    const cleanData: Record<string, unknown> = {
      version: payload.version,
      title: payload.title,
      summary: payload.summary,
      category: payload.category,
      changelog: payload.changelog,
      downloadUrl: payload.downloadUrl,
      storageType: payload.storageType,
      fileSize: payload.fileSize,
      minAndroid: payload.minAndroid,
      releaseDate: payload.releaseDate,
      isPublished: payload.isPublished,
      isLatest: payload.isLatest,
      updatedAt: serverTimestamp(),
    };

    if (payload.serverFileName !== undefined) {
      cleanData.serverFileName = payload.serverFileName;
    }
    if (payload.sha256 !== undefined) {
      cleanData.sha256 = payload.sha256;
    }

    if (existingId) {
      batch.update(targetRef, cleanData);
    } else {
      batch.set(targetRef, {
        ...cleanData,
        authorUid: user.uid,
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();

    await writeAuditLog(
      user,
      existingId ? 'release_updated' : 'release_created',
      `${existingId ? 'تعديل' : 'إضافة'} الإصدار ${payload.version}: ${payload.title}`
    );

    return targetRef.id;
  } catch (error) {
    handleFirestoreError(
      error,
      existingId ? OperationType.UPDATE : OperationType.CREATE,
      existingId ? `${path}/${existingId}` : path
    );
  }
}

export async function removeRelease(user: User, release: ReleaseRecord): Promise<void> {
  const path = `releases/${release.id}`;
  try {
    await deleteDoc(doc(db, 'releases', release.id));
    await writeAuditLog(user, 'release_deleted', `حذف الإصدار ${release.version}: ${release.title}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveSiteSettings(
  user: User,
  payload: SiteSettingsPayload,
  existsAlready: boolean
): Promise<void> {
  const path = 'settings/public';
  try {
    const ref = doc(db, 'settings', 'public');
    const data = {
      ...payload,
      updatedByUid: user.uid,
      updatedAt: serverTimestamp(),
    };
    if (existsAlready) {
      await updateDoc(ref, data);
    } else {
      await setDoc(ref, data);
    }
    await writeAuditLog(user, 'settings_updated', 'تحديث إعدادات التطبيق وقنوات التواصل الرسمية');
  } catch (error) {
    handleFirestoreError(
      error,
      existsAlready ? OperationType.UPDATE : OperationType.CREATE,
      path
    );
  }
}

export async function checkIsRegisteredAdmin(uid: string): Promise<boolean> {
  const path = `admins/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'admins', uid));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function fetchAdmins(): Promise<AdminUserRecord[]> {
  const path = 'admins';
  try {
    const q = query(collection(db, path), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as AdminUserRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addAdminUser(
  owner: User,
  targetUid: string,
  targetEmail: string,
  targetDisplayName: string
): Promise<void> {
  const path = `admins/${targetUid}`;
  try {
    await setDoc(doc(db, 'admins', targetUid), {
      uid: targetUid,
      email: targetEmail.trim().toLowerCase(),
      displayName: targetDisplayName.trim(),
      role: 'admin',
      addedByUid: owner.uid,
      createdAt: serverTimestamp(),
    });
    await writeAuditLog(owner, 'admin_added', `إضافة صلاحية مدير للحساب ${targetEmail}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeAdminUser(owner: User, admin: AdminUserRecord): Promise<void> {
  const path = `admins/${admin.uid}`;
  try {
    await deleteDoc(doc(db, 'admins', admin.uid));
    await writeAuditLog(owner, 'admin_removed', `إزالة صلاحية مدير من الحساب ${admin.email}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchAuditLogs(): Promise<AuditLogRecord[]> {
  const path = 'auditLogs';
  try {
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(80));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<AuditLogRecord, 'id'>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// ------------------------------------------------------------
// Hardened Express Backend API Helpers (Firebase ID Token Auth)
// ------------------------------------------------------------
async function authHeaders(user: User): Promise<Record<string, string>> {
  const token = await user.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
  };
}

export interface UploadApkResult {
  fileName: string;
  downloadUrl: string;
  sizeBytes: number;
  fileSize: string;
  sha256: string;
}

export function uploadApkWithProgress(
  user: User,
  file: File,
  onProgress: (percent: number) => void
): Promise<UploadApkResult> {
  return new Promise((resolve, reject) => {
    void user
      .getIdToken()
      .then((token) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/admin/upload', true);
        xhr.setRequestHeader('Authorization', `Bearer ${token}`);

        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable) {
            onProgress(Math.round((event.loaded / event.total) * 100));
          }
        };

        xhr.onload = () => {
          try {
            const parsed = JSON.parse(xhr.responseText || '{}') as UploadApkResult & {
              error?: string;
            };
            if (xhr.status >= 200 && xhr.status < 300) {
              resolve(parsed);
            } else {
              reject(new Error(parsed.error || 'فشل رفع ملف التطبيق.'));
            }
          } catch {
            reject(new Error('استجابة غير متوقعة من الخادم أثناء رفع الملف.'));
          }
        };

        xhr.onerror = () => reject(new Error('انقطع الاتصال بالخادم أثناء رفع الملف.'));

        const formData = new FormData();
        formData.append('apk', file);
        xhr.send(formData);
      })
      .catch(() => reject(new Error('تعذر الحصول على رمز التحقق للمدير.')));
  });
}

export async function listServerUploads(user: User): Promise<ServerUploadedFile[]> {
  const headers = await authHeaders(user);
  const res = await fetch('/api/admin/uploads', { headers });
  const data = (await res.json().catch(() => ({}))) as {
    files?: ServerUploadedFile[];
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'تعذر قراءة الملفات المرفوعة.');
  }
  return data.files || [];
}

export async function deleteServerUpload(user: User, fileName: string): Promise<void> {
  const headers = await authHeaders(user);
  const res = await fetch(`/api/admin/uploads/${encodeURIComponent(fileName)}`, {
    method: 'DELETE',
    headers,
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'تعذر حذف الملف.');
  }
  await writeAuditLog(user, 'file_deleted', `حذف ملف التطبيق من الخادم: ${fileName}`);
}

export async function checkServerAdminStatus(user: User): Promise<boolean> {
  try {
    const headers = await authHeaders(user);
    const res = await fetch('/api/admin/status', { headers });
    return res.ok;
  } catch {
    return false;
  }
}
