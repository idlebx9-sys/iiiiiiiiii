// Cloudflare Workers edge API + Static Assets handler for IDLEB GAME
// Uses standard Web Crypto API (zero Node.js fs dependency).
// Bindings configured in Cloudflare Dashboard:
// - ASSETS (automatic via wrangler.jsonc assets block)
// - IDLEB_KV (KV Namespace for persistent releases, settings, stats, audit logs)
// - IDLEB_R2 (optional R2 Bucket for direct APK uploads/downloads)
// - ADMIN_USERNAME & ADMIN_PASSWORD (Secrets for admin dashboard login)
// - SESSION_SECRET (optional Secret for signing HMAC-SHA256 session tokens)

interface KVNamespaceLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

interface R2ObjectBodyLike {
  body: ReadableStream<Uint8Array>;
  size: number;
  httpMetadata?: { contentType?: string };
}

interface R2ObjectMetaLike {
  key: string;
  size: number;
  uploaded: Date;
}

interface R2BucketLike {
  get(key: string): Promise<R2ObjectBodyLike | null>;
  put(
    key: string,
    value: ArrayBuffer | Uint8Array | ReadableStream<Uint8Array>,
    options?: { httpMetadata?: { contentType?: string } }
  ): Promise<unknown>;
  delete(key: string): Promise<void>;
  list(options?: { limit?: number }): Promise<{ objects: R2ObjectMetaLike[] }>;
}

interface AssetsFetcherLike {
  fetch(request: Request): Promise<Response>;
}

interface WorkerEnv {
  ASSETS: AssetsFetcherLike;
  IDLEB_KV?: KVNamespaceLike;
  IDLEB_R2?: R2BucketLike;
  ADMIN_USERNAME?: string;
  ADMIN_PASSWORD?: string;
  SESSION_SECRET?: string;
}

interface StoredRelease {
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

interface StoredSiteSettings {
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

interface StoredAuditLog {
  id: string;
  action: string;
  summary: string;
  actor: string;
  createdAt: string;
}

interface StoredAdminCredential {
  username: string;
  passwordHash: string;
  tokenVersion: number;
  updatedAt: string;
}

interface StoreData {
  admin: StoredAdminCredential | null;
  releases: StoredRelease[];
  settings: StoredSiteSettings;
  stats: Record<string, number>;
  auditLogs: StoredAuditLog[];
}

interface SessionPayload {
  sub: string;
  jti: string;
  ver: number;
  mode: 'env' | 'store';
  exp: number;
}

const STORE_KEY = 'idleb_game_store_v1';
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const SAFE_FILENAME_RE = /^[a-zA-Z0-9._-]+\.(apk|xapk|aab)$/;
const VERSION_RE = /^v?[0-9]+(\.[0-9]+){1,3}([a-zA-Z0-9.-]{0,16})?$/;
const SHA256_RE = /^[a-fA-F0-9]{64}$/;
const ALLOWED_EXTS = new Set(['.apk', '.xapk', '.aab']);
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024; // 100 MB worker request limit
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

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
  updatedAt: '',
};

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    },
  });
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(str: string): Uint8Array {
  const normalized = str.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function sha256Bytes(data: string | Uint8Array): Promise<Uint8Array> {
  const input = typeof data === 'string' ? encoder.encode(data) : data;
  const buf = input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength) as ArrayBuffer;
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return new Uint8Array(digest);
}

async function constantTimeEqualText(a: string, b: string): Promise<boolean> {
  const [ha, hb] = await Promise.all([sha256Bytes(a), sha256Bytes(b)]);
  return constantTimeEqual(ha, hb);
}

async function hashPasswordPbkdf2(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
    key,
    256
  );
  return `pbkdf2:${bytesToHex(salt)}:${bytesToHex(new Uint8Array(derived))}`;
}

async function verifyPasswordPbkdf2(password: string, stored: string): Promise<boolean> {
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'pbkdf2') return false;
  const [, saltHex, hashHex] = parts;
  if (!saltHex || !hashHex) return false;

  try {
    const salt = hexToBytes(saltHex);
    const expected = hexToBytes(hashHex);
    const saltBuf = salt.buffer.slice(salt.byteOffset, salt.byteOffset + salt.byteLength) as ArrayBuffer;
    const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
      'deriveBits',
    ]);
    const derived = new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: 'PBKDF2', salt: saltBuf, iterations: 100000, hash: 'SHA-256' },
        key,
        256
      )
    );
    return constantTimeEqual(expected, derived);
  } catch {
    return false;
  }
}

