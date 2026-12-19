import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PublicPortal } from './components/PublicPortal';
import { AdminDashboard } from './components/admin/AdminDashboard';
import { auth, isQuotaExceededError } from './lib/firebase';
import {
  fetchDownloadStats,
  fetchPublicReleases,
  fetchSiteSettings,
  trackReleaseDownload,
} from './lib/dataService';
import { sanitizeHref } from './lib/validation';
import type { ReleaseRecord, SiteSettings } from './types';

function shouldStartInAdminView(): boolean {
  return window.location.hash === '#admin' || window.location.pathname === '/admin';
}

export default function App() {
  const [view, setView] = useState<'public' | 'admin'>(() =>
    shouldStartInAdminView() ? 'admin' : 'public'
  );
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [releases, setReleases] = useState<ReleaseRecord[]>([]);
  const [settings, setSettings] = useState<SiteSettings | null>(null);
  const [stats, setStats] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    const handleHashChange = () => {
      setView(shouldStartInAdminView() ? 'admin' : 'public');
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const loadPublicData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [rels, siteSet, dlStats] = await Promise.all([
        fetchPublicReleases(),
        fetchSiteSettings(),
        fetchDownloadStats(),
      ]);
      setReleases(rels);
      setSettings(siteSet);
      setStats(dlStats);
    } catch (err) {
      if (isQuotaExceededError(err)) {
        setError('تم الوصول مؤقتاً إلى الحد اليومي لقراءة البيانات. يرجى المحاولة لاحقاً.');
      } else {
        setError('تعذر تحميل بيانات التطبيق حالياً. يرجى إعادة المحاولة.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authReady) {
      void loadPublicData();
    }
  }, [authReady, loadPublicData]);

  const handleOpenAdmin = () => {
    window.location.hash = 'admin';
    setView('admin');
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleBackToSite = () => {
    if (window.location.hash === '#admin') {
      window.location.hash = '';
    }
    setView('public');
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleDownload = (release: ReleaseRecord) => {
    const safeUrl = sanitizeHref(release.downloadUrl);
    if (safeUrl === '#') return;

    // Optimistic UI update + isolated Firestore increment
    setStats((prev) => ({
      ...prev,
      [release.id]: (prev[release.id] ?? 0) + 1,
    }));
    void trackReleaseDownload(release.id);

    // Safe anchor click (avoids window.open popup blocking inside iframe)
    const link = document.createElement('a');
    link.href = safeUrl;
    if (safeUrl.startsWith('/api/downloads/')) {
      link.setAttribute('download', `IDLEB-GAME-${release.version}.apk`);
    } else {
      link.setAttribute('target', '_blank');
      link.setAttribute('rel', 'noopener noreferrer');
    }
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <ErrorBoundary>
      {view === 'admin' ? (
        <AdminDashboard
          user={user}
          authReady={authReady}
          onBackToSite={handleBackToSite}
          onPublicDataChanged={loadPublicData}
        />
      ) : (
        <PublicPortal
          releases={releases}
          settings={settings}
          stats={stats}
          loading={loading}
          error={error}
          onRetry={loadPublicData}
          onDownload={handleDownload}
          onOpenAdmin={handleOpenAdmin}
        />
      )}
    </ErrorBoundary>
  );
}
