import { useCallback, useEffect, useState } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PublicPortal } from './components/PublicPortal';
import { AdminDashboard } from './components/admin/AdminDashboard';
import { fetchPublicPortal, trackPublicDownload } from './lib/apiClient';
import { sanitizeHref } from './lib/validation';
import { ADMIN_ROUTE_SLUG, type ReleaseRecord, type SiteSettings } from './types';

function isAdminRoute(): boolean {
  const path = window.location.pathname.replace(/\/+$/, '').toLowerCase();
  const hash = window.location.hash.replace(/^#\/?/, '').toLowerCase();
  return path === `/${ADMIN_ROUTE_SLUG}` || hash === ADMIN_ROUTE_SLUG;
}

export default function App() {
  const [view, setView] = useState<'public' | 'admin'>(() =>
    isAdminRoute() ? 'admin' : 'public'
  );

  const [releases, setReleases] = useState<ReleaseRecord[]>([]);
  const [settings, setSettings] = useState<SiteSettings | null>(null);
  const [stats, setStats] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const syncRoute = () => {
      setView(isAdminRoute() ? 'admin' : 'public');
    };
    window.addEventListener('hashchange', syncRoute);
    window.addEventListener('popstate', syncRoute);
    return () => {
      window.removeEventListener('hashchange', syncRoute);
      window.removeEventListener('popstate', syncRoute);
    };
  }, []);

  const loadPublicData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchPublicPortal();
      setReleases(data.releases);
      setSettings(data.settings);
      setStats(data.stats);
    } catch {
      setError('تعذر تحميل بيانات التطبيق حالياً. يرجى إعادة المحاولة.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPublicData();
  }, [loadPublicData]);

  const handleBackToSite = () => {
    window.history.pushState({}, '', '/');
    setView('public');
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleDownload = (release: ReleaseRecord) => {
    const safeUrl = sanitizeHref(release.downloadUrl);
    if (safeUrl === '#') return;

    setStats((prev) => ({
      ...prev,
      [release.id]: (prev[release.id] ?? 0) + 1,
    }));
    void trackPublicDownload(release.id).then((updatedCount) => {
      if (typeof updatedCount === 'number') {
        setStats((prev) => ({ ...prev, [release.id]: updatedCount }));
      }
    });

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
          onBackToSite={handleBackToSite}
          onPublicDataChanged={loadPublicData}
        />
      ) : (
        <PublicPortal
          releases={Array.isArray(releases) ? releases : []}
          settings={settings}
          stats={stats && typeof stats === 'object' ? stats : {}}
          loading={loading}
          error={error}
          onRetry={loadPublicData}
          onDownload={handleDownload}
        />
      )}
    </ErrorBoundary>
  );
}
