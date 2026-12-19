import { useEffect, useState } from 'react';
import { Save, X } from 'lucide-react';
import { updateSiteSettingsApi } from '../../lib/apiClient';
import { siteSettingsInputSchema } from '../../lib/validation';
import { DEFAULT_SITE_SETTINGS, type SiteSettings } from '../../types';

interface SettingsTabProps {
  token: string;
  settings: SiteSettings | null;
  onRefresh: () => Promise<void>;
  onUnauthorized: () => void;
}

export function SettingsTab({ token, settings, onRefresh, onUnauthorized }: SettingsTabProps) {
  const [form, setForm] = useState({
    appName: settings?.appName ?? DEFAULT_SITE_SETTINGS.appName,
    tagline: settings?.tagline ?? DEFAULT_SITE_SETTINGS.tagline,
    description: settings?.description ?? DEFAULT_SITE_SETTINGS.description,
    telegramChannel: settings?.telegramChannel ?? '',
    telegramSupport: settings?.telegramSupport ?? '',
    whatsappChannel: settings?.whatsappChannel ?? '',
    whatsappNumber: settings?.whatsappNumber ?? '',
    phoneNumber: settings?.phoneNumber ?? '',
    supportEmail: settings?.supportEmail ?? '',
    instagramUrl: settings?.instagramUrl ?? '',
    facebookUrl: settings?.facebookUrl ?? '',
    announcement: settings?.announcement ?? '',
  });

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (settings) {
      setForm({
        appName: settings.appName,
        tagline: settings.tagline,
        description: settings.description,
        telegramChannel: settings.telegramChannel,
        telegramSupport: settings.telegramSupport,
        whatsappChannel: settings.whatsappChannel,
        whatsappNumber: settings.whatsappNumber,
        phoneNumber: settings.phoneNumber,
        supportEmail: settings.supportEmail,
        instagramUrl: settings.instagramUrl,
        facebookUrl: settings.facebookUrl,
        announcement: settings.announcement,
      });
    }
  }, [settings]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const parsed = siteSettingsInputSchema.safeParse(form);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || 'يرجى التحقق من صحة الروابط المدخلة.');
      return;
    }

    setSaving(true);
    try {
      await updateSiteSettingsApi(token, parsed.data);
      await onRefresh();
      setSuccess('تم حفظ إعدادات التطبيق وقنوات التواصل بنجاح.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر حفظ الإعدادات.';
      if (msg.includes('انتهت صلاحية الجلسة') || msg.includes('يلزم تسجيل الدخول')) {
        onUnauthorized();
        return;
      }
      setError(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-white mb-1">قنوات التواصل وإعدادات الموقع</h1>
        <p className="text-sm text-[#A69EC0]">
          حدد روابط تيليجرام وواتساب ورقم التواصل والنص التعريفي الظاهر للزوار في الصفحة الرئيسية.
        </p>
      </div>

      {success && (
        <div className="px-4 py-3 rounded-lg bg-[#14261E] border border-[#1E4735] text-sm text-[#86EFAC] flex items-center justify-between gap-3">
          <span>{success}</span>
          <button type="button" onClick={() => setSuccess(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="px-4 py-3 rounded-lg bg-[#2A1219] border border-[#5C1F2F] text-sm text-[#FCA5A5]">
          {error}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="rounded-xl bg-[#13101E] border border-[#241D3A] p-6 space-y-6"
      >
        <div className="space-y-5">
          <h2 className="text-base font-bold text-white pb-3 border-b border-[#241D3A]">
            بيانات التطبيق الأساسية
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label className="block text-sm font-medium text-[#E5E0F2] mb-1.5">
                اسم التطبيق
              </label>
              <input
                type="text"
                dir="ltr"
                required
                value={form.appName}
                onChange={(e) => setForm({ ...form, appName: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#0A0810] border border-[#241D3A] text-white focus:outline-none focus:border-[#7228EA]"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-[#E5E0F2] mb-1.5">
                شريط إعلان أعلى الموقع (اختياري)
              </label>
              <input
                type="text"
                value={form.announcement}
                onChange={(e) => setForm({ ...form, announcement: e.target.value })}
                placeholder="مثال: تم إطلاق تحديث جديد يدعم طرق شحن إضافية"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#0A0810] border border-[#241D3A] text-white placeholder-[#6D6485] focus:outline-none focus:border-[#7228EA]"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-[#E5E0F2] mb-1.5">
              العنوان الرئيسي في الصفحة الأولى
            </label>
            <input
              type="text"
              value={form.tagline}
              onChange={(e) => setForm({ ...form, tagline: e.target.value })}
              className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#0A0810] border border-[#241D3A] text-white focus:outline-none focus:border-[#7228EA]"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-[#E5E0F2] mb-1.5">
              الوصف التعريفي للتطبيق
            </label>
            <textarea
              rows={3}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#0A0810] border border-[#241D3A] text-white focus:outline-none focus:border-[#7228EA]"
            />
          </div>
        </div>

        <div className="space-y-5 pt-4">
          <h2 className="text-base font-bold text-white pb-3 border-b border-[#241D3A]">
            تيليجرام وواتساب وأرقام التواصل
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label className="block text-sm font-medium text-[#E5E0F2] mb-1.5">
                رابط قناة تيليجرام الرسمية
              </label>
              <input
                type="url"
                dir="ltr"
                value={form.telegramChannel}
                onChange={(e) => setForm({ ...form, telegramChannel: e.target.value })}
                placeholder="https://t.me/your_channel"
                className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg bg-[#0A0810] border border-[#241D3A] text-white placeholder-[#6D6485] focus:outline-none focus:border-[#7228EA]"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-[#E5E0F2] mb-1.5">
                رابط دعم تيليجرام المباشر
              </label>
              <input
                type="url"
                dir="ltr"
                value={form.telegramSupport}
                onChange={(e) => setForm({ ...form, telegramSupport: e.target.value })}
                placeholder="https://t.me/your_support"
                className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg bg-[#0A0810] border border-[#241D3A] text-white placeholder-[#6D6485] focus:outline-none focus:border-[#7228EA]"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-[#E5E0F2] mb-1.5">
                رابط قناة واتساب الرسمية
              </label>
              <input
                type="url"
                dir="ltr"
                value={form.whatsappChannel}
                onChange={(e) => setForm({ ...form, whatsappChannel: e.target.value })}
                placeholder="https://whatsapp.com/channel/..."
                className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg bg-[#0A0810] border border-[#241D3A] text-white placeholder-[#6D6485] focus:outline-none focus:border-[#7228EA]"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-[#E5E0F2] mb-1.5">
                رقم واتساب مع رمز الدولة
              </label>
              <input
                type="text"
                dir="ltr"
                value={form.whatsappNumber}
                onChange={(e) => setForm({ ...form, whatsappNumber: e.target.value })}
                placeholder="+9639XXXXXXXX"
                className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg bg-[#0A0810] border border-[#241D3A] text-white placeholder-[#6D6485] focus:outline-none focus:border-[#7228EA]"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-[#E5E0F2] mb-1.5">
                رقم الهاتف للتواصل المباشر
              </label>
              <input
                type="text"
                dir="ltr"
                value={form.phoneNumber}
                onChange={(e) => setForm({ ...form, phoneNumber: e.target.value })}
                placeholder="+9639XXXXXXXX"
                className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg bg-[#0A0810] border border-[#241D3A] text-white placeholder-[#6D6485] focus:outline-none focus:border-[#7228EA]"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-[#E5E0F2] mb-1.5">
                البريد الإلكتروني للدعم
              </label>
              <input
                type="email"
                dir="ltr"
                value={form.supportEmail}
                onChange={(e) => setForm({ ...form, supportEmail: e.target.value })}
                placeholder="support@example.com"
                className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg bg-[#0A0810] border border-[#241D3A] text-white placeholder-[#6D6485] focus:outline-none focus:border-[#7228EA]"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-[#E5E0F2] mb-1.5">
                رابط إنستغرام (اختياري)
              </label>
              <input
                type="url"
                dir="ltr"
                value={form.instagramUrl}
                onChange={(e) => setForm({ ...form, instagramUrl: e.target.value })}
                placeholder="https://instagram.com/..."
                className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg bg-[#0A0810] border border-[#241D3A] text-white placeholder-[#6D6485] focus:outline-none focus:border-[#7228EA]"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-[#E5E0F2] mb-1.5">
                رابط فيسبوك (اختياري)
              </label>
              <input
                type="url"
                dir="ltr"
                value={form.facebookUrl}
                onChange={(e) => setForm({ ...form, facebookUrl: e.target.value })}
                placeholder="https://facebook.com/..."
                className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg bg-[#0A0810] border border-[#241D3A] text-white placeholder-[#6D6485] focus:outline-none focus:border-[#7228EA]"
              />
            </div>
          </div>
        </div>

        <div className="pt-4 border-t border-[#241D3A]">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold rounded-lg bg-[#5D10D6] hover:bg-[#7228EA] disabled:opacity-60 text-white transition-colors"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'جاري الحفظ...' : 'حفظ جميع الإعدادات'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
