import React, { useEffect, useRef, useState } from 'react';
import { Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import { api, getLearnerToken, setLearnerToken } from './api';
import Navbar from './components/Navbar';
import OnboardingModal from './components/OnboardingModal';
import ProfileModal from './components/ProfileModal';
import StudyPage from './pages/StudyPage';
import ProgressPage from './pages/ProgressPage';
import SparklyPage from './pages/SparklyPage';
import AdminLoginPage from './pages/AdminLoginPage';
import AdminDashboardPage from './pages/AdminDashboardPage';

export default function App() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [learner, setLearner] = useState(null);
  const [learnerChecked, setLearnerChecked] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showSwitchModal, setShowSwitchModal] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const initialVersionRef = useRef(null);
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('mcq_theme') === 'dark');

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    localStorage.setItem('mcq_theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  useEffect(() => {
    if (pathname !== '/') {
      setFocusMode(false);
    }
  }, [pathname]);

  // Check server version periodically & on tab focus so students get notified when a new deployment lands
  useEffect(() => {
    async function checkVersion() {
      try {
        const res = await api.getHealth();
        if (!res?.version) return;
        if (!initialVersionRef.current) {
          initialVersionRef.current = res.version;
        } else if (initialVersionRef.current !== res.version) {
          setUpdateAvailable(true);
        }
      } catch {
        // Ignore transient network errors
      }
    }
    checkVersion();
    const interval = setInterval(checkVersion, 60000);
    const onFocus = () => checkVersion();
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  useEffect(() => {
    async function loadLearner() {
      if (!getLearnerToken()) {
        setLearnerChecked(true);
        return;
      }
      try {
        const { learner: existing } = await api.getCurrentLearner();
        setLearner(existing);
      } catch {
        // Token invalid; prompt onboarding
      } finally {
        setLearnerChecked(true);
      }
    }
    loadLearner();
  }, []);

  const isAdminRoute = pathname.startsWith('/admin');
  const isLoginRoute = pathname === '/login';
  const isSparklyRoute = pathname === '/sparkly';
  const isAdminDashboard = isAdminRoute && pathname !== '/admin/login';
  const hideChrome = (focusMode && pathname === '/') || isAdminDashboard || isLoginRoute || isSparklyRoute;

  // Prevent flashing app background before auth check finishes on protected student routes
  if (!learnerChecked && !isAdminRoute && !isLoginRoute) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-500">
        <div className="flex items-center gap-2.5 text-sm font-semibold">
          <img src="/favicon.svg" alt="QuizSpark" className="h-8 w-8 rounded-xl animate-pulse" />
          <span>Loading QuizSpark...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {updateAvailable && !hideChrome && (
        <div className="bg-indigo-600 text-white px-4 py-2 text-xs sm:text-sm font-semibold flex items-center justify-center gap-3">
          <span>A new QuizSpark update is live!</span>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center gap-1 rounded-lg bg-white text-indigo-700 px-2.5 py-1 text-xs font-extrabold hover:bg-indigo-50 transition"
          >
            <RefreshCw className="w-3.5 h-3.5 shrink-0" />
            Refresh Now
          </button>
        </div>
      )}

      <Navbar
        learner={learner}
        onOpenProfile={() => setShowProfileModal(true)}
        darkMode={darkMode}
        onToggleDark={() => setDarkMode((d) => !d)}
        hideChrome={hideChrome}
      />

      <main
        className={`flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 ${
          hideChrome
            ? 'pt-3 sm:pt-5 pb-8'
            : isAdminRoute
            ? 'pt-5 sm:pt-7 pb-10'
            : 'pt-5 sm:pt-7 pb-safe-nav'
        }`}
      >
        <Routes>
          <Route
            path="/login"
            element={
              learner ? (
                <Navigate to="/" replace />
              ) : (
                <OnboardingModal
                  standalone
                  onComplete={(l) => {
                    setLearner(l);
                    navigate('/', { replace: true });
                  }}
                />
              )
            }
          />
          <Route
            path="/"
            element={
              !learner ? (
                <Navigate to="/login" replace />
              ) : (
                <StudyPage
                  learner={learner}
                  onUpdateLearner={setLearner}
                  onFocusModeChange={setFocusMode}
                />
              )
            }
          />
          <Route path="/test" element={<Navigate to="/" replace />} />
          <Route
            path="/sparkly"
            element={
              !learner ? (
                <Navigate to="/login" replace />
              ) : (
                <SparklyPage
                  learner={learner}
                  darkMode={darkMode}
                  onToggleDark={() => setDarkMode((d) => !d)}
                />
              )
            }
          />
          <Route
            path="/progress"
            element={!learner ? <Navigate to="/login" replace /> : <ProgressPage learner={learner} />}
          />
          <Route path="/admin/login" element={<AdminLoginPage />} />
          <Route
            path="/admin/*"
            element={
              <AdminDashboardPage
                darkMode={darkMode}
                onToggleDark={() => setDarkMode((d) => !d)}
              />
            }
          />
          <Route path="*" element={<Navigate to={learner ? '/' : '/login'} replace />} />
        </Routes>
      </main>



      {showProfileModal && learner && (
        <ProfileModal
          learner={learner}
          onUpdated={(updated) => setLearner(updated)}
          onClose={() => setShowProfileModal(false)}
          onSwitchUser={() => {
            setShowProfileModal(false);
            setShowSwitchModal(true);
          }}
          onLogout={() => {
            setLearnerToken('');
            setLearner(null);
            setShowProfileModal(false);
            navigate('/login', { replace: true });
          }}
        />
      )}

      {showSwitchModal && (
        <OnboardingModal
          allowCancel
          onCancel={() => setShowSwitchModal(false)}
          onComplete={(l) => {
            setLearner(l);
            setShowSwitchModal(false);
          }}
        />
      )}
    </div>
  );
}
