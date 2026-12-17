import type { Language } from '../types';
import { getTranslations } from '../i18n';

interface TopNavProps {
  lang: Language;
  activeRoute: 'register' | 'admin';
  onNavigate: (route: 'register' | 'admin') => void;
}

export function TopNav({ lang, activeRoute, onNavigate }: TopNavProps) {
  const t = getTranslations(lang);

  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200 no-print">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4 sm:gap-8">
        {/* Brand Wordmark */}
        <button
          type="button"
          onClick={() => onNavigate('register')}
          className="flex items-center gap-2.5 text-slate-900 font-bold text-base sm:text-lg tracking-tight whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 rounded"
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
            className="text-teal-700 shrink-0"
          >
            <rect x="2" y="2" width="20" height="20" rx="5" stroke="currentColor" strokeWidth="1.75" />
            <path d="M12 7V17M7 12H17" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
          <span>{t.brandName}</span>
        </button>

        {/* Clean single-line text navigation links */}
        <nav className="flex items-center gap-5 sm:gap-8 text-sm font-medium">
          <button
            type="button"
            onClick={() => onNavigate('register')}
            className={`min-h-[40px] flex items-center whitespace-nowrap shrink-0 border-b-2 transition-colors ${
              activeRoute === 'register'
                ? 'border-teal-700 text-teal-800'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.navRegister}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('admin')}
            className={`min-h-[40px] flex items-center whitespace-nowrap shrink-0 border-b-2 transition-colors ${
              activeRoute === 'admin'
                ? 'border-teal-700 text-teal-800'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.navAdmin}
          </button>
        </nav>
      </div>
    </header>
  );
}
