import { useEffect, useState } from 'react';
import type { Language } from './api/types';
import { ReviewPage } from './pages/ReviewPage';
import { LessonImportsPage } from './pages/LessonImportsPage';
import { TodayPage } from './pages/TodayPage';

type Session = { language: Language; total: number } | null;
type View = 'today' | 'imports';

export default function App() {
  const [session, setSession] = useState<Session>(null);
  const [view, setView] = useState<View>('today');
  const [authRequired, setAuthRequired] = useState(false);
  useEffect(() => {
    const requireAuth = () => setAuthRequired(true);
    window.addEventListener('language-trainer:auth-required', requireAuth);
    return () => window.removeEventListener('language-trainer:auth-required', requireAuth);
  }, []);
  return (
    <div className="app-shell">
      <div className="app-background" aria-hidden="true" />
      <div className="app-overlay" aria-hidden="true" />
      <div className="app-content">
        {authRequired ? (
          <main className="today shell-page">
            <h1>Требуется авторизация</h1>
            <p>Сессия закончилась. Войдите, чтобы продолжить.</p>
            <a href="/login">Перейти к входу</a>
          </main>
        ) : session ? (
          <ReviewPage language={session.language} initialTotal={session.total} onExit={() => setSession(null)} />
        ) : view === 'imports' ? (
          <LessonImportsPage onBack={() => setView('today')} />
        ) : (
          <TodayPage
            onImport={() => setView('imports')}
            onStart={(language, total) => setSession({ language, total })}
          />
        )}
      </div>
    </div>
  );
}
