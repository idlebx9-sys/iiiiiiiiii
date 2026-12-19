import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { z } from 'zod';

const ROOT_DIR = process.cwd();
const DATA_DIR = path.resolve(ROOT_DIR, 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'store.json');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
}

export const VERSION_REGEX = /^v?[0-9]+(\.[0-9]+){1,3}([a-zA-Z0-9.-]{0,16})?$/;
export const SHA256_REGEX = /^[a-fA-F0-9]{64}$/;
export const SERVER_FILENAME_REGEX = /^[a-zA-Z0-9._-]+\.(apk|xapk|aab)$/;
export const SERVER_DOWNLOAD_PATH_REGEX = /^\/api\/downloads\/[a-zA-Z0-9._-]+\.(apk|xapk|aab)$/;

export function isSafeDownloadUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return false;
  if (SERVER_DOWNLOAD_PATH_REGEX.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isSafeHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (trimmed.length > 250) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export const releaseSchema = z.object({
  version: z
    .string()
    .trim()
    .min(1, 'رقم الإصدار مطلوب')
    .max(40, 'رقم الإصدار طويل جداً')
    .regex(VERSION_REGEX, 'صيغة الإصدار غير صالحة (مثال: v2.4.0)'),
  title: z
    .string()
    .trim()
    .min(2, 'عنوان التحديث قصير جداً')
    .max(120, 'عنوان التحديث يجب ألا يتجاوز 120 حرفاً'),
  summary: z.string().trim().max(1500, 'الملخص يجب ألا يتجاوز 1500 حرف'),
  category: z.enum(['major', 'feature', 'bugfix', 'security']),
  changelog: z
    .array(z.string().trim().min(1).max(300))
    .max(30, 'الحد الأقصى لبنود التغيير هو 30 بنداً'),
  downloadUrl: z
    .string()
    .trim()
    .min(1, 'رابط أو ملف التحميل مطلوب')
    .max(500, 'الرابط طويل جداً')
    .refine(isSafeDownloadUrl, 'يجب أن يبدأ رابط التحميل بـ https:// أو يكون ملفاً مرفوعاً على الخادم'),
  storageType: z.enum(['server', 'external']),
  serverFileName: z
    .string()
    .trim()
    .max(120)
    .refine((v) => v === '' || SERVER_FILENAME_REGEX.test(v), 'اسم الملف غير صالح')
    .optional()
    .default(''),
  fileSize: z.string().trim().min(1, 'حجم الملف مطلوب').max(40),
  sha256: z
    .string()
    .trim()
    .max(64)
    .refine((v) => v === '' || SHA256_REGEX.test(v), 'بصمة SHA-256 غير صالحة')
    .optional()
    .default(''),
  minAndroid: z.string().trim().min(1, 'إصدار أندرويد الأدنى مطلوب').max(30),
  releaseDate: z.string().trim().min(4, 'تاريخ الإصدار مطلوب').max(20),
  isPublished: z.boolean(),
  isLatest: z.boolean(),
});

export const siteSettingsSchema = z.object({
  appName: z.string().trim().min(2, 'اسم التطبيق مطلوب').max(60),
  tagline: z.string().trim().max(180),
  description: z.string().trim().max(600),
  telegramChannel: z.string().trim().max(250).refine(isSafeHttpUrl, 'رابط قناة تيليجرام غير صالح'),
  telegramSupport: z.string().trim().max(250).refine(isSafeHttpUrl, 'رابط دعم تيليجرام غير صالح'),
  whatsappChannel: z.string().trim().max(250).refine(isSafeHttpUrl, 'رابط قناة واتساب غير صالح'),
  whatsappNumber: z.string().trim().max(30),
  phoneNumber: z.string().trim().max(30),
  supportEmail: z
    .string()
    .trim()
    .max(120)
    .refine((v) => v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'البريد الإلكتروني غير صالح'),
  instagramUrl: z.string().trim().max(250).refine(isSafeHttpUrl, 'رابط إنستغرام غير صالح'),
  facebookUrl: z.string().trim().max(250).refine(isSafeHttpUrl, 'رابط فيسبوك غير صالح'),
  announcement: z.string().trim().max(240),
});

export const setupCredentialsSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, 'اسم المستخدم يجب أن يكون 3 أحرف على الأقل')
    .max(40, 'اسم المستخدم طويل جداً')
    .regex(/^[a-zA-Z0-9._-]+$/, 'يُسمح فقط بالأحرف الإنجليزية والأرقام والرموز . _ -'),
  password: z
    .string()
    .min(8, 'كلمة المرور يجب أن تكون 8 أحرف على الأقل')
    .max(128, 'كلمة المرور طويلة جداً'),
});

export const loginSchema = z.object({
  username: z.string().trim().min(1).max(64),
  password: z.string().min(1).max(128),
});

