import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import express, { type Request, type Response, type NextFunction } from 'express';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import {
  appendAuditLog,
  bumpEnvTokenVersion,
  changeCredentialsSchema,
  constantTimeEqualText,
  getActiveTokenVersion,
  getAuthMode,
  getEnvCredentials,
  hashPassword,
  loginSchema,
  mutateStore,
  readStore,
  releaseSchema,
  revokeSessionToken,
  setupCredentialsSchema,
  signSessionToken,
  siteSettingsSchema,
  sortReleases,
  verifyPasswordHash,
  verifySessionToken,
  type SessionPayload,
  type StoredRelease,
} from './server/store.ts';

dotenv.config();

const ROOT_DIR = process.cwd();
const UPLOAD_DIR = path.resolve(ROOT_DIR, 'uploads');
const DIST_DIR = path.resolve(ROOT_DIR, 'dist');

if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

const ALLOWED_EXTENSIONS = new Set<string>(['.apk', '.xapk', '.aab']);
const SAFE_FILENAME_RE = /^[a-zA-Z0-9._-]+\.(apk|xapk|aab)$/;
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const MAX_UPLOAD_BYTES = 150 * 1024 * 1024; // 150 MB

// Sliding-window rate limiter per IP
interface RateBucket {
  timestamps: number[];
}

function createRateLimiter(maxRequests: number, windowMs: number, message: string) {
  const buckets = new Map<string, RateBucket>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const bucket = buckets.get(ip) || { timestamps: [] };
    bucket.timestamps = bucket.timestamps.filter((ts) => now - ts < windowMs);

    if (bucket.timestamps.length >= maxRequests) {
      res.status(429).json({ error: message });
      return;
    }

    bucket.timestamps.push(now);
    buckets.set(ip, bucket);
    if (buckets.size > 3000) {
      buckets.clear();
    }
    next();
  };
}

// Brute-force lockout tracker per IP
interface LockoutEntry {
  failures: number;
  lockedUntil: number;
}

const loginLockouts = new Map<string, LockoutEntry>();
const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes

function getLockoutKey(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function checkLoginLockout(key: string): number {
  const entry = loginLockouts.get(key);
  if (!entry) return 0;
  const remaining = entry.lockedUntil - Date.now();
  if (remaining <= 0) {
    if (entry.lockedUntil > 0) {
      loginLockouts.delete(key);
    }
    return 0;
  }
  return remaining;
}

function recordFailedLogin(key: string): void {
  const current = loginLockouts.get(key) || { failures: 0, lockedUntil: 0 };
  current.failures += 1;
  if (current.failures >= MAX_FAILED_LOGINS) {
    current.lockedUntil = Date.now() + LOCKOUT_MS;
    current.failures = 0;
  }
  loginLockouts.set(key, current);
  if (loginLockouts.size > 3000) {
    loginLockouts.clear();
  }
}

function clearLoginLockout(key: string): void {
  loginLockouts.delete(key);
}

// Download cooldown map per IP + releaseId (prevents spam increments)
const downloadCooldowns = new Map<string, number>();

function canIncrementDownload(ip: string, releaseId: string): boolean {
  const key = `${ip}:${releaseId}`;
  const last = downloadCooldowns.get(key) || 0;
  const now = Date.now();
  if (now - last < 30 * 1000) {
    return false;
  }
  downloadCooldowns.set(key, now);
  if (downloadCooldowns.size > 5000) {
    downloadCooldowns.clear();
  }
  return true;
}

const loginRateLimiter = createRateLimiter(
  15,
  15 * 60 * 1000,
  'تم تجاوز عدد محاولات الدخول المسموح. يرجى الانتظار 15 دقيقة والمحاولة مرة أخرى.'
);
const adminApiLimiter = createRateLimiter(
  120,
  60 * 1000,
  'تم تجاوز الحد المسموح من الطلبات. يرجى الانتظار قليلاً.'
);
const uploadLimiter = createRateLimiter(
  12,
  10 * 60 * 1000,
  'تم تجاوز حد رفع الملفات المؤقت. يرجى المحاولة بعد قليل.'
);
const downloadLimiter = createRateLimiter(
  120,
  60 * 1000,
  'تم تجاوز حد التحميلات المؤقت. يرجى المحاولة بعد دقيقة.'
);

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface AuthedRequest extends Request {
  adminSession?: SessionPayload;
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'يلزم تسجيل الدخول بحساب المدير.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token || token.length > 2048) {
    res.status(401).json({ error: 'رمز الجلسة غير صالح.' });
    return;
  }

  const session = verifySessionToken(token);
  if (!session) {
    res.status(401).json({ error: 'انتهت صلاحية الجلسة أو أنها غير صالحة. يرجى تسجيل الدخول مجدداً.' });
    return;
  }

  req.adminSession = session;
  next();
}

