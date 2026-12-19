import type {
  AuditLogRecord,
  ReleaseRecord,
  ServerUploadedFile,
  SiteSettings,
} from '../types';
import { DEFAULT_SITE_SETTINGS } from '../types';

export interface PublicPortalData {
  releases: ReleaseRecord[];
  settings: SiteSettings;
  stats: Record<string, number>;
  storageWarning?: string;
}

export interface AuthStateResponse {
  configured: boolean;
  mode: 'setup' | 'login' | 'env' | 'offline';
  storageReady?: boolean;
  message?: string;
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
  storageReady?: boolean;
  r2Ready?: boolean;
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

const BACKEND_MISSING_ERROR =
  'الخادم الخلفي (/api) غير مفعّل على هذه الاستضافة. يرجى التحقق من إعدادات Cloudflare Worker.';

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    if (res.status === 404 || res.status === 405 || contentType.includes('text/html')) {
      throw new Error(BACKEND_MISSING_ERROR);
    }
    throw new Error('حدث خطأ أثناء الاتصال بالخادم.');
  }

  let data: T & { error?: string };
  try {
    data = (await res.json()) as T & { error?: string };
  } catch {
    throw new Error('استجابة غير صالحة من الخادم.');
  }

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

function normalizeSettings(raw: unknown): SiteSettings {
  const obj = raw && typeof raw === 'object' ? (raw as Partial<SiteSettings>) : {};
  return {
    appName: typeof obj.appName === 'string' && obj.appName.trim() ? obj.appName : DEFAULT_SITE_SETTINGS.appName,
    tagline: typeof obj.tagline === 'string' ? obj.tagline : DEFAULT_SITE_SETTINGS.tagline,
    description: typeof obj.description === 'string' ? obj.description : DEFAULT_SITE_SETTINGS.description,
    telegramChannel: typeof obj.telegramChannel === 'string' ? obj.telegramChannel : '',
    telegramSupport: typeof obj.telegramSupport === 'string' ? obj.telegramSupport : '',
    whatsappChannel: typeof obj.whatsappChannel === 'string' ? obj.whatsappChannel : '',
    whatsappNumber: typeof obj.whatsappNumber === 'string' ? obj.whatsappNumber : '',
    phoneNumber: typeof obj.phoneNumber === 'string' ? obj.phoneNumber : '',
    supportEmail: typeof obj.supportEmail === 'string' ? obj.supportEmail : '',
    instagramUrl: typeof obj.instagramUrl === 'string' ? obj.instagramUrl : '',
    facebookUrl: typeof obj.facebookUrl === 'string' ? obj.facebookUrl : '',
    announcement: typeof obj.announcement === 'string' ? obj.announcement : '',
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : '',
  };
}

// Public API — strictly validates response shapes so the UI never crashes
export async function fetchPublicPortal(): Promise<PublicPortalData> {
  const res = await fetch('/api/public/portal', {
    headers: { Accept: 'application/json' },
  });
  const data = await parseJsonOrThrow<Partial<PublicPortalData>>(res);

  return {
    releases: Array.isArray(data.releases) ? data.releases : [],
    settings: normalizeSettings(data.settings),
    stats:
      data.stats && typeof data.stats === 'object' && !Array.isArray(data.stats)
        ? data.stats
        : {},
    storageWarning: typeof data.storageWarning === 'string' ? data.storageWarning : undefined,
  };
}

export async function trackPublicDownload(releaseId: string): Promise<number | null> {
  try {
    const res = await fetch(`/api/public/releases/${encodeURIComponent(releaseId)}/download`, {
      method: 'POST',
    });
    if (!res.ok) return null;
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('application/json')) return null;
    const data = (await res.json()) as { count?: number };
    return typeof data.count === 'number' ? data.count : null;
  } catch {
    return null;
  }
}

// Auth API
export async function fetchAdminAuthState(): Promise<AuthStateResponse> {
  try {
    const res = await fetch('/api/admin/auth-state', {
      headers: { Accept: 'application/json' },
    });
    const data = await parseJsonOrThrow<AuthStateResponse>(res);
    if (
      data.mode !== 'setup' &&
      data.mode !== 'login' &&
      data.mode !== 'env' &&
      data.mode !== 'offline'
    ) {
      return { configured: false, mode: 'offline', message: BACKEND_MISSING_ERROR };
    }
    return data;
  } catch (err) {
    return {
      configured: false,
      mode: 'offline',
      message: err instanceof Error ? err.message : BACKEND_MISSING_ERROR,
    };
  }
}

export async function setupAdminAccount(
  username: string,
  password: string
): Promise<AuthSessionResponse> {
  const res = await fetch('/api/admin/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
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
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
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
    headers: { ...bearerHeaders(token), Accept: 'application/json' },
  });
  const data = await parseJsonOrThrow<Partial<AdminDashboardData>>(res);
  return {
    username: typeof data.username === 'string' ? data.username : 'admin',
    authMode: data.authMode === 'env' ? 'env' : 'store',
    releases: Array.isArray(data.releases) ? data.releases : [],
    settings: normalizeSettings(data.settings),
    stats:
      data.stats && typeof data.stats === 'object' && !Array.isArray(data.stats)
        ? data.stats
        : {},
    auditLogs: Array.isArray(data.auditLogs) ? data.auditLogs : [],
    serverFiles: Array.isArray(data.serverFiles) ? data.serverFiles : [],
    maxUploadBytes: typeof data.maxUploadBytes === 'number' ? data.maxUploadBytes : 150 * 1024 * 1024,
    storageReady: data.storageReady !== false,
    r2Ready: data.r2Ready !== false,
  };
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
  return normalizeSettings(data.settings);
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
