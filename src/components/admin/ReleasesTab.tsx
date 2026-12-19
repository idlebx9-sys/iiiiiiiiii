import { useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Download,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  removeRelease,
  saveRelease,
  uploadApkWithProgress,
  writeAuditLog,
} from '../../lib/dataService';
import {
  formatNumber,
  releaseInputSchema,
  sanitizeHref,
} from '../../lib/validation';
import {
  CATEGORY_LABELS,
  type ReleaseCategory,
  type ReleaseRecord,
  type StorageType,
} from '../../types';

interface ReleasesTabProps {
  user: User;
  releases: ReleaseRecord[];
  stats: Record<string, number>;
  canUploadToServer: boolean;
  onRefresh: () => Promise<void>;
}

interface FormState {
  version: string;
  title: string;
  summary: string;
  category: ReleaseCategory;
  changelogText: string;
  storageType: StorageType;
  downloadUrl: string;
  serverFileName: string;
  fileSize: string;
  sha256: string;
  minAndroid: string;
  releaseDate: string;
  isPublished: boolean;
  isLatest: boolean;
}

function createEmptyForm(hasExistingReleases: boolean): FormState {
  return {
    version: '',
    title: '',
    summary: '',
    category: 'major',
    changelogText: '',
    storageType: 'server',
    downloadUrl: '',
    serverFileName: '',
    fileSize: '',
    sha256: '',
    minAndroid: 'أندرويد 8.0+',
    releaseDate: new Date().toISOString().slice(0, 10),
    isPublished: true,
    isLatest: !hasExistingReleases || true,
  };
}

