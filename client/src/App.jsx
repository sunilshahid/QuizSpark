import React, { useEffect, useState } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { api, getLearnerToken } from './api';
import Navbar from './components/Navbar';
import OnboardingModal from './components/OnboardingModal';
import ProfileModal from './components/ProfileModal';
import StudyPage from './pages/StudyPage';
import ProgressPage from './pages/ProgressPage';
import AdminLoginPage from './pages/AdminLoginPage';
import AdminDashboardPage from './pages/AdminDashboardPage';

export default function App() {
  const { pathname } = useLocation();
  const [learner, setLearner] = useState(null);
  const [learnerChecked, setLearnerChecked] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showSwitchModal, setShowSwitchModal] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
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
  const isAdminDashboard = isAdminRoute && pathname !== '/admin/login';
  const hideChrome = (focusMode && pathname === '/') || isAdminDashboard;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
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
            path="/"
            element={
              <StudyPage
                learner={learner}
                onUpdateLearner={setLearner}
                onFocusModeChange={setFocusMode}
              />
            }
          />
          <Route path="/test" element={<Navigate to="/" replace />} />
          <Route path="/progress" element={<ProgressPage learner={learner} />} />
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
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>

      {learnerChecked && !learner && !isAdminRoute && (
        <OnboardingModal onComplete={(l) => setLearner(l)} />
      )}

      {showProfileModal && learner && (
        <ProfileModal
          learner={learner}
          onUpdated={(updated) => setLearner(updated)}
          onClose={() => setShowProfileModal(false)}
          onSwitchUser={() => {
            setShowProfileModal(false);
            setShowSwitchModal(true);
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