async function getHmacKey(env: WorkerEnv): Promise<CryptoKey | null> {
  const secretSource = (env.SESSION_SECRET || env.ADMIN_PASSWORD || '').trim();
  if (!secretSource) {
    if (!env.IDLEB_KV) return null;
    const existing = await env.IDLEB_KV.get('idleb_session_secret');
    if (existing) {
      return crypto.subtle.importKey(
        'raw',
        encoder.encode(existing),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign', 'verify']
      );
    }
    const generated = bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
    await env.IDLEB_KV.put('idleb_session_secret', generated);
    return crypto.subtle.importKey(
      'raw',
      encoder.encode(generated),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign', 'verify']
    );
  }

  const keyBytes = await sha256Bytes(`idleb-session:${secretSource}`);
  const keyBuf = keyBytes.buffer.slice(keyBytes.byteOffset, keyBytes.byteOffset + keyBytes.byteLength) as ArrayBuffer;
  return crypto.subtle.importKey(
    'raw',
    keyBuf,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

async function signSessionToken(
  env: WorkerEnv,
  username: string,
  mode: 'env' | 'store',
  version: number
): Promise<string> {
  const key = await getHmacKey(env);
  if (!key) {
    throw new Error('Missing session signing key');
  }
  const payload: SessionPayload = {
    sub: username,
    jti: crypto.randomUUID(),
    ver: version,
    mode,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const payloadB64 = base64UrlEncode(encoder.encode(JSON.stringify(payload)));
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(payloadB64)));
  return `${payloadB64}.${base64UrlEncode(sig)}`;
}

async function verifySessionToken(
  env: WorkerEnv,
  token: string,
  store: StoreData
): Promise<SessionPayload | null> {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const key = await getHmacKey(env);
  if (!key) return null;

  let sig: Uint8Array;
  try {
    sig = base64UrlDecode(sigB64);
  } catch {
    return null;
  }

  const sigBuf = sig.buffer.slice(sig.byteOffset, sig.byteOffset + sig.byteLength) as ArrayBuffer;
  const valid = await crypto.subtle.verify('HMAC', key, sigBuf, encoder.encode(payloadB64));
  if (!valid) return null;

  let payload: SessionPayload;
  try {
    payload = JSON.parse(decoder.decode(base64UrlDecode(payloadB64))) as SessionPayload;
  } catch {
    return null;
  }

  if (
    typeof payload.sub !== 'string' ||
    typeof payload.jti !== 'string' ||
    typeof payload.exp !== 'number' ||
    typeof payload.ver !== 'number' ||
    payload.exp <= Date.now()
  ) {
    return null;
  }

  if (env.IDLEB_KV) {
    const revoked = await env.IDLEB_KV.get(`revoked:${payload.jti}`);
    if (revoked) return null;
  }

  const envCreds = getEnvCreds(env);
  if (envCreds) {
    if (payload.mode !== 'env') return null;
    const match = await constantTimeEqualText(
      payload.sub.toLowerCase(),
      envCreds.username.toLowerCase()
    );
    return match ? payload : null;
  }

  if (!store.admin || payload.mode !== 'store' || payload.ver !== store.admin.tokenVersion) {
    return null;
  }
  const match = await constantTimeEqualText(
    payload.sub.toLowerCase(),
    store.admin.username.toLowerCase()
  );
  return match ? payload : null;
}

function getEnvCreds(env: WorkerEnv): { username: string; password: string } | null {
  const username = (env.ADMIN_USERNAME || '').trim();
  const password = env.ADMIN_PASSWORD || '';
  if (username.length > 0 && password.length > 0) {
    return { username, password };
  }
  return null;
}

async function readStore(env: WorkerEnv): Promise<StoreData> {
  if (!env.IDLEB_KV) {
    return {
      admin: null,
      releases: [],
      settings: { ...DEFAULT_SETTINGS },
      stats: {},
      auditLogs: [],
    };
  }
  try {
    const raw = await env.IDLEB_KV.get(STORE_KEY);
    if (!raw) {
      return {
        admin: null,
        releases: [],
        settings: { ...DEFAULT_SETTINGS },
        stats: {},
        auditLogs: [],
      };
    }
    const parsed = JSON.parse(raw) as Partial<StoreData>;
    return {
      admin: parsed.admin ?? null,
      releases: Array.isArray(parsed.releases) ? parsed.releases : [],
      settings: parsed.settings ? { ...DEFAULT_SETTINGS, ...parsed.settings } : { ...DEFAULT_SETTINGS },
      stats: parsed.stats && typeof parsed.stats === 'object' ? parsed.stats : {},
      auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
    };
  } catch {
    return {
      admin: null,
      releases: [],
      settings: { ...DEFAULT_SETTINGS },
      stats: {},
      auditLogs: [],
    };
  }
}

async function writeStore(env: WorkerEnv, data: StoreData): Promise<boolean> {
  if (!env.IDLEB_KV) return false;
  await env.IDLEB_KV.put(STORE_KEY, JSON.stringify(data));
  return true;
}

function appendAuditLog(data: StoreData, action: string, summary: string, actor: string): void {
  data.auditLogs.unshift({
    id: crypto.randomUUID(),
    action,
    summary: summary.slice(0, 300),
    actor: actor.slice(0, 80),
    createdAt: new Date().toISOString(),
  });
  if (data.auditLogs.length > 200) {
    data.auditLogs = data.auditLogs.slice(0, 200);
  }
}

function sortReleases(list: StoredRelease[]): StoredRelease[] {
  return [...list].sort((a, b) => {
    if (a.isLatest !== b.isLatest) return a.isLatest ? -1 : 1;
    if (a.releaseDate !== b.releaseDate) return b.releaseDate.localeCompare(a.releaseDate);
    return b.createdAt.localeCompare(a.createdAt);
  });
}

function isSafeDownloadUrl(val: string): boolean {
  const trimmed = val.trim();
  if (!trimmed || trimmed.length > 500) return false;
  if (/^\/api\/downloads\/[a-zA-Z0-9._-]+\.(apk|xapk|aab)$/.test(trimmed)) return true;
  try {
    return new URL(trimmed).protocol === 'https:';
  } catch {
    return false;
  }
}

function isSafeHttpUrlOrEmpty(val: string): boolean {
  const trimmed = val.trim();
  if (!trimmed) return true;
  if (trimmed.length > 250) return false;
  try {
    const p = new URL(trimmed).protocol;
    return p === 'https:' || p === 'http:';
  } catch {
    return false;
  }
}

function validateReleaseBody(raw: unknown): { ok: true; data: Omit<StoredRelease, 'id' | 'createdAt' | 'updatedAt'> } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'بيانات الإصدار غير صالحة.' };
  }
  const b = raw as Record<string, unknown>;
  const version = typeof b.version === 'string' ? b.version.trim() : '';
  const title = typeof b.title === 'string' ? b.title.trim() : '';
  const summary = typeof b.summary === 'string' ? b.summary.trim() : '';
  const category = b.category;
  const changelog = Array.isArray(b.changelog)
    ? b.changelog.filter((c): c is string => typeof c === 'string' && c.trim().length > 0).map((c) => c.trim().slice(0, 300)).slice(0, 30)
    : [];
  const downloadUrl = typeof b.downloadUrl === 'string' ? b.downloadUrl.trim() : '';
  const storageType = b.storageType === 'server' ? 'server' : 'external';
  const serverFileName = storageType === 'server' && typeof b.serverFileName === 'string' ? b.serverFileName.trim() : '';
  const fileSize = typeof b.fileSize === 'string' ? b.fileSize.trim() : '';
  const sha256 = typeof b.sha256 === 'string' ? b.sha256.trim() : '';
  const minAndroid = typeof b.minAndroid === 'string' ? b.minAndroid.trim() : '';
  const releaseDate = typeof b.releaseDate === 'string' ? b.releaseDate.trim() : '';
  const isPublished = Boolean(b.isPublished);
  const isLatest = Boolean(b.isLatest);

  if (!version || version.length > 40 || !VERSION_RE.test(version)) {
    return { ok: false, error: 'صيغة رقم الإصدار غير صالحة (مثال: v2.4.0).' };
  }
  if (title.length < 2 || title.length > 120) {
    return { ok: false, error: 'عنوان التحديث يجب أن يكون بين 2 و 120 حرفاً.' };
  }
  if (summary.length > 1500) {
    return { ok: false, error: 'ملخص التحديث طويل جداً.' };
  }
  if (category !== 'major' && category !== 'feature' && category !== 'bugfix' && category !== 'security') {
    return { ok: false, error: 'تصنيف الإصدار غير صالح.' };
  }
  if (!isSafeDownloadUrl(downloadUrl)) {
    return { ok: false, error: 'يجب أن يبدأ رابط التحميل بـ https:// أو أن يكون ملفاً مرفوعاً.' };
  }
  if (serverFileName && !SAFE_FILENAME_RE.test(serverFileName)) {
    return { ok: false, error: 'اسم الملف غير صالح.' };
  }
  if (!fileSize || fileSize.length > 40) {
    return { ok: false, error: 'حجم الملف مطلوب.' };
  }
  if (sha256 && !SHA256_RE.test(sha256)) {
    return { ok: false, error: 'بصمة SHA-256 غير صالحة.' };
  }
  if (!minAndroid || minAndroid.length > 30) {
    return { ok: false, error: 'إصدار أندرويد مطلوب.' };
  }
  if (!releaseDate || releaseDate.length > 20) {
    return { ok: false, error: 'تاريخ الإصدار مطلوب.' };
  }

  return {
    ok: true,
    data: {
      version,
      title,
      summary,
      category,
      changelog,
      downloadUrl,
      storageType,
      serverFileName,
      fileSize,
      sha256,
      minAndroid,
      releaseDate,
      isPublished,
      isLatest,
    },
  };
}

