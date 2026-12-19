import { useState } from 'react';
import type { User } from 'firebase/auth';
import { HardDrive, ShieldCheck, Trash2, UserPlus } from 'lucide-react';
import {
  addAdminUser,
  deleteServerUpload,
  removeAdminUser,
} from '../../lib/dataService';
import { ID_REGEX } from '../../lib/validation';
import {
  OWNER_ADMIN_EMAIL,
  type AdminUserRecord,
  type ServerUploadedFile,
} from '../../types';

interface SecurityTabProps {
  user: User;
  isOwner: boolean;
  admins: AdminUserRecord[];
  serverFiles: ServerUploadedFile[];
  canManageServerFiles: boolean;
  onRefresh: () => Promise<void>;
}

export function SecurityTab({
  user,
  isOwner,
  admins,
  serverFiles,
  canManageServerFiles,
  onRefresh,
}: SecurityTabProps) {
  const [newUid, setNewUid] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [deletingFile, setDeletingFile] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleAddAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const uid = newUid.trim();
    const email = newEmail.trim().toLowerCase();
    if (!ID_REGEX.test(uid)) {
      setError('معرف المستخدم UID غير صالح.');
      return;
    }
    if (!email.includes('@') || email.length < 5) {
      setError('البريد الإلكتروني غير صالح.');
      return;
    }

    setBusy(true);
    try {
      await addAdminUser(user, uid, email, newName.trim());
      setNewUid('');
      setNewEmail('');
      setNewName('');
      await onRefresh();
      setSuccess('تمت إضافة المدير بنجاح.');
    } catch {
      setError('تعذر إضافة المدير. هذه الصلاحية محصورة بحساب المالك الرئيسي.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveAdmin = async (admin: AdminUserRecord) => {
    setError(null);
    setSuccess(null);
    try {
      await removeAdminUser(user, admin);
      await onRefresh();
      setSuccess(`تمت إزالة صلاحية المدير من ${admin.email}.`);
    } catch {
      setError('تعذر إزالة المدير.');
    }
  };

  const handleDeleteFile = async (fileName: string) => {
    setError(null);
    setSuccess(null);
    setDeletingFile(fileName);
    try {
      await deleteServerUpload(user, fileName);
      await onRefresh();
      setSuccess(`تم حذف الملف ${fileName} من الخادم.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف الملف.');
    } finally {
      setDeletingFile(null);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-white mb-1">الأمان وصلاحيات الإدارة</h1>
        <p className="text-sm text-[#A69EC0]">
          مراقبة طبقات الحماية النشطة وإدارة الحسابات المصرح لها والملفات المرفوعة على الخادم.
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
          <li className="py-2 border-b border-[#241D3A] md:border-b-0 flex items-start gap-2">
            <span className="text-[#86EFAC]">—</span>
            <span>تسجيل دخول حصري عبر Google OAuth مع شرط تأكيد ملكية البريد الإلكتروني.</span>
          </li>
          <li className="py-2 border-b border-[#241D3A] md:border-b-0 flex items-start gap-2">
            <span className="text-[#86EFAC]">—</span>
            <span>تحقق تشفيري RS256 من رمز الجلسة على الخادم قبل قبول أي عملية رفع أو حذف.</span>
          </li>
          <li className="py-2 border-b border-[#241D3A] md:border-b-0 flex items-start gap-2">
            <span className="text-[#86EFAC]">—</span>
            <span>فحص البصمة الثنائية لملفات APK/ZIP لمنع رفع أي ملفات ضارة أو متنكرة.</span>
          </li>
          <li className="py-2 border-b border-[#241D3A] md:border-b-0 flex items-start gap-2">
            <span className="text-[#86EFAC]">—</span>
            <span>تقييد معدل الطلبات (Rate Limiting) وحماية مسارات التخزين من الاختراق.</span>
          </li>
          <li className="py-2 flex items-start gap-2">
            <span className="text-[#86EFAC]">—</span>
            <span>قواعد أمان صارمة على قاعدة البيانات تمنع تعديل أو حذف سجل النشاطات نهائياً.</span>
          </li>
          <li className="py-2 flex items-start gap-2">
            <span className="text-[#86EFAC]">—</span>
            <span>توليد بصمة SHA-256 تلقائياً ليتحقق المستخدمون من سلامة كل نسخة محملة.</span>
          </li>
        </ul>
      </section>

      {/* Admin Accounts */}
      <section className="rounded-xl border border-[#241D3A] bg-[#13101E] p-6 space-y-5">
        <div className="pb-3 border-b border-[#241D3A]">
          <h2 className="text-base font-bold text-white mb-1">الحسابات المصرح لها بالإدارة</h2>
          <p className="text-xs text-[#A69EC0]">
            المالك الرئيسي للنظام:{' '}
            <span dir="ltr" className="font-mono text-[#C4B5FD]">
              {OWNER_ADMIN_EMAIL}
            </span>
          </p>
        </div>

        <div className="divide-y divide-[#241D3A]">
          <div className="py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
            <div>
              <p dir="ltr" className="font-mono text-white font-semibold">
                {OWNER_ADMIN_EMAIL}
              </p>
              <p className="text-xs text-[#A69EC0]">مالك رئيسي (صلاحية كاملة)</p>
            </div>
            <span className="text-xs font-medium text-[#C4B5FD]">حساب محمي</span>
          </div>

          {admins.map((admin) => (
            <div
              key={admin.uid}
              className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm"
            >
              <div>
                <p dir="ltr" className="font-mono text-white">
                  {admin.email}
                </p>
                <p className="text-xs text-[#A69EC0]">
                  {admin.displayName || 'مدير'} · <span dir="ltr" className="font-mono">{admin.uid}</span>
                </p>
              </div>
              {isOwner && admin.role !== 'owner' && (
                <button
                  type="button"
                  onClick={() => handleRemoveAdmin(admin)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#FCA5A5] hover:text-white border border-[#4A1C28] hover:bg-[#4A1C28] rounded-md transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>إزالة الصلاحية</span>
                </button>
              )}
            </div>
          ))}
        </div>

        {isOwner && (
          <form
            onSubmit={handleAddAdmin}
            className="pt-4 border-t border-[#241D3A] grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
          >
            <div>
              <label className="block text-xs text-[#A69EC0] mb-1">معرف Firebase UID</label>
              <input
                type="text"
                dir="ltr"
                required
                value={newUid}
                onChange={(e) => setNewUid(e.target.value)}
                placeholder="uid..."
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#0A0810] border border-[#241D3A] text-white focus:outline-none focus:border-[#7228EA]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#A69EC0] mb-1">البريد الإلكتروني</label>
              <input
                type="email"
                dir="ltr"
                required
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="admin@example.com"
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#0A0810] border border-[#241D3A] text-white focus:outline-none focus:border-[#7228EA]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#A69EC0] mb-1">الاسم (اختياري)</label>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="اسم المدير"
                className="w-full px-3 py-2 text-xs rounded-lg bg-[#0A0810] border border-[#241D3A] text-white focus:outline-none focus:border-[#7228EA]"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#5D10D6] hover:bg-[#7228EA] disabled:opacity-60 text-white transition-colors whitespace-nowrap"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>{busy ? 'جاري الإضافة...' : 'إضافة مدير'}</span>
            </button>
          </form>
        )}
      </section>

      {/* Server-Hosted APK Files */}
      {canManageServerFiles && (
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
      )}
    </div>
  );
}