function resolveConfinedPath(fileName: string): string | null {
  if (!SAFE_FILENAME_RE.test(fileName)) {
    return null;
  }
  const resolved = path.resolve(UPLOAD_DIR, fileName);
  if (!resolved.startsWith(UPLOAD_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function isValidApkMagicBytes(filePath: string): Promise<boolean> {
  let handle: fs.promises.FileHandle | null = null;
  try {
    handle = await fs.promises.open(filePath, 'r');
    const buffer = Buffer.alloc(4);
    const { bytesRead } = await handle.read(buffer, 0, 4, 0);
    if (bytesRead < 4) return false;
    return buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04;
  } catch {
    return false;
  } finally {
    if (handle) {
      await handle.close().catch(() => undefined);
    }
  }
}

function computeSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

function safeUnlink(filePath: string): void {
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch {
    // ignore cleanup failures
  }
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOAD_DIR);
  },
  filename: (_req, file, cb) => {
    const rawExt = path.extname(file.originalname || '').toLowerCase();
    const ext = ALLOWED_EXTENSIONS.has(rawExt) ? rawExt : '.apk';
    cb(null, `idleb-game-${crypto.randomUUID()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      cb(new Error('يُسمح فقط برفع ملفات بصيغة APK أو XAPK أو AAB.'));
      return;
    }
    cb(null, true);
  },
});

async function listUploadedFilesSafe() {
  const entries = await fs.promises.readdir(UPLOAD_DIR, { withFileTypes: true });
  const files = await Promise.all(
    entries
      .filter((entry) => entry.isFile() && SAFE_FILENAME_RE.test(entry.name))
      .map(async (entry) => {
        const fullPath = resolveConfinedPath(entry.name);
        if (!fullPath) return null;
        const stat = await fs.promises.stat(fullPath);
        return {
          fileName: entry.name,
          downloadUrl: `/api/downloads/${encodeURIComponent(entry.name)}`,
          sizeBytes: stat.size,
          fileSize: formatBytes(stat.size),
          uploadedAt: stat.mtime.toISOString(),
        };
      })
  );

  return files
    .filter((f): f is NonNullable<typeof f> => f !== null)
    .sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  app.use(express.json({ limit: '128kb' }));

  // ------------------------------------------------------------
  // Public Portal Endpoints
  // ------------------------------------------------------------
  app.get('/api/public/portal', (_req: Request, res: Response) => {
    const store = readStore();
    const published = sortReleases(store.releases.filter((r) => r.isPublished));
    res.json({
      releases: published,
      settings: store.settings,
      stats: store.stats,
    });
  });

  app.post('/api/public/releases/:id/download', downloadLimiter, async (req: Request, res: Response) => {
    const releaseId = typeof req.params.id === 'string' ? req.params.id : '';
    if (!SAFE_ID_RE.test(releaseId)) {
      res.status(400).json({ error: 'معرف الإصدار غير صالح.' });
      return;
    }

    const store = readStore();
    const target = store.releases.find((r) => r.id === releaseId && r.isPublished);
    if (!target) {
      res.status(404).json({ error: 'الإصدار غير موجود.' });
      return;
    }

    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    if (!canIncrementDownload(ip, releaseId)) {
      res.json({ count: store.stats[releaseId] ?? 0 });
      return;
    }

    try {
      const updatedCount = await mutateStore((draft) => {
        const nextCount = Math.min(100000000, (draft.stats[releaseId] ?? 0) + 1);
        draft.stats[releaseId] = nextCount;
        return nextCount;
      });
      res.json({ count: updatedCount });
    } catch {
      res.status(500).json({ error: 'تعذر تحديث عداد التحميلات.' });
    }
  });

  app.get('/api/downloads/:filename', downloadLimiter, async (req: Request, res: Response) => {
    const requestedName = typeof req.params.filename === 'string' ? req.params.filename : '';
    const confinedPath = resolveConfinedPath(requestedName);
    if (!confinedPath || !fs.existsSync(confinedPath)) {
      res.status(404).json({ error: 'ملف التحديث غير موجود أو تم نقله.' });
      return;
    }

    try {
      const stat = await fs.promises.stat(confinedPath);
      const ext = path.extname(requestedName).toLowerCase();
      const friendlyName = `IDLEB-GAME${ext}`;

      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      res.setHeader('Content-Disposition', `attachment; filename="${friendlyName}"`);
      res.setHeader('Content-Length', String(stat.size));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=3600');

      const stream = fs.createReadStream(confinedPath);
      stream.on('error', () => {
        if (!res.headersSent) {
          res.status(500).end();
        }
      });
      stream.pipe(res);
    } catch {
      res.status(500).json({ error: 'تعذر بدء تحميل الملف.' });
    }
  });

  // ------------------------------------------------------------
  // Admin Authentication Endpoints (/adminidleb)
  // ------------------------------------------------------------
  app.get('/api/admin/auth-state', adminApiLimiter, (_req: Request, res: Response) => {
    res.json(getAuthMode());
  });

  // One-time first-run admin claim (locks immediately once claimed or when env secrets are set)
  app.post('/api/admin/setup', loginRateLimiter, async (req: Request, res: Response) => {
    if (getAuthMode().mode !== 'setup') {
      res.status(409).json({
        error: 'تم إعداد حساب المدير مسبقاً. يرجى تسجيل الدخول باستخدام اسم المستخدم وكلمة المرور.',
      });
      return;
    }

    const parsed = setupCredentialsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'البيانات غير صالحة.' });
      return;
    }

    try {
      const passwordHash = await hashPassword(parsed.data.password);
      const saved = await mutateStore((draft) => {
        if (getEnvCredentials() || draft.admin) {
          return null;
        }
        draft.admin = {
          username: parsed.data.username,
          passwordHash,
          tokenVersion: 1,
          updatedAt: new Date().toISOString(),
        };
        appendAuditLog(
          draft,
          'admin_setup',
          `تهيئة حساب المدير لأول مرة (${parsed.data.username})`,
          parsed.data.username
        );
        return draft.admin;
      });

      if (!saved) {
        res.status(409).json({ error: 'تم إعداد حساب المدير مسبقاً.' });
        return;
      }

      const token = signSessionToken(saved.username, 'store', saved.tokenVersion);
      res.status(201).json({
        token,
        username: saved.username,
        mode: 'store',
      });
    } catch {
      res.status(500).json({ error: 'تعذر حفظ بيانات المدير.' });
    }
  });

  app.post('/api/admin/login', loginRateLimiter, async (req: Request, res: Response) => {
    const lockKey = getLockoutKey(req);
    const remainingMs = checkLoginLockout(lockKey);
    if (remainingMs > 0) {
      const mins = Math.ceil(remainingMs / 60000);
      res.status(429).json({
        error: `تم قفل محاولات الدخول مؤقتاً بسبب محاولات خاطئة متكررة. حاول بعد ${mins} دقيقة.`,
      });
      return;
    }

    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'يرجى إدخال اسم المستخدم وكلمة المرور.' });
      return;
    }

    const { username, password } = parsed.data;
    const envCreds = getEnvCredentials();

    if (envCreds) {
      const userOk = constantTimeEqualText(username.toLowerCase(), envCreds.username.toLowerCase());
      const passOk = constantTimeEqualText(password, envCreds.password);
      if (!userOk || !passOk) {
        recordFailedLogin(lockKey);
        await delay(150 + Math.floor(Math.random() * 120));
        res.status(401).json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة.' });
        return;
      }

      clearLoginLockout(lockKey);
      const token = signSessionToken(envCreds.username, 'env', getActiveTokenVersion('env'));
      await mutateStore((draft) => {
        appendAuditLog(draft, 'admin_login', 'تسجيل دخول ناجح إلى لوحة الإدارة', envCreds.username);
      });
      res.json({ token, username: envCreds.username, mode: 'env' });
      return;
    }

    const store = readStore();
    if (!store.admin) {
      res.status(409).json({ error: 'لم يتم إعداد حساب المدير بعد.' });
      return;
    }

    const userOk = constantTimeEqualText(username.toLowerCase(), store.admin.username.toLowerCase());
    const passOk = await verifyPasswordHash(password, store.admin.passwordHash);

    if (!userOk || !passOk) {
      recordFailedLogin(lockKey);
      await delay(150 + Math.floor(Math.random() * 120));
      await mutateStore((draft) => {
        appendAuditLog(draft, 'admin_login_failed', 'محاولة دخول فاشلة إلى لوحة الإدارة', username);
      }).catch(() => undefined);
      res.status(401).json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة.' });
      return;
    }

    clearLoginLockout(lockKey);
    const token = signSessionToken(store.admin.username, 'store', store.admin.tokenVersion);
    await mutateStore((draft) => {
      appendAuditLog(draft, 'admin_login', 'تسجيل دخول ناجح إلى لوحة الإدارة', store.admin?.username || username);
    });
    res.json({ token, username: store.admin.username, mode: 'store' });
  });

  app.post('/api/admin/logout', adminApiLimiter, requireAdmin, (req: AuthedRequest, res: Response) => {
    if (req.adminSession) {
      revokeSessionToken(req.adminSession.jti);
    }
    res.json({ ok: true });
  });

  app.get('/api/admin/me', adminApiLimiter, requireAdmin, (req: AuthedRequest, res: Response) => {
    res.json({
      username: req.adminSession?.sub,
      mode: req.adminSession?.mode,
    });
  });

  app.post('/api/admin/change-credentials', adminApiLimiter, requireAdmin, async (req: AuthedRequest, res: Response) => {
    if (getEnvCredentials()) {
      res.status(403).json({
        error: 'بيانات الدخول مضبوطة عبر إعدادات الخادم (Secrets). يرجى تعديلها من هناك.',
      });
      return;
    }

    const parsed = changeCredentialsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'البيانات غير صالحة.' });
      return;
    }

    const store = readStore();
    if (!store.admin) {
      res.status(409).json({ error: 'حساب المدير غير مهيأ.' });
      return;
    }

    const currentValid = await verifyPasswordHash(parsed.data.currentPassword, store.admin.passwordHash);
    if (!currentValid) {
      await delay(150);
      res.status(401).json({ error: 'كلمة المرور الحالية غير صحيحة.' });
      return;
    }

    try {
      const nextHash = await hashPassword(parsed.data.newPassword);
      const updated = await mutateStore((draft) => {
        const nextVersion = (draft.admin?.tokenVersion ?? 1) + 1;
        draft.admin = {
          username: parsed.data.newUsername,
          passwordHash: nextHash,
          tokenVersion: nextVersion,
          updatedAt: new Date().toISOString(),
        };
        appendAuditLog(
          draft,
          'credentials_changed',
          `تحديث اسم المستخدم وكلمة المرور (${parsed.data.newUsername})`,
          parsed.data.newUsername
        );
        return draft.admin;
      });
      bumpEnvTokenVersion();
      if (req.adminSession) {
        revokeSessionToken(req.adminSession.jti);
      }
      const nextToken = signSessionToken(updated.username, 'store', updated.tokenVersion);
      res.json({ token: nextToken, username: updated.username, mode: 'store' });
    } catch {
      res.status(500).json({ error: 'تعذر تحديث بيانات الدخول.' });
    }
  });

  // ------------------------------------------------------------
  // Protected Admin CRUD Endpoints
  // ------------------------------------------------------------
  app.get('/api/admin/dashboard', adminApiLimiter, requireAdmin, async (req: AuthedRequest, res: Response) => {
    try {
      const store = readStore();
      const serverFiles = await listUploadedFilesSafe();
      res.json({
        username: req.adminSession?.sub,
        authMode: req.adminSession?.mode,
        releases: sortReleases(store.releases),
        settings: store.settings,
        stats: store.stats,
        auditLogs: store.auditLogs,
        serverFiles,
        maxUploadBytes: MAX_UPLOAD_BYTES,
      });
    } catch {
      res.status(500).json({ error: 'تعذر تحميل بيانات لوحة الإدارة.' });
    }
  });

  app.post('/api/admin/releases', adminApiLimiter, requireAdmin, async (req: AuthedRequest, res: Response) => {
    const parsed = releaseSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'بيانات الإصدار غير صالحة.' });
      return;
    }

    const actor = req.adminSession?.sub || 'admin';
    try {
      const created = await mutateStore((draft) => {
        const now = new Date().toISOString();
        if (parsed.data.isLatest) {
          draft.releases = draft.releases.map((r) => ({ ...r, isLatest: false, updatedAt: now }));
        }
        const record: StoredRelease = {
          id: crypto.randomUUID(),
          version: parsed.data.version,
          title: parsed.data.title,
          summary: parsed.data.summary,
          category: parsed.data.category,
          changelog: parsed.data.changelog,
          downloadUrl: parsed.data.downloadUrl,
          storageType: parsed.data.storageType,
          serverFileName: parsed.data.storageType === 'server' ? parsed.data.serverFileName : '',
          fileSize: parsed.data.fileSize,
          sha256: parsed.data.sha256 || '',
          minAndroid: parsed.data.minAndroid,
          releaseDate: parsed.data.releaseDate,
          isPublished: parsed.data.isPublished,
          isLatest: parsed.data.isLatest,
          createdAt: now,
          updatedAt: now,
        };
        draft.releases.push(record);
        appendAuditLog(
          draft,
          'release_created',
          `إضافة الإصدار ${record.version}: ${record.title}`,
          actor
        );
        return record;
      });
      res.status(201).json({ release: created });
    } catch {
      res.status(500).json({ error: 'تعذر حفظ الإصدار الجديد.' });
    }
  });

  app.put('/api/admin/releases/:id', adminApiLimiter, requireAdmin, async (req: AuthedRequest, res: Response) => {
    const releaseId = typeof req.params.id === 'string' ? req.params.id : '';
    if (!SAFE_ID_RE.test(releaseId)) {
      res.status(400).json({ error: 'معرف الإصدار غير صالح.' });
      return;
    }

    const parsed = releaseSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'بيانات الإصدار غير صالحة.' });
      return;
    }

    const actor = req.adminSession?.sub || 'admin';
    try {
      const updated = await mutateStore((draft) => {
        const idx = draft.releases.findIndex((r) => r.id === releaseId);
        if (idx === -1) return null;
        const now = new Date().toISOString();
        if (parsed.data.isLatest) {
          draft.releases = draft.releases.map((r) =>
            r.id === releaseId ? r : { ...r, isLatest: false, updatedAt: now }
          );
        }
        const existing = draft.releases[idx];
        const next: StoredRelease = {
          ...existing,
          version: parsed.data.version,
          title: parsed.data.title,
          summary: parsed.data.summary,
          category: parsed.data.category,
          changelog: parsed.data.changelog,
          downloadUrl: parsed.data.downloadUrl,
          storageType: parsed.data.storageType,
          serverFileName: parsed.data.storageType === 'server' ? parsed.data.serverFileName : '',
          fileSize: parsed.data.fileSize,
          sha256: parsed.data.sha256 || '',
          minAndroid: parsed.data.minAndroid,
          releaseDate: parsed.data.releaseDate,
          isPublished: parsed.data.isPublished,
          isLatest: parsed.data.isLatest,
          updatedAt: now,
        };
        draft.releases[idx] = next;
        appendAuditLog(
          draft,
          'release_updated',
          `تعديل الإصدار ${next.version}: ${next.title}`,
          actor
        );
        return next;
      });

      if (!updated) {
        res.status(404).json({ error: 'الإصدار غير موجود.' });
        return;
      }
      res.json({ release: updated });
    } catch {
      res.status(500).json({ error: 'تعذر تحديث بيانات الإصدار.' });
    }
  });

  app.delete('/api/admin/releases/:id', adminApiLimiter, requireAdmin, async (req: AuthedRequest, res: Response) => {
    const releaseId = typeof req.params.id === 'string' ? req.params.id : '';
    if (!SAFE_ID_RE.test(releaseId)) {
      res.status(400).json({ error: 'معرف الإصدار غير صالح.' });
      return;
    }

    const actor = req.adminSession?.sub || 'admin';
    try {
      const removed = await mutateStore((draft) => {
        const target = draft.releases.find((r) => r.id === releaseId);
        if (!target) return null;
        draft.releases = draft.releases.filter((r) => r.id !== releaseId);
        appendAuditLog(
          draft,
          'release_deleted',
          `حذف الإصدار ${target.version}: ${target.title}`,
          actor
        );
        return target;
      });

      if (!removed) {
        res.status(404).json({ error: 'الإصدار غير موجود.' });
        return;
      }
      res.json({ deleted: true, id: releaseId });
    } catch {
      res.status(500).json({ error: 'تعذر حذف الإصدار.' });
    }
  });

  app.put('/api/admin/settings', adminApiLimiter, requireAdmin, async (req: AuthedRequest, res: Response) => {
    const parsed = siteSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'روابط أو بيانات الإعدادات غير صالحة.' });
      return;
    }

    const actor = req.adminSession?.sub || 'admin';
    try {
      const settings = await mutateStore((draft) => {
        draft.settings = {
          ...parsed.data,
          updatedAt: new Date().toISOString(),
        };
        appendAuditLog(draft, 'settings_updated', 'تحديث إعدادات التطبيق وقنوات التواصل الرسمية', actor);
        return draft.settings;
      });
      res.json({ settings });
    } catch {
      res.status(500).json({ error: 'تعذر حفظ الإعدادات.' });
    }
  });

  // Upload APK file (admin only, magic-byte checked, SHA-256 hashed)
  app.post(
    '/api/admin/upload',
    uploadLimiter,
    requireAdmin,
    (req: Request, res: Response, next: NextFunction) => {
      upload.single('apk')(req, res, (err: unknown) => {
        if (err instanceof multer.MulterError) {
          if (err.code === 'LIMIT_FILE_SIZE') {
            res.status(413).json({ error: 'حجم الملف يتجاوز الحد الأقصى المسموح (150 MB).' });
            return;
          }
          res.status(400).json({ error: 'تعذر معالجة الملف المرفوع.' });
          return;
        }
        if (err instanceof Error) {
          res.status(400).json({ error: err.message });
          return;
        }
        next();
      });
    },
    async (req: AuthedRequest, res: Response) => {
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'لم يتم إرفاق أي ملف.' });
        return;
      }

      const confinedPath = resolveConfinedPath(file.filename);
      if (!confinedPath) {
        safeUnlink(file.path);
        res.status(400).json({ error: 'اسم الملف غير صالح.' });
        return;
      }

      try {
        const isApkZip = await isValidApkMagicBytes(confinedPath);
        if (!isApkZip) {
          safeUnlink(confinedPath);
          res.status(400).json({
            error: 'الملف المرفوض ليس حزمة تطبيق أندرويد صالحة (فشل التحقق من البصمة الثنائية APK/ZIP).',
          });
          return;
        }

        const stat = await fs.promises.stat(confinedPath);
        const sha256 = await computeSha256(confinedPath);
        const formattedSize = formatBytes(stat.size);
        const actor = req.adminSession?.sub || 'admin';

        await mutateStore((draft) => {
          appendAuditLog(
            draft,
            'file_uploaded',
            `رفع ملف ${file.filename} (${formattedSize})`,
            actor
          );
        });

        res.status(201).json({
          fileName: file.filename,
          downloadUrl: `/api/downloads/${file.filename}`,
          sizeBytes: stat.size,
          fileSize: formattedSize,
          sha256,
        });
      } catch {
        safeUnlink(confinedPath);
        res.status(500).json({ error: 'حدث خطأ أثناء فحص الملف وحساب بصمة الأمان.' });
      }
    }
  );

  app.delete('/api/admin/uploads/:filename', adminApiLimiter, requireAdmin, async (req: AuthedRequest, res: Response) => {
    const requestedName = typeof req.params.filename === 'string' ? req.params.filename : '';
    const confinedPath = resolveConfinedPath(requestedName);
    if (!confinedPath) {
      res.status(400).json({ error: 'اسم الملف غير صالح.' });
      return;
    }

    if (!fs.existsSync(confinedPath)) {
      res.status(404).json({ error: 'الملف غير موجود على الخادم.' });
      return;
    }

    const actor = req.adminSession?.sub || 'admin';
    try {
      await fs.promises.unlink(confinedPath);
      await mutateStore((draft) => {
        appendAuditLog(draft, 'file_deleted', `حذف ملف التطبيق من الخادم: ${requestedName}`, actor);
      });
      res.json({ deleted: true, fileName: requestedName });
    } catch {
      res.status(500).json({ error: 'تعذر حذف الملف من الخادم.' });
    }
  });

  // API 404 fallback
  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'المسار غير موجود.' });
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(DIST_DIR));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(DIST_DIR, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`IDLEB GAME server listening on port ${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