export const changeCredentialsSchema = z.object({
  currentPassword: z.string().min(1, 'كلمة المرور الحالية مطلوبة').max(128),
  newUsername: z
    .string()
    .trim()
    .min(3, 'اسم المستخدم الجديد يجب أن يكون 3 أحرف على الأقل')
    .max(40)
    .regex(/^[a-zA-Z0-9._-]+$/, 'يُسمح فقط بالأحرف الإنجليزية والأرقام والرموز . _ -'),
  newPassword: z
    .string()
    .min(8, 'كلمة المرور الجديدة يجب أن تكون 8 أحرف على الأقل')
    .max(128),
});

export type StoredAuditAction =
  | 'release_created'
  | 'release_updated'
  | 'release_deleted'
  | 'file_uploaded'
  | 'file_deleted'
  | 'settings_updated'
  | 'admin_setup'
  | 'admin_login'
  | 'admin_login_failed'
  | 'credentials_changed';

export interface StoredRelease {
  id: string;
  version: string;
  title: string;
  summary: string;
  category: 'major' | 'feature' | 'bugfix' | 'security';
  changelog: string[];
  downloadUrl: string;
  storageType: 'server' | 'external';
  serverFileName: string;
  fileSize: string;
  sha256: string;
  minAndroid: string;
  releaseDate: string;
  isPublished: boolean;
  isLatest: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StoredSiteSettings {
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
  updatedAt: string;
}

export interface StoredAuditLog {
  id: string;
  action: StoredAuditAction;
  summary: string;
  actor: string;
  createdAt: string;
}

export interface StoredAdminCredential {
  username: string;
  passwordHash: string;
  tokenVersion: number;
  updatedAt: string;
}

export interface AppStoreData {
  admin: StoredAdminCredential | null;
  releases: StoredRelease[];
  settings: StoredSiteSettings;
  stats: Record<string, number>;
  auditLogs: StoredAuditLog[];
}

const DEFAULT_SETTINGS: StoredSiteSettings = {
  appName: 'IDLEB GAME',
  tagline: 'اشحن ألعابك وتطبيقاتك بسرعة وأمان من مكان واحد',
  description:
    'التحميل الرسمي المباشر لتطبيق IDLEB GAME. تابع جميع الإصدارات والتحديثات وروابط التواصل الرسمية المعتمدة.',
  telegramChannel: '',
  telegramSupport: '',
  whatsappChannel: '',
  whatsappNumber: '',
  phoneNumber: '',
  supportEmail: '',
  instagramUrl: '',
  facebookUrl: '',
  announcement: '',
  updatedAt: new Date().toISOString(),
};

function createEmptyStore(): AppStoreData {
  return {
    admin: null,
    releases: [],
    settings: { ...DEFAULT_SETTINGS },
    stats: {},
    auditLogs: [],
  };
}

let cachedStore: AppStoreData | null = null;
let writeQueue: Promise<void> = Promise.resolve();

export function readStore(): AppStoreData {
  if (cachedStore) return cachedStore;
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<AppStoreData>;
      cachedStore = {
        admin: parsed.admin ?? null,
        releases: Array.isArray(parsed.releases) ? parsed.releases : [],
        settings: parsed.settings ? { ...DEFAULT_SETTINGS, ...parsed.settings } : { ...DEFAULT_SETTINGS },
        stats: parsed.stats && typeof parsed.stats === 'object' ? parsed.stats : {},
        auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
      };
      return cachedStore;
    }
  } catch (err) {
    console.error('Failed to read store, initializing fresh store:', err);
  }
  cachedStore = createEmptyStore();
  return cachedStore;
}

export function mutateStore<T>(mutator: (draft: AppStoreData) => T): Promise<T> {
  let result!: T;
  let mutationError: unknown = null;

  const task = writeQueue.then(async () => {
    try {
      const current = readStore();
      const draft: AppStoreData = structuredClone(current);
      result = mutator(draft);

      const tmpPath = `${STORE_PATH}.${crypto.randomUUID()}.tmp`;
      const serialized = JSON.stringify(draft, null, 2);
      await fs.promises.writeFile(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 });
      await fs.promises.rename(tmpPath, STORE_PATH);
      cachedStore = draft;
    } catch (err) {
      mutationError = err;
    }
  });

  writeQueue = task.catch(() => undefined);

  return task.then(() => {
    if (mutationError !== null) {
      throw mutationError;
    }
    return result;
  });
}

export function appendAuditLog(
  draft: AppStoreData,
  action: StoredAuditAction,
  summary: string,
  actor: string
): void {
  const entry: StoredAuditLog = {
    id: crypto.randomUUID(),
    action,
    summary: summary.slice(0, 300),
    actor: actor.slice(0, 80),
    createdAt: new Date().toISOString(),
  };
  draft.auditLogs.unshift(entry);
  if (draft.auditLogs.length > 250) {
    draft.auditLogs = draft.auditLogs.slice(0, 250);
  }
}