function validateSettingsBody(raw: unknown): { ok: true; data: Omit<StoredSiteSettings, 'updatedAt'> } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'بيانات الإعدادات غير صالحة.' };
  }
  const s = raw as Record<string, unknown>;
  const str = (k: string, max: number) => (typeof s[k] === 'string' ? (s[k] as string).trim().slice(0, max) : '');

  const data = {
    appName: str('appName', 60) || 'IDLEB GAME',
    tagline: str('tagline', 180),
    description: str('description', 600),
    telegramChannel: str('telegramChannel', 250),
    telegramSupport: str('telegramSupport', 250),
    whatsappChannel: str('whatsappChannel', 250),
    whatsappNumber: str('whatsappNumber', 30),
    phoneNumber: str('phoneNumber', 30),
    supportEmail: str('supportEmail', 120),
    instagramUrl: str('instagramUrl', 250),
    facebookUrl: str('facebookUrl', 250),
    announcement: str('announcement', 240),
  };

  if (
    !isSafeHttpUrlOrEmpty(data.telegramChannel) ||
    !isSafeHttpUrlOrEmpty(data.telegramSupport) ||
    !isSafeHttpUrlOrEmpty(data.whatsappChannel) ||
    !isSafeHttpUrlOrEmpty(data.instagramUrl) ||
    !isSafeHttpUrlOrEmpty(data.facebookUrl)
  ) {
    return { ok: false, error: 'أحد الروابط غير صالح. يجب أن يبدأ بـ https://' };
  }

  return { ok: true, data };
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function authenticateRequest(
  request: Request,
  env: WorkerEnv,
  store: StoreData
): Promise<SessionPayload | null> {
  const authHeader = request.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token || token.length > 2048) return null;
  return verifySessionToken(env, token, store);
}

