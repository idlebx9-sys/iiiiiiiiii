import { useState } from 'react';
import { HardDrive, KeyRound, ShieldCheck, Trash2 } from 'lucide-react';
import { changeAdminCredentials, deleteServerUploadApi } from '../../lib/apiClient';
import type { ServerUploadedFile } from '../../types';

interface SecurityTabProps {
  token: string;
  username: string;
  authMode: 'env' | 'store';
  serverFiles: ServerUploadedFile[];
  onTokenRotated: (nextToken: string, nextUsername: string) => void;
  onRefresh: () => Promise<void>;
  onUnauthorized: () => void;
}

export function SecurityTab({
  token,
  username,
  authMode,
  serverFiles,
  onTokenRotated,
  onRefresh,
  onUnauthorized,
}: SecurityTabProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newUsername, setNewUsername] = useState(username);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingFile, setDeletingFile] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleChangeCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (newPassword.length < 8) {
      setError('كلمة المرور الجديدة يجب أن تكون 8 أحرف على الأقل.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('كلمتا المرور غير متطابقتين.');
      return;
    }

    setSaving(true);
    try {
      const result = await changeAdminCredentials(
        token,
        currentPassword,
        newUsername.trim(),
        newPassword
      );
      onTokenRotated(result.token, result.username);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      await onRefresh();
      setSuccess('تم تحديث اسم المستخدم وكلمة المرور بنجاح، وتم إنهاء الجلسات السابقة.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر تحديث بيانات الدخول.';
      if (msg.includes('انتهت صلاحية الجلسة') || msg.includes('يلزم تسجيل الدخول')) {
        onUnauthorized();
        return;
      }
      setError(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteFile = async (fileName: string) => {
    setError(null);
    setSuccess(null);
    setDeletingFile(fileName);
    try {
      await deleteServerUploadApi(token, fileName);
      await onRefresh();
      setSuccess(`تم حذف الملف ${fileName} من الخادم.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر حذف الملف.';
      if (msg.includes('انتهت صلاحية الجلسة') || msg.includes('يلزم تسجيل الدخول')) {
        onUnauthorized();
        return;
      }
      setError(msg);
    } finally {
      setDeletingFile(null);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-white mb-1">الأمان وبيانات الدخول</h1>
        <p className="text-sm text-[#A69EC0]">
          إدارة اسم المستخدم وكلمة المرور للوحة الإدارة ومراجعة طبقات الحماية والملفات المرفوعة.
        </p>
      </div>

      {success && (
        <div className="px-4 py-3 rounded-lg bg-[#14261E] border border-[#1E4735] text-sm text-[#86EFAC]">
          {success}
        </div>
      )}
      {error && (
        <div className="px-4 py-3 rounded-lg bg-[#2A1219] border border-[#5C1F2F] text-sm text-[#FCA5A5]">
          {error}
        </div>
      )}

      {/* Active Security Protections */}
      <section className="rounded-xl border border-[#241D3A] bg-[#13101E] p-6 space-y-4">
        <div className="flex items-center gap-2.5 pb-3 border-b border-[#241D3A]">
          <ShieldCheck className="w-5 h-5 text-[#C4B5FD]" />
          <h2 className="text-base font-bold text-white">طبقات الحماية المفعلة</h2>
        </div>

        <ul className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-3 text-sm text-[#E5E0F2]">
          <li className="py-1.5 flex items-start gap-2">
            <span className="text-[#86EFAC]">—</span>
            <span>تشفير كلمة المرور على الخادم بخوارزمية scrypt مع ملح عشوائي فريد.</span>
          </li>
          <li className="py-1.5 flex items-start gap-2">
            <span className="text-[#86EFAC]">—</span>
            <span>قفل تلقائي مؤقت (15 دقيقة) بعد 5 محاولات دخول خاطئة لمنع التخمين.</span>
          </li>
          <li className="py-1.5 flex items-start gap-2">
            <span className="text-[#86EFAC]">—</span>
            <span>جلسات موقّعة رقمياً (HMAC-SHA256) تُحفظ بالذاكرة المؤقتة فقط ولا تُخزن بالمتصفح.</span>
          </li>
          <li className="py-1.5 flex items-start gap-2">
            <span className="text-[#86EFAC]">—</span>
            <span>فحص البصمة الثنائية لملفات APK/ZIP وحساب SHA-256 تلقائياً على الخادم.</span>
          </li>
          <li className="py-1.5 flex items-start gap-2">
            <span className="text-[#86EFAC]">—</span>
            <span>إخفاء رابط لوحة الإدارة تماماً من صفحات الزوار وحصره بالمسار /adminidleb.</span>
          </li>
          <li className="py-1.5 flex items-start gap-2">
            <span className="text-[#86EFAC]">—</span>
            <span>توثيق كامل لمحاولات الدخول الناجحة والفاشلة وكل تعديل في سجل النشاطات.</span>
          </li>
        </ul>
      </section>

      {/* Change Username / Password */}
      <section className="rounded-xl border border-[#241D3A] bg-[#13101E] p-6 space-y-5">
        <div className="flex items-center gap-2.5 pb-3 border-b border-[#241D3A]">
          <KeyRound className="w-5 h-5 text-[#C4B5FD]" />
          <h2 className="text-base font-bold text-white">تغيير اسم المستخدم وكلمة المرور</h2>
        </div>

        {authMode === 'env' ? (
          <p className="text-sm text-[#A69EC0] leading-relaxed">
            بيانات الدخول الحالية مضبوطة مباشرة عبر متغيرات البيئة الآمنة على الخادم (
            <span dir="ltr" className="font-mono text-[#C4B5FD]">
              ADMIN_USERNAME / ADMIN_PASSWORD
            </span>
            ). لتغييرها، عدّل القيم من لوحة الأسرار (Secrets) في إعدادات الاستضافة.
          </p>
        ) : (
          <form onSubmit={handleChangeCredentials} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-[#E5E0F2] mb-1.5">
                  كلمة المرور الحالية *
                </label>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#0A0810] border border-[#241D3A] text-white focus:outline-none focus:border-[#7228EA]"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-[#E5E0F2] mb-1.5">
                  اسم المستخدم الجديد *
                </label>
                <input
                  type="text"
                  dir="ltr"
                  required
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg bg-[#0A0810] border border-[#241D3A] text-white focus:outline-none focus:border-[#7228EA]"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-[#E5E0F2] mb-1.5">
                  كلمة المرور الجديدة (8 أحرف على الأقل) *
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#0A0810] border border-[#241D3A] text-white focus:outline-none focus:border-[#7228EA]"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-[#E5E0F2] mb-1.5">
                  تأكيد كلمة المرور الجديدة *
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#0A0810] border border-[#241D3A] text-white focus:outline-none focus:border-[#7228EA]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 text-sm font-semibold rounded-lg bg-[#5D10D6] hover:bg-[#7228EA] disabled:opacity-60 text-white transition-colors"
            >
              {saving ? 'جاري التحديث...' : 'حفظ بيانات الدخول الجديدة'}
            </button>
          </form>
        )}
      </section>

      {/* Server-Hosted APK Files */}
      <section className="rounded-xl border border-[#241D3A] bg-[#13101E] p-6 space-y-4">
        <div className="flex items-center gap-2.5 pb-3 border-b border-[#241D3A]">
          <HardDrive className="w-5 h-5 text-[#C4B5FD]" />
          <h2 className="text-base font-bold text-white">الملفات المرفوعة على الخادم</h2>
        </div>

        {serverFiles.length === 0 ? (
          <p className="text-sm text-[#A69EC0]">لا توجد ملفات APK مرفوعة حالياً على الخادم.</p>
        ) : (
          <div className="divide-y divide-[#241D3A]">
            {serverFiles.map((file) => (
              <div
                key={file.fileName}
                className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm"
              >
                <div className="min-w-0">
                  <p dir="ltr" className="font-mono text-white text-xs truncate text-right">
                    {file.fileName}
                  </p>
                  <p className="text-xs text-[#A69EC0]">
                    <span dir="ltr" className="font-mono tabular-nums">
                      {file.fileSize}
                    </span>
                    <span className="mx-1.5">·</span>
                    <span dir="ltr" className="font-mono tabular-nums">
                      {file.uploadedAt.slice(0, 16).replace('T', ' ')}
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  disabled={deletingFile === file.fileName}
                  onClick={() => handleDeleteFile(file.fileName)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#FCA5A5] hover:text-white border border-[#4A1C28] hover:bg-[#4A1C28] rounded-md transition-colors disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>حذف الملف</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
