import { useCallback, useEffect, useState } from 'react';
import { signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  ArrowRight,
  FileText,
  History,
  LogOut,
  Package,
  RefreshCw,
  Settings,
  Shield,
  ShieldAlert,
} from 'lucide-react';
import { BrandLogo } from '../BrandLogo';
import { ReleasesTab } from './ReleasesTab';
import { SettingsTab } from './SettingsTab';
import { SecurityTab } from './SecurityTab';
import { AuditLogTab } from './AuditLogTab';
import { auth, googleProvider } from '../../lib/firebase';
import {
  checkIsRegisteredAdmin,
  checkServerAdminStatus,
  fetchAdmins,
  fetchAllReleasesForAdmin,
  fetchAuditLogs,
  fetchDownloadStats,
  fetchSiteSettings,
  listServerUploads,
} from '../../lib/dataService';
import {
  OWNER_ADMIN_EMAIL,
  type AdminUserRecord,
  type AuditLogRecord,
  type ReleaseRecord,
  type ServerUploadedFile,
  type SiteSettings,
} from '../../types';

interface AdminDashboardProps {
  user: User | null;
  authReady: boolean;
  onBackToSite: () => void;
  onPublicDataChanged: () => Promise<void>;
}

type AdminTab = 'releases' | 'settings' | 'security' | 'audit';