async function handleApi(request: Request, env: WorkerEnv, url: URL): Promise<Response> {
  const path = url.pathname;
  const method = request.method.toUpperCase();
  const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';

  // Public portal endpoint
  if (path === '/api/public/portal' && method === 'GET') {
    const store = await readStore(env);
    return jsonResponse({
      releases: sortReleases(store.releases.filter((r) => r.isPublished)),
      settings: store.settings,
      stats: store.stats,
      storageWarning: env.IDLEB_KV ? undefined : 'KV not bound yet',
    });
  }

  // Public download counter
  const dlTrackMatch = path.match(/^\/api\/public\/releases\/([a-zA-Z0-9_-]+)\/download$/);
  if (dlTrackMatch && method === 'POST') {
    const releaseId = dlTrackMatch[1];
    if (!env.IDLEB_KV) {
      return jsonResponse({ count: 0 });
    }
    const store = await readStore(env);
    const exists = store.releases.some((r) => r.id === releaseId && r.isPublished);
    if (!exists) return jsonResponse({ error: 'الإصدار غير موجود.' }, 404);

    const cooldownKey = `dl:${clientIp}:${releaseId}`;
    const cooling = await env.IDLEB_KV.get(cooldownKey);
    if (cooling) return jsonResponse({ count: store.stats[releaseId] ?? 0 });

    const nextCount = Math.min(100000000, (store.stats[releaseId] ?? 0) + 1);
    store.stats[releaseId] = nextCount;
    await writeStore(env, store);
    await env.IDLEB_KV.put(cooldownKey, '1', { expirationTtl: 60 });
    return jsonResponse({ count: nextCount });
  }

  // Public R2 APK download
  const fileDownloadMatch = path.match(/^\/api\/downloads\/([a-zA-Z0-9._-]+)$/);
  if (fileDownloadMatch && method === 'GET') {
    const fileName = fileDownloadMatch[1];
    if (!SAFE_FILENAME_RE.test(fileName) || !env.IDLEB_R2) {
      return jsonResponse({ error: 'ملف التحديث غير موجود أو أن التخزين السحابي غير مربوط.' }, 404);
    }
    const obj = await env.IDLEB_R2.get(fileName);
    if (!obj) {
      return jsonResponse({ error: 'ملف التحديث غير موجود.' }, 404);
    }
    const ext = fileName.slice(fileName.lastIndexOf('.')).toLowerCase();
    return new Response(obj.body, {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.android.package-archive',
        'Content-Disposition': `attachment; filename="IDLEB-GAME${ext}"`,
        'Content-Length': String(obj.size),
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'public, max-age=3600',
      },
    });
  }

  // Admin auth state
  if (path === '/api/admin/auth-state' && method === 'GET') {
    const envCreds = getEnvCreds(env);
    if (envCreds) {
      return jsonResponse({
        configured: true,
        mode: 'env',
        storageReady: Boolean(env.IDLEB_KV),
      });
    }
    if (!env.IDLEB_KV) {
      return jsonResponse({
        configured: false,
        mode: 'offline',
        storageReady: false,
        message:
          'اربط قاعدة بيانات Cloudflare KV باسم IDLEB_KV وأضف ADMIN_USERNAME و ADMIN_PASSWORD في Secrets لتفعيل لوحة الإدارة.',
      });
    }
    const store = await readStore(env);
    return jsonResponse({
      configured: Boolean(store.admin),
      mode: store.admin ? 'login' : 'setup',
      storageReady: true,
    });
  }

  // One-time admin setup (when KV is bound and env secrets are unset)
  if (path === '/api/admin/setup' && method === 'POST') {
    if (getEnvCreds(env)) {
      return jsonResponse({ error: 'بيانات الدخول مضبوطة مسبقاً في إعدادات الخادم.' }, 409);
    }
    if (!env.IDLEB_KV) {
      return jsonResponse({ error: 'يلزم ربط IDLEB_KV أولاً لحفظ حساب المدير.' }, 503);
    }
    const store = await readStore(env);
    if (store.admin) {
      return jsonResponse({ error: 'تم إعداد حساب المدير مسبقاً.' }, 409);
    }
    const body = (await request.json().catch(() => ({}))) as { username?: string; password?: string };
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!/^[a-zA-Z0-9._-]{3,40}$/.test(username)) {
      return jsonResponse({ error: 'اسم المستخدم غير صالح (3 أحرف إنجليزية على الأقل).' }, 400);
    }
    if (password.length < 8 || password.length > 128) {
      return jsonResponse({ error: 'كلمة المرور يجب أن تكون 8 أحرف على الأقل.' }, 400);
    }
    const passwordHash = await hashPasswordPbkdf2(password);
    store.admin = {
      username,
      passwordHash,
      tokenVersion: 1,
      updatedAt: new Date().toISOString(),
    };
    appendAuditLog(store, 'admin_setup', `تهيئة حساب المدير لأول مرة (${username})`, username);
    await writeStore(env, store);
    const token = await signSessionToken(env, username, 'store', 1);
    return jsonResponse({ token, username, mode: 'store' }, 201);
  }

  // Admin login
  if (path === '/api/admin/login' && method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as { username?: string; password?: string };
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!username || !password) {
      return jsonResponse({ error: 'يرجى إدخال اسم المستخدم وكلمة المرور.' }, 400);
    }

    if (env.IDLEB_KV) {
      const lockRaw = await env.IDLEB_KV.get(`lock:${clientIp}`);
      if (lockRaw && Number(lockRaw) >= 5) {
        return jsonResponse(
          { error: 'تم قفل محاولات الدخول مؤقتاً بسبب محاولات خاطئة متكررة. حاول بعد 15 دقيقة.' },
          429
        );
      }
    }

    const recordFailure = async () => {
      if (!env.IDLEB_KV) return;
      const cur = Number((await env.IDLEB_KV.get(`lock:${clientIp}`)) || '0') + 1;
      await env.IDLEB_KV.put(`lock:${clientIp}`, String(cur), { expirationTtl: 15 * 60 });
    };

    const envCreds = getEnvCreds(env);
    const store = await readStore(env);

    if (envCreds) {
      const [uOk, pOk] = await Promise.all([
        constantTimeEqualText(username.toLowerCase(), envCreds.username.toLowerCase()),
        constantTimeEqualText(password, envCreds.password),
      ]);
      if (!uOk || !pOk) {
        await recordFailure();
        return jsonResponse({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة.' }, 401);
      }
      if (env.IDLEB_KV) {
        await env.IDLEB_KV.delete(`lock:${clientIp}`);
        appendAuditLog(store, 'admin_login', 'تسجيل دخول ناجح إلى لوحة الإدارة', envCreds.username);
        await writeStore(env, store);
      }
      const token = await signSessionToken(env, envCreds.username, 'env', 1);
      return jsonResponse({ token, username: envCreds.username, mode: 'env' });
    }

    if (!store.admin) {
      return jsonResponse({ error: 'لم يتم إعداد حساب المدير بعد.' }, 409);
    }

    const uOk = await constantTimeEqualText(username.toLowerCase(), store.admin.username.toLowerCase());
    const pOk = await verifyPasswordPbkdf2(password, store.admin.passwordHash);
    if (!uOk || !pOk) {
      await recordFailure();
      if (env.IDLEB_KV) {
        appendAuditLog(store, 'admin_login_failed', 'محاولة دخول فاشلة إلى لوحة الإدارة', username);
        await writeStore(env, store);
      }
      return jsonResponse({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة.' }, 401);
    }

    if (env.IDLEB_KV) {
      await env.IDLEB_KV.delete(`lock:${clientIp}`);
      appendAuditLog(store, 'admin_login', 'تسجيل دخول ناجح إلى لوحة الإدارة', store.admin.username);
      await writeStore(env, store);
    }
    const token = await signSessionToken(env, store.admin.username, 'store', store.admin.tokenVersion);
    return jsonResponse({ token, username: store.admin.username, mode: 'store' });
  }

  // Protected admin routes
  const store = await readStore(env);
  const session = await authenticateRequest(request, env, store);
  if (!session) {
    return jsonResponse({ error: 'انتهت صلاحية الجلسة أو أنها غير صالحة. يرجى تسجيل الدخول مجدداً.' }, 401);
  }

  if (path === '/api/admin/logout' && method === 'POST') {
    if (env.IDLEB_KV) {
      await env.IDLEB_KV.put(`revoked:${session.jti}`, '1', { expirationTtl: 8 * 60 * 60 });
    }
    return jsonResponse({ ok: true });
  }

  if (path === '/api/admin/me' && method === 'GET') {
    return jsonResponse({ username: session.sub, mode: session.mode });
  }

  if (path === '/api/admin/dashboard' && method === 'GET') {
    let serverFiles: { fileName: string; downloadUrl: string; sizeBytes: number; fileSize: string; uploadedAt: string }[] = [];
    if (env.IDLEB_R2) {
      const listed = await env.IDLEB_R2.list({ limit: 100 });
      serverFiles = listed.objects
        .filter((o) => SAFE_FILENAME_RE.test(o.key))
        .map((o) => ({
          fileName: o.key,
          downloadUrl: `/api/downloads/${encodeURIComponent(o.key)}`,
          sizeBytes: o.size,
          fileSize: formatBytes(o.size),
          uploadedAt: o.uploaded.toISOString(),
        }))
        .sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
    }

    return jsonResponse({
      username: session.sub,
      authMode: session.mode,
      releases: sortReleases(store.releases),
      settings: store.settings,
      stats: store.stats,
      auditLogs: store.auditLogs,
      serverFiles,
      maxUploadBytes: MAX_UPLOAD_BYTES,
      storageReady: Boolean(env.IDLEB_KV),
      r2Ready: Boolean(env.IDLEB_R2),
    });
  }

  if (path === '/api/admin/change-credentials' && method === 'POST') {
    if (getEnvCreds(env)) {
      return jsonResponse({ error: 'بيانات الدخول مضبوطة عبر متغيرات Cloudflare Secrets.' }, 403);
    }
    if (!env.IDLEB_KV || !store.admin) {
      return jsonResponse({ error: 'حساب المدير غير مهيأ.' }, 409);
    }
    const body = (await request.json().catch(() => ({}))) as {
      currentPassword?: string;
      newUsername?: string;
      newPassword?: string;
    };
    const ok = await verifyPasswordPbkdf2(body.currentPassword || '', store.admin.passwordHash);
    if (!ok) return jsonResponse({ error: 'كلمة المرور الحالية غير صحيحة.' }, 401);

    const newUsername = typeof body.newUsername === 'string' ? body.newUsername.trim() : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
    if (!/^[a-zA-Z0-9._-]{3,40}$/.test(newUsername) || newPassword.length < 8) {
      return jsonResponse({ error: 'يرجى إدخال اسم مستخدم صالح وكلمة مرور من 8 أحرف على الأقل.' }, 400);
    }
    const nextVersion = store.admin.tokenVersion + 1;
    store.admin = {
      username: newUsername,
      passwordHash: await hashPasswordPbkdf2(newPassword),
      tokenVersion: nextVersion,
      updatedAt: new Date().toISOString(),
    };
    appendAuditLog(store, 'credentials_changed', `تحديث بيانات الدخول (${newUsername})`, newUsername);
    await writeStore(env, store);
    const nextToken = await signSessionToken(env, newUsername, 'store', nextVersion);
    return jsonResponse({ token: nextToken, username: newUsername, mode: 'store' });
  }

  if (!env.IDLEB_KV) {
    return jsonResponse(
      { error: 'يلزم ربط مساحة تخزين Cloudflare KV باسم IDLEB_KV لحفظ التعديلات بشكل دائم.' },
      503
    );
  }

  if (path === '/api/admin/releases' && method === 'POST') {
    const validated = validateReleaseBody(await request.json().catch(() => null));
    if (!validated.ok) return jsonResponse({ error: validated.error }, 400);

    const now = new Date().toISOString();
    if (validated.data.isLatest) {
      store.releases = store.releases.map((r) => ({ ...r, isLatest: false, updatedAt: now }));
    }
    const created: StoredRelease = {
      id: crypto.randomUUID(),
      ...validated.data,
      createdAt: now,
      updatedAt: now,
    };
    store.releases.push(created);
    appendAuditLog(store, 'release_created', `إضافة الإصدار ${created.version}: ${created.title}`, session.sub);
    await writeStore(env, store);
    return jsonResponse({ release: created }, 201);
  }

  const releaseMatch = path.match(/^\/api\/admin\/releases\/([a-zA-Z0-9_-]+)$/);
  if (releaseMatch && method === 'PUT') {
    const id = releaseMatch[1];
    if (!SAFE_ID_RE.test(id)) return jsonResponse({ error: 'معرف غير صالح.' }, 400);
    const validated = validateReleaseBody(await request.json().catch(() => null));
    if (!validated.ok) return jsonResponse({ error: validated.error }, 400);

    const idx = store.releases.findIndex((r) => r.id === id);
    if (idx === -1) return jsonResponse({ error: 'الإصدار غير موجود.' }, 404);

    const now = new Date().toISOString();
    if (validated.data.isLatest) {
      store.releases = store.releases.map((r) => (r.id === id ? r : { ...r, isLatest: false, updatedAt: now }));
    }
    const updated: StoredRelease = {
      ...store.releases[idx],
      ...validated.data,
      updatedAt: now,
    };
    store.releases[idx] = updated;
    appendAuditLog(store, 'release_updated', `تعديل الإصدار ${updated.version}: ${updated.title}`, session.sub);
    await writeStore(env, store);
    return jsonResponse({ release: updated });
  }

  if (releaseMatch && method === 'DELETE') {
    const id = releaseMatch[1];
    const target = store.releases.find((r) => r.id === id);
    if (!target) return jsonResponse({ error: 'الإصدار غير موجود.' }, 404);
    store.releases = store.releases.filter((r) => r.id !== id);
    appendAuditLog(store, 'release_deleted', `حذف الإصدار ${target.version}: ${target.title}`, session.sub);
    await writeStore(env, store);
    return jsonResponse({ deleted: true, id });
  }

  if (path === '/api/admin/settings' && method === 'PUT') {
    const validated = validateSettingsBody(await request.json().catch(() => null));
    if (!validated.ok) return jsonResponse({ error: validated.error }, 400);
    store.settings = {
      ...validated.data,
      updatedAt: new Date().toISOString(),
    };
    appendAuditLog(store, 'settings_updated', 'تحديث إعدادات التطبيق وقنوات التواصل الرسمية', session.sub);
    await writeStore(env, store);
    return jsonResponse({ settings: store.settings });
  }

  if (path === '/api/admin/upload' && method === 'POST') {
    if (!env.IDLEB_R2) {
      return jsonResponse(
        {
          error:
            'الرفع المباشر على Cloudflare يتطلب ربط R2 Bucket باسم IDLEB_R2. يمكنك حالياً استخدام خيار "رابط تحميل خارجي (HTTPS)".',
        },
        503
      );
    }

    const formData = await request.formData();
    const file = formData.get('apk');
    if (!(file instanceof File)) {
      return jsonResponse({ error: 'لم يتم إرفاق أي ملف.' }, 400);
    }

    const dotIdx = file.name.lastIndexOf('.');
    const ext = dotIdx >= 0 ? file.name.slice(dotIdx).toLowerCase() : '';
    if (!ALLOWED_EXTS.has(ext)) {
      return jsonResponse({ error: 'يُسمح فقط برفع ملفات بصيغة APK أو XAPK أو AAB.' }, 400);
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      return jsonResponse({ error: 'حجم الملف يتجاوز الحد المسموح على Cloudflare (100 MB).' }, 413);
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 0x03 || bytes[3] !== 0x04) {
      return jsonResponse({ error: 'الملف المرفوض ليس حزمة تطبيق أندرويد صالحة.' }, 400);
    }

    const fileName = `idleb-game-${crypto.randomUUID()}${ext}`;
    const sha256 = bytesToHex(await sha256Bytes(bytes));
    await env.IDLEB_R2.put(fileName, bytes, {
      httpMetadata: { contentType: 'application/vnd.android.package-archive' },
    });

    const formattedSize = formatBytes(bytes.length);
    appendAuditLog(store, 'file_uploaded', `رفع ملف ${fileName} (${formattedSize})`, session.sub);
    await writeStore(env, store);

    return jsonResponse(
      {
        fileName,
        downloadUrl: `/api/downloads/${fileName}`,
        sizeBytes: bytes.length,
        fileSize: formattedSize,
        sha256,
      },
      201
    );
  }

  const delUploadMatch = path.match(/^\/api\/admin\/uploads\/([a-zA-Z0-9._-]+)$/);
  if (delUploadMatch && method === 'DELETE') {
    const fileName = delUploadMatch[1];
    if (!SAFE_FILENAME_RE.test(fileName) || !env.IDLEB_R2) {
      return jsonResponse({ error: 'تعذر حذف الملف.' }, 400);
    }
    await env.IDLEB_R2.delete(fileName);
    appendAuditLog(store, 'file_deleted', `حذف ملف التطبيق: ${fileName}`, session.sub);
    await writeStore(env, store);
    return jsonResponse({ deleted: true, fileName });
  }

  return jsonResponse({ error: 'المسار غير موجود.' }, 404);
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      return handleApi(request, env, url);
    }
    return env.ASSETS.fetch(request);
  },
};