export function sortReleases(releases: StoredRelease[]): StoredRelease[] {
  return [...releases].sort((a, b) => {
    if (a.isLatest !== b.isLatest) return a.isLatest ? -1 : 1;
    if (a.releaseDate !== b.releaseDate) return b.releaseDate.localeCompare(a.releaseDate);
    return b.createdAt.localeCompare(a.createdAt);
  });
}

// ------------------------------------------------------------
// Password Hashing (scrypt + random salt + constant-time verify)
// ------------------------------------------------------------
export function hashPassword(password: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, derived) => {
      if (err) return reject(err);
      resolve(`${salt}:${derived.toString('hex')}`);
    });
  });
}

export function verifyPasswordHash(password: string, storedHash: string): Promise<boolean> {
  return new Promise((resolve) => {
    const parts = storedHash.split(':');
    if (parts.length !== 2) return resolve(false);
    const [salt, expectedHex] = parts;
    if (!salt || !expectedHex) return resolve(false);

    crypto.scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, derived) => {
      if (err) return resolve(false);
      const expected = Buffer.from(expectedHex, 'hex');
      if (expected.length !== derived.length) return resolve(false);
      resolve(crypto.timingSafeEqual(expected, derived));
    });
  });
}

export function constantTimeEqualText(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

// ------------------------------------------------------------
// HMAC-SHA256 Session Tokens (held in client memory only)
// ------------------------------------------------------------
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const SESSION_SIGNING_KEY = process.env.SESSION_SECRET
  ? crypto.createHash('sha256').update(process.env.SESSION_SECRET).digest()
  : crypto.randomBytes(32);

const revokedTokens = new Set<string>();
let envTokenVersion = 1;

export function bumpEnvTokenVersion(): void {
  envTokenVersion += 1;
}

export interface SessionPayload {
  sub: string;
  jti: string;
  ver: number;
  mode: 'env' | 'store';
  exp: number;
}

export function getEnvCredentials(): { username: string; password: string } | null {
  const username = (process.env.ADMIN_USERNAME || '').trim();
  const password = process.env.ADMIN_PASSWORD || '';
  if (username.length >= 1 && password.length >= 1) {
    return { username, password };
  }
  return null;
}

export function getAuthMode(): { configured: boolean; mode: 'setup' | 'login' | 'env' } {
  const envCreds = getEnvCredentials();
  if (envCreds) {
    return { configured: true, mode: 'env' };
  }
  const store = readStore();
  if (store.admin) {
    return { configured: true, mode: 'login' };
  }
  return { configured: false, mode: 'setup' };
}

export function signSessionToken(username: string, mode: 'env' | 'store', version: number): string {
  const payload: SessionPayload = {
    sub: username,
    jti: crypto.randomUUID(),
    ver: version,
    mode,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SIGNING_KEY).update(payloadB64).digest('base64url');
  return `${payloadB64}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(payloadB64)
    .digest();
  let providedSig: Buffer;
  try {
    providedSig = Buffer.from(sigB64, 'base64url');
  } catch {
    return null;
  }

  if (providedSig.length !== expectedSig.length) return null;
  if (!crypto.timingSafeEqual(providedSig, expectedSig)) return null;

  let payload: SessionPayload;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as SessionPayload;
  } catch {
    return null;
  }

  if (
    typeof payload.sub !== 'string' ||
    typeof payload.jti !== 'string' ||
    typeof payload.exp !== 'number' ||
    typeof payload.ver !== 'number' ||
    (payload.mode !== 'env' && payload.mode !== 'store')
  ) {
    return null;
  }

  if (payload.exp <= Date.now()) return null;
  if (revokedTokens.has(payload.jti)) return null;

  const envCreds = getEnvCredentials();
  if (envCreds) {
    if (payload.mode !== 'env' || payload.ver !== envTokenVersion) return null;
    if (!constantTimeEqualText(payload.sub.toLowerCase(), envCreds.username.toLowerCase())) {
      return null;
    }
    return payload;
  }

  const store = readStore();
  if (!store.admin || payload.mode !== 'store') return null;
  if (payload.ver !== store.admin.tokenVersion) return null;
  if (!constantTimeEqualText(payload.sub.toLowerCase(), store.admin.username.toLowerCase())) {
    return null;
  }

  return payload;
}

export function revokeSessionToken(jti: string): void {
  revokedTokens.add(jti);
  if (revokedTokens.size > 5000) {
    revokedTokens.clear();
  }
}

export function getActiveTokenVersion(mode: 'env' | 'store'): number {
  if (mode === 'env') return envTokenVersion;
  return readStore().admin?.tokenVersion ?? 1;
}