export function AdminDashboard({
  user,
  authReady,
  onBackToSite,
  onPublicDataChanged,
}: AdminDashboardProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('releases');
  const [checkingRole, setCheckingRole] = useState(false);
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [canUseServerUpload, setCanUseServerUpload] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [releases, setReleases] = useState<ReleaseRecord[]>([]);
  const [settings, setSettings] = useState<SiteSettings | null>(null);
  const [stats, setStats] = useState<Record<string, number>>({});
  const [admins, setAdmins] = useState<AdminUserRecord[]>([]);
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [serverFiles, setServerFiles] = useState<ServerUploadedFile[]>([]);
  const [loadingData, setLoadingData] = useState(false);

  const isOwner =
    Boolean(user?.emailVerified) &&
    (user?.email || '').toLowerCase() === OWNER_ADMIN_EMAIL;

  const loadAdminData = useCallback(
    async (currentUser: User, serverAllowed: boolean) => {
      setLoadingData(true);
      try {
        const [rels, siteSet, dlStats, adminList, auditList, uploads] = await Promise.all([
          fetchAllReleasesForAdmin(),
          fetchSiteSettings(),
          fetchDownloadStats(),
          fetchAdmins(),
          fetchAuditLogs(),
          serverAllowed ? listServerUploads(currentUser).catch(() => []) : Promise.resolve([]),
        ]);
        setReleases(rels);
        setSettings(siteSet);
        setStats(dlStats);
        setAdmins(adminList);
        setLogs(auditList);
        setServerFiles(uploads);
      } catch (err) {
        console.error('Admin data load error:', err);
      } finally {
        setLoadingData(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setIsAuthorized(false);
      setCanUseServerUpload(false);
      return;
    }

    let cancelled = false;
    setCheckingRole(true);
    setAuthError(null);

    const verifyAccess = async () => {
      const ownerMatch =
        user.emailVerified && (user.email || '').toLowerCase() === OWNER_ADMIN_EMAIL;
      const registered = user.emailVerified ? await checkIsRegisteredAdmin(user.uid) : false;
      const allowed = ownerMatch || registered;
      const serverAllowed = allowed ? await checkServerAdminStatus(user) : false;

      if (cancelled) return;
      setIsAuthorized(allowed);
      setCanUseServerUpload(serverAllowed);
      setCheckingRole(false);

      if (allowed) {
        await loadAdminData(user, serverAllowed);
      }
    };

    void verifyAccess();

    return () => {
      cancelled = true;
    };
  }, [authReady, user, loadAdminData]);

  const handleRefresh = useCallback(async () => {
    if (!user || !isAuthorized) return;
    await Promise.all([loadAdminData(user, canUseServerUpload), onPublicDataChanged()]);
  }, [user, isAuthorized, canUseServerUpload, loadAdminData, onPublicDataChanged]);

  const handleSignIn = async () => {
    setAuthError(null);
    setSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      if (message.includes('popup-closed-by-user')) {
        setAuthError('تم إغلاق نافذة تسجيل الدخول قبل الإكمال.');
      } else {
        setAuthError('تعذر إتمام تسجيل الدخول عبر Google. حاول مرة أخرى.');
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setIsAuthorized(false);
    setCanUseServerUpload(false);
    setReleases([]);
    setAdmins([]);
    setLogs([]);
    setServerFiles([]);
  };

  // Loading auth state
  if (!authReady || checkingRole) {
    return (
      <div
        dir="rtl"
        className="min-h-screen bg-[#0A0810] text-white flex items-center justify-center p-6"
      >
        <div className="text-center space-y-4">
          <BrandLogo className="w-14 h-14 rounded-xl mx-auto" alt="IDLEB GAME" />
          <p className="text-sm text-[#A69EC0]">جاري التحقق من الجلسة والصلاحيات...</p>
        </div>
      </div>
    );
  }

  // Unauthenticated Gate
  if (!user) {
    return (
      <div
        dir="rtl"
        className="min-h-screen bg-[#0A0810] text-white flex items-center justify-center p-6"
      >
        <div className="max-w-md w-full rounded-2xl bg-[#13101E] border border-[#241D3A] p-8 space-y-6">
          <div className="flex items-center gap-3.5">
            <BrandLogo className="w-12 h-12 rounded-xl" alt="IDLEB GAME" />
            <div>
              <h1 className="text-xl font-bold text-white">لوحة إدارة IDLEB GAME</h1>
              <p className="text-xs text-[#A69EC0]">منطقة محمية ومخصصة للمدير المعتمد فقط</p>
            </div>
          </div>

          <p className="text-sm text-[#A69EC0] leading-relaxed">
            لضمان أعلى مستوى من الأمان ضد الاختراق، لا تستخدم هذه اللوحة كلمات مرور ثابتة أو رموزاً محفوظة محلياً. يتم الدخول حصراً عبر حساب Google الموثّق والمصرّح له.
          </p>

          {authError && (
            <div className="px-4 py-3 rounded-lg bg-[#2A1219] border border-[#5C1F2F] text-sm text-[#FCA5A5]">
              {authError}
            </div>
          )}

          <div className="space-y-3">
            <button
              type="button"
              disabled={signingIn}
              onClick={handleSignIn}
              className="w-full inline-flex items-center justify-center gap-2.5 px-5 py-3 text-sm font-semibold rounded-lg bg-[#5D10D6] hover:bg-[#7228EA] disabled:opacity-60 text-white transition-colors"
            >
              <Shield className="w-4 h-4" />
              <span>{signingIn ? 'جاري التحقق...' : 'تسجيل الدخول الآمن عبر Google'}</span>
            </button>

            <button
              type="button"
              onClick={onBackToSite}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg border border-[#241D3A] text-[#A69EC0] hover:text-white transition-colors"
            >
              <ArrowRight className="w-4 h-4" />
              <span>العودة إلى الموقع الرئيسي</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Signed in but unauthorized account
  if (!isAuthorized) {
    return (
      <div
        dir="rtl"
        className="min-h-screen bg-[#0A0810] text-white flex items-center justify-center p-6"
      >
        <div className="max-w-md w-full rounded-2xl bg-[#13101E] border border-[#4A1C28] p-8 space-y-5 text-center">
          <ShieldAlert className="w-11 h-11 text-[#FCA5A5] mx-auto" />
          <h1 className="text-xl font-bold text-white">وصول مرفوض</h1>
          <p className="text-sm text-[#A69EC0] leading-relaxed">
            الحساب الحالي{' '}
            <span dir="ltr" className="font-mono text-white">
              {user.email}
            </span>{' '}
            غير مصرح له بالدخول إلى لوحة إدارة IDLEB GAME.
          </p>
          <p className="text-xs text-[#A69EC0]">
            معرف UID: <span dir="ltr" className="font-mono">{user.uid}</span>
          </p>
          <div className="flex flex-col gap-3 pt-2">
            <button
              type="button"
              onClick={handleSignOut}
              className="w-full px-5 py-2.5 text-sm font-semibold rounded-lg bg-[#5D10D6] hover:bg-[#7228EA] text-white transition-colors"
            >
              تسجيل الخروج وتبديل الحساب
            </button>
            <button
              type="button"
              onClick={onBackToSite}
              className="w-full px-5 py-2.5 text-sm font-medium rounded-lg border border-[#241D3A] text-[#A69EC0] hover:text-white transition-colors"
            >
              العودة إلى الموقع الرئيسي
            </button>
          </div>
        </div>
      </div>
    );
  }

  const navItems: { id: AdminTab; label: string; icon: typeof Package }[] = [
    { id: 'releases', label: 'الإصدارات والتحديثات', icon: Package },
    { id: 'settings', label: 'قنوات التواصل', icon: Settings },
    { id: 'security', label: 'الأمان والمديرون', icon: Shield },
    { id: 'audit', label: 'سجل النشاطات', icon: History },
  ];

  return (
    <div dir="rtl" className="min-h-screen bg-[#0A0810] text-white flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside className="lg:w-64 lg:shrink-0 border-b lg:border-b-0 lg:border-l border-[#241D3A] bg-[#0F0C18] flex flex-col">
        <div className="px-5 h-16 flex items-center justify-between border-b border-[#241D3A]">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandLogo className="w-8 h-8 rounded-lg" alt="IDLEB GAME" />
            <span className="text-sm font-bold text-white whitespace-nowrap truncate">
              إدارة التطبيق
            </span>
          </div>
          <button
            type="button"
            onClick={onBackToSite}
            className="text-xs text-[#C4B5FD] hover:text-white whitespace-nowrap"
          >
            الموقع
          </button>
        </div>

        <nav className="p-3 flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 text-right ${
                  active
                    ? 'bg-[#5D10D6] text-white'
                    : 'text-[#A69EC0] hover:text-white hover:bg-[#1A1529]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="hidden lg:block mt-auto p-4 border-t border-[#241D3A] space-y-3">
          <div className="min-w-0">
            <p className="text-xs text-[#A69EC0] mb-0.5">{isOwner ? 'المالك الرئيسي' : 'مدير'}</p>
            <p dir="ltr" className="text-xs font-mono text-white truncate text-right">
              {user.email}
            </p>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-[#A69EC0] hover:text-white border border-[#241D3A] hover:border-[#4B00B5] rounded-lg transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 px-5 sm:px-8 border-b border-[#241D3A] bg-[#0A0810] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-sm text-[#A69EC0] truncate">
            <FileText className="w-4 h-4 shrink-0 text-[#C4B5FD]" />
            <span>لوحة الإدارة</span>
            <span aria-hidden="true">/</span>
            <span className="text-white font-semibold truncate">
              {navItems.find((n) => n.id === activeTab)?.label}
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleRefresh}
              disabled={loadingData}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#A69EC0] hover:text-white border border-[#241D3A] rounded-lg transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
              <span>تحديث</span>
            </button>

            <button
              type="button"
              onClick={handleSignOut}
              className="lg:hidden inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#A69EC0] hover:text-white border border-[#241D3A] rounded-lg transition-colors whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>خروج</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-5 sm:p-8 max-w-5xl w-full">
          {activeTab === 'releases' && (
            <ReleasesTab
              user={user}
              releases={releases}
              stats={stats}
              canUploadToServer={canUseServerUpload}
              onRefresh={handleRefresh}
            />
          )}
          {activeTab === 'settings' && (
            <SettingsTab user={user} settings={settings} onRefresh={handleRefresh} />
          )}
          {activeTab === 'security' && (
            <SecurityTab
              user={user}
              isOwner={isOwner}
              admins={admins}
              serverFiles={serverFiles}
              canManageServerFiles={canUseServerUpload}
              onRefresh={handleRefresh}
            />
          )}
          {activeTab === 'audit' && <AuditLogTab logs={logs} />}
        </main>
      </div>
    </div>
  );
}
