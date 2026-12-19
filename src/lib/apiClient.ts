import type {
  AuditLogRecord,
  ReleaseRecord,
  ServerUploadedFile,
  SiteSettings,
} from '../types';

export interface PublicPortalData {
  releases: ReleaseRecord[];
  settings: SiteSettings;
  stats: Record<string, number>;
}

export interface AuthStateResponse {
  configured: boolean;
  mode: 'setup' | 'login' | 'env';
}

export interface AuthSessionResponse {
  token: string;
  username: string;
  mode: 'env' | 'store';
}

export interface AdminDashboardData {
  username: string;
  authMode: 'env' | 'store';
  releases: ReleaseRecord[];
  settings: SiteSettings;
  stats: Record<string, number>;
  auditLogs: AuditLogRecord[];
  serverFiles: ServerUploadedFile[];
  maxUploadBytes: number;
}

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

export interface UploadApkResult {
  fileName: string;
  downloadUrl: string;
  sizeBytes: number;
  fileSize: string;
  sha256: string;
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'حدث خطأ أثناء الاتصال بالخادم.');
  }
  return data;
}

function bearerHeaders(token: string, json = false): Record<string, string> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  };
  if (json) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

// Public API
export async function fetchPublicPortal(): Promise<PublicPortalData> {
  const res = await fetch('/api/public/portal');
  return parseJsonOrThrow<PublicPortalData>(res);
}

export async function trackPublicDownload(releaseId: string): Promise<number | null> {
  try {
    const res = await fetch(`/api/public/releases/${encodeURIComponent(releaseId)}/download`, {
      method: 'POST',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { count?: number };
    return typeof data.count === 'number' ? data.count : null;
  } catch {
    return null;
  }
}

// Auth API
export async function fetchAdminAuthState(): Promise<AuthStateResponse> {
  const res = await fetch('/api/admin/auth-state');
  return parseJsonOrThrow<AuthStateResponse>(res);
}

export async function setupAdminAccount(
  username: string,
  password: string
): Promise<AuthSessionResponse> {
  const res = await fetch('/api/admin/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  return parseJsonOrThrow<AuthSessionResponse>(res);
}

export async function loginAdmin(
  username: string,
  password: string
): Promise<AuthSessionResponse> {
  const res = await fetch('/api/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  return parseJsonOrThrow<AuthSessionResponse>(res);
}

export async function logoutAdmin(token: string): Promise<void> {
  await fetch('/api/admin/logout', {
    method: 'POST',
    headers: bearerHeaders(token),
  }).catch(() => undefined);
}

export async function changeAdminCredentials(
  token: string,
  currentPassword: string,
  newUsername: string,
  newPassword: string
): Promise<AuthSessionResponse> {
  const res = await fetch('/api/admin/change-credentials', {
    method: 'POST',
    headers: bearerHeaders(token, true),
    body: JSON.stringify({ currentPassword, newUsername, newPassword }),
  });
  return parseJsonOrThrow<AuthSessionResponse>(res);
}

// Admin Dashboard CRUD API
export async function fetchAdminDashboard(token: string): Promise<AdminDashboardData> {
  const res = await fetch('/api/admin/dashboard', {
    headers: bearerHeaders(token),
  });
  return parseJsonOrThrow<AdminDashboardData>(res);
}

export async function createReleaseApi(
  token: string,
  payload: ReleasePayload
): Promise<ReleaseRecord> {
  const res = await fetch('/api/admin/releases', {
    method: 'POST',
    headers: bearerHeaders(token, true),
    body: JSON.stringify(payload),
  });
  const data = await parseJsonOrThrow<{ release: ReleaseRecord }>(res);
  return data.release;
}

export async function updateReleaseApi(
  token: string,
  id: string,
  payload: ReleasePayload
): Promise<ReleaseRecord> {
  const res = await fetch(`/api/admin/releases/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: bearerHeaders(token, true),
    body: JSON.stringify(payload),
  });
  const data = await parseJsonOrThrow<{ release: ReleaseRecord }>(res);
  return data.release;
}

export async function deleteReleaseApi(token: string, id: string): Promise<void> {
  const res = await fetch(`/api/admin/releases/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: bearerHeaders(token),
  });
  await parseJsonOrThrow<{ deleted: boolean }>(res);
}

export async function updateSiteSettingsApi(
  token: string,
  payload: SiteSettingsPayload
): Promise<SiteSettings> {
  const res = await fetch('/api/admin/settings', {
    method: 'PUT',
    headers: bearerHeaders(token, true),
    body: JSON.stringify(payload),
  });
  const data = await parseJsonOrThrow<{ settings: SiteSettings }>(res);
  return data.settings;
}

export function uploadApkWithProgress(
  token: string,
  file: File,
  onProgress: (percent: number) => void
): Promise<UploadApkResult> {
  return new Promise((resolve, reject) => {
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
  });
}

export async function deleteServerUploadApi(token: string, fileName: string): Promise<void> {
  const res = await fetch(`/api/admin/uploads/${encodeURIComponent(fileName)}`, {
    method: 'DELETE',
    headers: bearerHeaders(token),
  });
  await parseJsonOrThrow<{ deleted: boolean }>(res);
}