export function ReleasesTab({
  user,
  releases,
  stats,
  canUploadToServer,
  onRefresh,
}: ReleasesTabProps) {
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(() => createEmptyForm(releases.length > 0));
  const [formError, setFormError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const openCreateForm = () => {
    setEditingId(null);
    setForm(createEmptyForm(releases.length > 0));
    if (!canUploadToServer) {
      setForm((prev) => ({ ...prev, storageType: 'external' }));
    }
    setFormError(null);
    setSuccessMsg(null);
    setShowForm(true);
  };

  const openEditForm = (rel: ReleaseRecord) => {
    setEditingId(rel.id);
    setForm({
      version: rel.version,
      title: rel.title,
      summary: rel.summary,
      category: rel.category,
      changelogText: rel.changelog.join('\n'),
      storageType: rel.storageType,
      downloadUrl: rel.downloadUrl,
      serverFileName: rel.serverFileName || '',
      fileSize: rel.fileSize,
      sha256: rel.sha256 || '',
      minAndroid: rel.minAndroid,
      releaseDate: rel.releaseDate,
      isPublished: rel.isPublished,
      isLatest: rel.isLatest,
    });
    setFormError(null);
    setSuccessMsg(null);
    setShowForm(true);
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setFormError(null);
    setUploading(true);
    setUploadProgress(0);

    try {
      const result = await uploadApkWithProgress(user, file, setUploadProgress);
      setForm((prev) => ({
        ...prev,
        storageType: 'server',
        downloadUrl: result.downloadUrl,
        serverFileName: result.fileName,
        fileSize: result.fileSize,
        sha256: result.sha256,
      }));
      await writeAuditLog(
        user,
        'file_uploaded',
        `رفع ملف ${result.fileName} (${result.fileSize})`
      );
      setSuccessMsg(`تم رفع الملف وفحص البصمة بنجاح (${result.fileSize}).`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'فشل رفع ملف APK.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSuccessMsg(null);

    const changelog = form.changelogText
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    const parsed = releaseInputSchema.safeParse({
      version: form.version,
      title: form.title,
      summary: form.summary,
      category: form.category,
      changelog,
      downloadUrl: form.downloadUrl,
      storageType: form.storageType,
      serverFileName: form.storageType === 'server' ? form.serverFileName : '',
      fileSize: form.fileSize,
      sha256: form.sha256,
      minAndroid: form.minAndroid,
      releaseDate: form.releaseDate,
      isPublished: form.isPublished,
      isLatest: form.isLatest,
    });

    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      setFormError(firstIssue?.message || 'يرجى التحقق من صحة البيانات المدخلة.');
      return;
    }

    setSaving(true);
    try {
      await saveRelease(
        user,
        {
          ...parsed.data,
          serverFileName: parsed.data.serverFileName || '',
          sha256: parsed.data.sha256 || '',
        },
        editingId || undefined,
        releases
      );
      await onRefresh();
      setShowForm(false);
      setEditingId(null);
      setSuccessMsg(editingId ? 'تم حفظ تعديلات الإصدار بنجاح.' : 'تم نشر الإصدار الجديد بنجاح.');
    } catch (err) {
      setFormError(
        err instanceof Error ? 'تعذر حفظ الإصدار في قاعدة البيانات. تحقق من الصلاحيات.' : 'حدث خطأ.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePublish = async (rel: ReleaseRecord) => {
    setFormError(null);
    try {
      await saveRelease(
        user,
        {
          version: rel.version,
          title: rel.title,
          summary: rel.summary,
          category: rel.category,
          changelog: rel.changelog,
          downloadUrl: rel.downloadUrl,
          storageType: rel.storageType,
          serverFileName: rel.serverFileName || '',
          fileSize: rel.fileSize,
          sha256: rel.sha256 || '',
          minAndroid: rel.minAndroid,
          releaseDate: rel.releaseDate,
          isPublished: !rel.isPublished,
          isLatest: rel.isLatest,
        },
        rel.id,
        releases
      );
      await onRefresh();
    } catch {
      setFormError('تعذر تغيير حالة نشر الإصدار.');
    }
  };

  const handleDelete = async (rel: ReleaseRecord) => {
    setDeletingId(rel.id);
    setFormError(null);
    try {
      await removeRelease(user, rel);
      await onRefresh();
      setSuccessMsg(`تم حذف الإصدار ${rel.version}.`);
    } catch {
      setFormError('تعذر حذف الإصدار.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white mb-1">الإصدارات والتحديثات</h1>
          <p className="text-sm text-[#A69EC0]">
            ارفع ملف APK مباشرة أو أضف رابط تحميل خارجي، واكتب تفاصيل التغييرات لكل نسخة.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateForm}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-lg bg-[#5D10D6] hover:bg-[#7228EA] text-white transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>إضافة إصدار جديد</span>
        </button>
      </div>

      {successMsg && (
        <div className="px-4 py-3 rounded-lg bg-[#14261E] border border-[#1E4735] text-sm text-[#86EFAC] flex items-center justify-between gap-3">
          <span>{successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg(null)} className="text-[#86EFAC] hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {formError && !showForm && (
        <div className="px-4 py-3 rounded-lg bg-[#2A1219] border border-[#5C1F2F] text-sm text-[#FCA5A5]">
          {formError}
        </div>
      )}

      {/* Create / Edit Release Form */}
      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="rounded-xl bg-[#13101E] border border-[#241D3A] p-6 space-y-6"
        >
          <div className="flex items-center justify-between pb-4 border-b border-[#241D3A]">
            <h2 className="text-lg font-bold text-white">
              {editingId ? 'تعديل بيانات الإصدار' : 'إضافة إصدار جديد'}
            </h2>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setFormError(null);
              }}
              className="text-[#A69EC0] hover:text-white p-1"
              aria-label="إغلاق النموذج"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {formError && (
            <div className="px-4 py-3 rounded-lg bg-[#2A1219] border border-[#5C1F2F] text-sm text-[#FCA5A5]">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div>
              <label className="block text-sm font-medium text-[#E5E0F2] mb-1.5">
                رقم الإصدار *
              </label>
              <input
                type="text"
                dir="ltr"
                required
                value={form.version}
                onChange={(e) => setForm({ ...form, version: e.target.value })}
                placeholder="v2.4.0"
                className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg bg-[#0A0810] border border-[#241D3A] text-white placeholder-[#6D6485] focus:outline-none focus:border-[#7228EA]"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-[#E5E0F2] mb-1.5">
                نوع التحديث *
              </label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value as ReleaseCategory })}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#0A0810] border border-[#241D3A] text-white focus:outline-none focus:border-[#7228EA]"
              >
                <option value="major">إصدار رئيسي</option>
                <option value="feature">تحسينات وميزات</option>
                <option value="bugfix">إصلاح أخطاء</option>
                <option value="security">تحديث أمني</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-[#E5E0F2] mb-1.5">
                تاريخ الإصدار *
              </label>
              <input
                type="date"
                dir="ltr"
                required
                value={form.releaseDate}
                onChange={(e) => setForm({ ...form, releaseDate: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg bg-[#0A0810] border border-[#241D3A] text-white focus:outline-none focus:border-[#7228EA]"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-[#E5E0F2] mb-1.5">
              عنوان التحديث *
            </label>
            <input
              type="text"
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="مثال: إضافة قسم شحن جديد وتحسين سرعة تنفيذ الطلبات"
              className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#0A0810] border border-[#241D3A] text-white placeholder-[#6D6485] focus:outline-none focus:border-[#7228EA]"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-[#E5E0F2] mb-1.5">
              ملخص قصير للتحديث
            </label>
            <textarea
              rows={2}
              value={form.summary}
              onChange={(e) => setForm({ ...form, summary: e.target.value })}
              placeholder="وصف مختصر يظهر أعلى قائمة التغييرات للمستخدمين..."
              className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#0A0810] border border-[#241D3A] text-white placeholder-[#6D6485] focus:outline-none focus:border-[#7228EA]"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-[#E5E0F2] mb-1.5">
              شو حدثنا بالتطبيق؟ (كل سطر يمثل نقطة منفصلة)
            </label>
            <textarea
              rows={5}
              value={form.changelogText}
              onChange={(e) => setForm({ ...form, changelogText: e.target.value })}
              placeholder={'إضافة دعم شحن ألعاب جديدة\nتحسين سرعة فتح الواجهة الرئيسية\nإصلاح مشكلة إشعارات الطلبات'}
              className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#0A0810] border border-[#241D3A] text-white placeholder-[#6D6485] focus:outline-none focus:border-[#7228EA] leading-relaxed"
            />
          </div>

          {/* APK Source Selector */}
          <div className="pt-4 border-t border-[#241D3A] space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <label className="text-sm font-semibold text-white">مصدر ملف التطبيق</label>
              <div className="inline-flex items-center gap-1 p-1 bg-[#0A0810] border border-[#241D3A] rounded-lg">
                <button
                  type="button"
                  onClick={() => setForm({ ...form, storageType: 'server' })}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    form.storageType === 'server'
                      ? 'bg-[#5D10D6] text-white'
                      : 'text-[#A69EC0] hover:text-white'
                  }`}
                >
                  رفع مباشر إلى الخادم
                </button>
                <button
                  type="button"
                  onClick={() => setForm({ ...form, storageType: 'external' })}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    form.storageType === 'external'
                      ? 'bg-[#5D10D6] text-white'
                      : 'text-[#A69EC0] hover:text-white'
                  }`}
                >
                  رابط تحميل خارجي (HTTPS)
                </button>
              </div>
            </div>

            {form.storageType === 'server' ? (
              <div className="space-y-3">
                <div className="rounded-lg border border-dashed border-[#3B2E5E] bg-[#0A0810] p-5 text-center">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".apk,.xapk,.aab"
                    onChange={handleFileChange}
                    disabled={uploading || !canUploadToServer}
                    className="hidden"
                    id="apk-upload-input"
                  />
                  <Upload className="w-7 h-7 text-[#C4B5FD] mx-auto mb-2" />
                  <p className="text-sm text-[#E5E0F2] mb-1">
                    ارفع ملف بصيغة APK أو XAPK أو AAB (الحد الأقصى 150 MB)
                  </p>
                  <p className="text-xs text-[#A69EC0] mb-4">
                    يتم فحص البصمة الثنائية للملف وحساب SHA-256 تلقائياً على الخادم.
                  </p>
                  <label
                    htmlFor="apk-upload-input"
                    className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg transition-colors ${
                      uploading || !canUploadToServer
                        ? 'bg-[#241D3A] text-[#7C7396] cursor-not-allowed'
                        : 'bg-[#5D10D6] hover:bg-[#7228EA] text-white cursor-pointer'
                    }`}
                  >
                    <Upload className="w-4 h-4" />
                    <span>{uploading ? `جاري الرفع ${uploadProgress}%` : 'اختيار ملف APK'}</span>
                  </label>
                  {!canUploadToServer && (
                    <p className="text-xs text-[#FCA5A5] mt-3">
                      هذا الحساب لا يملك صلاحية رفع الملفات مباشرة إلى الخادم. يمكنك استخدام رابط خارجي HTTPS.
                    </p>
                  )}
                </div>

                {uploading && (
                  <div className="w-full h-2 bg-[#1A1529] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#7228EA] transition-all duration-150"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                )}

                {form.serverFileName && (
                  <p dir="ltr" className="text-xs font-mono text-[#86EFAC] text-right">
                    الملف المرفوع: {form.serverFileName} ({form.fileSize})
                  </p>
                )}

                <p className="text-xs text-[#A69EC0] leading-relaxed">
                  ملاحظة: للحفاظ على توفر الملف بشكل دائم عند إعادة نشر أو تحديث الخادم، يمكنك أيضاً رفعه على خدمة تخزين خارجية (مثل GitHub Releases أو Cloudflare R2) ووضع الرابط في خيار &quot;رابط تحميل خارجي&quot;.
                </p>
              </div>
            ) : (
              <div>
                <label className="block text-sm font-medium text-[#E5E0F2] mb-1.5">
                  رابط التحميل المباشر (HTTPS فقط) *
                </label>
                <input
                  type="url"
                  dir="ltr"
                  required
                  value={form.downloadUrl}
                  onChange={(e) =>
                    setForm({ ...form, downloadUrl: e.target.value, serverFileName: '' })
                  }
                  placeholder="https://example.com/downloads/idleb-game-v2.4.0.apk"
                  className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg bg-[#0A0810] border border-[#241D3A] text-white placeholder-[#6D6485] focus:outline-none focus:border-[#7228EA]"
                />
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5 pt-2">
              <div>
                <label className="block text-sm font-medium text-[#E5E0F2] mb-1.5">
                  حجم الملف *
                </label>
                <input
                  type="text"
                  dir="ltr"
                  required
                  value={form.fileSize}
                  onChange={(e) => setForm({ ...form, fileSize: e.target.value })}
                  placeholder="38.4 MB"
                  className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg bg-[#0A0810] border border-[#241D3A] text-white placeholder-[#6D6485] focus:outline-none focus:border-[#7228EA]"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-[#E5E0F2] mb-1.5">
                  إصدار أندرويد المطلوب *
                </label>
                <input
                  type="text"
                  required
                  value={form.minAndroid}
                  onChange={(e) => setForm({ ...form, minAndroid: e.target.value })}
                  placeholder="أندرويد 8.0+"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#0A0810] border border-[#241D3A] text-white placeholder-[#6D6485] focus:outline-none focus:border-[#7228EA]"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-[#E5E0F2] mb-1.5">
                  بصمة SHA-256 (اختياري)
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={form.sha256}
                  onChange={(e) => setForm({ ...form, sha256: e.target.value })}
                  placeholder="تُحسب تلقائياً عند الرفع"
                  className="w-full px-3.5 py-2.5 text-xs font-mono rounded-lg bg-[#0A0810] border border-[#241D3A] text-white placeholder-[#6D6485] focus:outline-none focus:border-[#7228EA]"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6 pt-3 border-t border-[#241D3A]">
            <label className="inline-flex items-center gap-2.5 text-sm text-[#E5E0F2] cursor-pointer">
              <input
                type="checkbox"
                checked={form.isPublished}
                onChange={(e) => setForm({ ...form, isPublished: e.target.checked })}
                className="w-4 h-4 accent-[#5D10D6]"
              />
              <span>نشر للجمهور فوراً</span>
            </label>

            <label className="inline-flex items-center gap-2.5 text-sm text-[#E5E0F2] cursor-pointer">
              <input
                type="checkbox"
                checked={form.isLatest}
                onChange={(e) => setForm({ ...form, isLatest: e.target.checked })}
                className="w-4 h-4 accent-[#5D10D6]"
              />
              <span>تعيين كالإصدار الأحدث الموصى به</span>
            </label>
          </div>

          <div className="flex items-center gap-3 pt-2">
            <button
              type="submit"
              disabled={saving || uploading}
              className="px-6 py-2.5 text-sm font-semibold rounded-lg bg-[#5D10D6] hover:bg-[#7228EA] disabled:opacity-60 text-white transition-colors"
            >
              {saving ? 'جاري الحفظ...' : editingId ? 'حفظ التعديلات' : 'نشر الإصدار'}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setFormError(null);
              }}
              className="px-5 py-2.5 text-sm font-medium rounded-lg border border-[#241D3A] text-[#A69EC0] hover:text-white transition-colors"
            >
              إلغاء
            </button>
          </div>
        </form>
      )}

      {/* Releases Data Table */}
      {releases.length === 0 ? (
        <div className="rounded-xl border border-[#241D3A] bg-[#13101E] p-12 text-center">
          <Upload className="w-9 h-9 text-[#C4B5FD] mx-auto mb-3" />
          <h3 className="text-base font-bold text-white mb-1">لا توجد إصدارات مسجلة بعد</h3>
          <p className="text-sm text-[#A69EC0] mb-5">
            ابدأ بإضافة أول نسخة من تطبيق IDLEB GAME لتمكين الزوار من تحميلها مباشرة.
          </p>
          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg bg-[#5D10D6] hover:bg-[#7228EA] text-white transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة أول إصدار</span>
          </button>
        </div>
      ) : (
        <div className="rounded-xl border border-[#241D3A] bg-[#13101E] overflow-x-auto">
          <table className="w-full text-sm text-right min-w-[680px]">
            <thead className="border-b border-[#241D3A] text-xs text-[#A69EC0]">
              <tr>
                <th className="py-3.5 px-4 font-semibold">الإصدار</th>
                <th className="py-3.5 px-4 font-semibold">عنوان التحديث</th>
                <th className="py-3.5 px-4 font-semibold">التصنيف</th>
                <th className="py-3.5 px-4 font-semibold">الحالة</th>
                <th className="py-3.5 px-4 font-semibold text-left">الحجم</th>
                <th className="py-3.5 px-4 font-semibold text-left">التحميلات</th>
                <th className="py-3.5 px-4 font-semibold">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#241D3A]">
              {releases.map((rel) => (
                <tr key={rel.id} className="hover:bg-[#1A1529] transition-colors">
                  <td className="py-3.5 px-4 whitespace-nowrap">
                    <span dir="ltr" className="font-mono font-semibold text-white">
                      {rel.version}
                    </span>
                    {rel.isLatest && (
                      <span className="mr-2 text-xs text-[#C4B5FD]">(الأحدث)</span>
                    )}
                  </td>
                  <td className="py-3.5 px-4 text-[#E5E0F2] max-w-[240px] truncate">
                    {rel.title}
                  </td>
                  <td className="py-3.5 px-4 text-[#A69EC0] whitespace-nowrap">
                    {CATEGORY_LABELS[rel.category]}
                  </td>
                  <td className="py-3.5 px-4 whitespace-nowrap">
                    <span
                      className={`text-xs font-medium ${
                        rel.isPublished ? 'text-[#86EFAC]' : 'text-[#FCD34D]'
                      }`}
                    >
                      {rel.isPublished ? 'منشور' : 'مسودة'}
                    </span>
                  </td>
                  <td dir="ltr" className="py-3.5 px-4 font-mono tabular-nums text-[#A69EC0] text-left whitespace-nowrap">
                    {rel.fileSize}
                  </td>
                  <td dir="ltr" className="py-3.5 px-4 font-mono tabular-nums text-white text-left whitespace-nowrap">
                    {formatNumber(stats[rel.id] ?? 0)}
                  </td>
                  <td className="py-3.5 px-4 whitespace-nowrap">
                    <div className="flex items-center gap-1.5">
                      <a
                        href={sanitizeHref(rel.downloadUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-2 text-[#A69EC0] hover:text-white rounded-md hover:bg-[#241D3A] transition-colors"
                        title="اختبار رابط التحميل"
                      >
                        <Download className="w-4 h-4" />
                      </a>
                      <button
                        type="button"
                        onClick={() => handleTogglePublish(rel)}
                        className="p-2 text-[#A69EC0] hover:text-white rounded-md hover:bg-[#241D3A] transition-colors"
                        title={rel.isPublished ? 'إخفاء كمسودة' : 'نشر للجمهور'}
                      >
                        {rel.isPublished ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditForm(rel)}
                        className="p-2 text-[#A69EC0] hover:text-white rounded-md hover:bg-[#241D3A] transition-colors"
                        title="تعديل"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(rel)}
                        disabled={deletingId === rel.id}
                        className="p-2 text-[#FCA5A5] hover:text-white rounded-md hover:bg-[#4A1C28] transition-colors disabled:opacity-50"
                        title="حذف الإصدار"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
