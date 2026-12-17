import { useEffect, useState } from 'react';
import { AdminDashboard } from './components/AdminDashboard';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PublicRegistrationView } from './components/PublicRegistrationView';
import { TopNav } from './components/TopNav';
import { getTranslations } from './i18n';
import type { Language } from './types';

export default function App() {
  const [lang, setLang] = useState<Language>(() => {
    try {
      const saved = window.localStorage.getItem('holoul_lang');
      return saved === 'ar' ? 'ar' : 'en';
    } catch {
      return 'en';
    }
  });

  const [route, setRoute] = useState<'register' | 'admin'>(() => {
    return window.location.hash === '#admin' ? 'admin' : 'register';
  });

  const t = getTranslations(lang);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    try {
      window.localStorage.setItem('holoul_lang', lang);
    } catch {
      // ignore storage failure
    }
  }, [lang]);

  useEffect(() => {
    function onHashChange() {
      setRoute(window.location.hash === '#admin' ? 'admin' : 'register');
    }
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  function handleNavigate(next: 'register' | 'admin') {
    setRoute(next);
    window.location.hash = next === 'admin' ? '#admin' : '';
  }

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
        <TopNav
          lang={lang}
          activeRoute={route}
          onNavigate={handleNavigate}
        />
        <div className="flex-1">
          {route === 'admin' ? (
            <AdminDashboard lang={lang} />
          ) : (
            <PublicRegistrationView lang={lang} />
          )}
        </div>
        <footer className="border-t border-slate-200 bg-white py-4 px-4 sm:px-6 text-xs text-slate-500 no-print">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
            <span>HOLOUL Company · Toukh Hospital Staff Onboarding</span>
            <div className="flex items-center gap-4">
              <span>HOLOUL HOSPITAL OPS Handover Portal</span>
              <button
                type="button"
                onClick={() => setLang((prev) => (prev === 'en' ? 'ar' : 'en'))}
                className="min-h-[36px] px-3 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-md transition-colors whitespace-nowrap"
              >
                {t.switchLang}
              </button>
            </div>
          </div>
        </footer>
      </div>
    </ErrorBoundary>
  );
}
