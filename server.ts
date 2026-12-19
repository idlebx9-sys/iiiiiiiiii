import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import express, { type Request, type Response, type NextFunction } from 'express';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';

dotenv.config();

const ROOT_DIR = process.cwd();
const UPLOAD_DIR = path.resolve(ROOT_DIR, 'uploads');
const DIST_DIR = path.resolve(ROOT_DIR, 'dist');
const CONFIG_PATH = path.resolve(ROOT_DIR, 'firebase-applet-config.json');

if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

interface FirebaseAppletConfig {
  projectId: string;
}

function loadFirebaseProjectId(): string {
  try {
    const raw = fs.readFileSync(CONFIG_PATH, 'utf8');
    const parsed = JSON.parse(raw) as FirebaseAppletConfig;
    return typeof parsed.projectId === 'string' ? parsed.projectId : '';
  } catch {
    return '';
  }
}

const FIREBASE_PROJECT_ID = loadFirebaseProjectId();
const OWNER_ADMIN_EMAIL = 'idlebx9@gmail.com';
const ENV_ADMIN_EMAILS = (process.env.ADMIN_EMAIL || '')
  .split(',')
  .map((s) => s.trim().toLowerCase())
  .filter((s) => s.length > 0 && s.includes('@'));

const ALLOWED_ADMIN_EMAILS = new Set<string>([
  OWNER_ADMIN_EMAIL,
  ...ENV_ADMIN_EMAILS,
]);

const ALLOWED_EXTENSIONS = new Set<string>(['.apk', '.xapk', '.aab']);
const SAFE_FILENAME_RE = /^[a-zA-Z0-9._-]+\.(apk|xapk|aab)$/;
const MAX_UPLOAD_BYTES = 150 * 1024 * 1024; // 150 MB

interface CertCache {
  certs: Record<string, string>;
  expiresAt: number;
}

let certCache: CertCache = {
  certs: {},
  expiresAt: 0,
};

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (now < certCache.expiresAt && Object.keys(certCache.certs).length > 0) {
    return certCache.certs;
  }

  const response = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!response.ok) {
    throw new Error('Failed to retrieve Google signing certificates');
  }

  const cacheControl = response.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  const certs = (await response.json()) as Record<string, string>;

  certCache = {
    certs,
    expiresAt: now + Math.max(60, maxAgeSec) * 1000,
  };
  return certs;
}

function base64UrlDecode(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padding = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + padding, 'base64');
}

interface VerifiedAdminClaims {
  uid: string;
  email: string;
  emailVerified: boolean;
}

async function verifyFirebaseIdToken(token: string): Promise<VerifiedAdminClaims> {
  if (!FIREBASE_PROJECT_ID) {
    throw new Error('Firebase project ID is not configured');
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed token');
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  const header = JSON.parse(base64UrlDecode(headerB64).toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') {
    throw new Error('Invalid token header');
  }

  const certs = await getGooglePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Unknown signing key');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();

  const signature = base64UrlDecode(signatureB64);
  const valid = verifier.verify(certPem, signature);
  if (!valid) {
    throw new Error('Invalid token signature');
  }

  const payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8')) as {
    iss?: string;
    aud?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
  };

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;

  if (payload.iss !== expectedIssuer) {
    throw new Error('Invalid token issuer');
  }
  if (payload.aud !== FIREBASE_PROJECT_ID) {
    throw new Error('Invalid token audience');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Token expired');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 60) {
    throw new Error('Token issued in the future');
  }
  if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
    throw new Error('Invalid token subject');
  }
  if (payload.email_verified !== true || typeof payload.email !== 'string') {
    throw new Error('Email must be verified');
  }

  return {
    uid: payload.sub,
    email: payload.email.toLowerCase(),
    emailVerified: true,
  };
}

// Sliding-window rate limiter per IP
interface RateBucket {
  timestamps: number[];
}

