import { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  Eye,
  EyeOff,
  FileText,
  History,
  Lock,
  LogOut,
  Package,
  RefreshCw,
  Settings,
  Shield,
} from 'lucide-react';
import { BrandLogo } from '../BrandLogo';
import { ReleasesTab } from './ReleasesTab';
import { SettingsTab } from './SettingsTab';
import { SecurityTab } from './SecurityTab';
import { AuditLogTab } from './AuditLogTab';
import {
  fetchAdminAuthState,
  fetchAdminDashboard,
  loginAdmin,
  logoutAdmin,
  setupAdminAccount,
} from '../../lib/apiClient';
import type {
  AuditLogRecord,
  ReleaseRecord,
  ServerUploadedFile,
  SiteSettings,
} from '../../types';

interface AdminDashboardProps {
  onBackToSite: () => void;
  onPublicDataChanged: () => Promise<void>;
}

type AdminTab = 'releases' | 'settings' | 'security' | 'audit';

export function AdminDashboard({
  onBackToSite,
  onPublicDataChanged,
}: AdminDashboardProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('releases');

  // Auth state (Bearer session token lives strictly in React memory)
  const [authMode, setAuthMode] = useState<'loading' | 'setup' | 'login' | 'env' | 'offline'>('loading');
  const [offlineMessage, setOfflineMessage] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [username, setUsername] = useState<string>('');
  const [sessionMode, setSessionMode] = useState<'env' | 'store'>('store');

  // Login / Setup form inputs
  const [inputUsername, setInputUsername] = useState('');
  const [inputPassword, setInputPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submittingAuth, setSubmittingAuth] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Dashboard data
  const [releases, setReleases] = useState<ReleaseRecord[]>([]);
  const [settings, setSettings] = useState<SiteSettings | null>(null);
  const [stats, setStats] = useState<Record<string, number>>({});
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [serverFiles, setServerFiles] = useState<ServerUploadedFile[]>([]);
  const [loadingData, setLoadingData] = useState(false);

  const loadAuthState = useCallback(async () => {
    try {
      const state = await fetchAdminAuthState();
      setAuthMode(state.mode);
      setOfflineMessage(state.message || null);
    } catch {
      setAuthMode('offline');
      setOfflineMessage('تعذر الاتصال بالخادم الخلفي (/api).');
    }
  }, []);

  useEffect(() => {
    void loadAuthState();
  }, [loadAuthState]);

  const handleUnauthorized = useCallback(() => {
    setToken(null);
    setUsername('');
    setReleases([]);
    setLogs([]);
    setServerFiles([]);
    setAuthError('انتهت صلاحية الجلسة. يرجى تسجيل الدخول مرة أخرى.');
    void loadAuthState();
  }, [loadAuthState]);

  const loadDashboardData = useCallback(
    async (activeToken: string) => {
      setLoadingData(true);
      try {
        const data = await fetchAdminDashboard(activeToken);
        setUsername(data.username);
        setSessionMode(data.authMode);
        setReleases(data.releases);
        setSettings(data.settings);
        setStats(data.stats);
        setLogs(data.auditLogs);
        setServerFiles(data.serverFiles);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('انتهت صلاحية الجلسة') || msg.includes('يلزم تسجيل الدخول')) {
          handleUnauthorized();
        }
      } finally {
        setLoadingData(false);
      }
    },
    [handleUnauthorized]
  );

  const handleRefresh = useCallback(async () => {
    if (!token) return;
    await Promise.all([loadDashboardData(token), onPublicDataChanged()]);
  }, [token, loadDashboardData, onPublicDataChanged]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);

    const cleanUser = inputUsername.trim();
    if (!cleanUser || !inputPassword) {
      setAuthError('يرجى إدخال اسم المستخدم وكلمة المرور.');
      return;
    }

    if (authMode === 'setup') {
      if (cleanUser.length < 3) {
        setAuthError('اسم المستخدم يجب أن يكون 3 أحرف على الأقل.');
        return;
      }
      if (inputPassword.length < 8) {
        setAuthError('كلمة المرور يجب أن تكون 8 أحرف على الأقل.');
        return;
      }
      if (inputPassword !== confirmPassword) {
        setAuthError('كلمتا المرور غير متطابقتين.');
        return;
      }
    }

    setSubmittingAuth(true);
    try {
      const session =
        authMode === 'setup'
          ? await setupAdminAccount(cleanUser, inputPassword)
          : await loginAdmin(cleanUser, inputPassword);

      setToken(session.token);
      setUsername(session.username);
      setSessionMode(session.mode);
      setInputPassword('');
      setConfirmPassword('');
      await loadDashboardData(session.token);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'فشل التحقق من بيانات الدخول.');
    } finally {
      setSubmittingAuth(false);
    }
  };

  const handleSignOut = async () => {
    if (token) {
      await logoutAdmin(token);
    }
    setToken(null);
    setUsername('');
    setInputPassword('');
    setAuthError(null);
    setReleases([]);
    setLogs([]);
    setServerFiles([]);
    await loadAuthState();
  };

  const handleTokenRotated = (nextToken: string, nextUsername: string) => {
    setToken(nextToken);
    setUsername(nextUsername);
  };

  if (authMode === 'loading') {
    return (
      <div
        dir="rtl"
        className="min-h-screen bg-[#0A0810] text-white flex items-center justify-center p-6"
      >
        <div className="text-center space-y-4">
          <BrandLogo className="w-14 h-14 rounded-xl mx-auto" alt="IDLEB GAME" />
          <p className="text-sm text-[#A69EC0]">جاري التحقق من حالة الأمان...</p>
        </div>
      </div>
    );
  }

  if (!token && authMode === 'offline') {
    return (
      <div
        dir="rtl"
        className="min-h-screen bg-[#0A0810] text-white flex items-center justify-center p-6"
      >
        <div className="max-w-lg w-full rounded-2xl bg-[#13101E] border border-[#4A1C28] p-8 space-y-5">
          <div className="flex items-center gap-3.5">
            <BrandLogo className="w-12 h-12 rounded-xl" alt="IDLEB GAME" />
            <div>
              <h1 className="text-xl font-bold text-white">يلزم ربط الخادم على Cloudflare</h1>
              <p className="text-xs text-[#FCA5A5]">لوحة الإدارة لا تعمل على الاستضافة الثابتة وحدها</p>
            </div>
          </div>

          <p className="text-sm text-[#E5E0F2] leading-relaxed">
            {offlineMessage || 'تعذر الوصول إلى مسار الخادم الخلفي (/api) أو قاعدة البيانات.'}
          </p>

          <ul className="space-y-2 text-xs text-[#A69EC0] leading-relaxed list-disc pr-5">
            <li>
              تأكد من ربط المشروع في Cloudflare عبر ملف <span dir="ltr" className="font-mono text-[#C4B5FD]">wrangler.jsonc</span> لتفعيل <span dir="ltr" className="font-mono text-[#C4B5FD]">worker.ts</span>.
            </li>
            <li>
              اربط مساحة تخزين <span dir="ltr" className="font-mono text-[#C4B5FD]">KV Namespace</span> باسم <span dir="ltr" className="font-mono text-[#C4B5FD]">IDLEB_KV</span> لحفظ الإصدارات وروابط التواصل.
            </li>
            <li>
              أضف المتغيرات <span dir="ltr" className="font-mono text-[#C4B5FD]">ADMIN_USERNAME</span> و <span dir="ltr" className="font-mono text-[#C4B5FD]">ADMIN_PASSWORD</span> كـ Secrets داخل إعدادات Cloudflare.
            </li>
          </ul>

          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="button"
              onClick={() => void loadAuthState()}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg bg-[#5D10D6] hover:bg-[#7228EA] text-white transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              <span>إعادة الفحص</span>
            </button>
            <button
              type="button"
              onClick={onBackToSite}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg border border-[#241D3A] text-[#A69EC0] hover:text-white transition-colors"
            >
              <ArrowRight className="w-4 h-4" />
              <span>العودة إلى الموقع الرئيسي</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // First-Run Setup or Login Gate (Username + Password only — zero Google Auth)
  if (!token) {
    const isSetup = authMode === 'setup';

    return (
      <div
        dir="rtl"
        className="min-h-screen bg-[#0A0810] text-white flex items-center justify-center p-6"
      >
        <div className="max-w-md w-full rounded-2xl bg-[#13101E] border border-[#241D3A] p-8 space-y-6">
          <div className="flex items-center gap-3.5">
            <BrandLogo className="w-12 h-12 rounded-xl" alt="IDLEB GAME" />
            <div>
              <h1 className="text-xl font-bold text-white">
                {isSetup ? 'إعداد حساب المدير لأول مرة' : 'تسجيل دخول المدير'}
              </h1>
              <p className="text-xs text-[#A69EC0]">
                {isSetup
                  ? 'عيّن اسم المستخدم وكلمة المرور لقفل لوحة الإدارة فوراً'
                  : 'لوحة إدارة IDLEB GAME محمية باسم مستخدم وكلمة مرور'}
              </p>
            </div>
          </div>

          {isSetup && (
            <p className="text-sm text-[#C4B5FD] leading-relaxed bg-[#1A1230] border border-[#342161] rounded-lg px-4 py-3">
              هذه الصفحة تظهر لمرة واحدة فقط قبل تعيين بيانات المدير. بمجرد الحفظ يتم إغلاقها نهائياً وتُشفّر كلمة المرور على الخادم.
            </p>
          )}

          {authError && (
            <div className="px-4 py-3 rounded-lg bg-[#2A1219] border border-[#5C1F2F] text-sm text-[#FCA5A5]">
              {authError}
            </div>
          )}

          <form onSubmit={handleAuthSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="admin-username"
                className="block text-sm font-medium text-[#E5E0F2] mb-1.5"
              >
                اسم المستخدم
              </label>
              <input
                id="admin-username"
                type="text"
                dir="ltr"
                required
                autoComplete="username"
                value={inputUsername}
                onChange={(e) => setInputUsername(e.target.value)}
                placeholder="admin"
                className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg bg-[#0A0810] border border-[#241D3A] text-white placeholder-[#6D6485] focus:outline-none focus:border-[#7228EA]"
              />
            </div>

            <div>
              <label
                htmlFor="admin-password"
                className="block text-sm font-medium text-[#E5E0F2] mb-1.5"
              >
                {isSetup ? 'كلمة المرور (8 أحرف على الأقل)' : 'كلمة المرور'}
              </label>
              <div className="relative">
                <input
                  id="admin-password"
                  type={showPassword ? 'text' : 'password'}
                  dir="ltr"
                  required
                  minLength={isSetup ? 8 : 1}
                  autoComplete={isSetup ? 'new-password' : 'current-password'}
                  value={inputPassword}
                  onChange={(e) => setInputPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-11 pr-3.5 py-2.5 text-sm font-mono rounded-lg bg-[#0A0810] border border-[#241D3A] text-white placeholder-[#6D6485] focus:outline-none focus:border-[#7228EA]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-[#A69EC0] hover:text-white"
                  aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {isSetup && (
              <div>
                <label
                  htmlFor="admin-password-confirm"
                  className="block text-sm font-medium text-[#E5E0F2] mb-1.5"
                >
                  تأكيد كلمة المرور
                </label>
                <input
                  id="admin-password-confirm"
                  type={showPassword ? 'text' : 'password'}
                  dir="ltr"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg bg-[#0A0810] border border-[#241D3A] text-white placeholder-[#6D6485] focus:outline-none focus:border-[#7228EA]"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={submittingAuth}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold rounded-lg bg-[#5D10D6] hover:bg-[#7228EA] disabled:opacity-60 text-white transition-colors"
            >
              <Lock className="w-4 h-4" />
              <span>
                {submittingAuth
                  ? 'جاري التحقق...'
                  : isSetup
                  ? 'حفظ وقفل لوحة الإدارة'
                  : 'دخول إلى لوحة الإدارة'}
              </span>
            </button>
          </form>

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
    );
  }

  const navItems: { id: AdminTab; label: string; icon: typeof Package }[] = [
    { id: 'releases', label: 'الإصدارات والتحديثات', icon: Package },
    { id: 'settings', label: 'قنوات التواصل', icon: Settings },
    { id: 'security', label: 'الأمان وبيانات الدخول', icon: Shield },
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
            <p className="text-xs text-[#A69EC0] mb-0.5">مدير النظام</p>
            <p dir="ltr" className="text-xs font-mono text-white truncate text-right">
              {username}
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
              token={token}
              releases={releases}
              stats={stats}
              onRefresh={handleRefresh}
              onUnauthorized={handleUnauthorized}
            />
          )}
          {activeTab === 'settings' && (
            <SettingsTab
              token={token}
              settings={settings}
              onRefresh={handleRefresh}
              onUnauthorized={handleUnauthorized}
            />
          )}
          {activeTab === 'security' && (
            <SecurityTab
              token={token}
              username={username}
              authMode={sessionMode}
              serverFiles={serverFiles}
              onTokenRotated={handleTokenRotated}
              onRefresh={handleRefresh}
              onUnauthorized={handleUnauthorized}
            />
          )}
          {activeTab === 'audit' && <AuditLogTab logs={logs} />}
        </main>
      </div>
    </div>
  );
}
