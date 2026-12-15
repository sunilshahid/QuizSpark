import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  FileText,
  Flame,
  FolderTree,
  Image as ImageIcon,
  LogOut,
  Menu,
  Moon,
  Paperclip,
  Pencil,
  Plus,
  PlusCircle,
  Save,
  Search,
  Send,
  Shield,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { api, getAdminToken, setAdminToken } from '../api';
import AiWorkspace from '../components/AiWorkspace';
import BooklyLmWorkspace from '../components/BooklyLmWorkspace';
import { computeCascadingOptions } from '../utils/cascadingFilters';

export default function AdminDashboardPage({ darkMode, onToggleDark }) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [admin, setAdmin] = useState(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [activeTab, setActiveTab] = useState('manual');
  const [lastNonAiTab, setLastNonAiTab] = useState('manual');
  const [menuOpen, setMenuOpen] = useState(false);
  const [meta, setMeta] = useState({
    books: [],
    units: [],
    chapters: [],
    topics: [],
    tags: ['Past Paper', 'General', 'Book Question'],
  });
  const [badgeCounts, setBadgeCounts] = useState({
    pending_support_requests: 0,
    pending_sparkly_requests: 0,
  });

  async function refreshMeta() {
    const m = await api.getMeta();
    setMeta(m);
  }

  async function refreshBadgeCounts() {
    try {
      const counts = await api.getAdminBadgeCounts();
      setBadgeCounts({
        pending_support_requests: Number(counts?.pending_support_requests || 0),
        pending_sparkly_requests: Number(counts?.pending_sparkly_requests || 0),
      });
    } catch {
      // Ignore transient polling errors or insufficient permissions
    }
  }

  useEffect(() => {
    if (!getAdminToken()) {
      navigate('/admin/login', { replace: true });
      return;
    }
    Promise.all([api.getAdminMe(), api.getMeta()])
      .then(([{ admin: me }, m]) => {
        setAdmin(me);
        setMeta(m);
        const allowedTabIds = new Set([
          (me.is_super_admin || me.can_use_ai) && 'ai',
          (me.is_super_admin || me.can_use_bookly_lm) && 'bookly_lm',
          (me.is_super_admin || me.can_upload) && 'manual',
          (me.is_super_admin || me.can_upload) && 'bulk',
          (me.is_super_admin || me.can_upload || me.can_manage_bank) && 'drafts',
          (me.is_super_admin || me.can_create_tests || me.can_view_test_results) && 'tests',
          (me.is_super_admin || me.can_manage_bank) && 'categories',
          (me.is_super_admin || me.can_manage_bank) && 'bank',
          (me.is_super_admin || me.can_view_data) && 'analytics',
          (me.is_super_admin || me.can_view_data) && 'requests',
          (me.is_super_admin || me.can_view_data) && 'sparkly',
          (me.is_super_admin || me.can_create_admin) && 'team',
        ].filter(Boolean));
        const urlTab = searchParams.get('tab');
        const defaultTab =
          (me.is_super_admin || me.can_upload) ? 'manual' :
          me.can_manage_bank ? 'drafts' :
          (me.can_create_tests || me.can_view_test_results) ? 'tests' :
          me.can_view_data ? 'analytics' :
          me.can_create_admin ? 'team' :
          (me.can_use_ai ? 'ai' : me.can_use_bookly_lm ? 'bookly_lm' : 'manual');
        const firstTab = urlTab && allowedTabIds.has(urlTab) ? urlTab : defaultTab;
        setActiveTab(firstTab);
        if (firstTab !== 'ai' && firstTab !== 'bookly_lm') setLastNonAiTab(firstTab);
      })
      .catch(() => {
        setAdminToken('');
        navigate('/admin/login', { replace: true });
      })
      .finally(() => setLoadingAuth(false));
  }, [navigate]);

  useEffect(() => {
    if (!menuOpen) return;
    const html = document.documentElement;
    const body = document.body;
    const prevHtml = html.style.overflow;
    const prevBody = body.style.overflow;
    const prevOverscroll = body.style.overscrollBehavior;
    html.style.overflow = 'hidden';
    body.style.overflow = 'hidden';
    body.style.overscrollBehavior = 'none';
    return () => {
      html.style.overflow = prevHtml;
      body.style.overflow = prevBody;
      body.style.overscrollBehavior = prevOverscroll;
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!admin || !(admin.is_super_admin || admin.can_view_data)) return;
    refreshBadgeCounts();
    const timer = setInterval(refreshBadgeCounts, 30000);
    const onFocus = () => refreshBadgeCounts();
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [admin]);

  function handleLogout() {
    setAdminToken('');
    navigate('/admin/login', { replace: true });
  }

  if (loadingAuth) {
    return <div className="p-8 text-center text-slate-500">Verifying admin session...</div>;
  }
  if (!admin) return null;

  const canUseAi = admin.is_super_admin || admin.can_use_ai;
  const canUseBooklyLm = admin.is_super_admin || admin.can_use_bookly_lm;
  const canUpload = admin.is_super_admin || admin.can_upload;
  const canManageBank = admin.is_super_admin || admin.can_manage_bank;
  const canCreateTests = admin.is_super_admin || admin.can_create_tests;
  const canViewTestResults = admin.is_super_admin || admin.can_view_test_results;
  const canViewData = admin.is_super_admin || admin.can_view_data;
  const canCreateAdmin = admin.is_super_admin || admin.can_create_admin;

  const tabs = [
    canUseAi && { id: 'ai', label: 'AI Assistant', icon: Sparkles },
    canUseBooklyLm && { id: 'bookly_lm', label: 'Bookly LM', icon: BookOpen },
    canUpload && { id: 'manual', label: 'Create MCQs', icon: PlusCircle },
    canUpload && { id: 'bulk', label: 'Bulk Import', icon: Upload },
    (canUpload || canManageBank) && { id: 'drafts', label: 'Drafts', icon: Save },
    (canCreateTests || canViewTestResults) && { id: 'tests', label: 'Published Tests', icon: ClipboardCheck },
    canManageBank && { id: 'categories', label: 'Categories & Tags', icon: FolderTree },
    canManageBank && { id: 'bank', label: 'Question Bank', icon: Database },
    canViewData && { id: 'analytics', label: 'Learner Data', icon: BarChart3 },
    canViewData && { id: 'requests', label: 'User Requests', icon: Bell, badge: badgeCounts.pending_support_requests || 0 },
    canViewData && { id: 'sparkly', label: 'Sparkly Portal', icon: Bot, badge: badgeCounts.pending_sparkly_requests || 0 },
    canCreateAdmin && { id: 'team', label: 'Admins & Roles', icon: Users },
  ].filter(Boolean);

  const totalPendingBadges = (badgeCounts.pending_support_requests || 0) + (badgeCounts.pending_sparkly_requests || 0);

  const currentTabObj = tabs.find((t) => t.id === activeTab) || tabs[0];
  const CurrentIcon = currentTabObj?.icon || Shield;

  function selectTab(id) {
    if (id !== 'ai' && id !== 'bookly_lm') setLastNonAiTab(id);
    setActiveTab(id);
    setMenuOpen(false);
    const next = new URLSearchParams();
    next.set('tab', id);
    setSearchParams(next, { replace: true });
  }

  // Full-screen Gemini-style AI Workspace (zero double-hamburger, zero nested card padding)
  if (activeTab === 'ai' && canUseAi) {
    return (
      <AiWorkspace
        admin={admin}
        darkMode={darkMode}
        onToggleDarkMode={onToggleDark}
        canManageBank={canManageBank}
        onSavedMcqs={refreshMeta}
        onExit={() => selectTab(lastNonAiTab || tabs.find((t) => t.id !== 'ai' && t.id !== 'bookly_lm')?.id || 'manual')}
      />
    );
  }

  // Full-screen Bookly LM Workspace (NotebookLM-style source RAG + continuous chat + inline MCQ pipeline)
  if (activeTab === 'bookly_lm' && canUseBooklyLm) {
    return (
      <BooklyLmWorkspace
        darkMode={darkMode}
        onToggleDarkMode={onToggleDark}
        canManageBank={canManageBank}
        onSavedMcqs={refreshMeta}
        onExit={() => selectTab(lastNonAiTab || tabs.find((t) => t.id !== 'ai' && t.id !== 'bookly_lm')?.id || 'manual')}
      />
    );
  }

  return (
    <>
      {/* Single Slim Sticky Admin Top Bar (replaces stacked global navbar + card) */}
      <header className="sticky top-0 z-30 -mx-4 sm:-mx-6 px-4 sm:px-6 -mt-3 sm:-mt-5 mb-4 sm:mb-5 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800/80">
        <div className="h-14 flex items-center justify-between gap-2">
          {/* Left: Hamburger (mobile/tablet) + Active Section Title OR Brand (desktop) */}
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-label="Open admin menu"
              className="relative lg:hidden shrink-0 h-9 w-9 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:border-indigo-400 transition"
            >
              <Menu className="w-5 h-5" />
              {totalPendingBadges > 0 && (
                <span className="absolute -top-1 -right-1 flex h-3 w-3">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-3 w-3 bg-rose-500 ring-2 ring-white dark:ring-slate-950" />
                </span>
              )}
            </button>
            <div className="lg:hidden flex items-center gap-1.5 min-w-0">
              <CurrentIcon className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <span className="font-bold text-sm text-slate-900 dark:text-white truncate">
                {currentTabObj?.label || 'Admin'}
              </span>
            </div>

            <div className="hidden lg:flex items-center gap-2.5">
              <img src="/favicon.svg" alt="QuizSpark" className="h-8 w-8 rounded-lg shadow-sm shrink-0" />
              <div className="leading-tight">
                <span className="font-extrabold text-base tracking-tight bg-gradient-to-r from-indigo-600 via-purple-600 to-sky-500 bg-clip-text text-transparent block">
                  QuizSpark Admin
                </span>
              </div>
            </div>
          </div>

          {/* Right: Compact Back Button + Theme Toggle */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => navigate('/')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:border-indigo-400 transition"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>Back</span>
            </button>
            {onToggleDark && (
              <button
                type="button"
                onClick={onToggleDark}
                aria-label="Toggle dark mode"
                className="h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Responsive Mobile & Tablet Slide-Over Hamburger Drawer (flush edge-to-edge, full dvh, scrollable) */}
      {menuOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm"
            onClick={() => setMenuOpen(false)}
          />
          <aside className="relative z-10 w-[min(17.5rem,80vw)] h-[100dvh] bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col shadow-2xl overflow-hidden">
            <div className="shrink-0 flex items-center justify-between gap-2 px-4 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="shrink-0 h-8 w-8 rounded-xl bg-indigo-100 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                  <Shield className="w-4 h-4" />
                </div>
                <div className="min-w-0 leading-tight">
                  <div className="font-bold text-sm text-slate-900 dark:text-white truncate">Admin Menu</div>
                  <div className="text-[11px] text-slate-500 truncate">{admin.name}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                aria-label="Close admin menu"
                className="shrink-0 p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <nav className="flex-1 min-h-0 px-3 py-3 space-y-1 overflow-y-auto overscroll-contain overscroll-contain">
              {tabs.map(({ id, label, icon: Icon, badge }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => selectTab(id)}
                  className={`w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${
                    activeTab === id
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="relative shrink-0">
                    <Icon className="w-4 h-4" />
                    {badge > 0 && (
                      <span className="absolute -top-1 -right-1 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-white dark:ring-slate-900" />
                    )}
                  </span>
                  <span className="truncate flex-1 text-left">{label}</span>
                  {badge > 0 && (
                    <span className="shrink-0 min-w-[1.25rem] h-5 px-1.5 rounded-full bg-rose-500 text-white text-[10px] font-extrabold inline-flex items-center justify-center shadow-sm">
                      {badge > 99 ? '99+' : badge}
                    </span>
                  )}
                </button>
              ))}
            </nav>

            <div className="shrink-0 p-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center justify-center gap-2 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 py-2.5 text-sm font-semibold text-rose-600 dark:text-rose-400"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                Sign Out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Desktop Layout (Sidebar + Content) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="hidden lg:flex lg:col-span-3 flex-col sticky top-20 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-4">
          <div className="flex items-center gap-2.5 pb-3 border-b border-slate-200 dark:border-slate-800">
            <div className="shrink-0 h-10 w-10 rounded-xl bg-indigo-100 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <Shield className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="font-bold text-sm text-slate-900 dark:text-white truncate">{admin.name}</div>
              <div className="text-xs text-slate-500 truncate">{admin.email}</div>
            </div>
          </div>

          <nav className="space-y-1.5">
            {tabs.map(({ id, label, icon: Icon, badge }) => (
              <button
                key={id}
                type="button"
                onClick={() => selectTab(id)}
                className={`w-full flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
                  activeTab === id
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span className="relative shrink-0">
                  <Icon className="w-4 h-4" />
                  {badge > 0 && (
                    <span className="absolute -top-1 -right-1 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-white dark:ring-slate-900" />
                  )}
                </span>
                <span className="truncate flex-1 text-left">{label}</span>
                {badge > 0 && (
                  <span className="shrink-0 min-w-[1.25rem] h-5 px-1.5 rounded-full bg-rose-500 text-white text-[10px] font-extrabold inline-flex items-center justify-center shadow-sm">
                    {badge > 99 ? '99+' : badge}
                  </span>
                )}
              </button>
            ))}
          </nav>

          <button
            type="button"
            onClick={handleLogout}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 py-2.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/30 transition"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            Sign Out
          </button>
        </aside>

        <div className="lg:col-span-9 min-w-0">
          {activeTab === 'ai' && canUpload && (
            <AiAssistantSection meta={meta} canManageBank={canManageBank} onSaved={refreshMeta} />
          )}
          {activeTab === 'manual' && canUpload && (
            <ManualCreatorSection meta={meta} canManageBank={canManageBank} onSaved={refreshMeta} />
          )}
          {activeTab === 'bulk' && canUpload && (
            <BulkImportSection meta={meta} canManageBank={canManageBank} onSaved={refreshMeta} />
          )}
          {activeTab === 'drafts' && (canUpload || canManageBank) && (
            <DraftsSection meta={meta} canManageBank={canManageBank} onChanged={refreshMeta} />
          )}
          {activeTab === 'tests' && (canCreateTests || canViewTestResults) && (
            <PublishedTestsSection
              meta={meta}
              canCreateTests={canCreateTests}
              canViewTestResults={canViewTestResults}
            />
          )}
          {activeTab === 'categories' && canManageBank && <CategoriesSection onChanged={refreshMeta} />}
          {activeTab === 'bank' && canManageBank && <QuestionBankSection meta={meta} onChanged={refreshMeta} />}
          {activeTab === 'analytics' && canViewData && <AnalyticsSection />}
          {activeTab === 'requests' && canViewData && <RequestsSection onChanged={refreshBadgeCounts} />}
          {activeTab === 'sparkly' && canViewData && <SparklyPortalSection onChanged={refreshBadgeCounts} />}
          {activeTab === 'team' && canCreateAdmin && <TeamSection currentAdminId={admin.id} isSuperAdmin={Boolean(admin.is_super_admin)} />}
        </div>
      </div>
    </>
  );
}

/* ============================================================================
 * REUSABLE DROPDOWN + CUSTOM NEW INPUT (Works cleanly on mobile & desktop!)
 * ========================================================================== */
function CategorySelect({ label, value, onChange, options, fallback, optional = false }) {
  const names = [...new Set([fallback, ...options.map((o) => o.name)].filter(Boolean))];
  const isKnown = optional
    ? value === '' || value === undefined || names.includes(value)
    : names.includes(value);
  const [typingNew, setTypingNew] = useState(!isKnown);

  return (
    <div>
      {label && (
        <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
          {label}{optional ? ' (Optional)' : ''}
        </label>
      )}
      {!typingNew ? (
        <select
          value={
            optional && (value === '' || value === undefined)
              ? ''
              : names.includes(value)
              ? value
              : '__NEW__'
          }
          onChange={(e) => {
            if (e.target.value === '__NEW__') {
              setTypingNew(true);
              onChange('');
            } else {
              onChange(e.target.value);
            }
          }}
          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm font-medium"
        >
          {optional && <option value="">None / Skip {label || ''}</option>}
          {names.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
          <option value="__NEW__">+ Type New {label || 'Item'}...</option>
        </select>
      ) : (
        <div className="flex gap-2">
          <input
            autoFocus
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={`Enter new ${label?.toLowerCase() || 'name'}...`}
            className="flex-1 min-w-0 rounded-xl border border-indigo-400 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm"
          />
          <button
            type="button"
            onClick={() => {
              setTypingNew(false);
              onChange(optional ? '' : names[0] || fallback);
            }}
            className="shrink-0 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300"
          >
            List
          </button>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * 1. MANUAL MCQ CREATOR (2-Step: Choose Book/Unit/Chapter/Topic/Tags -> Add MCQs 1, 2, 3, 4...)
 * ========================================================================== */
function emptyMcqCard() {
  return {
    id: `${Date.now()}_${Math.random()}`,
    question_text: '',
    option_a: '',
    option_b: '',
    option_c: '',
    option_d: '',
    correct_option: 'A',
    explanation: '',
  };
}

const MANUAL_DRAFT_STORAGE_KEY = 'quizspark_manual_draft_v1';

function loadSavedManualDraft(meta) {
  try {
    const raw = localStorage.getItem(MANUAL_DRAFT_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.cards) && parsed.cards.length > 0) {
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }
  return {
    step: 1,
    book: meta.books[0]?.name || 'General Book',
    unit: meta.units[0]?.name || 'General Unit',
    chapter: meta.chapters[0]?.name || 'Chapter 1: General',
    topic: meta.topics[0]?.name || 'General',
    tags: ['General'],
    cards: [emptyMcqCard()],
  };
}

function ManualCreatorSection({ meta, canManageBank, onSaved }) {
  const initial = useMemo(() => loadSavedManualDraft(meta), []);
  const [step, setStep] = useState(initial.step || 1);
  const [book, setBook] = useState(initial.book);
  const [unit, setUnit] = useState(initial.unit);
  const [chapter, setChapter] = useState(initial.chapter);
  const [topic, setTopic] = useState(initial.topic);
  const [tags, setTags] = useState(initial.tags?.length ? initial.tags : ['General']);

  const [cards, setCards] = useState(initial.cards);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState({ type: '', text: '' });

  useEffect(() => {
    try {
      localStorage.setItem(
        MANUAL_DRAFT_STORAGE_KEY,
        JSON.stringify({ step, book, unit, chapter, topic, tags, cards, updatedAt: Date.now() })
      );
    } catch {
      // ignore storage quota errors
    }
  }, [step, book, unit, chapter, topic, tags, cards]);

  function clearLocalDraft() {
    if (!window.confirm('Clear your unsaved in-progress MCQs?')) return;
    localStorage.removeItem(MANUAL_DRAFT_STORAGE_KEY);
    setCards([emptyMcqCard()]);
    setStep(1);
    setMsg({ type: '', text: '' });
  }

  function toggleTag(t) {
    setTags((prev) =>
      prev.includes(t) ? (prev.length > 1 ? prev.filter((x) => x !== t) : prev) : [...prev, t]
    );
  }

  function updateCard(idx, field, val) {
    setCards((prev) => prev.map((c, i) => (i === idx ? { ...c, [field]: val } : c)));
  }

  async function handleSaveAll(targetStatus = 'published') {
    setMsg({ type: '', text: '' });
    setSaving(true);
    try {
      const payload = cards.map((c) => ({
        book,
        unit,
        chapter,
        unit_topic: topic,
        tags,
        question_text: c.question_text,
        option_a: c.option_a,
        option_b: c.option_b,
        option_c: c.option_c,
        option_d: c.option_d,
        correct_option: c.correct_option,
        explanation: c.explanation,
      }));
      const res = await api.bulkSaveMcqs(payload, targetStatus);
      localStorage.removeItem(MANUAL_DRAFT_STORAGE_KEY);
      setMsg({
        type: 'success',
        text:
          targetStatus === 'draft'
            ? `Saved ${res.inserted} MCQ(s) to Drafts!`
            : `Published ${res.inserted} MCQ(s) into "${chapter || unit || book || 'Question Bank'}"!`,
      });
      setCards([emptyMcqCard()]);
      onSaved?.();
    } catch (err) {
      setMsg({ type: 'error', text: err.message });
    } finally {
      setSaving(false);
    }
  }

  if (step === 1) {
    return (
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5">
        <div>
          <span className="rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 px-3 py-1 text-xs font-bold">
            Manual Creator · Step 1 of 2
          </span>
          <h2 className="text-lg font-extrabold text-slate-900 dark:text-white mt-2">
            Choose Book, Unit, Chapter, Topic &amp; Tags
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Pick where your new MCQs belong (or type a brand-new name), then create MCQs 1, 2, 3, 4... cleanly.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <CategorySelect label="Book" value={book} onChange={setBook} options={meta.books} fallback="General Book" />
          <CategorySelect label="Unit" value={unit} onChange={setUnit} options={meta.units} fallback="General Unit" optional />
          <CategorySelect label="Chapter" value={chapter} onChange={setChapter} options={meta.chapters} fallback="Chapter 1: General" optional />
          <CategorySelect label="Topic" value={topic} onChange={setTopic} options={meta.topics} fallback="General" optional />
        </div>

        <div>
          <label className="block text-xs font-bold uppercase text-slate-500 mb-2">Tags</label>
          <div className="flex flex-wrap gap-2">
            {meta.tags.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => toggleTag(t)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold border transition ${
                  tags.includes(t)
                    ? 'border-indigo-600 bg-indigo-600 text-white'
                    : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                {tags.includes(t) ? '✓ ' : ''}
                {t}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setStep(2)}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold px-6 py-3 text-sm transition"
        >
          <span>Continue to Add MCQs</span>
          <ArrowRight className="w-4 h-4 shrink-0" />
        </button>
      </div>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        handleSaveAll(canManageBank ? 'published' : 'draft');
      }}
      className="space-y-4"
    >
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap mb-1">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Change Book / Chapter / Tags
            </button>
            <span className="rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 text-[10px] font-bold">
              Auto-saved locally
            </span>
          </div>
          <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
            {[book, unit, chapter, topic].filter(Boolean).join(' · ') || 'Uncategorized'}
          </div>
          <div className="text-[11px] text-slate-500">Tags: {tags.join(', ')}</div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={clearLocalDraft}
            className="rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-500 hover:text-rose-600 transition"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={() => setCards((prev) => [...prev, emptyMcqCard()])}
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/60 px-3.5 py-2 text-xs font-bold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 transition"
          >
            <Plus className="w-4 h-4 shrink-0" />
            Add MCQ #{cards.length + 1}
          </button>
        </div>
      </div>

      {msg.text && (
        <div
          className={`rounded-xl px-4 py-3 text-sm border ${
            msg.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300'
          }`}
        >
          {msg.text}
        </div>
      )}

      {cards.map((card, idx) => (
        <div
          key={card.id}
          className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="rounded-lg bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 px-2.5 py-1 text-xs font-extrabold">
              MCQ #{idx + 1}
            </span>
            {cards.length > 1 && (
              <button
                type="button"
                onClick={() => setCards((prev) => prev.filter((_, i) => i !== idx))}
                className="text-xs text-rose-600 hover:underline inline-flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" /> Remove
              </button>
            )}
          </div>

          <textarea
            required
            rows={2}
            value={card.question_text}
            onChange={(e) => updateCard(idx, 'question_text', e.target.value)}
            placeholder="Write the question text..."
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {['a', 'b', 'c', 'd'].map((letter) => (
              <input
                key={letter}
                required
                value={card[`option_${letter}`]}
                onChange={(e) => updateCard(idx, `option_${letter}`, e.target.value)}
                placeholder={`Option ${letter.toUpperCase()}`}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-sm"
              />
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <select
              value={card.correct_option}
              onChange={(e) => updateCard(idx, 'correct_option', e.target.value)}
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-sm font-bold"
            >
              <option value="A">Correct Answer: A</option>
              <option value="B">Correct Answer: B</option>
              <option value="C">Correct Answer: C</option>
              <option value="D">Correct Answer: D</option>
            </select>
            <input
              value={card.explanation}
              onChange={(e) => updateCard(idx, 'explanation', e.target.value)}
              placeholder="Explanation (why the correct answer is right)"
              className="sm:col-span-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-sm"
            />
          </div>
        </div>
      ))}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setCards((prev) => [...prev, emptyMcqCard()])}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2.5 text-sm font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <Plus className="w-4 h-4 shrink-0" />
          Add Another MCQ
        </button>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSaveAll('draft')}
            className="inline-flex items-center gap-2 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 hover:bg-amber-100 disabled:opacity-60 font-semibold px-4 py-2.5 text-sm transition"
          >
            <Save className="w-4 h-4 shrink-0" />
            {saving ? 'Saving...' : `Save as Draft (${cards.length})`}
          </button>

          {canManageBank && (
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-semibold px-6 py-2.5 text-sm shadow-sm transition"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {saving ? 'Publishing...' : `Save & Publish (${cards.length})`}
            </button>
          )}
        </div>
      </div>
    </form>
  );
}

/* ============================================================================
 * 2. BULK IMPORT (Separate Process: Regex / PDF / Images -> Verification Queue)
 * ========================================================================== */
function BulkImportSection({ meta, canManageBank, onSaved }) {
  const [step, setStep] = useState(1); // 1: Categories & Tags -> 2: Source & Verification Queue
  const [sourceMode, setSourceMode] = useState('text');
  const [defaultBook, setDefaultBook] = useState(meta.books[0]?.name || 'General Book');
  const [defaultUnit, setDefaultUnit] = useState('');
  const [defaultChapter, setDefaultChapter] = useState('');
  const [defaultTopic, setDefaultTopic] = useState('');
  const [defaultTags, setDefaultTags] = useState(['General']);

  const [rawText, setRawText] = useState('');
  const [pdfFile, setPdfFile] = useState(null);
  const [useAiForPdf, setUseAiForPdf] = useState(false);
  const [imageFiles, setImageFiles] = useState([]);

  const [queue, setQueue] = useState([]);
  const [parserInfo, setParserInfo] = useState('');
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState({ type: '', text: '' });

  function toggleDefaultTag(t) {
    setDefaultTags((prev) =>
      prev.includes(t) ? (prev.length > 1 ? prev.filter((x) => x !== t) : prev) : [...prev, t]
    );
  }

  async function handleAnalyze() {
    setMessage({ type: '', text: '' });
    setBusy(true);
    try {
      let res;
      if (sourceMode === 'text') {
        if (!rawText.trim()) throw new Error('Paste formatted MCQ text first.');
        res = await api.parseTextMcqs({
          text: rawText,
          default_book: defaultBook,
          default_unit: defaultUnit,
          default_chapter: defaultChapter,
          default_topic: defaultTopic,
          default_tags: defaultTags,
        });
      } else if (sourceMode === 'pdf') {
        if (!pdfFile) throw new Error('Select a PDF file first.');
        const fd = new FormData();
        fd.append('file', pdfFile);
        fd.append('use_ai', String(useAiForPdf));
        fd.append('default_book', defaultBook);
        fd.append('default_unit', defaultUnit);
        fd.append('default_chapter', defaultChapter);
        fd.append('default_topic', defaultTopic);
        fd.append('default_tags', defaultTags.join(','));
        res = await api.parsePdfMcqs(fd);
      } else {
        if (imageFiles.length === 0) throw new Error('Select at least one image first.');
        const fd = new FormData();
        imageFiles.forEach((f) => fd.append('files', f));
        fd.append('default_book', defaultBook);
        fd.append('default_unit', defaultUnit);
        fd.append('default_chapter', defaultChapter);
        fd.append('default_topic', defaultTopic);
        fd.append('default_tags', defaultTags.join(','));
        res = await api.parseImageMcqs(fd);
      }

      if (!res.items || res.items.length === 0) {
        setMessage({
          type: 'error',
          text: 'No MCQs could be extracted. Check formatting or enable AI analysis for scanned PDFs/images.',
        });
      } else {
        setQueue(res.items);
        setParserInfo(`Extracted ${res.items.length} MCQs (${res.parser_used}). Verify below before saving.`);
      }
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  function updateQueueItem(idx, field, value) {
    setQueue((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const updated = { ...item, [field]: value };
        const warnings = [];
        if (!updated.question_text?.trim()) warnings.push('Missing question text');
        if (!updated.option_a?.trim() || !updated.option_b?.trim() || !updated.option_c?.trim() || !updated.option_d?.trim()) {
          warnings.push('One or more options (A-D) are empty');
        }
        if (!['A', 'B', 'C', 'D'].includes(String(updated.correct_option).toUpperCase())) {
          warnings.push('Correct answer must be A, B, C, or D');
        }
        return { ...updated, warnings };
      })
    );
  }

  function applyDefaultsToAll() {
    setQueue((prev) =>
      prev.map((item) => ({
        ...item,
        book: defaultBook || item.book,
        unit: defaultUnit,
        chapter: defaultChapter,
        unit_topic: defaultTopic,
        tags: [...defaultTags],
      }))
    );
  }

  async function handleSaveVerified(targetStatus = 'published') {
    if (queue.length === 0) return;
    setSaving(true);
    setMessage({ type: '', text: '' });
    try {
      const res = await api.bulkSaveMcqs(queue, targetStatus);
      setMessage({
        type: 'success',
        text:
          targetStatus === 'draft'
            ? `Saved ${res.inserted} MCQs to Drafts for review!`
            : `Verified and published ${res.inserted} MCQs into Question Bank!`,
      });
      setQueue([]);
      setRawText('');
      setPdfFile(null);
      setImageFiles([]);
      setParserInfo('');
      onSaved?.();
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    } finally {
      setSaving(false);
    }
  }

  if (step === 1) {
    return (
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5">
        <div>
          <span className="rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 px-3 py-1 text-xs font-bold">
            Bulk Import · Step 1 of 2
          </span>
          <h2 className="text-lg font-extrabold text-slate-900 dark:text-white mt-2">
            Choose Book, Unit, Chapter, Topic &amp; Tags
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Select the default book and optional unit/chapter/topic for imported MCQs, then paste text or upload PDF/images.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <CategorySelect label="Book" value={defaultBook} onChange={setDefaultBook} options={meta.books} fallback="General Book" />
          <CategorySelect label="Unit" value={defaultUnit} onChange={setDefaultUnit} options={meta.units} fallback="General Unit" optional />
          <CategorySelect label="Chapter" value={defaultChapter} onChange={setDefaultChapter} options={meta.chapters} fallback="Chapter 1: General" optional />
          <CategorySelect label="Topic" value={defaultTopic} onChange={setDefaultTopic} options={meta.topics} fallback="General" optional />
        </div>

        <div>
          <label className="block text-xs font-bold uppercase text-slate-500 mb-2">Tags</label>
          <div className="flex flex-wrap gap-2">
            {meta.tags.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => toggleDefaultTag(t)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold border transition ${
                  defaultTags.includes(t)
                    ? 'border-indigo-600 bg-indigo-600 text-white'
                    : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                {defaultTags.includes(t) ? '✓ ' : ''}
                {t}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setStep(2)}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold px-6 py-3 text-sm transition"
        >
          <span>Continue to Import Source</span>
          <ArrowRight className="w-4 h-4 shrink-0" />
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <button
            type="button"
            onClick={() => setStep(1)}
            className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline mb-1"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Change Book / Categories / Tags
          </button>
          <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
            {[defaultBook, defaultUnit, defaultChapter, defaultTopic].filter(Boolean).join(' · ') || 'General Book'}
          </div>
          <div className="text-[11px] text-slate-500">Tags: {defaultTags.join(', ')}</div>
        </div>
        <span className="rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 px-3 py-1 text-xs font-bold">
          Step 2 of 2
        </span>
      </div>

      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => setSourceMode('text')}
            className={`inline-flex items-center justify-center gap-2 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-semibold border ${
              sourceMode === 'text'
                ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
            }`}
          >
            <FileText className="w-4 h-4 shrink-0" />
            Regex Bulk Paste
          </button>
          <button
            type="button"
            onClick={() => setSourceMode('pdf')}
            className={`inline-flex items-center justify-center gap-2 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-semibold border ${
              sourceMode === 'pdf'
                ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Upload className="w-4 h-4 shrink-0" />
            PDF Import
          </button>
          <button
            type="button"
            onClick={() => setSourceMode('images')}
            className={`inline-flex items-center justify-center gap-2 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-semibold border ${
              sourceMode === 'images'
                ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
            }`}
          >
            <ImageIcon className="w-4 h-4 shrink-0" />
            Image Import
          </button>
        </div>

        {sourceMode === 'text' && (
          <textarea
            rows={8}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder="Paste formatted MCQ blocks (===MCQ_START=== ... ===MCQ_END===) or numbered MCQs..."
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 p-4 text-xs sm:text-sm font-mono text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        )}

        {sourceMode === 'pdf' && (
          <div className="space-y-3">
            <input
              type="file"
              accept="application/pdf"
              onChange={(e) => setPdfFile(e.target.files?.[0] || null)}
              className="block w-full text-sm text-slate-600 dark:text-slate-300 file:mr-4 file:py-2.5 file:px-4 file:rounded-xl file:border-0 file:text-sm file:font-semibold file:bg-indigo-50 file:text-indigo-700 dark:file:bg-indigo-950 dark:file:text-indigo-300"
            />
            <label className="inline-flex items-center gap-2 text-xs sm:text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={useAiForPdf}
                onChange={(e) => setUseAiForPdf(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600"
              />
              <span>Analyze scanned/unstructured PDF with AI (optional)</span>
            </label>
          </div>
        )}

        {sourceMode === 'images' && (
          <div className="space-y-2">
            <input
              type="file"
              accept="image/*"
              multiple
              onChange={(e) => {
                const picked = Array.from(e.target.files || []);
                if (picked.length > 10) {
                  setImageFiles(picked.slice(0, 10));
                  setMessage({ type: 'error', text: 'More than 10 images are not supported — uploaded the first 10 images.' });
                } else {
                  setImageFiles(picked);
                }
              }}
              className="block w-full text-sm text-slate-600 dark:text-slate-300 file:mr-4 file:py-2.5 file:px-4 file:rounded-xl file:border-0 file:text-sm file:font-semibold file:bg-indigo-50 file:text-indigo-700 dark:file:bg-indigo-950 dark:file:text-indigo-300"
            />
            <p className="text-xs text-slate-500">
              Upload up to 10 page images to extract MCQs into the Verification Queue.
            </p>
          </div>
        )}

        {message.text && (
          <div
            className={`rounded-xl px-4 py-3 text-sm border ${
              message.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300'
                : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300'
            }`}
          >
            {message.text}
          </div>
        )}

        <button
          type="button"
          disabled={busy}
          onClick={handleAnalyze}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-semibold px-5 py-2.5 text-sm transition"
        >
          <Sparkles className="w-4 h-4 shrink-0" />
          {busy ? 'Analyzing...' : 'Analyze & Load Verification Queue'}
        </button>
      </div>

      {queue.length > 0 && (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                Verification Queue ({queue.length} MCQs)
              </h2>
              <p className="text-xs text-slate-500">{parserInfo}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={applyDefaultsToAll}
                className="rounded-xl border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Apply Defaults to All
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSaveVerified('draft')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 hover:bg-amber-100 disabled:opacity-60 font-semibold px-3.5 py-2 text-xs sm:text-sm"
              >
                <Save className="w-4 h-4 shrink-0" />
                {saving ? 'Saving...' : `Save as Drafts (${queue.length})`}
              </button>
              {canManageBank && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSaveVerified('published')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-semibold px-4 py-2 text-xs sm:text-sm"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  {saving ? 'Publishing...' : `Approve & Publish All (${queue.length})`}
                </button>
              )}
            </div>
          </div>

          <div className="space-y-4 max-h-[650px] overflow-y-auto overscroll-contain pr-1">
            {queue.map((item, idx) => (
              <div
                key={item.temp_id || idx}
                className={`rounded-xl border p-4 space-y-3 ${
                  item.warnings?.length > 0
                    ? 'border-amber-300 dark:border-amber-700 bg-amber-50/40 dark:bg-amber-950/20'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400">MCQ #{idx + 1}</span>
                  <button
                    type="button"
                    onClick={() => setQueue((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-xs text-rose-600 hover:underline inline-flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Remove
                  </button>
                </div>

                {item.warnings?.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {item.warnings.map((w, wi) => (
                      <span
                        key={wi}
                        className="inline-flex items-center gap-1 rounded-full bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 px-2.5 py-0.5 text-[11px] font-semibold"
                      >
                        <AlertTriangle className="w-3 h-3" /> {w}
                      </span>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                  <input value={item.book || ''} onChange={(e) => updateQueueItem(idx, 'book', e.target.value)} placeholder="Book" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs" />
                  <input value={item.unit || ''} onChange={(e) => updateQueueItem(idx, 'unit', e.target.value)} placeholder="Unit (optional)" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs" />
                  <input value={item.chapter || ''} onChange={(e) => updateQueueItem(idx, 'chapter', e.target.value)} placeholder="Chapter (optional)" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs" />
                  <input value={item.unit_topic || ''} onChange={(e) => updateQueueItem(idx, 'unit_topic', e.target.value)} placeholder="Topic (optional)" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs" />
                  <select value={item.correct_option} onChange={(e) => updateQueueItem(idx, 'correct_option', e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-bold">
                    <option value="">Answer...</option>
                    <option value="A">Correct: A</option>
                    <option value="B">Correct: B</option>
                    <option value="C">Correct: C</option>
                    <option value="D">Correct: D</option>
                  </select>
                </div>

                <textarea rows={2} value={item.question_text} onChange={(e) => updateQueueItem(idx, 'question_text', e.target.value)} placeholder="Question text" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm" />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {['a', 'b', 'c', 'd'].map((letter) => (
                    <input key={letter} value={item[`option_${letter}`]} onChange={(e) => updateQueueItem(idx, `option_${letter}`, e.target.value)} placeholder={`Option ${letter.toUpperCase()}`} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs sm:text-sm" />
                  ))}
                </div>

                <textarea rows={2} value={item.explanation} onChange={(e) => updateQueueItem(idx, 'explanation', e.target.value)} placeholder="Explanation" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs" />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * 3. CATEGORIES & CUSTOM TAGS MANAGER
 * ========================================================================== */
function CategoriesSection({ onChanged }) {
  const [items, setItems] = useState([]);
  const [hasDummyData, setHasDummyData] = useState(false);
  const [dummyCount, setDummyCount] = useState(0);
  const [kind, setKind] = useState('book');
  const [name, setName] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    const res = await api.getTaxonomy();
    setItems(res.items || []);
    setHasDummyData(Boolean(res.has_dummy_data));
    setDummyCount(res.dummy_count || 0);
  }

  useEffect(() => {
    load();
  }, []);

  async function handleAdd(e) {
    e.preventDefault();
    if (!name.trim()) return;
    await api.addTaxonomy({ kind, name: name.trim() });
    setName('');
    setStatusMsg(`Added new ${kind}!`);
    await load();
    onChanged?.();
  }

  async function handleDeleteItem(item) {
    let deleteMcqs = false;
    if (item.mcq_count > 0 && item.kind !== 'tag') {
      const choice = window.confirm(
        `"${item.name}" is used by ${item.mcq_count} MCQ(s).\n\nClick OK to ALSO delete those ${item.mcq_count} MCQ(s), or Cancel to abort.`
      );
      if (!choice) {
        const justClear = window.confirm(
          `Want to keep the ${item.mcq_count} MCQ(s) and just clear "${item.name}" from them instead?`
        );
        if (!justClear) return;
        deleteMcqs = false;
      } else {
        deleteMcqs = true;
      }
    } else if (!window.confirm(`Delete ${item.kind} "${item.name}"?`)) {
      return;
    }

    setBusy(true);
    try {
      await api.deleteTaxonomyItem({ kind: item.kind, name: item.name, delete_mcqs: deleteMcqs });
      setStatusMsg(
        deleteMcqs
          ? `Deleted "${item.name}" and its MCQs.`
          : `Removed "${item.name}".`
      );
      await load();
      onChanged?.();
    } catch (err) {
      alert(err.message || 'Failed to delete item.');
    } finally {
      setBusy(false);
    }
  }

  async function handleClearDummy() {
    if (!window.confirm(`Delete all ${dummyCount} sample/dummy MCQs and their dummy books/units/chapters? They will never be re-seeded.`)) {
      return;
    }
    setBusy(true);
    try {
      const res = await api.clearDummyData();
      setStatusMsg(`Cleared ${res.deleted_mcqs || 0} sample/dummy MCQs!`);
      await load();
      onChanged?.();
    } catch (err) {
      alert(err.message || 'Failed to clear dummy data.');
    } finally {
      setBusy(false);
    }
  }

  const kinds = [
    { id: 'book', label: 'Books' },
    { id: 'unit', label: 'Units' },
    { id: 'chapter', label: 'Chapters (Optional)' },
    { id: 'topic', label: 'Topics' },
    { id: 'tag', label: 'Tags' },
  ];

  return (
    <div className="space-y-5">
      {hasDummyData && (
        <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-amber-900 dark:text-amber-200">
              Sample / Dummy Data Detected ({dummyCount} MCQs)
            </h3>
            <p className="text-xs text-amber-800/80 dark:text-amber-300/80 mt-0.5">
              Remove all starter books, units, chapters, and sample questions in one click before adding your own syllabus.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={handleClearDummy}
            className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-semibold px-4 py-2 text-xs sm:text-sm transition"
          >
            <Trash2 className="w-4 h-4 shrink-0" /> Clear All Sample Data
          </button>
        </div>
      )}

      <form
        onSubmit={handleAdd}
        className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
      >
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Manage Books, Units, Chapters, Topics & Tags
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Add or delete any category. Empty levels (such as Chapters if unused) are automatically hidden from students on Web and Android.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value)}
            className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm font-semibold"
          >
            {kinds.map((k) => (
              <option key={k.id} value={k.id}>{k.id.charAt(0).toUpperCase() + k.id.slice(1)}</option>
            ))}
          </select>

          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={`Enter new ${kind} name...`}
            className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-2.5 text-sm"
          />

          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-semibold px-5 py-2.5 text-sm transition"
          >
            <Plus className="w-4 h-4 shrink-0" /> Add
          </button>
        </div>
        {statusMsg && <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">{statusMsg}</p>}
      </form>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {kinds.map((k) => {
          const list = items.filter((i) => i.kind === k.id);
          return (
            <div key={k.id} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
              <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                {k.label} ({list.length})
              </h3>
              {list.length === 0 ? (
                <p className="text-xs text-slate-400">None added — hidden from student filters.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {list.map((item) => (
                    <span
                      key={`${item.kind}-${item.name}`}
                      className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 dark:bg-slate-800 px-3 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200"
                    >
                      <span>{item.name}</span>
                      {item.mcq_count > 0 && (
                        <span className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400">
                          ({item.mcq_count})
                        </span>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleDeleteItem(item)}
                        title={`Delete ${item.name}`}
                        className="text-slate-400 hover:text-rose-500 transition"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ============================================================================
 * 3B. DRAFTS MANAGER (Review, Edit, Publish Individual/All, or Delete Drafts)
 * ========================================================================== */
function DraftsSection({ meta, canManageBank, onChanged }) {
  const [search, setSearch] = useState('');
  const [book, setBook] = useState('ALL');
  const [unit, setUnit] = useState('ALL');
  const [chapter, setChapter] = useState('ALL');
  const [topic, setTopic] = useState('ALL');
  const [tag, setTag] = useState('ALL');
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ total: 0, mcqs: [] });
  const [loading, setLoading] = useState(true);
  const [editingMcq, setEditingMcq] = useState(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [publishing, setPublishing] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const res = await api.manageMcqs({
        status: 'draft',
        search,
        book,
        unit,
        chapter,
        unit_topic: topic,
        tag,
        page,
        page_size: 20,
      });
      setData(res);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book, unit, chapter, topic, tag, page]);

  async function handlePublishOne(id) {
    setPublishing(true);
    try {
      await api.publishDrafts({ ids: [id] });
      await load();
      onChanged?.();
    } catch (err) {
      alert(err.message);
    } finally {
      setPublishing(false);
    }
  }

  async function handlePublishAll() {
    if (!window.confirm(`Publish all ${data.total} draft MCQ(s) to the live Question Bank?`)) return;
    setPublishing(true);
    try {
      await api.publishDrafts({ all: true });
      await load();
      onChanged?.();
    } catch (err) {
      alert(err.message);
    } finally {
      setPublishing(false);
    }
  }

  async function handleDelete(id) {
    if (!window.confirm('Delete this draft MCQ permanently?')) return;
    await api.deleteMcq(id);
    load();
  }

  async function handleSaveEdit(e, publishNow = false) {
    e.preventDefault();
    if (!editingMcq) return;
    setSavingEdit(true);
    try {
      await api.updateMcq(editingMcq.id, {
        ...editingMcq,
        status: publishNow ? 'published' : 'draft',
      });
      setEditingMcq(null);
      await load();
      if (publishNow) onChanged?.();
    } catch (err) {
      alert(err.message);
    } finally {
      setSavingEdit(false);
    }
  }

  function toggleEditTag(t) {
    setEditingMcq((prev) => {
      const curr = prev.tags || [];
      const next = curr.includes(t) ? (curr.length > 1 ? curr.filter((x) => x !== t) : curr) : [...curr, t];
      return { ...prev, tags: next };
    });
  }

  return (
    <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Saved Drafts ({data.total.toLocaleString()})
          </h2>
          <p className="text-xs text-slate-500">
            Draft MCQs stay hidden from students until published to the Question Bank.
          </p>
        </div>
        {canManageBank && data.total > 0 && (
          <button
            type="button"
            disabled={publishing}
            onClick={handlePublishAll}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white px-4 py-2 text-xs sm:text-sm font-semibold transition"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {publishing ? 'Publishing...' : `Publish All (${data.total})`}
          </button>
        )}
      </div>

      <div className="flex items-stretch gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                setPage(1);
                load();
              }
            }}
            placeholder="Search draft MCQs..."
            className="w-full h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-10 pr-3 text-sm"
          />
        </div>
        <button
          type="button"
          onClick={() => {
            setPage(1);
            load();
          }}
          className="h-10 shrink-0 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white px-4 text-sm font-semibold transition"
        >
          Search
        </button>
      </div>

      {(() => {
        const opts = computeCascadingOptions(meta.draft_combinations?.length ? meta.draft_combinations : meta.all_combinations, meta, { book, unit, chapter });
        return (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
            {opts.books.length > 0 && (
              <select value={book} onChange={(e) => { setBook(e.target.value); setUnit('ALL'); setChapter('ALL'); setTopic('ALL'); setPage(1); }} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-medium">
                <option value="ALL">All Books</option>
                {opts.books.map((b) => <option key={b.name} value={b.name}>{b.name} ({b.count})</option>)}
              </select>
            )}
            {opts.units.length > 0 && (
              <select value={unit} onChange={(e) => { setUnit(e.target.value); setChapter('ALL'); setTopic('ALL'); setPage(1); }} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-medium">
                <option value="ALL">All Units</option>
                {opts.units.map((u) => <option key={u.name} value={u.name}>{u.name} ({u.count})</option>)}
              </select>
            )}
            {opts.chapters.length > 0 && (
              <select value={chapter} onChange={(e) => { setChapter(e.target.value); setTopic('ALL'); setPage(1); }} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-medium">
                <option value="ALL">All Chapters</option>
                {opts.chapters.map((c) => <option key={c.name} value={c.name}>{c.name} ({c.count})</option>)}
              </select>
            )}
            {opts.topics.length > 0 && (
              <select value={topic} onChange={(e) => { setTopic(e.target.value); setPage(1); }} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-medium">
                <option value="ALL">All Topics</option>
                {opts.topics.map((t) => <option key={t.name} value={t.name}>{t.name} ({t.count})</option>)}
              </select>
            )}
            <select value={tag} onChange={(e) => { setTag(e.target.value); setPage(1); }} className="col-span-2 sm:col-span-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-medium">
              <option value="ALL">All Tags</option>
              {meta.tags.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
        );
      })()}

      {loading ? (
        <div className="py-8 text-center text-slate-500">Loading drafts...</div>
      ) : data.mcqs.length === 0 ? (
        <div className="py-10 text-center text-sm text-slate-500">
          No draft MCQs right now. Use &ldquo;Save as Draft&rdquo; when creating or importing MCQs.
        </div>
      ) : (
        <div className="space-y-2.5">
          {data.mcqs.map((m) => (
            <div
              key={m.id}
              className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/30 dark:bg-amber-950/10 p-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap text-xs font-semibold text-amber-700 dark:text-amber-300">
                  <span className="rounded-full bg-amber-100 dark:bg-amber-900/60 px-2 py-0.5 text-[10px] font-bold">
                    DRAFT
                  </span>
                  <span>
                    {[`#${m.id}`, m.book, m.unit, m.chapter, `Ans: ${m.correct_option}`].filter(Boolean).join(' · ')}
                  </span>
                </div>
                <p className="text-sm font-medium text-slate-900 dark:text-white mt-1">
                  {m.question_text}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 mt-2">
                  {['A', 'B', 'C', 'D'].map((letter) => {
                    const isAns = m.correct_option === letter;
                    return (
                      <div
                        key={letter}
                        className={`rounded-lg px-2.5 py-1.5 text-xs border ${
                          isAns
                            ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 font-semibold'
                            : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <span className="font-bold mr-1">{letter}.</span>
                        {m[`option_${letter.toLowerCase()}`]}
                        {isAns ? ' ✓' : ''}
                      </div>
                    );
                  })}
                </div>
                {m.explanation && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 italic">
                    Explanation: {m.explanation}
                  </p>
                )}
                <div className="text-xs text-slate-500 mt-1.5">
                  {m.unit_topic ? `Topic: ${m.unit_topic} · ` : ''}Tags: {(m.tags || []).join(', ')}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {canManageBank && (
                  <button
                    type="button"
                    disabled={publishing}
                    onClick={() => handlePublishOne(m.id)}
                    className="rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1.5 text-xs font-semibold"
                  >
                    Publish
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setEditingMcq({ ...m })}
                  className="p-2 rounded-lg text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50"
                  title="Edit Draft"
                >
                  <Pencil className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(m.id)}
                  className="p-2 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                  title="Delete Draft"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between pt-2">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => setPage((p) => p - 1)}
          className="rounded-xl border border-slate-300 dark:border-slate-700 px-3.5 py-1.5 text-xs font-semibold disabled:opacity-40"
        >
          Previous
        </button>
        <span className="text-xs font-semibold text-slate-500">Page {page}</span>
        <button
          type="button"
          disabled={page * 20 >= data.total}
          onClick={() => setPage((p) => p + 1)}
          className="rounded-xl border border-slate-300 dark:border-slate-700 px-3.5 py-1.5 text-xs font-semibold disabled:opacity-40"
        >
          Next
        </button>
      </div>

      {editingMcq && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
          <form
            onSubmit={(e) => handleSaveEdit(e, false)}
            className="w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 max-h-[90vh] overflow-y-auto overscroll-contain space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">Edit Draft #{editingMcq.id}</h3>
              <button type="button" onClick={() => setEditingMcq(null)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input value={editingMcq.book || ''} onChange={(e) => setEditingMcq({ ...editingMcq, book: e.target.value })} placeholder="Book" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs sm:text-sm" />
              <input value={editingMcq.unit || ''} onChange={(e) => setEditingMcq({ ...editingMcq, unit: e.target.value })} placeholder="Unit" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs sm:text-sm" />
              <input value={editingMcq.chapter || ''} onChange={(e) => setEditingMcq({ ...editingMcq, chapter: e.target.value })} placeholder="Chapter" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs sm:text-sm" />
              <input value={editingMcq.unit_topic || ''} onChange={(e) => setEditingMcq({ ...editingMcq, unit_topic: e.target.value })} placeholder="Topic" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs sm:text-sm" />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {meta.tags.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => toggleEditTag(t)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold border ${
                    (editingMcq.tags || []).includes(t)
                      ? 'border-indigo-600 bg-indigo-600 text-white'
                      : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {(editingMcq.tags || []).includes(t) ? '✓ ' : ''}
                  {t}
                </button>
              ))}
            </div>

            <textarea
              required
              rows={2}
              value={editingMcq.question_text}
              onChange={(e) => setEditingMcq({ ...editingMcq, question_text: e.target.value })}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm"
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {['a', 'b', 'c', 'd'].map((l) => (
                <input
                  key={l}
                  required
                  value={editingMcq[`option_${l}`]}
                  onChange={(e) => setEditingMcq({ ...editingMcq, [`option_${l}`]: e.target.value })}
                  placeholder={`Option ${l.toUpperCase()}`}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
                />
              ))}
            </div>

            <select
              value={editingMcq.correct_option}
              onChange={(e) => setEditingMcq({ ...editingMcq, correct_option: e.target.value })}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-sm font-bold"
            >
              <option value="A">Correct Answer: A</option>
              <option value="B">Correct Answer: B</option>
              <option value="C">Correct Answer: C</option>
              <option value="D">Correct Answer: D</option>
            </select>

            <textarea
              rows={3}
              value={editingMcq.explanation || ''}
              onChange={(e) => setEditingMcq({ ...editingMcq, explanation: e.target.value })}
              placeholder="Explanation"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-sm"
            />

            <div className="flex flex-wrap justify-end gap-2.5 pt-1">
              <button type="button" onClick={() => setEditingMcq(null)} className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-semibold">
                Cancel
              </button>
              <button type="submit" disabled={savingEdit} className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 px-4 py-2 text-sm font-semibold">
                <Save className="w-4 h-4 shrink-0" />
                Save Draft
              </button>
              {canManageBank && (
                <button
                  type="button"
                  disabled={savingEdit}
                  onClick={(e) => handleSaveEdit(e, true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2 text-sm font-semibold"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  Save &amp; Publish
                </button>
              )}
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * 4. QUESTION BANK MANAGER (WITH FULL EDIT MODAL!)
 * ========================================================================== */
function QuestionBankSection({ meta, onChanged }) {
  const [search, setSearch] = useState('');
  const [book, setBook] = useState('ALL');
  const [unit, setUnit] = useState('ALL');
  const [chapter, setChapter] = useState('ALL');
  const [topic, setTopic] = useState('ALL');
  const [tag, setTag] = useState('ALL');
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ total: 0, mcqs: [] });
  const [loading, setLoading] = useState(true);
  const [editingMcq, setEditingMcq] = useState(null);
  const [savingEdit, setSavingEdit] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const res = await api.manageMcqs({
        search,
        book,
        unit,
        chapter,
        unit_topic: topic,
        tag,
        page,
        page_size: 20,
      });
      setData(res);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book, unit, chapter, topic, tag, page]);

  async function handleDelete(id) {
    if (!window.confirm('Delete this MCQ permanently?')) return;
    await api.deleteMcq(id);
    load();
    onChanged?.();
  }

  async function handleSaveEdit(e) {
    e.preventDefault();
    if (!editingMcq) return;
    setSavingEdit(true);
    try {
      await api.updateMcq(editingMcq.id, editingMcq);
      setEditingMcq(null);
      load();
      onChanged?.();
    } catch (err) {
      alert(err.message);
    } finally {
      setSavingEdit(false);
    }
  }

  function toggleEditTag(t) {
    setEditingMcq((prev) => {
      const curr = prev.tags || [];
      const next = curr.includes(t) ? (curr.length > 1 ? curr.filter((x) => x !== t) : curr) : [...curr, t];
      return { ...prev, tags: next };
    });
  }

  function resetFilters() {
    setSearch('');
    setBook('ALL');
    setUnit('ALL');
    setChapter('ALL');
    setTopic('ALL');
    setTag('ALL');
    setPage(1);
  }

  const hasFilters = search || book !== 'ALL' || unit !== 'ALL' || chapter !== 'ALL' || topic !== 'ALL' || tag !== 'ALL';

  return (
    <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
      {/* Unified Search Bar */}
      <div className="flex items-stretch gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                setPage(1);
                load();
              }
            }}
            placeholder="Search question text or keyword..."
            className="w-full h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-10 pr-3 text-sm"
          />
        </div>
        <button
          type="button"
          onClick={() => {
            setPage(1);
            load();
          }}
          className="h-10 shrink-0 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white px-4 text-sm font-semibold transition"
        >
          Search
        </button>
      </div>

      {/* Cascading Book / Unit / Chapter / Topic / Tag Filters */}
      {(() => {
        const opts = computeCascadingOptions(meta.all_combinations || meta.combinations, meta, { book, unit, chapter });
        return (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
            {opts.books.length > 0 && (
              <select
                value={book}
                onChange={(e) => { setBook(e.target.value); setUnit('ALL'); setChapter('ALL'); setTopic('ALL'); setPage(1); }}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-medium"
              >
                <option value="ALL">All Books</option>
                {opts.books.map((b) => <option key={b.name} value={b.name}>{b.name} ({b.count})</option>)}
              </select>
            )}

            {opts.units.length > 0 && (
              <select
                value={unit}
                onChange={(e) => { setUnit(e.target.value); setChapter('ALL'); setTopic('ALL'); setPage(1); }}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-medium"
              >
                <option value="ALL">All Units</option>
                {opts.units.map((u) => <option key={u.name} value={u.name}>{u.name} ({u.count})</option>)}
              </select>
            )}

            {opts.chapters.length > 0 && (
              <select
                value={chapter}
                onChange={(e) => { setChapter(e.target.value); setTopic('ALL'); setPage(1); }}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-medium"
              >
                <option value="ALL">All Chapters</option>
                {opts.chapters.map((c) => <option key={c.name} value={c.name}>{c.name} ({c.count})</option>)}
              </select>
            )}

            {opts.topics.length > 0 && (
              <select
                value={topic}
                onChange={(e) => { setTopic(e.target.value); setPage(1); }}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-medium"
              >
                <option value="ALL">All Topics</option>
                {opts.topics.map((t) => <option key={t.name} value={t.name}>{t.name} ({t.count})</option>)}
              </select>
            )}

            <select
              value={tag}
              onChange={(e) => { setTag(e.target.value); setPage(1); }}
              className="col-span-2 sm:col-span-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-medium"
            >
              <option value="ALL">All Tags</option>
              {meta.tags.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
        );
      })()}

      {hasFilters && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={resetFilters}
            className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
          >
            Clear all filters
          </button>
        </div>
      )}

      <div className="text-xs font-semibold text-slate-500">
        Showing {data.mcqs.length} of {data.total.toLocaleString()} MCQs
      </div>

      {loading ? (
        <div className="py-8 text-center text-slate-500">Loading question bank...</div>
      ) : (
        <div className="space-y-2.5">
          {data.mcqs.map((m) => (
            <div
              key={m.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 flex items-start justify-between gap-3"
            >
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                  {[`#${m.id}`, m.book, m.unit, m.chapter, `Ans: ${m.correct_option}`].filter(Boolean).join(' · ')}
                </div>
                <p className="text-sm font-medium text-slate-900 dark:text-white mt-0.5">
                  {m.question_text}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 mt-2">
                  {['A', 'B', 'C', 'D'].map((letter) => {
                    const isAns = m.correct_option === letter;
                    return (
                      <div
                        key={letter}
                        className={`rounded-lg px-2.5 py-1.5 text-xs border ${
                          isAns
                            ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 font-semibold'
                            : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <span className="font-bold mr-1">{letter}.</span>
                        {m[`option_${letter.toLowerCase()}`]}
                        {isAns ? ' ✓' : ''}
                      </div>
                    );
                  })}
                </div>
                {m.explanation && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 italic">
                    Explanation: {m.explanation}
                  </p>
                )}
                <div className="text-xs text-slate-500 mt-1.5">
                  {m.unit_topic ? `Topic: ${m.unit_topic} · ` : ''}Tags: {(m.tags || []).join(', ')}
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setEditingMcq({ ...m })}
                  className="p-2 rounded-lg text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50"
                  title="Edit MCQ"
                >
                  <Pencil className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(m.id)}
                  className="p-2 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                  title="Delete MCQ"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between pt-2">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => setPage((p) => p - 1)}
          className="rounded-xl border border-slate-300 dark:border-slate-700 px-3.5 py-1.5 text-xs font-semibold disabled:opacity-40"
        >
          Previous
        </button>
        <span className="text-xs font-semibold text-slate-500">Page {page}</span>
        <button
          type="button"
          disabled={page * 20 >= data.total}
          onClick={() => setPage((p) => p + 1)}
          className="rounded-xl border border-slate-300 dark:border-slate-700 px-3.5 py-1.5 text-xs font-semibold disabled:opacity-40"
        >
          Next
        </button>
      </div>

      {/* Edit MCQ Modal */}
      {editingMcq && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 max-h-[90vh] overflow-y-auto overscroll-contain space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">Edit MCQ #{editingMcq.id}</h3>
              <button type="button" onClick={() => setEditingMcq(null)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input value={editingMcq.book || ''} onChange={(e) => setEditingMcq({ ...editingMcq, book: e.target.value })} placeholder="Book" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs sm:text-sm" />
              <input value={editingMcq.unit || ''} onChange={(e) => setEditingMcq({ ...editingMcq, unit: e.target.value })} placeholder="Unit" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs sm:text-sm" />
              <input value={editingMcq.chapter || ''} onChange={(e) => setEditingMcq({ ...editingMcq, chapter: e.target.value })} placeholder="Chapter" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs sm:text-sm" />
              <input value={editingMcq.unit_topic || ''} onChange={(e) => setEditingMcq({ ...editingMcq, unit_topic: e.target.value })} placeholder="Topic" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs sm:text-sm" />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {meta.tags.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => toggleEditTag(t)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold border ${
                    (editingMcq.tags || []).includes(t)
                      ? 'border-indigo-600 bg-indigo-600 text-white'
                      : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {(editingMcq.tags || []).includes(t) ? '✓ ' : ''}
                  {t}
                </button>
              ))}
            </div>

            <textarea
              required
              rows={2}
              value={editingMcq.question_text}
              onChange={(e) => setEditingMcq({ ...editingMcq, question_text: e.target.value })}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm"
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {['a', 'b', 'c', 'd'].map((l) => (
                <input
                  key={l}
                  required
                  value={editingMcq[`option_${l}`]}
                  onChange={(e) => setEditingMcq({ ...editingMcq, [`option_${l}`]: e.target.value })}
                  placeholder={`Option ${l.toUpperCase()}`}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
                />
              ))}
            </div>

            <select
              value={editingMcq.correct_option}
              onChange={(e) => setEditingMcq({ ...editingMcq, correct_option: e.target.value })}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-sm font-bold"
            >
              <option value="A">Correct Answer: A</option>
              <option value="B">Correct Answer: B</option>
              <option value="C">Correct Answer: C</option>
              <option value="D">Correct Answer: D</option>
            </select>

            <textarea
              rows={3}
              value={editingMcq.explanation || ''}
              onChange={(e) => setEditingMcq({ ...editingMcq, explanation: e.target.value })}
              placeholder="Explanation"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-sm"
            />

            <div className="flex justify-end gap-2.5 pt-1">
              <button type="button" onClick={() => setEditingMcq(null)} className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-semibold">
                Cancel
              </button>
              <button type="submit" disabled={savingEdit} className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2 text-sm font-semibold">
                <Save className="w-4 h-4 shrink-0" />
                {savingEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * 5. IMPROVED LEARNER ANALYTICS (Mobile Cards + Sorting + Gender Filter + Visual Bars)
 * ========================================================================== */
function AnalyticsSection() {
  const [search, setSearch] = useState('');
  const [genderFilter, setGenderFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('recent'); // 'recent' | 'accuracy' | 'attempted' | 'streak'
  const [data, setData] = useState(null);
  const [selectedLearner, setSelectedLearner] = useState(null);

  async function load(q = search) {
    const res = await api.getAdminAnalytics(q);
    setData(res);
  }

  useEffect(() => {
    load('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const displayedLearners = useMemo(() => {
    if (!data?.learners) return [];
    let list = [...data.learners];
    if (genderFilter !== 'ALL') {
      list = list.filter((l) => l.gender === genderFilter);
    }
    if (sortBy === 'accuracy') list.sort((a, b) => b.accuracy - a.accuracy);
    else if (sortBy === 'attempted') list.sort((a, b) => b.attempted - a.attempted);
    else if (sortBy === 'streak') list.sort((a, b) => b.best_streak - a.best_streak);
    return list;
  }, [data, genderFilter, sortBy]);

  async function handleExportCsv() {
    const res = await api.exportLearnersCsv();
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'learner-progress.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  async function openLearnerDetail(id) {
    const detail = await api.getAdminLearnerDetail(id);
    setSelectedLearner(detail);
  }

  async function handleDeleteLearner(l) {
    if (!window.confirm(`Delete user "${l.name}"${l.username ? ` (@${l.username})` : ''} and all their progress permanently?`)) {
      return;
    }
    await api.deleteAdminLearner(l.id);
    if (selectedLearner?.learner?.id === l.id) setSelectedLearner(null);
    load(search);
  }

  if (!data) return <div className="p-8 text-center text-slate-500">Loading analytics...</div>;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs font-semibold text-slate-500">Total MCQs</div>
          <div className="text-2xl font-extrabold mt-1">{data.kpis.total_mcqs.toLocaleString()}</div>
        </div>
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs font-semibold text-slate-500">Learners</div>
          <div className="text-2xl font-extrabold mt-1">{data.kpis.total_learners.toLocaleString()}</div>
        </div>
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs font-semibold text-slate-500">Exams Done</div>
          <div className="text-2xl font-extrabold mt-1">{data.kpis.total_tests.toLocaleString()}</div>
        </div>
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs font-semibold text-slate-500">Avg Accuracy</div>
          <div className="text-2xl font-extrabold text-indigo-600 dark:text-indigo-400 mt-1">
            {data.kpis.avg_accuracy}%
          </div>
        </div>
      </div>

      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        {/* Cleanly Aligned Search & Filter Controls */}
        <div className="space-y-2.5">
          <div className="flex items-stretch gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && load(search)}
                placeholder="Search learner by name..."
                className="w-full h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-10 pr-3 text-sm"
              />
            </div>
            <button
              type="button"
              onClick={() => load(search)}
              className="h-10 shrink-0 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white px-4 text-sm font-semibold transition"
            >
              Search
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="col-span-2 sm:col-span-1 h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-xs sm:text-sm font-medium"
            >
              <option value="recent">Sort: Recently Active</option>
              <option value="accuracy">Sort: Highest Accuracy</option>
              <option value="attempted">Sort: Most Attempted</option>
              <option value="streak">Sort: Best Streak</option>
            </select>

            <select
              value={genderFilter}
              onChange={(e) => setGenderFilter(e.target.value)}
              className="h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-xs sm:text-sm font-medium"
            >
              <option value="ALL">All Genders</option>
              <option value="Male">Male</option>
              <option value="Female">Female</option>
              <option value="Other">Other</option>
            </select>

            <button
              type="button"
              onClick={handleExportCsv}
              className="h-10 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-xs sm:text-sm font-semibold hover:bg-slate-100 dark:hover:bg-slate-700 transition"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {/* Mobile Card View (< 768px) */}
        <div className="md:hidden space-y-3">
          {displayedLearners.map((l) => (
            <div
              key={l.id}
              onClick={() => openLearnerDetail(l.id)}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-2.5 cursor-pointer hover:border-indigo-400 transition"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-bold text-sm text-slate-900 dark:text-white">
                    {l.name}{' '}
                    {l.username && <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">@{l.username}</span>}
                  </div>
                  <div className="text-xs text-slate-500">
                    Age {l.age} · {l.gender} · {l.tests_taken} exams
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-orange-100 dark:bg-orange-950/60 text-orange-700 dark:text-orange-300 px-2.5 py-0.5 text-xs font-bold">
                  <Flame className="w-3 h-3" /> {l.best_streak}
                </span>
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-600 dark:text-slate-400">
                    {l.right_count} / {l.attempted} Right
                  </span>
                  <span className="font-extrabold text-indigo-600 dark:text-indigo-400">{l.accuracy}%</span>
                </div>
                <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      l.accuracy >= 75 ? 'bg-emerald-500' : l.accuracy >= 50 ? 'bg-amber-500' : 'bg-rose-500'
                    }`}
                    style={{ width: `${l.accuracy}%` }}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Desktop Table View (>= 768px) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs uppercase text-slate-500">
                <th className="py-2.5 pr-3">Learner</th>
                <th className="py-2.5 px-3">Right / Attempted</th>
                <th className="py-2.5 px-3 w-44">Accuracy</th>
                <th className="py-2.5 px-3">Best Streak</th>
                <th className="py-2.5 pl-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {displayedLearners.map((l) => (
                <tr key={l.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-3 pr-3">
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {l.name}{' '}
                      {l.username && <span className="text-xs text-indigo-600 dark:text-indigo-400">@{l.username}</span>}
                    </div>
                    <div className="text-xs text-slate-500">Age {l.age} · {l.gender}</div>
                  </td>
                  <td className="py-3 px-3 font-medium">
                    {l.right_count} / {l.attempted}
                  </td>
                  <td className="py-3 px-3">
                    <div className="flex items-center gap-2">
                      <div className="flex-1 h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            l.accuracy >= 75 ? 'bg-emerald-500' : l.accuracy >= 50 ? 'bg-amber-500' : 'bg-rose-500'
                          }`}
                          style={{ width: `${l.accuracy}%` }}
                        />
                      </div>
                      <span className="text-xs font-extrabold w-9 text-right">{l.accuracy}%</span>
                    </div>
                  </td>
                  <td className="py-3 px-3 font-bold text-orange-500">{l.best_streak}</td>
                  <td className="py-3 pl-3 text-right space-x-3">
                    <button
                      type="button"
                      onClick={() => openLearnerDetail(l.id)}
                      className="text-indigo-600 dark:text-indigo-400 text-xs font-bold hover:underline"
                    >
                      View Details
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteLearner(l)}
                      className="text-rose-600 text-xs font-bold hover:underline"
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {selectedLearner && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 max-h-[85vh] overflow-y-auto overscroll-contain space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold">{selectedLearner.learner.name}</h3>
                <p className="text-xs text-slate-500">
                  Age {selectedLearner.learner.age} · {selectedLearner.learner.gender} · Best Streak:{' '}
                  {selectedLearner.learner.best_streak}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleDeleteLearner(selectedLearner.learner)}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-2.5 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete User
                </button>
                <button type="button" onClick={() => setSelectedLearner(null)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div>
              <h4 className="text-sm font-bold mb-2">Chapter Breakdown</h4>
              {selectedLearner.chapters.length === 0 ? (
                <p className="text-xs text-slate-500">No answers recorded yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {selectedLearner.chapters.map((c) => (
                    <div key={c.chapter}>
                      <div className="flex justify-between text-xs mb-1">
                        <span>{c.chapter}</span>
                        <span className="font-bold">{c.right_count}/{c.attempted} ({c.accuracy}%)</span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div className={`h-full rounded-full ${c.accuracy >= 75 ? 'bg-emerald-500' : c.accuracy >= 50 ? 'bg-amber-500' : 'bg-rose-500'}`} style={{ width: `${c.accuracy}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h4 className="text-sm font-bold mb-2">Recent Exams</h4>
              {selectedLearner.tests.length === 0 ? (
                <p className="text-xs text-slate-500">No completed exams yet.</p>
              ) : (
                <div className="space-y-2">
                  {selectedLearner.tests.map((t) => (
                    <div key={t.id} className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-2.5 flex justify-between text-xs">
                      <span>{t.chapter_filter || 'All Chapters'}</span>
                      <span className="font-bold">{t.correct_count}/{t.total_questions} ({t.accuracy}%)</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * 5B. STUDENT SUPPORT & PASSWORD RESET REQUESTS
 * ========================================================================== */
function RequestsSection({ onChanged }) {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [newPasswords, setNewPasswords] = useState({});
  const [notes, setNotes] = useState({});
  const [busyId, setBusyId] = useState(null);
  const [msg, setMsg] = useState('');

  async function load() {
    setLoading(true);
    try {
      const res = await api.getAdminRequests();
      setRequests(res.requests || []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleResetPassword(r) {
    const np = newPasswords[r.id] || '';
    if (np.length < 4) {
      alert('Enter a new password / PIN of at least 4 characters.');
      return;
    }
    setBusyId(r.id);
    setMsg('');
    try {
      await api.resetLearnerPasswordFromRequest(r.id, {
        new_password: np,
        admin_note: notes[r.id] || '',
      });
      setMsg(`Password reset for @${r.username} and request resolved!`);
      await load();
      onChanged?.();
    } catch (err) {
      alert(err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleResolveOther(r) {
    setBusyId(r.id);
    setMsg('');
    try {
      await api.resolveAdminRequest(r.id, { admin_note: notes[r.id] || '' });
      setMsg('Request marked as resolved.');
      await load();
      onChanged?.();
    } catch (err) {
      alert(err.message);
    } finally {
      setBusyId(null);
    }
  }

  const pendingCount = requests.filter((r) => r.status === 'pending').length;

  return (
    <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Bell className="w-5 h-5 text-indigo-500 shrink-0" />
            User Requests ({pendingCount} Pending)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Reset forgotten student passwords/PINs or resolve general student requests.
          </p>
        </div>
      </div>

      {msg && (
        <div className="rounded-xl px-4 py-3 text-sm border bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300">
          {msg}
        </div>
      )}

      {loading ? (
        <div className="py-8 text-center text-sm text-slate-500">Loading requests...</div>
      ) : requests.length === 0 ? (
        <div className="py-10 text-center text-sm text-slate-500">No student requests yet.</div>
      ) : (
        <div className="space-y-3">
          {requests.map((r) => (
            <div
              key={r.id}
              className={`rounded-xl border p-4 space-y-3 ${
                r.status === 'pending'
                  ? 'border-amber-200 dark:border-amber-900/60 bg-amber-50/30 dark:bg-amber-950/10'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 opacity-80'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                      r.request_type === 'password_reset'
                        ? 'bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300'
                        : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {r.request_type === 'password_reset' ? 'Password Reset' : 'General Request'}
                  </span>
                  <span className="font-bold text-sm text-slate-900 dark:text-white">
                    {r.learner_name || (r.username ? `@${r.username}` : 'Guest')}
                  </span>
                  {r.username && <span className="text-xs text-indigo-600 dark:text-indigo-400">@{r.username}</span>}
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                    r.status === 'pending'
                      ? 'bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200'
                      : 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                  }`}
                >
                  {r.status === 'pending' ? 'Pending' : 'Resolved'}
                </span>
              </div>

              {r.message && (
                <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300">{r.message}</p>
              )}

              <div className="text-[11px] text-slate-500">
                Submitted: {new Date(r.created_at).toLocaleString()}
                {r.resolved_at && ` · Resolved: ${new Date(r.resolved_at).toLocaleString()}`}
                {r.admin_note && ` · Note: ${r.admin_note}`}
              </div>

              {r.status === 'pending' && (
                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  {r.request_type === 'password_reset' && (
                    <input
                      type="text"
                      value={newPasswords[r.id] || ''}
                      onChange={(e) => setNewPasswords((p) => ({ ...p, [r.id]: e.target.value }))}
                      placeholder="New Password / PIN (4+ chars)"
                      className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                    />
                  )}
                  <input
                    type="text"
                    value={notes[r.id] || ''}
                    onChange={(e) => setNotes((n) => ({ ...n, [r.id]: e.target.value }))}
                    placeholder="Admin note (optional)"
                    className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                  {r.request_type === 'password_reset' ? (
                    <button
                      type="button"
                      disabled={busyId === r.id}
                      onClick={() => handleResetPassword(r)}
                      className="shrink-0 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 text-xs font-semibold"
                    >
                      {busyId === r.id ? 'Resetting...' : 'Reset Password'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busyId === r.id}
                      onClick={() => handleResolveOther(r)}
                      className="shrink-0 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 text-xs font-semibold"
                    >
                      {busyId === r.id ? 'Saving...' : 'Mark Resolved'}
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * 6. ADMIN TEAM & GRANULAR PERMISSIONS (RBAC)
 * ========================================================================== */
function TeamSection({ currentAdminId, isSuperAdmin }) {
  const [admins, setAdmins] = useState([]);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [perms, setPerms] = useState({
    can_upload: true,
    can_manage_bank: false,
    can_create_tests: false,
    can_view_test_results: true,
    can_view_data: true,
    can_create_admin: false,
    can_use_ai: false,
    can_use_bookly_lm: false,
  });
  const [msg, setMsg] = useState('');

  async function load() {
    const res = await api.getAdmins();
    setAdmins(res.admins);
  }

  useEffect(() => {
    load();
  }, []);

  async function handleCreate(e) {
    e.preventDefault();
    setMsg('');
    try {
      await api.createAdmin({ name, email, password, ...perms });
      setName('');
      setEmail('');
      setPassword('');
      setMsg('New admin created successfully!');
      load();
    } catch (err) {
      setMsg(err.message);
    }
  }

  async function togglePerm(a, field) {
    await api.updateAdminPermissions(a.id, {
      can_upload: field === 'can_upload' ? !a.can_upload : a.can_upload,
      can_manage_bank: field === 'can_manage_bank' ? !a.can_manage_bank : a.can_manage_bank,
      can_create_tests: field === 'can_create_tests' ? !a.can_create_tests : a.can_create_tests,
      can_view_test_results: field === 'can_view_test_results' ? !a.can_view_test_results : a.can_view_test_results,
      can_view_data: field === 'can_view_data' ? !a.can_view_data : a.can_view_data,
      can_create_admin: field === 'can_create_admin' ? !a.can_create_admin : a.can_create_admin,
      can_use_ai: field === 'can_use_ai' ? !a.can_use_ai : Boolean(a.can_use_ai),
      can_use_bookly_lm: field === 'can_use_bookly_lm' ? !a.can_use_bookly_lm : Boolean(a.can_use_bookly_lm),
    });
    load();
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
      <form
        onSubmit={handleCreate}
        className="xl:col-span-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4 h-fit"
      >
        <h2 className="text-base font-bold flex items-center gap-2">
          <UserPlus className="w-5 h-5 text-indigo-500 shrink-0" />
          Create New Admin / Staff
        </h2>

        <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Full Name" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm" />
        <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email Address" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm" />
        <div className="relative">
          <input
            required
            type={showPassword ? 'text' : 'password'}
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Temporary Password (min 6 chars)"
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-3.5 pr-11 py-2.5 text-sm"
          />
          <button
            type="button"
            onClick={() => setShowPassword((s) => !s)}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition"
          >
            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        </div>

        <div className="space-y-2 pt-1">
          <div className="text-xs font-bold uppercase text-slate-500">Permissions</div>
          {[
            ['can_upload', 'Create & Draft MCQs / Bulk Import'],
            ['can_manage_bank', 'Publish Drafts, Edit Question Bank & Tags'],
            ['can_create_tests', 'Create, Pause & Delete Published Tests'],
            ['can_view_test_results', 'View Test Scores & Student Answers'],
            ['can_view_data', 'View Learner Data & Export CSV'],
            ['can_use_ai', 'AI Assistant Access (Private Chats & Personas)'],
            ['can_use_bookly_lm', 'Bookly LM Access (Notebooks & Source RAG)'],
            ...(isSuperAdmin ? [['can_create_admin', 'Create & Manage New Admins (Super Admin Only)']] : []),
          ].map(([key, label]) => (
            <label
              key={key}
              className={`flex items-center gap-2.5 text-sm cursor-pointer ${
                key === 'can_create_admin' ? 'pt-1.5 mt-1.5 border-t border-slate-200 dark:border-slate-800 text-amber-700 dark:text-amber-300 font-medium' : ''
              }`}
            >
              <input
                type="checkbox"
                checked={perms[key]}
                onChange={(e) => setPerms((p) => ({ ...p, [key]: e.target.checked }))}
                className="rounded border-slate-300 text-indigo-600"
              />
              <span>{label}</span>
            </label>
          ))}
        </div>

        {msg && <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">{msg}</p>}

        <button type="submit" className="w-full rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-2.5 text-sm">
          Create Admin Account
        </button>
      </form>

      <div className="xl:col-span-7 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
        <h2 className="text-base font-bold">Existing Admins ({admins.length})</h2>
        <div className="space-y-3">
          {admins.map((a) => (
            <div key={a.id} className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-bold text-sm">
                    {a.name}{' '}
                    {a.is_super_admin && (
                      <span className="ml-1 rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 px-2 py-0.5 text-[10px]">
                        Super Admin
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500">{a.email}</div>
                </div>
                {!a.is_super_admin && a.id !== currentAdminId && (
                  <button
                    type="button"
                    onClick={async () => {
                      if (window.confirm(`Remove admin ${a.name}?`)) {
                        await api.deleteAdmin(a.id);
                        load();
                      }
                    }}
                    className="text-rose-500 hover:text-rose-700 p-1"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {[
                  ['can_upload', 'Create/Draft MCQs'],
                  ['can_manage_bank', 'Manage Bank'],
                  ['can_create_tests', 'Make Tests'],
                  ['can_view_test_results', 'Test Results'],
                  ['can_view_data', 'Learner Data'],
                  ['can_use_ai', 'AI Access'],
                  ['can_use_bookly_lm', 'Bookly LM'],
                  ['can_create_admin', 'Manage Admins'],
                ].map(([field, label]) => {
                  const locked = a.is_super_admin || (field === 'can_create_admin' && !isSuperAdmin);
                  const isAdminRole = field === 'can_create_admin';
                  return (
                    <button
                      key={field}
                      type="button"
                      disabled={locked}
                      onClick={() => togglePerm(a, field)}
                      title={field === 'can_create_admin' && !isSuperAdmin ? 'Only Super Admin can change this role' : undefined}
                      className={`rounded-full px-3 py-1 text-xs font-semibold border transition disabled:opacity-60 ${
                        a[field]
                          ? isAdminRole
                            ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300'
                            : 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-400'
                      }`}
                    >
                      {a[field] ? '✓ ' : '+ '}
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}


/* ============================================================================
 * 7. PUBLISHED TESTS & PER-LEARNER QUESTION-BY-QUESTION RESULTS
 * ========================================================================== */
function PublishedTestsSection({ meta, canCreateTests, canViewTestResults }) {
  const [view, setView] = useState('home'); // 'home' | 'step1' | 'step2'
  const [tests, setTests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [book, setBook] = useState('ALL');
  const [unit, setUnit] = useState('ALL');
  const [chapter, setChapter] = useState('ALL');
  const [topic, setTopic] = useState('ALL');
  const [tags, setTags] = useState([]);
  const [count, setCount] = useState('20');
  const [timeLimitMin, setTimeLimitMin] = useState('30');
  const [selectionMode, setSelectionMode] = useState('filter'); // 'filter' | 'custom'
  const [bankSearch, setBankSearch] = useState('');
  const [bankItems, setBankItems] = useState([]);
  const [loadingBank, setLoadingBank] = useState(false);
  const [selectedMcqIds, setSelectedMcqIds] = useState([]);
  const [customMcqs, setCustomMcqs] = useState([]);
  const [creating, setCreating] = useState(false);
  const [msg, setMsg] = useState('');

  // Results modal state
  const [resultsModal, setResultsModal] = useState(null);
  const [selectedAttempt, setSelectedAttempt] = useState(null);

  async function load() {
    setLoading(true);
    try {
      const res = await api.getAdminPublishedTests();
      setTests(res.tests || []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function loadBankPicker(q = bankSearch) {
    setLoadingBank(true);
    try {
      const res = await api.manageMcqs({
        status: 'published',
        search: q,
        book,
        unit,
        chapter,
        unit_topic: topic,
        page: 1,
        page_size: 40,
      });
      setBankItems(res.mcqs || []);
    } finally {
      setLoadingBank(false);
    }
  }

  useEffect(() => {
    if (view === 'step2' && selectionMode === 'custom') {
      loadBankPicker(bankSearch);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, selectionMode, book, unit, chapter, topic]);

  function toggleSelectedMcq(id) {
    setSelectedMcqIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function addCustomTestMcq() {
    setCustomMcqs((prev) => [...prev, emptyMcqCard()]);
  }

  function updateCustomTestMcq(idx, field, val) {
    setCustomMcqs((prev) => prev.map((c, i) => (i === idx ? { ...c, [field]: val } : c)));
  }

  function toggleTag(t) {
    setTags((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]));
  }

  function resetBuilder() {
    setTitle('');
    setDescription('');
    setBook('ALL');
    setUnit('ALL');
    setChapter('ALL');
    setTopic('ALL');
    setTags([]);
    setCount('20');
    setTimeLimitMin('30');
    setSelectionMode('filter');
    setSelectedMcqIds([]);
    setCustomMcqs([]);
    setMsg('');
  }

  async function handleCreate(e) {
    e.preventDefault();
    setMsg('');
    setCreating(true);
    try {
      if (selectionMode === 'custom' && selectedMcqIds.length === 0 && customMcqs.length === 0) {
        throw new Error('Select at least one MCQ from the bank or create a new MCQ for this test.');
      }
      await api.createPublishedTest({
        title,
        description,
        book,
        unit,
        chapter,
        unit_topic: topic,
        tags,
        count: count === 'ALL' ? 'ALL' : Number(count) || 20,
        time_limit_min: Number(timeLimitMin) || 0,
        selected_mcq_ids: selectionMode === 'custom' ? selectedMcqIds : [],
        new_mcqs: selectionMode === 'custom' ? customMcqs : [],
      });
      resetBuilder();
      setView('home');
      setMsg('Test published! Students now see a notification banner on their Home screen.');
      await load();
    } catch (err) {
      setMsg(err.message);
    } finally {
      setCreating(false);
    }
  }

  async function openResults(test) {
    const res = await api.getPublishedTestResults(test.id);
    setResultsModal(res);
    setSelectedAttempt(null);
  }

  async function openAttemptAnswers(attempt) {
    const res = await api.getAdminSessionAnswers(attempt.session_id);
    setSelectedAttempt({ ...attempt, answers: res.answers || [] });
  }

  /* STEP 1: Test Title, Time Limit, Book/Unit/Chapter/Topic/Tags */
  if (view === 'step1' && canCreateTests) {
    return (
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <span className="rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 px-3 py-1 text-xs font-bold">
              New Test · Step 1 of 2
            </span>
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-white mt-2">
              Test Details &amp; Categories
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setView('home')}
            className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white"
          >
            <ArrowLeft className="w-4 h-4" /> Back
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold uppercase text-slate-500 mb-1">Test Title</label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Weekly Quiz #1"
              className="w-full h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold uppercase text-slate-500 mb-1">Time Limit (Min, 0 = Untimed)</label>
            <input
              type="number"
              min={0}
              max={300}
              value={timeLimitMin}
              onChange={(e) => setTimeLimitMin(e.target.value)}
              className="w-full h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold uppercase text-slate-500 mb-1">Instructions (Optional)</label>
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Short instructions for students..."
            className="w-full h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-sm"
          />
        </div>

        {(() => {
          const opts = computeCascadingOptions(meta.combinations, meta, { book, unit, chapter });
          return (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {opts.books.length > 0 && (
                <select value={book} onChange={(e) => { setBook(e.target.value); setUnit('ALL'); setChapter('ALL'); setTopic('ALL'); }} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-xs font-medium">
                  <option value="ALL">All Books</option>
                  {opts.books.map((b) => <option key={b.name} value={b.name}>{b.name} ({b.count})</option>)}
                </select>
              )}
              {opts.units.length > 0 && (
                <select value={unit} onChange={(e) => { setUnit(e.target.value); setChapter('ALL'); setTopic('ALL'); }} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-xs font-medium">
                  <option value="ALL">All Units</option>
                  {opts.units.map((u) => <option key={u.name} value={u.name}>{u.name} ({u.count})</option>)}
                </select>
              )}
              {opts.chapters.length > 0 && (
                <select value={chapter} onChange={(e) => { setChapter(e.target.value); setTopic('ALL'); }} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-xs font-medium">
                  <option value="ALL">All Chapters</option>
                  {opts.chapters.map((c) => <option key={c.name} value={c.name}>{c.name} ({c.count})</option>)}
                </select>
              )}
              {opts.topics.length > 0 && (
                <select value={topic} onChange={(e) => setTopic(e.target.value)} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-xs font-medium">
                  <option value="ALL">All Topics</option>
                  {opts.topics.map((t) => <option key={t.name} value={t.name}>{t.name} ({t.count})</option>)}
                </select>
              )}
            </div>
          );
        })()}

        <div className="flex flex-wrap gap-1.5">
          {meta.tags.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => toggleTag(t)}
              className={`rounded-full px-3 py-1 text-xs font-semibold border ${
                tags.includes(t)
                  ? 'border-indigo-600 bg-indigo-600 text-white'
                  : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              {tags.includes(t) ? '✓ ' : ''}
              {t}
            </button>
          ))}
        </div>

        {msg && <p className="text-xs font-semibold text-rose-600">{msg}</p>}

        <button
          type="button"
          onClick={() => {
            if (!title.trim()) {
              setMsg('Please enter a test title first.');
              return;
            }
            setMsg('');
            setView('step2');
          }}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold px-6 py-3 text-sm transition"
        >
          <span>Continue to Select / Add MCQs</span>
          <ArrowRight className="w-4 h-4 shrink-0" />
        </button>
      </div>
    );
  }

  /* STEP 2: Pick from Bank, Create New MCQs, or Random by Filter -> Publish */
  if (view === 'step2' && canCreateTests) {
    return (
      <form onSubmit={handleCreate} className="space-y-4">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <button
              type="button"
              onClick={() => setView('step1')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline mb-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Change Title / Categories
            </button>
            <div className="text-sm font-bold text-slate-900 dark:text-white">{title}</div>
            <div className="text-xs text-slate-500">
              {[book !== 'ALL' && book, unit !== 'ALL' && unit, chapter !== 'ALL' && chapter, topic !== 'ALL' && topic].filter(Boolean).join(' · ') || 'All Categories'} ·{' '}
              {Number(timeLimitMin) > 0 ? `${timeLimitMin} min` : 'Untimed'}
            </div>
          </div>
          <span className="rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 px-3 py-1 text-xs font-bold">
            Step 2 of 2
          </span>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setSelectionMode('filter')}
              className={`rounded-xl px-3 py-2.5 text-xs sm:text-sm font-bold border transition ${
                selectionMode === 'filter'
                  ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              Random by Filter
            </button>
            <button
              type="button"
              onClick={() => setSelectionMode('custom')}
              className={`rounded-xl px-3 py-2.5 text-xs sm:text-sm font-bold border transition ${
                selectionMode === 'custom'
                  ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              Pick &amp; Create MCQs ({selectedMcqIds.length + customMcqs.length})
            </button>
          </div>

          {selectionMode === 'filter' ? (
            <div>
              <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
                Number of Random MCQs
              </label>
              <input
                type="number"
                min={1}
                max={500}
                value={count}
                onChange={(e) => setCount(e.target.value)}
                className="w-full sm:w-48 h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-sm"
              />
            </div>
          ) : (
            <div className="space-y-4">
              <div className="space-y-2.5">
                <div className="text-xs font-bold uppercase text-slate-600 dark:text-slate-300">
                  1. Pick from Question Bank ({selectedMcqIds.length} selected)
                </div>
                <div className="flex items-stretch gap-2">
                  <input
                    value={bankSearch}
                    onChange={(e) => setBankSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        loadBankPicker(bankSearch);
                      }
                    }}
                    placeholder="Search bank MCQs..."
                    className="flex-1 min-w-0 h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => loadBankPicker(bankSearch)}
                    className="h-9 shrink-0 rounded-xl bg-indigo-600 text-white px-3.5 text-xs font-semibold"
                  >
                    Find
                  </button>
                </div>
                <div className="max-h-60 overflow-y-auto overscroll-contain space-y-1.5 pr-1">
                  {loadingBank ? (
                    <p className="text-xs text-slate-500 py-3 text-center">Loading bank MCQs...</p>
                  ) : bankItems.length === 0 ? (
                    <p className="text-xs text-slate-500 py-3 text-center">No matching MCQs found.</p>
                  ) : (
                    bankItems.map((m) => {
                      const checked = selectedMcqIds.includes(m.id);
                      return (
                        <label
                          key={m.id}
                          className={`flex items-start gap-2.5 rounded-xl border p-2.5 cursor-pointer text-xs transition ${
                            checked
                              ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40'
                              : 'border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/40'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSelectedMcq(m.id)}
                            className="mt-0.5 rounded border-slate-300 text-indigo-600"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold text-slate-800 dark:text-slate-100 line-clamp-2">
                              #{m.id} · {m.question_text}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {[m.book, m.unit, m.chapter].filter(Boolean).join(' · ')}
                            </div>
                          </div>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="space-y-2.5 pt-3 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase text-slate-600 dark:text-slate-300">
                    2. Create New MCQs for This Test ({customMcqs.length})
                  </span>
                  <button
                    type="button"
                    onClick={addCustomTestMcq}
                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white px-3 py-1.5 text-xs font-semibold"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add New MCQ
                  </button>
                </div>

                {customMcqs.map((cm, idx) => (
                  <div
                    key={cm.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400">
                        New MCQ #{idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => setCustomMcqs((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-xs text-rose-600 hover:underline"
                      >
                        Remove
                      </button>
                    </div>
                    <textarea
                      required
                      rows={2}
                      value={cm.question_text}
                      onChange={(e) => updateCustomTestMcq(idx, 'question_text', e.target.value)}
                      placeholder="Question text..."
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {['a', 'b', 'c', 'd'].map((l) => (
                        <input
                          key={l}
                          required
                          value={cm[`option_${l}`]}
                          onChange={(e) => updateCustomTestMcq(idx, `option_${l}`, e.target.value)}
                          placeholder={`Option ${l.toUpperCase()}`}
                          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                        />
                      ))}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <select
                        value={cm.correct_option}
                        onChange={(e) => updateCustomTestMcq(idx, 'correct_option', e.target.value)}
                        className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-bold"
                      >
                        <option value="A">Correct: A</option>
                        <option value="B">Correct: B</option>
                        <option value="C">Correct: C</option>
                        <option value="D">Correct: D</option>
                      </select>
                      <input
                        value={cm.explanation}
                        onChange={(e) => updateCustomTestMcq(idx, 'explanation', e.target.value)}
                        placeholder="Explanation (optional)"
                        className="sm:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {msg && <p className="text-xs font-semibold text-rose-600">{msg}</p>}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={() => setView('home')}
              className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-sm font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white font-semibold px-6 py-2.5 text-sm transition"
            >
              <Bell className="w-4 h-4 shrink-0" />
              {creating ? 'Publishing...' : 'Publish Test Now'}
            </button>
          </div>
        </div>
      </form>
    );
  }

  /* HOME: Create New Test button + Published Tests & Results */
  return (
    <div className="space-y-5">
      {canCreateTests && (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Bell className="w-5 h-5 text-amber-500 shrink-0" />
              Published Tests &amp; Results
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Create an official test for students and inspect every student&apos;s score and answer breakdown.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              resetBuilder();
              setView('step1');
            }}
            className="shrink-0 inline-flex items-center justify-center gap-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-semibold px-4 py-2.5 text-sm transition"
          >
            <PlusCircle className="w-4 h-4 shrink-0" />
            New Test
          </button>
        </div>
      )}

      {msg && (
        <div className="rounded-xl px-4 py-3 text-sm border bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300">
          {msg}
        </div>
      )}

      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
        <h2 className="text-base font-bold">Published Tests ({tests.length})</h2>
        {loading ? (
          <p className="text-sm text-slate-500">Loading tests...</p>
        ) : tests.length === 0 ? (
          <p className="text-sm text-slate-500">No published tests yet.</p>
        ) : (
          <div className="space-y-3">
            {tests.map((t) => (
              <div
                key={t.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-sm text-slate-900 dark:text-white">{t.title}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        t.is_active
                          ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                          : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {t.is_active ? 'Active' : 'Paused'}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500">
                    {t.question_count} MCQs · {t.time_limit_min > 0 ? `${t.time_limit_min} min` : 'Untimed'} ·{' '}
                    {t.attempts_count} attempts (Avg {t.avg_accuracy}%)
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {canViewTestResults && (
                    <button
                      type="button"
                      onClick={() => openResults(t)}
                      className="rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white px-3.5 py-1.5 text-xs font-semibold"
                    >
                      View Results ({t.attempts_count})
                    </button>
                  )}
                  {canCreateTests && (
                    <>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.togglePublishedTest(t.id, !t.is_active);
                          load();
                        }}
                        className="rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold"
                      >
                        {t.is_active ? 'Pause' : 'Activate'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if (window.confirm(`Delete "${t.title}"?`)) {
                            await api.deletePublishedTest(t.id);
                            load();
                          }
                        }}
                        className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Results & Question-by-Question Inspector Modal */}
      {resultsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 max-h-[88vh] overflow-y-auto overscroll-contain space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-lg font-bold">{resultsModal.test.title} — Results</h3>
                <p className="text-xs text-slate-500">
                  {resultsModal.results.length} submission(s) · Tap any student to inspect every right &amp; wrong answer
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setResultsModal(null);
                  setSelectedAttempt(null);
                }}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {selectedAttempt ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setSelectedAttempt(null)}
                    className="inline-flex items-center gap-1 text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" /> Back to all students
                  </button>
                  <span className="text-xs font-bold">
                    {selectedAttempt.learner_name}: {selectedAttempt.correct_count}/{selectedAttempt.total_questions} ({selectedAttempt.accuracy}%)
                  </span>
                </div>

                {selectedAttempt.answers.map((a, idx) => (
                  <div
                    key={a.id}
                    className={`rounded-xl border p-3.5 space-y-1.5 ${
                      a.is_correct
                        ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20'
                        : 'border-rose-200 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/20'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-500">Q{idx + 1} · {a.chapter}</span>
                      {a.is_correct ? (
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Correct ({a.selected_option})
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-rose-700 dark:text-rose-400">
                          <XCircle className="w-3.5 h-3.5" /> Picked {a.selected_option} · Ans {a.correct_option}
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-medium text-slate-900 dark:text-white">{a.question_text}</p>
                  </div>
                ))}
              </div>
            ) : resultsModal.results.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">No student submissions yet.</p>
            ) : (
              <div className="space-y-2.5">
                {resultsModal.results.map((r) => (
                  <div
                    key={r.session_id}
                    onClick={() => openAttemptAnswers(r)}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 flex items-center justify-between gap-3 cursor-pointer hover:border-indigo-400 transition"
                  >
                    <div>
                      <div className="font-bold text-sm text-slate-900 dark:text-white">{r.learner_name}</div>
                      <div className="text-xs text-slate-500">
                        Age {r.age} · {r.gender} · {new Date(r.completed_at).toLocaleString()}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-sm font-extrabold text-indigo-600 dark:text-indigo-400">
                        {r.correct_count} / {r.total_questions} ({r.accuracy}%)
                      </div>
                      <div className="text-[11px] font-semibold text-indigo-500">Inspect Answers →</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function AiAssistantSection({ meta, canManageBank, onSaved }) {
  const [configured, setConfigured] = useState(true);
  const [models, setModels] = useState([
    { id: 1, model_id: 'gemini-4-hydrogen', display_name: 'Gemini 4 Hydrogen', is_default: true },
    { id: 2, model_id: 'gemini-3.8-flash', display_name: 'Gemini 3.8 Flash', is_default: false },
  ]);
  const [selectedModel, setSelectedModel] = useState('gemini-4-hydrogen');
  const [showModelsPanel, setShowModelsPanel] = useState(false);
  const [newModelId, setNewModelId] = useState('');
  const [newModelName, setNewModelName] = useState('');
  const [modelBusy, setModelBusy] = useState(false);

  const [mode, setMode] = useState('chat'); // 'chat' | 'extract_mcqs'
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [files, setFiles] = useState([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [copiedIdx, setCopiedIdx] = useState(null);

  // Extracted MCQs save controls
  const [extractedMcqs, setExtractedMcqs] = useState([]);
  const [saveBook, setSaveBook] = useState(meta.books?.[0]?.name || 'General Book');
  const [saveUnit, setSaveUnit] = useState('');
  const [saveChapter, setSaveChapter] = useState('');
  const [saveTopic, setSaveTopic] = useState('');
  const [savingMcqs, setSavingMcqs] = useState(false);
  const [saveBanner, setSaveBanner] = useState('');

  useEffect(() => {
    api.getAiStatus()
      .then((res) => {
        setConfigured(Boolean(res.configured));
        if (Array.isArray(res.models) && res.models.length > 0) {
          setModels(res.models);
          const def = res.models.find((m) => m.is_default) || res.models[0];
          setSelectedModel(def.model_id);
        }
      })
      .catch(() => {});
  }, []);

  async function handleAddModel(e) {
    e.preventDefault();
    if (!newModelId.trim()) return;
    setModelBusy(true);
    setError('');
    try {
      const res = await api.addAiModel({
        model_id: newModelId.trim(),
        display_name: newModelName.trim() || newModelId.trim(),
      });
      const updated = await api.getAiModels();
      setModels(updated.models || []);
      if (res.model?.model_id) setSelectedModel(res.model.model_id);
      setNewModelId('');
      setNewModelName('');
    } catch (err) {
      setError(err.message);
    } finally {
      setModelBusy(false);
    }
  }

  async function handleDeleteModel(id) {
    setModelBusy(true);
    setError('');
    try {
      await api.deleteAiModel(id);
      const updated = await api.getAiModels();
      const nextList = updated.models || [];
      setModels(nextList);
      if (nextList.length > 0 && !nextList.some((m) => m.model_id === selectedModel)) {
        setSelectedModel(nextList[0].model_id);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setModelBusy(false);
    }
  }

  function handleFileChange(e) {
    const picked = Array.from(e.target.files || []);
    if (!picked.length) return;
    setFiles((prev) => [...prev, ...picked].slice(0, 5));
    e.target.value = '';
  }

  function removeFile(idx) {
    setFiles((prev) => prev.filter((_, i) => i !== idx));
  }

  async function handleSend(e) {
    if (e) e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed && files.length === 0) return;

    setError('');
    setSaveBanner('');
    const currentFiles = [...files];
    const userBubble = {
      role: 'user',
      text: trimmed || (currentFiles.length ? `Analyze ${currentFiles.length} attached file(s)` : ''),
      files: currentFiles.map((f) => ({ name: f.name, type: f.type })),
      mode,
    };

    const nextMessages = [...messages, userBubble];
    setMessages(nextMessages);
    setInput('');
    setFiles([]);
    setSending(true);

    try {
      const fd = new FormData();
      fd.append('model', selectedModel);
      fd.append('mode', mode);
      fd.append('message', trimmed);
      fd.append(
        'history',
        JSON.stringify(
          messages
            .filter((m) => m.role === 'user' || m.role === 'model')
            .map((m) => ({ role: m.role, text: m.text }))
        )
      );
      currentFiles.forEach((f) => fd.append('files', f));

      const res = await api.sendAiChat(fd);
      setMessages((prev) => [
        ...prev,
        {
          role: 'model',
          text: res.reply || '',
          model: res.model || selectedModel,
        },
      ]);

      if (mode === 'extract_mcqs' && Array.isArray(res.mcqs)) {
        setExtractedMcqs(res.mcqs);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  }

  async function handleSaveExtracted(targetStatus) {
    if (!extractedMcqs.length) return;
    if (!saveBook.trim()) {
      setError('Please select or enter a Book before saving MCQs.');
      return;
    }
    setSavingMcqs(true);
    setError('');
    try {
      const payload = extractedMcqs.map((m) => ({
        ...m,
        book: saveBook.trim(),
        unit: saveUnit.trim(),
        chapter: saveChapter.trim() || m.chapter || '',
        unit_topic: saveTopic.trim() || m.unit_topic || '',
      }));
      const res = await api.bulkSaveMcqs(payload, targetStatus);
      setSaveBanner(
        `Saved ${res.insertedCount || payload.length} MCQ(s) to ${
          targetStatus === 'draft' ? 'Drafts' : 'Question Bank'
        }.`
      );
      setExtractedMcqs([]);
      if (onSaved) onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingMcqs(false);
    }
  }

  function copyReply(text, idx) {
    navigator.clipboard?.writeText(text);
    setCopiedIdx(idx);
    setTimeout(() => setCopiedIdx(null), 1500);
  }

  return (
    <div className="space-y-4">
      {/* Top Bar: Title, Model Selector, Manage Models & Mode Toggle */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-indigo-600 to-purple-600 text-white flex items-center justify-center shadow-sm shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-bold text-lg text-slate-900 dark:text-white leading-tight">
                AI Assistant
              </h2>
              <p className="text-xs text-slate-500">
                Chat, upload textbook images or PDFs, and extract MCQs directly to Drafts
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              aria-label="Select AI Model"
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100"
            >
              {models.map((m) => (
                <option key={m.id || m.model_id} value={m.model_id}>
                  {m.display_name} ({m.model_id})
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setShowModelsPanel((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-indigo-400 transition"
            >
              <Plus className="w-3.5 h-3.5" />
              Models
            </button>

            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMessages([]);
                  setExtractedMcqs([]);
                  setError('');
                  setSaveBanner('');
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-500 hover:text-rose-600 transition"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {/* Add / Manage Models Panel */}
        {showModelsPanel && (
          <div className="rounded-xl border border-indigo-200 dark:border-indigo-900/70 bg-indigo-50/50 dark:bg-indigo-950/20 p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                Available AI Models
              </span>
              <button
                type="button"
                onClick={() => setShowModelsPanel(false)}
                className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              >
                Close
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              {models.map((m) => (
                <span
                  key={m.id || m.model_id}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium"
                >
                  <span>{m.display_name}</span>
                  <code className="text-[11px] text-slate-400">{m.model_id}</code>
                  {models.length > 1 && m.id && (
                    <button
                      type="button"
                      disabled={modelBusy}
                      onClick={() => handleDeleteModel(m.id)}
                      className="text-rose-500 hover:text-rose-700 ml-0.5"
                      title="Remove model"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </span>
              ))}
            </div>

            <form onSubmit={handleAddModel} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={newModelId}
                onChange={(e) => setNewModelId(e.target.value)}
                placeholder="Model ID (e.g. gemini-3.5-flash-lite)"
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={newModelName}
                onChange={(e) => setNewModelName(e.target.value)}
                placeholder="Display Name (optional)"
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
              />
              <button
                type="submit"
                disabled={modelBusy || !newModelId.trim()}
                className="rounded-xl bg-indigo-600 text-white px-3 py-2 text-xs font-semibold hover:bg-indigo-700 disabled:opacity-50"
              >
                Add Model
              </button>
            </form>
          </div>
        )}

        {/* Mode Switcher */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setMode('chat')}
            className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              mode === 'chat'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            Chat & Study (Text / Images / PDF)
          </button>
          <button
            type="button"
            onClick={() => setMode('extract_mcqs')}
            className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              mode === 'extract_mcqs'
                ? 'bg-purple-600 text-white shadow-sm'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            Extract / Generate MCQs
          </button>
        </div>

        {!configured && (
          <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs text-amber-800 dark:text-amber-300">
            <strong>GEMINI_API_KEY</strong> is not set in your server <code>.env</code> yet. Add your Google AI Studio key to <code>.env</code> and restart the container to enable live replies.
          </div>
        )}
      </div>

      {/* Chat Messages Area */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
        <div className="min-h-[240px] max-h-[460px] overflow-y-auto overscroll-contain space-y-3 pr-1">
          {messages.length === 0 ? (
            <div className="py-10 text-center space-y-2 text-slate-500">
              <Bot className="w-8 h-8 mx-auto text-indigo-500 opacity-80" />
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                Ask {models.find((m) => m.model_id === selectedModel)?.display_name || selectedModel} anything
              </p>
              <p className="text-xs max-w-md mx-auto">
                Attach a PDF chapter or textbook image to summarize notes, ask questions, or switch to <strong>Extract / Generate MCQs</strong> to turn them into quiz questions.
              </p>
            </div>
          ) : (
            messages.map((m, idx) => (
              <div
                key={idx}
                className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[90%] sm:max-w-[80%] rounded-2xl px-4 py-3 text-sm space-y-2 ${
                    m.role === 'user'
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {Array.isArray(m.files) && m.files.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {m.files.map((f, fIdx) => (
                        <span
                          key={fIdx}
                          className="inline-flex items-center gap-1 rounded-lg bg-black/15 px-2 py-0.5 text-[11px] font-medium"
                        >
                          {f.type?.startsWith('image/') ? (
                            <ImageIcon className="w-3 h-3" />
                          ) : (
                            <FileText className="w-3 h-3" />
                          )}
                          <span className="truncate max-w-[160px]">{f.name}</span>
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="whitespace-pre-wrap leading-relaxed break-words">{m.text}</div>
                  {m.role === 'model' && (
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/60 dark:border-slate-700/60 text-[11px] text-slate-500">
                      <span>{m.model}</span>
                      <button
                        type="button"
                        onClick={() => copyReply(m.text, idx)}
                        className="inline-flex items-center gap-1 hover:text-indigo-600 dark:hover:text-indigo-400"
                      >
                        {copiedIdx === idx ? (
                          <>
                            <Check className="w-3 h-3" /> Copied
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" /> Copy
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
          {sending && (
            <div className="flex justify-start">
              <div className="rounded-2xl bg-slate-100 dark:bg-slate-800 px-4 py-3 text-xs text-slate-500 animate-pulse">
                Thinking with {selectedModel}...
              </div>
            </div>
          )}
        </div>

        {error && (
          <div className="rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}
        {saveBanner && (
          <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 px-3.5 py-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
            {saveBanner}
          </div>
        )}

        {/* Composer */}
        <form onSubmit={handleSend} className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
          {files.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {files.map((f, idx) => (
                <span
                  key={`${f.name}-${idx}`}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 px-2.5 py-1 text-xs font-medium text-indigo-700 dark:text-indigo-300"
                >
                  {f.type?.startsWith('image/') ? (
                    <ImageIcon className="w-3.5 h-3.5" />
                  ) : (
                    <FileText className="w-3.5 h-3.5" />
                  )}
                  <span className="truncate max-w-[180px]">{f.name}</span>
                  <button
                    type="button"
                    onClick={() => removeFile(idx)}
                    className="text-indigo-500 hover:text-rose-600"
                    aria-label="Remove file"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="flex items-end gap-2">
            <label className="shrink-0 cursor-pointer h-11 w-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:border-indigo-400 transition" title="Attach Images or PDF (max 5 files, 20MB each)">
              <Paperclip className="w-4 h-4" />
              <input
                type="file"
                multiple
                accept="application/pdf,image/jpeg,image/png,image/webp,image/gif,text/plain,text/markdown"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>

            <textarea
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder={
                mode === 'extract_mcqs'
                  ? 'Optional instructions (e.g., "Generate 10 MCQs from Chapter 2")...'
                  : 'Ask a question, paste text, or attach images / PDFs...'
              }
              className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />

            <button
              type="submit"
              disabled={sending || (!input.trim() && files.length === 0)}
              className="shrink-0 h-11 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm inline-flex items-center gap-1.5 disabled:opacity-50 transition"
            >
              <Send className="w-4 h-4" />
              <span className="hidden sm:inline">Send</span>
            </button>
          </div>
        </form>
      </div>

      {/* Extracted MCQs Review & Save Card */}
      {extractedMcqs.length > 0 && (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-purple-200 dark:border-purple-900 p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-bold text-base text-slate-900 dark:text-white">
              Extracted MCQs ({extractedMcqs.length})
            </h3>
            <button
              type="button"
              onClick={() => setExtractedMcqs([])}
              className="text-xs text-slate-500 hover:text-rose-600"
            >
              Dismiss
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <CategorySelect
              label="Book"
              value={saveBook}
              onChange={setSaveBook}
              options={meta.books || []}
              fallback="General Book"
              optional={false}
            />
            <CategorySelect
              label="Unit"
              value={saveUnit}
              onChange={setSaveUnit}
              options={meta.units || []}
              fallback=""
              optional={true}
            />
            <CategorySelect
              label="Chapter"
              value={saveChapter}
              onChange={setSaveChapter}
              options={meta.chapters || []}
              fallback=""
              optional={true}
            />
            <CategorySelect
              label="Topic"
              value={saveTopic}
              onChange={setSaveTopic}
              options={meta.topics || []}
              fallback=""
              optional={true}
            />
          </div>

          <div className="space-y-3 max-h-[380px] overflow-y-auto overscroll-contain pr-1">
            {extractedMcqs.map((q, i) => (
              <div
                key={q.temp_id || i}
                className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-xs space-y-1.5"
              >
                <div className="font-semibold text-slate-900 dark:text-white">
                  {i + 1}. {q.question_text}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-slate-600 dark:text-slate-300">
                  {['A', 'B', 'C', 'D'].map((opt) => (
                    <div
                      key={opt}
                      className={`rounded-lg px-2 py-1 ${
                        q.correct_option === opt
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-semibold'
                          : ''
                      }`}
                    >
                      {opt}) {q[`option_${opt.toLowerCase()}`]}
                    </div>
                  ))}
                </div>
                {q.explanation && (
                  <div className="text-slate-500 italic">Explanation: {q.explanation}</div>
                )}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={savingMcqs}
              onClick={() => handleSaveExtracted('draft')}
              className="rounded-xl bg-amber-500 hover:bg-amber-600 text-white px-4 py-2.5 text-xs font-semibold disabled:opacity-50"
            >
              {savingMcqs ? 'Saving...' : 'Save All to Drafts'}
            </button>
            {canManageBank && (
              <button
                type="button"
                disabled={savingMcqs}
                onClick={() => handleSaveExtracted('published')}
                className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 text-xs font-semibold disabled:opacity-50"
              >
                {savingMcqs ? 'Publishing...' : 'Publish All to Bank'}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}


/* ============================================================================
 * 9. SPARKLY STUDENT AI CONTROL PORTAL
 * ========================================================================== */
function SparklyPortalSection({ onChanged }) {
  const [loading, setLoading] = useState(true);
  const [configured, setConfigured] = useState(true);
  const [settings, setSettings] = useState({ enabled: true, daily_limit: 20, model_id: '' });
  const [models, setModels] = useState([]);
  const [learners, setLearners] = useState([]);
  const [savingSettings, setSavingSettings] = useState(false);
  const [filter, setFilter] = useState('all'); // 'all' | 'pending' | 'approved' | 'revoked'
  const [search, setSearch] = useState('');
  const [msg, setMsg] = useState('');

  async function load() {
    setLoading(true);
    try {
      const res = await api.getSparklyAdminOverview();
      setConfigured(Boolean(res.configured));
      setSettings(res.settings || { enabled: true, daily_limit: 20, model_id: '' });
      setModels(res.models || []);
      setLearners(res.learners || []);
    } catch (err) {
      setMsg(err.message || 'Could not load Sparkly Portal.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function saveGlobalSettings(nextSettings) {
    setSavingSettings(true);
    setMsg('');
    try {
      const res = await api.updateSparklyAdminSettings(nextSettings);
      if (res.settings) setSettings(res.settings);
      setMsg('Sparkly global settings updated.');
    } catch (err) {
      setMsg(err.message || 'Could not update settings.');
    } finally {
      setSavingSettings(false);
    }
  }

  async function updateLearner(learnerId, payload) {
    setMsg('');
    try {
      await api.updateSparklyLearnerAccess(learnerId, payload);
      await load();
      onChanged?.();
    } catch (err) {
      setMsg(err.message || 'Could not update student access.');
    }
  }

  const pendingCount = learners.filter((l) => l.sparkly_status === 'pending').length;
  const approvedCount = learners.filter((l) => l.sparkly_status === 'approved').length;

  const filteredLearners = learners.filter((l) => {
    if (filter !== 'all' && l.sparkly_status !== filter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        String(l.name || '').toLowerCase().includes(q) ||
        String(l.username || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  if (loading) {
    return <div className="p-6 text-center text-sm text-slate-500">Loading Sparkly Control Portal...</div>;
  }

  return (
    <div className="space-y-5">
      {/* Global Settings Card */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold flex items-center gap-2">
              <Bot className="w-5 h-5 text-fuchsia-500" />
              Sparkly Student AI Controls
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Approve student requests, set daily message caps, and choose which Gemini model Sparkly uses.
            </p>
          </div>
          <button
            type="button"
            disabled={savingSettings}
            onClick={() => saveGlobalSettings({ ...settings, enabled: !settings.enabled })}
            className={`rounded-full px-4 py-1.5 text-xs font-bold border transition ${
              settings.enabled
                ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                : 'border-rose-400 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'
            }`}
          >
            {settings.enabled ? '✓ Sparkly Enabled Globally' : 'Paused Globally'}
          </button>
        </div>

        {!configured && (
          <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-3.5 py-2 text-xs text-amber-800 dark:text-amber-200">
            GEMINI_API_KEY is not configured on the server yet.
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Student Model
            </label>
            <select
              value={settings.model_id || ''}
              onChange={(e) => setSettings((s) => ({ ...s, model_id: e.target.value }))}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
            >
              <option value="">Auto (Prefer Flash)</option>
              {models.map((m) => (
                <option key={m.model_id} value={m.model_id}>
                  {m.display_name} ({m.model_id})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Default Daily Message Limit / Student
            </label>
            <input
              type="number"
              min={1}
              max={500}
              value={settings.daily_limit}
              onChange={(e) => setSettings((s) => ({ ...s, daily_limit: Number(e.target.value) || 20 }))}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
            />
          </div>

          <div className="flex items-end">
            <button
              type="button"
              disabled={savingSettings}
              onClick={() => saveGlobalSettings(settings)}
              className="w-full rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-semibold py-2 text-sm transition"
            >
              {savingSettings ? 'Saving...' : 'Save Global Controls'}
            </button>
          </div>
        </div>

        {msg && <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">{msg}</p>}
      </div>

      {/* Student Access & Usage Table */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              ['all', `All (${learners.length})`],
              ['pending', `Pending (${pendingCount})`],
              ['approved', `Approved (${approvedCount})`],
              ['revoked', 'Revoked'],
            ].map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilter(k)}
                className={`rounded-full px-3 py-1 text-xs font-semibold border transition ${
                  filter === k
                    ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-500'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search student name or @username..."
            className="w-full sm:w-64 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs"
          />
        </div>

        <div className="space-y-2.5">
          {filteredLearners.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-8">No students match this filter.</p>
          ) : (
            filteredLearners.map((l) => {
              const effLimit = l.sparkly_daily_limit || settings.daily_limit;
              return (
                <div
                  key={l.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-sm">{l.name}</span>
                      <span className="text-xs text-slate-500">@{l.username}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                          l.sparkly_status === 'approved'
                            ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                            : l.sparkly_status === 'pending'
                            ? 'bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300'
                            : l.sparkly_status === 'revoked'
                            ? 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                        }`}
                      >
                        {l.sparkly_status || 'none'}
                      </span>
                    </div>
                    {l.sparkly_request_note && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 italic">
                        "{l.sparkly_request_note}"
                      </p>
                    )}
                    <div className="text-[11px] text-slate-500 flex flex-wrap gap-3">
                      <span>Today: <strong>{l.used_today}</strong> / {effLimit} msgs</span>
                      <span>Total: <strong>{l.total_messages}</strong> msgs</span>
                      <span>Tokens: <strong>{Number(l.total_tokens || 0).toLocaleString()}</strong></span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {l.sparkly_status !== 'approved' ? (
                      <button
                        type="button"
                        onClick={() => updateLearner(l.id, { sparkly_status: 'approved' })}
                        className="rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-semibold transition"
                      >
                        Approve
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => updateLearner(l.id, { sparkly_status: 'revoked' })}
                        className="rounded-lg bg-rose-600 hover:bg-rose-700 text-white px-3 py-1.5 text-xs font-semibold transition"
                      >
                        Revoke
                      </button>
                    )}
                    {l.sparkly_status === 'pending' && (
                      <button
                        type="button"
                        onClick={() => updateLearner(l.id, { sparkly_status: 'revoked' })}
                        className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300"
                      >
                        Reject
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        const raw = window.prompt(
                          `Custom daily message limit for ${l.name} (leave blank for global default ${settings.daily_limit}):`,
                          l.sparkly_daily_limit ?? ''
                        );
                        if (raw === null) return;
                        updateLearner(l.id, { sparkly_daily_limit: raw.trim() === '' ? null : Number(raw) });
                      }}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:border-indigo-400"
                    >
                      Limit: {l.sparkly_daily_limit ?? 'Auto'}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
