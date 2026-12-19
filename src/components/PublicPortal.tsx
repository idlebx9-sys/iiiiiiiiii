import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Lock,
  Mail,
  MessageCircle,
  Phone,
  Search,
  Send,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import {
  buildTelHref,
  buildWhatsAppHref,
  formatDisplayDate,
  formatNumber,
  sanitizeHref,
} from '../lib/validation';
import {
  CATEGORY_LABELS,
  DEFAULT_SITE_SETTINGS,
  type ReleaseCategory,
  type ReleaseRecord,
  type SiteSettings,
} from '../types';

interface PublicPortalProps {
  releases: ReleaseRecord[];
  settings: SiteSettings | null;
  stats: Record<string, number>;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onDownload: (release: ReleaseRecord) => void;
  onOpenAdmin: () => void;
}

type FilterValue = 'all' | ReleaseCategory;

const FILTER_OPTIONS: { value: FilterValue; label: string }[] = [
  { value: 'all', label: 'الكل' },
  { value: 'major', label: 'إصدار رئيسي' },
  { value: 'feature', label: 'تحسينات وميزات' },
  { value: 'bugfix', label: 'إصلاح أخطاء' },
  { value: 'security', label: 'تحديث أمني' },
];

export function PublicPortal({
  releases,
  settings,
  stats,
  loading,
  error,
  onRetry,
  onDownload,
  onOpenAdmin,
}: PublicPortalProps) {
  const [filter, setFilter] = useState<FilterValue>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const activeSettings = settings ?? DEFAULT_SITE_SETTINGS;

  const latestRelease = useMemo(() => {
    if (releases.length === 0) return null;
    return releases.find((r) => r.isLatest) ?? releases[0];
  }, [releases]);

  const totalDownloads = useMemo(() => {
    return Object.values(stats).reduce((sum, count) => sum + (Number.isFinite(count) ? count : 0), 0);
  }, [stats]);

  const filteredReleases = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return releases.filter((rel) => {
      if (filter !== 'all' && rel.category !== filter) return false;
      if (!q) return true;
      const inVersion = rel.version.toLowerCase().includes(q);
      const inTitle = rel.title.toLowerCase().includes(q);
      const inSummary = rel.summary.toLowerCase().includes(q);
      const inChangelog = rel.changelog.some((item) => item.toLowerCase().includes(q));
      return inVersion || inTitle || inSummary || inChangelog;
    });
  }, [releases, filter, searchQuery]);

  const contactItems = useMemo(() => {
    const items: {
      id: string;
      label: string;
      value: string;
      href: string;
      icon: typeof Send;
      copyValue?: string;
    }[] = [];

    if (activeSettings.telegramChannel) {
      items.push({
        id: 'tg-channel',
        label: 'قناة تيليجرام الرسمية',
        value: activeSettings.telegramChannel,
        href: sanitizeHref(activeSettings.telegramChannel),
        icon: Send,
      });
    }
    if (activeSettings.telegramSupport) {
      items.push({
        id: 'tg-support',
        label: 'دعم تيليجرام المباشر',
        value: activeSettings.telegramSupport,
        href: sanitizeHref(activeSettings.telegramSupport),
        icon: MessageCircle,
      });
    }
    if (activeSettings.whatsappChannel) {
      items.push({
        id: 'wa-channel',
        label: 'قناة واتساب الرسمية',
        value: activeSettings.whatsappChannel,
        href: sanitizeHref(activeSettings.whatsappChannel),
        icon: MessageCircle,
      });
    }
    if (activeSettings.whatsappNumber) {
      const waHref = buildWhatsAppHref(activeSettings.whatsappNumber);
      if (waHref) {
        items.push({
          id: 'wa-number',
          label: 'واتساب خدمة العملاء',
          value: activeSettings.whatsappNumber,
          href: waHref,
          icon: MessageCircle,
          copyValue: activeSettings.whatsappNumber,
        });
      }
    }
    if (activeSettings.phoneNumber) {
      const telHref = buildTelHref(activeSettings.phoneNumber);
      if (telHref) {
        items.push({
          id: 'phone',
          label: 'رقم التواصل الهاتفي',
          value: activeSettings.phoneNumber,
          href: telHref,
          icon: Phone,
          copyValue: activeSettings.phoneNumber,
        });
      }
    }
    if (activeSettings.supportEmail) {
      items.push({
        id: 'email',
        label: 'البريد الإلكتروني للدعم',
        value: activeSettings.supportEmail,
        href: `mailto:${activeSettings.supportEmail}`,
        icon: Mail,
        copyValue: activeSettings.supportEmail,
      });
    }
    if (activeSettings.instagramUrl) {
      items.push({
        id: 'instagram',
        label: 'إنستغرام',
        value: activeSettings.instagramUrl,
        href: sanitizeHref(activeSettings.instagramUrl),
        icon: ExternalLink,
      });
    }
    if (activeSettings.facebookUrl) {
      items.push({
        id: 'facebook',
        label: 'فيسبوك',
        value: activeSettings.facebookUrl,
        href: sanitizeHref(activeSettings.facebookUrl),
        icon: ExternalLink,
      });
    }
    return items;
  }, [activeSettings]);

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  const handlePrimaryDownload = () => {
    if (latestRelease) {
      onDownload(latestRelease);
    } else {
      const el = document.getElementById('contact');
      el?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <div dir="rtl" className="min-h-screen bg-[#0A0810] text-white flex flex-col">
      {/* Top Navigation — strict 3-zone contract */}
      <header className="sticky top-0 z-40 bg-[#0A0810]/92 backdrop-blur-md border-b border-[#241D3A]">
        <div className="max-w-6xl mx-auto px-5 sm:px-6 h-16 flex items-center justify-between gap-6">
          {/* Zone 1: Single-line brand mark */}
          <a
            href="#top"
            className="flex items-center gap-3 text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7228EA] rounded-md"
          >
            <BrandLogo className="w-9 h-9 rounded-lg" alt={activeSettings.appName} />
            <span dir="ltr">{activeSettings.appName}</span>
          </a>

          {/* Zone 2: 4 single-line nav links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#A69EC0]">
            <a
              href="#top"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              الرئيسية
            </a>
            <a
              href="#releases"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              الإصدارات
            </a>
            <a
              href="#install"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              طريقة التثبيت
            </a>
            <a
              href="#contact"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              التواصل
            </a>
          </nav>

          {/* Zone 3: Single primary action */}
          <button
            type="button"
            onClick={handlePrimaryDownload}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg bg-[#5D10D6] hover:bg-[#7228EA] text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C4B5FD]"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>تحميل التطبيق</span>
          </button>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Optional Admin Announcement */}
        {activeSettings.announcement.trim() !== '' && (
          <div className="bg-[#18102B] border-b border-[#2B1D4E]">
            <div className="max-w-6xl mx-auto px-5 sm:px-6 py-2.5 text-center text-sm text-[#C4B5FD]">
              {activeSettings.announcement}
            </div>
          </div>
        )}

        {/* Hero Section */}
        <section className="max-w-6xl mx-auto px-5 sm:px-6 pt-12 pb-12 lg:pt-16 lg:pb-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            {/* Right column (primary editorial column in RTL) */}
            <div className="lg:col-span-7 flex flex-col justify-center">
              <p className="text-sm font-medium text-[#C4B5FD] mb-4">
                التحميل الرسمي المباشر · Android APK
              </p>

              <h1
                className="font-bold tracking-tight text-white leading-[1.2] mb-5 max-w-2xl"
                style={{ fontSize: 'clamp(2.1rem, 3.8vw, 3.4rem)', textWrap: 'balance' }}
              >
                {activeSettings.tagline}
              </h1>

              <p className="text-base sm:text-lg text-[#A69EC0] leading-relaxed mb-8 max-w-xl">
                {activeSettings.description}
              </p>

              <div className="flex flex-wrap items-center gap-4 mb-8">
                <button
                  type="button"
                  onClick={handlePrimaryDownload}
                  disabled={!latestRelease && loading}
                  className="inline-flex items-center gap-2.5 px-6 py-3.5 text-base font-semibold rounded-lg bg-[#5D10D6] hover:bg-[#7228EA] disabled:opacity-60 text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C4B5FD]"
                >
                  <Download className="w-5 h-5 shrink-0" />
                  <span>
                    {latestRelease
                      ? `تحميل الإصدار ${latestRelease.version}`
                      : 'تابع القنوات الرسمية للتحديث'}
                  </span>
                </button>

                <a
                  href="#releases"
                  className="text-sm font-semibold text-[#C4B5FD] hover:text-white underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 px-2 py-2"
                >
                  استعراض جميع التحديثات
                </a>
              </div>

              {/* Clean unboxed metadata strip */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs sm:text-sm text-[#A69EC0]">
                <span>{latestRelease ? latestRelease.minAndroid : 'أندرويد 8.0+'}</span>
                <span aria-hidden="true">·</span>
                <span>{latestRelease ? latestRelease.fileSize : 'تحميل مباشر وآمن'}</span>
                <span aria-hidden="true">·</span>
                <span>تحقق بصمة SHA-256</span>
                <span aria-hidden="true">·</span>
                <span>تحديثات متواصلة</span>
              </div>
            </div>

            {/* Left column (dominant brand anchor showcasing user's exact logo) */}
            <div className="lg:col-span-5 flex flex-col">
              <div className="flex-1 rounded-2xl overflow-hidden border border-[#241D3A] bg-[#13101E] flex flex-col">
                <div className="flex-1 min-h-[260px] bg-[#4B00B5] flex items-center justify-center p-8 sm:p-10">
                  <BrandLogo
                    className="w-full max-w-[260px] aspect-square rounded-2xl"
                    alt="شعار IDLEB GAME"
                  />
                </div>
                <div className="px-6 py-5 border-t border-[#241D3A] bg-[#13101E] space-y-3">
                  <div className="flex items-center justify-between gap-4 text-sm">
                    <span className="text-[#A69EC0]">أحدث نسخة متوفرة</span>
                    <span dir="ltr" className="font-mono tabular-nums text-white font-semibold">
                      {latestRelease ? latestRelease.version : 'قريباً'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-4 text-sm">
                    <span className="text-[#A69EC0]">حجم الملف</span>
                    <span dir="ltr" className="font-mono tabular-nums text-white">
                      {latestRelease ? latestRelease.fileSize : '—'}
                    </span>
                  </div>
                  {latestRelease?.sha256 ? (
                    <div className="pt-2 border-t border-[#241D3A] flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <span className="block text-xs text-[#A69EC0] mb-0.5">
                          بصمة التحقق SHA-256
                        </span>
                        <span
                          dir="ltr"
                          className="block font-mono text-xs text-[#C4B5FD] truncate"
                        >
                          {latestRelease.sha256}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopy(latestRelease.sha256 || '', 'hero-sha')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#A69EC0] hover:text-white border border-[#241D3A] hover:border-[#4B00B5] rounded-md transition-colors whitespace-nowrap shrink-0"
                        title="نسخ بصمة SHA-256"
                      >
                        {copiedKey === 'hero-sha' ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>تم النسخ</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>نسخ</span>
                          </>
                        )}
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Full-Width Release Stats Strip (strictly real data) */}
        <section className="border-y border-[#241D3A] bg-[#0F0C18]">
          <div className="max-w-6xl mx-auto px-5 sm:px-6 grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-[#241D3A]">
            <div className="py-6 px-4 lg:px-6">
              <p className="text-xs text-[#A69EC0] mb-1.5">أحدث إصدار</p>
              <p dir="ltr" className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-white text-right">
                {latestRelease ? latestRelease.version : '—'}
              </p>
            </div>
            <div className="py-6 px-4 lg:px-6">
              <p className="text-xs text-[#A69EC0] mb-1.5">عدد الإصدارات المنشورة</p>
              <p dir="ltr" className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-white text-right">
                {formatNumber(releases.length)}
              </p>
            </div>
            <div className="py-6 px-4 lg:px-6">
              <p className="text-xs text-[#A69EC0] mb-1.5">إجمالي التحميلات</p>
              <p dir="ltr" className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-white text-right">
                {formatNumber(totalDownloads)}
              </p>
            </div>
            <div className="py-6 px-4 lg:px-6">
              <p className="text-xs text-[#A69EC0] mb-1.5">تاريخ آخر تحديث</p>
              <p dir="ltr" className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-white text-right">
                {latestRelease ? formatDisplayDate(latestRelease.releaseDate) : '—'}
              </p>
            </div>
          </div>
        </section>

        {/* Releases & Full Changelog Section */}
        <section id="releases" className="max-w-6xl mx-auto px-5 sm:px-6 py-16 lg:py-20">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
            <div>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white mb-2">
                الإصدارات وسجل التحديثات
              </h2>
              <p className="text-sm sm:text-base text-[#A69EC0]">
                جميع نسخ التطبيق الرسمية وتفاصيل الإضافات والتحسينات في كل تحديث.
              </p>
            </div>

            <div className="relative w-full md:w-72">
              <Search className="w-4 h-4 text-[#A69EC0] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ابحث برقم الإصدار أو الميزة..."
                className="w-full pr-10 pl-4 py-2.5 text-sm rounded-lg bg-[#13101E] border border-[#241D3A] text-white placeholder-[#7C7396] focus:outline-none focus:border-[#7228EA] transition-colors"
              />
            </div>
          </div>

          {/* Interactive segmented filter tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-2 mb-8">
            <div className="inline-flex items-center gap-1 p-1 bg-[#13101E] border border-[#241D3A] rounded-lg">
              {FILTER_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setFilter(opt.value)}
                  className={`px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    filter === opt.value
                      ? 'bg-[#5D10D6] text-white'
                      : 'text-[#A69EC0] hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Loading State */}
          {loading && (
            <div className="space-y-4">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="h-32 rounded-xl bg-[#13101E] border border-[#241D3A] animate-pulse"
                />
              ))}
            </div>
          )}

          {/* Error State */}
          {!loading && error && (
            <div className="rounded-xl border border-[#4C1D42] bg-[#1D1020] p-8 text-center">
              <p className="text-sm text-[#FCA5A5] mb-4">{error}</p>
              <button
                type="button"
                onClick={onRetry}
                className="px-4 py-2 text-sm font-semibold rounded-lg bg-[#5D10D6] hover:bg-[#7228EA] text-white transition-colors"
              >
                إعادة المحاولة
              </button>
            </div>
          )}

          {/* Empty State */}
          {!loading && !error && filteredReleases.length === 0 && (
            <div className="rounded-xl border border-[#241D3A] bg-[#13101E] p-12 text-center">
              <Smartphone className="w-10 h-10 text-[#C4B5FD] mx-auto mb-4" />
              <h3 className="text-lg font-bold text-white mb-2">
                {releases.length === 0
                  ? 'لا توجد إصدارات منشورة بعد'
                  : 'لم يتم العثور على إصدارات مطابقة للبحث'}
              </h3>
              <p className="text-sm text-[#A69EC0] max-w-md mx-auto leading-relaxed">
                {releases.length === 0
                  ? 'فور رفع النسخة الجديدة من لوحة الإدارة ستظهر هنا مع رابط التحميل المباشر وسجل التغييرات الكامل.'
                  : 'جرّب تعديل كلمة البحث أو اختيار تصنيف آخر لعرض الإصدارات المتاحة.'}
              </p>
            </div>
          )}

          {/* Releases List — flat hairline-divided layout */}
          {!loading && !error && filteredReleases.length > 0 && (
            <div className="border-t border-[#241D3A] divide-y divide-[#241D3A]">
              {filteredReleases.map((rel) => {
                const downloads = stats[rel.id] ?? 0;
                const isLatestItem = latestRelease?.id === rel.id;

                return (
                  <article
                    key={rel.id}
                    className="py-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
                  >
                    {/* Right meta column */}
                    <div className="lg:col-span-3 space-y-1.5">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <span dir="ltr" className="font-mono text-xl font-bold tabular-nums text-white">
                          {rel.version}
                        </span>
                        {isLatestItem && (
                          <span className="text-xs font-semibold text-[#C4B5FD]">
                            الأحدث
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#A69EC0] space-y-1">
                        <p>
                          <span>{CATEGORY_LABELS[rel.category]}</span>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span dir="ltr" className="font-mono tabular-nums">
                            {formatDisplayDate(rel.releaseDate)}
                          </span>
                        </p>
                        <p>
                          <span dir="ltr" className="font-mono tabular-nums">{rel.fileSize}</span>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span>{rel.minAndroid}</span>
                        </p>
                        <p>
                          <span className="font-mono tabular-nums">{formatNumber(downloads)}</span>{' '}
                          <span>تحميل</span>
                        </p>
                      </div>
                    </div>

                    {/* Center changelog column */}
                    <div className="lg:col-span-6 space-y-3">
                      <h3 className="text-lg font-bold text-white leading-snug">{rel.title}</h3>
                      {rel.summary && (
                        <p className="text-sm text-[#A69EC0] leading-relaxed">{rel.summary}</p>
                      )}
                      {rel.changelog.length > 0 && (
                        <ul className="space-y-1.5 pt-1">
                          {rel.changelog.map((note, idx) => (
                            <li
                              key={`${rel.id}-${idx}`}
                              className="text-sm text-[#E5E0F2] leading-relaxed flex items-start gap-2.5"
                            >
                              <span className="text-[#C4B5FD] select-none mt-0.5">—</span>
                              <span>{note}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                      {rel.sha256 && (
                        <div className="pt-2 flex items-center gap-2 text-xs text-[#A69EC0] flex-wrap">
                          <span>SHA-256:</span>
                          <code
                            dir="ltr"
                            className="font-mono text-[#C4B5FD] break-all max-w-[260px] truncate"
                          >
                            {rel.sha256}
                          </code>
                          <button
                            type="button"
                            onClick={() => handleCopy(rel.sha256 || '', rel.id)}
                            className="inline-flex items-center gap-1 text-[#C4B5FD] hover:text-white underline underline-offset-2 whitespace-nowrap shrink-0"
                          >
                            {copiedKey === rel.id ? 'تم النسخ' : 'نسخ البصمة'}
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Left download action column */}
                    <div className="lg:col-span-3 flex lg:justify-end">
                      <button
                        type="button"
                        onClick={() => onDownload(rel)}
                        className={`inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 w-full sm:w-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C4B5FD] ${
                          isLatestItem
                            ? 'bg-[#5D10D6] hover:bg-[#7228EA] text-white'
                            : 'bg-[#13101E] hover:bg-[#1E1930] border border-[#241D3A] text-white'
                        }`}
                      >
                        <Download className="w-4 h-4 shrink-0" />
                        <span>تحميل APK</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* How to Install Section */}
        <section id="install" className="border-t border-[#241D3A] bg-[#0F0C18]">
          <div className="max-w-6xl mx-auto px-5 sm:px-6 py-16 lg:py-20">
            <div className="max-w-2xl mb-12">
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white mb-2">
                طريقة تثبيت التطبيق بأمان
              </h2>
              <p className="text-sm sm:text-base text-[#A69EC0]">
                لأن تطبيق IDLEB GAME يُوزَّع مباشرة خارج متجر التطبيقات، اتبع هذه الخطوات البسيطة لتثبيته على هاتف أندرويد.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
              <div className="pt-5 border-t border-[#241D3A]">
                <span className="font-mono text-sm font-semibold text-[#C4B5FD] block mb-3">
                  01.
                </span>
                <h3 className="text-lg font-bold text-white mb-2">تحميل الملف الرسمي</h3>
                <p className="text-sm text-[#A69EC0] leading-relaxed">
                  اضغط على زر تحميل APK للحصول على أحدث نسخة من التطبيق مباشرة من هذا الموقع الرسمي فقط.
                </p>
              </div>
              <div className="pt-5 border-t border-[#241D3A]">
                <span className="font-mono text-sm font-semibold text-[#C4B5FD] block mb-3">
                  02.
                </span>
                <h3 className="text-lg font-bold text-white mb-2">السماح بالتثبيت من المتصفح</h3>
                <p className="text-sm text-[#A69EC0] leading-relaxed">
                  عند فتح الملف سيطلب منك أندرويد تفعيل خيار التثبيت من مصادر غير معروفة للمتصفح مرة واحدة فقط.
                </p>
              </div>
              <div className="pt-5 border-t border-[#241D3A]">
                <span className="font-mono text-sm font-semibold text-[#C4B5FD] block mb-3">
                  03.
                </span>
                <h3 className="text-lg font-bold text-white mb-2">التحقق والبدء الفوري</h3>
                <p className="text-sm text-[#A69EC0] leading-relaxed">
                  بعد اكتمال التثبيت افتح التطبيق، ويمكنك مطابقة بصمة SHA-256 المعروضة بجانب كل إصدار للتأكد من سلامة الملف.
                </p>
              </div>
            </div>

            <div className="mt-10 pt-6 border-t border-[#241D3A] flex items-start gap-3 text-sm text-[#A69EC0]">
              <ShieldCheck className="w-5 h-5 text-[#C4B5FD] shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                لا تقم أبداً بتثبيت أي نسخة من IDLEB GAME من روابط غير معروفة أو حسابات غير موثقة. احصل دائماً على الروابط الرسمية من هذه الصفحة أو من قنوات التواصل المدرجة أدناه.
              </p>
            </div>
          </div>
        </section>

        {/* Official Channels & Contact Section */}
        <section id="contact" className="max-w-6xl mx-auto px-5 sm:px-6 py-16 lg:py-20">
          <div className="max-w-2xl mb-10">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white mb-2">
              قنوات التواصل الرسمية
            </h2>
            <p className="text-sm sm:text-base text-[#A69EC0]">
              تابع أخبار التحديثات وتواصل مع فريق الدعم عبر الروابط والأرقام المعتمدة فقط.
            </p>
          </div>

          {contactItems.length === 0 ? (
            <div className="rounded-xl border border-[#241D3A] bg-[#13101E] p-8 text-center">
              <p className="text-sm text-[#A69EC0]">
                لم تتم إضافة قنوات التواصل بعد. يمكن للمدير تحديث روابط تيليجرام وواتساب وأرقام التواصل من لوحة الإدارة.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {contactItems.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.id}
                    className="rounded-xl border border-[#241D3A] bg-[#13101E] hover:border-[#4B00B5] transition-colors p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="flex items-start gap-3.5">
                      <div className="w-10 h-10 rounded-lg bg-[#1D1535] text-[#C4B5FD] flex items-center justify-center shrink-0">
                        <Icon className="w-5 h-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h3 className="text-sm font-bold text-white mb-1">{item.label}</h3>
                        <p dir="ltr" className="text-xs font-mono text-[#A69EC0] truncate text-right">
                          {item.value}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 pt-3 border-t border-[#241D3A]">
                      <a
                        href={item.href}
                        target={item.href.startsWith('http') ? '_blank' : undefined}
                        rel={item.href.startsWith('http') ? 'noopener noreferrer' : undefined}
                        className="text-sm font-semibold text-[#C4B5FD] hover:text-white transition-colors whitespace-nowrap"
                      >
                        {item.href.startsWith('tel:')
                          ? 'اتصال مباشر'
                          : item.href.startsWith('mailto:')
                          ? 'إرسال رسالة'
                          : 'فتح الرابط'}
                      </a>
                      {item.copyValue && (
                        <button
                          type="button"
                          onClick={() => handleCopy(item.copyValue || '', item.id)}
                          className="text-xs text-[#A69EC0] hover:text-white transition-colors mr-auto whitespace-nowrap"
                        >
                          {copiedKey === item.id ? 'تم النسخ' : 'نسخ الرقم'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-[#241D3A] bg-[#0A0810]">
        <div className="max-w-6xl mx-auto px-5 sm:px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-[#A69EC0]">
          <div className="flex items-center gap-3">
            <BrandLogo className="w-7 h-7 rounded-md" alt={activeSettings.appName} />
            <span dir="ltr" className="font-bold text-white">
              {activeSettings.appName}
            </span>
            <span aria-hidden="true">·</span>
            <span>© 2026</span>
          </div>

          <div className="flex items-center gap-6">
            <a href="#releases" className="hover:text-white transition-colors whitespace-nowrap">
              الإصدارات
            </a>
            <a href="#contact" className="hover:text-white transition-colors whitespace-nowrap">
              التواصل
            </a>
            <button
              type="button"
              onClick={onOpenAdmin}
              className="inline-flex items-center gap-1.5 text-[#A69EC0] hover:text-white transition-colors whitespace-nowrap"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>لوحة الإدارة</span>
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
