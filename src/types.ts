import type { Timestamp } from 'firebase/firestore';

export type ReleaseCategory = 'major' | 'feature' | 'bugfix' | 'security';
export type StorageType = 'server' | 'external';

export interface ReleaseRecord {
  id: string;
  version: string;
  title: string;
  summary: string;
  category: ReleaseCategory;
  changelog: string[];
  downloadUrl: string;
  storageType: StorageType;
  serverFileName?: string;
  fileSize: string;
  sha256?: string;
  minAndroid: string;
  releaseDate: string;
  isPublished: boolean;
  isLatest: boolean;
  authorUid: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface SiteSettings {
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
  updatedByUid: string;
  updatedAt: Timestamp | null;
}

export interface DownloadStat {
  releaseId: string;
  count: number;
  updatedAt: Timestamp | null;
}

export interface AdminUserRecord {
  uid: string;
  email: string;
  displayName: string;
  role: 'owner' | 'admin';
  addedByUid: string;
  createdAt: Timestamp | null;
}

export type AuditAction =
  | 'release_created'
  | 'release_updated'
  | 'release_deleted'
  | 'file_uploaded'
  | 'file_deleted'
  | 'settings_updated'
  | 'admin_added'
  | 'admin_removed';

export interface AuditLogRecord {
  id: string;
  action: AuditAction;
  summary: string;
  actorUid: string;
  actorEmail: string;
  createdAt: Timestamp | null;
}

export interface ServerUploadedFile {
  fileName: string;
  downloadUrl: string;
  sizeBytes: number;
  fileSize: string;
  uploadedAt: string;
}

export const CATEGORY_LABELS: Record<ReleaseCategory, string> = {
  major: 'إصدار رئيسي',
  feature: 'تحسينات وميزات',
  bugfix: 'إصلاح أخطاء',
  security: 'تحديث أمني',
};

export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
  release_created: 'إنشاء إصدار جديد',
  release_updated: 'تعديل إصدار',
  release_deleted: 'حذف إصدار',
  file_uploaded: 'رفع ملف APK',
  file_deleted: 'حذف ملف APK',
  settings_updated: 'تحديث بيانات التواصل',
  admin_added: 'إضافة مدير',
  admin_removed: 'إزالة مدير',
};

export const DEFAULT_SITE_SETTINGS: Omit<SiteSettings, 'updatedByUid' | 'updatedAt'> = {
  appName: 'IDLEB GAME',
  tagline: 'شحن الألعاب والتطبيقات من مكان واحد',
  description:
    'يمكنك تحميل النسخة المباشرة من التطبيق ومتابعة الإصدارات وسجل التحديثات وروابط التواصل الرسمية.',
  telegramChannel: '',
  telegramSupport: '',
  whatsappChannel: '',
  whatsappNumber: '',
  phoneNumber: '',
  supportEmail: '',
  instagramUrl: '',
  facebookUrl: '',
  announcement: '',
};

export const LOGO_PATH = '/assets/aistudio/WhatsApp_Image_2026-12-19_at_6.32.23_AM_10eafd31.jpeg';
export const OWNER_ADMIN_EMAIL = 'idlebx9@gmail.com';