function createRateLimiter(maxRequests: number, windowMs: number) {
  const buckets = new Map<string, RateBucket>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const bucket = buckets.get(ip) || { timestamps: [] };
    bucket.timestamps = bucket.timestamps.filter((ts) => now - ts < windowMs);

    if (bucket.timestamps.length >= maxRequests) {
      res.status(429).json({
        error: 'تم تجاوز الحد المسموح من الطلبات. يرجى الانتظار قليلاً ثم المحاولة مرة أخرى.',
      });
      return;
    }

    bucket.timestamps.push(now);
    buckets.set(ip, bucket);
    if (buckets.size > 2000) {
      buckets.clear();
    }
    next();
  };
}

interface AuthedRequest extends Request {
  adminUser?: VerifiedAdminClaims;
}

const adminAuthLimiter = createRateLimiter(40, 60 * 1000);
const uploadLimiter = createRateLimiter(12, 10 * 60 * 1000);
const downloadLimiter = createRateLimiter(120, 60 * 1000);

async function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'يلزم تسجيل الدخول بحساب المدير المعتمد.' });
      return;
    }

    const idToken = authHeader.slice('Bearer '.length).trim();
    if (!idToken || idToken.length > 8192) {
      res.status(401).json({ error: 'رمز التحقق غير صالح.' });
      return;
    }

    const claims = await verifyFirebaseIdToken(idToken);
    if (!ALLOWED_ADMIN_EMAILS.has(claims.email)) {
      res.status(403).json({ error: 'هذا الحساب غير مصرح له بإدارة ملفات الخادم.' });
      return;
    }

    req.adminUser = claims;
    next();
  } catch {
    res.status(401).json({ error: 'فشل التحقق من هوية المدير. يرجى إعادة تسجيل الدخول.' });
  }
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
    // Standard ZIP/APK local file header signature: PK\x03\x04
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

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Security headers (preserve iframe embedding by omitting X-Frame-Options)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  app.use(express.json({ limit: '64kb' }));

  // Verify admin session status endpoint
  app.get('/api/admin/status', adminAuthLimiter, requireAdmin, (req: AuthedRequest, res: Response) => {
    res.json({
      authorized: true,
      email: req.adminUser?.email,
      maxUploadBytes: MAX_UPLOAD_BYTES,
      allowedExtensions: Array.from(ALLOWED_EXTENSIONS),
      securityChecks: {
        tokenVerification: 'RS256 Firebase ID Token',
        magicByteCheck: true,
        sha256Hashing: true,
        pathConfinement: true,
        rateLimiting: true,
      },
    });
  });

  // List uploaded APK files (admin only)
  app.get('/api/admin/uploads', adminAuthLimiter, requireAdmin, async (_req: Request, res: Response) => {
    try {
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

      const validFiles = files
        .filter((f): f is NonNullable<typeof f> => f !== null)
        .sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));

      res.json({ files: validFiles });
    } catch {
      res.status(500).json({ error: 'تعذر قراءة قائمة الملفات المرفوعة.' });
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

        res.status(201).json({
          fileName: file.filename,
          downloadUrl: `/api/downloads/${file.filename}`,
          sizeBytes: stat.size,
          fileSize: formatBytes(stat.size),
          sha256,
        });
      } catch {
        safeUnlink(confinedPath);
        res.status(500).json({ error: 'حدث خطأ أثناء فحص الملف وحساب بصمة الأمان.' });
      }
    }
  );

  // Delete server-hosted APK file (admin only)
  app.delete('/api/admin/uploads/:filename', adminAuthLimiter, requireAdmin, async (req: Request, res: Response) => {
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

    try {
      await fs.promises.unlink(confinedPath);
      res.json({ deleted: true, fileName: requestedName });
    } catch {
      res.status(500).json({ error: 'تعذر حذف الملف من الخادم.' });
    }
  });

  // Public hardened APK download route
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
