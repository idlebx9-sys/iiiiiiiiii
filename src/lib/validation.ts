import { z } from 'zod';

export const VERSION_REGEX = /^v?[0-9]+(\.[0-9]+){1,3}([a-zA-Z0-9.-]{0,16})?$/;
export const ID_REGEX = /^[a-zA-Z0-9_-]+$/;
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

export function sanitizeHref(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '#';
  if (SERVER_DOWNLOAD_PATH_REGEX.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '#';
  } catch {
    return '#';
  }
}

export function buildWhatsAppHref(number: string): string | null {
  const digits = number.replace(/[^0-9]/g, '');
  if (digits.length < 7 || digits.length > 18) return null;
  return `https://wa.me/${digits}`;
}

export function buildTelHref(number: string): string | null {
  const cleaned = number.replace(/[^0-9+]/g, '');
  if (cleaned.length < 5 || cleaned.length > 20) return null;
  return `tel:${cleaned}`;
}

export const releaseInputSchema = z.object({
  version: z
    .string()
    .trim()
    .min(1, 'رقم الإصدار مطلوب')
    .max(40, 'رقم الإصدار طويل جداً')
    .regex(VERSION_REGEX, 'صيغة الإصدار غير صالحة (مثال: 2.4.0)'),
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
    .refine(isSafeDownloadUrl, 'يجب أن يبدأ رابط التحميل بـ https:// أو أن يكون ملفاً مرفوعاً على الخادم'),
  storageType: z.enum(['server', 'external']),
  serverFileName: z
    .string()
    .trim()
    .max(120)
    .refine((v) => v === '' || SERVER_FILENAME_REGEX.test(v), 'اسم الملف غير صالح'),
  fileSize: z.string().trim().min(1, 'حجم الملف مطلوب').max(40),
  sha256: z
    .string()
    .trim()
    .max(64)
    .refine((v) => v === '' || SHA256_REGEX.test(v), 'بصمة SHA-256 يجب أن تكون 64 حرفاً سداسي عشري'),
  minAndroid: z.string().trim().min(1, 'إصدار أندرويد الأدنى مطلوب').max(30),
  releaseDate: z.string().trim().min(4, 'تاريخ الإصدار مطلوب').max(20),
  isPublished: z.boolean(),
  isLatest: z.boolean(),
});

export const siteSettingsInputSchema = z.object({
  appName: z.string().trim().min(2, 'اسم التطبيق مطلوب').max(60),
  tagline: z.string().trim().max(180),
  description: z.string().trim().max(600),
  telegramChannel: z
    .string()
    .trim()
    .max(250)
    .refine(isSafeHttpUrl, 'رابط قناة تيليجرام غير صالح'),
  telegramSupport: z
    .string()
    .trim()
    .max(250)
    .refine(isSafeHttpUrl, 'رابط دعم تيليجرام غير صالح'),
  whatsappChannel: z
    .string()
    .trim()
    .max(250)
    .refine(isSafeHttpUrl, 'رابط قناة واتساب غير صالح'),
  whatsappNumber: z.string().trim().max(30),
  phoneNumber: z.string().trim().max(30),
  supportEmail: z
    .string()
    .trim()
    .max(120)
    .refine((v) => v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'البريد الإلكتروني غير صالح'),
  instagramUrl: z
    .string()
    .trim()
    .max(250)
    .refine(isSafeHttpUrl, 'رابط إنستغرام غير صالح'),
  facebookUrl: z
    .string()
    .trim()
    .max(250)
    .refine(isSafeHttpUrl, 'رابط فيسبوك غير صالح'),
  announcement: z.string().trim().max(240),
});

export function formatDisplayDate(isoDate: string): string {
  if (!isoDate) return '—';
  return isoDate;
}

export function formatTimestamp(ts: { toDate?: () => Date } | null | undefined): string {
  if (!ts || typeof ts.toDate !== 'function') return '—';
  const d = ts.toDate();
  return d.toISOString().slice(0, 16).replace('T', ' ');
}

export function formatNumber(n: number): string {
  return new Intl.NumberFormat('en-US').format(Math.max(0, Math.floor(n)));
}
