import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowUp,
  Check,
  Clock,
  Copy,
  Image as ImageIcon,
  Loader2,
  Lock,
  Maximize2,
  Menu,
  MessageSquare,
  Minimize2,
  Moon,
  Plus,
  Send,
  Sparkles,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api';
import MarkdownView from '../components/MarkdownView';
import { useFullscreen } from '../utils/fullscreen';

const MAX_IMAGES = 5;

export default function SparklyPage({ learner, darkMode, onToggleDark }) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { isFullscreen, isSupported: fullscreenSupported, toggleFullscreen } = useFullscreen();

  // Status & access control
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [statusData, setStatusData] = useState({
    configured: true,
    enabled: true,
    access_status: 'none',
    request_note: '',
    daily_limit: 20,
    used_today: 0,
    remaining_today: 20,
    suggestions: [],
    stats: { total_answered: 0, overall_accuracy: 0, current_streak: 0 },
  });
  const [requestNote, setRequestNote] = useState('');
  const [submittingRequest, setSubmittingRequest] = useState(false);
  const [requestMsg, setRequestMsg] = useState('');

  // Chat history & active chat
  const [chats, setChats] = useState([]);
  const [activeChatId, setActiveChatId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loadingChat, setLoadingChat] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Composer & attachments (max 5 images per request)
  const [input, setInput] = useState('');
  const [attachedImages, setAttachedImages] = useState([]); // { file, previewUrl }
  const [sending, setSending] = useState(false);
  const [streamingStarted, setStreamingStarted] = useState(false);
  const [thinkingSec, setThinkingSec] = useState(0);
  const [copiedIdx, setCopiedIdx] = useState(null);
  const [lightboxImg, setLightboxImg] = useState(null);
  const [error, setError] = useState('');
  const [vpStyle, setVpStyle] = useState(null);

  const abortRef = useRef(null);
  const textareaRef = useRef(null);
  const fileInputRef = useRef(null);
  const bottomRef = useRef(null);
  const initialRestoredRef = useRef(false);

  // Mobile keyboard viewport sync
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const sync = () => {
      if (vv.height < window.innerHeight - 60) {
        setVpStyle({ height: `${vv.height}px`, top: `${vv.offsetTop}px` });
      } else {
        setVpStyle(null);
      }
    };
    sync();
    vv.addEventListener('resize', sync);
    vv.addEventListener('scroll', sync);
    return () => {
      vv.removeEventListener('resize', sync);
      vv.removeEventListener('scroll', sync);
    };
  }, []);

  // Lock background scroll while in full-screen Sparkly
  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const prevHtml = html.style.overflow;
    const prevBody = body.style.overflow;
    html.style.overflow = 'hidden';
    body.style.overflow = 'hidden';
    return () => {
      html.style.overflow = prevHtml;
      body.style.overflow = prevBody;
    };
  }, []);

  useEffect(() => {
    if (!sending || streamingStarted) {
      setThinkingSec(0);
      return;
    }
    const id = setInterval(() => setThinkingSec((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [sending, streamingStarted]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = !input ? '36px' : `${Math.min(el.scrollHeight, 150)}px`;
  }, [input]);

  async function refreshChats() {
    try {
      const res = await api.getSparklyChats();
      setChats(res.chats || []);
    } catch {
      // Ignore refresh error
    }
  }

  async function loadInitial() {
    setLoadingStatus(true);
    setError('');
    try {
      const st = await api.getSparklyStatus();
      setStatusData(st);
      if (st.access_status === 'approved' && st.enabled) {
        const chatsRes = await api.getSparklyChats();
        const chatList = chatsRes.chats || [];
        setChats(chatList);

        // Restore chat from URL ?chat=<id> on reload
        if (!initialRestoredRef.current) {
          initialRestoredRef.current = true;
          const urlChatId = Number(searchParams.get('chat'));
          if (urlChatId && chatList.some((c) => c.id === urlChatId)) {
            await openChat(urlChatId, { updateUrl: false });
          }
        }
      }
    } catch (err) {
      setError(err.message || 'Could not load Sparkly.');
    } finally {
      setLoadingStatus(false);
    }
  }

  useEffect(() => {
    if (learner) {
      loadInitial();
    }
  }, [learner?.id]);

  function setUrlChat(chatId) {
    const next = new URLSearchParams(searchParams);
    if (chatId) {
      next.set('chat', String(chatId));
    } else {
      next.delete('chat');
    }
    setSearchParams(next, { replace: true });
  }

  function startNewChat() {
    abortRef.current?.abort();
    setActiveChatId(null);
    setMessages([]);
    attachedImages.forEach((a) => a.previewUrl && URL.revokeObjectURL(a.previewUrl));
    setAttachedImages([]);
    setError('');
    setSidebarOpen(false);
    setUrlChat(null);
  }

  async function openChat(chatId, { updateUrl = true } = {}) {
    abortRef.current?.abort();
    setLoadingChat(true);
    setError('');
    setSidebarOpen(false);
    try {
      const res = await api.getSparklyChat(chatId);
      setActiveChatId(res.chat.id);
      setMessages(res.messages || []);
      if (updateUrl) setUrlChat(res.chat.id);
    } catch (err) {
      setError(err.message || 'Could not open chat.');
    } finally {
      setLoadingChat(false);
    }
  }

  async function handleDeleteChat(e, chatId) {
    e.stopPropagation();
    if (!window.confirm('Delete this Sparkly chat?')) return;
    try {
      await api.deleteSparklyChat(chatId);
      if (activeChatId === chatId) startNewChat();
      await refreshChats();
    } catch (err) {
      setError(err.message || 'Could not delete chat.');
    }
  }

  async function handleRequestAccess(e) {
    e.preventDefault();
    if (submittingRequest) return;
    setSubmittingRequest(true);
    setError('');
    setRequestMsg('');
    try {
      const res = await api.requestSparklyAccess(requestNote.trim());
      setRequestMsg(res.message || 'Request submitted!');
      setStatusData((prev) => ({
        ...prev,
        access_status: res.access_status || 'pending',
        request_note: requestNote.trim(),
      }));
    } catch (err) {
      setError(err.message || 'Could not submit request.');
    } finally {
      setSubmittingRequest(false);
    }
  }

  function handleImagePick(e) {
    const picked = Array.from(e.target.files || []).filter((f) => f.type.startsWith('image/'));
    e.target.value = '';
    if (picked.length === 0) return;

    const remaining = Math.max(0, MAX_IMAGES - attachedImages.length);
    if (remaining === 0) {
      setError(`You can upload at most ${MAX_IMAGES} images per message.`);
      return;
    }

    const toAdd = picked.slice(0, remaining);
    if (picked.length > remaining) {
      setError(`Only up to ${MAX_IMAGES} images per message are supported. Added ${toAdd.length} and skipped ${picked.length - remaining}.`);
    } else {
      setError('');
    }

    const mapped = toAdd.map((file) => ({
      file,
      previewUrl: URL.createObjectURL(file),
    }));
    setAttachedImages((prev) => [...prev, ...mapped]);
  }

  function removeAttachedImage(idx) {
    setAttachedImages((prev) => {
      const target = prev[idx];
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((_, i) => i !== idx);
    });
  }

  async function handleSend(e, overridePrompt = null) {
    e?.preventDefault();
    if (sending) return;

    const textToSend = overridePrompt !== null ? String(overridePrompt).trim() : input.trim();
    const filesToSend = overridePrompt !== null ? [] : attachedImages;

    if (!textToSend && filesToSend.length === 0) return;
    if (statusData.remaining_today <= 0) {
      setError(`You have reached your daily limit of ${statusData.daily_limit} Sparkly messages.`);
      return;
    }

    setError('');
    const userTmpId = `u-${Date.now()}`;
    const streamReplyId = `m-${Date.now()}`;

    const localPreviews = filesToSend.map((f, i) => ({
      id: `tmp-${Date.now()}-${i}`,
      file_name: f.file.name,
      mime_type: f.file.type,
      url: f.previewUrl,
    }));

    setMessages((prev) => [
      ...prev,
      {
        id: userTmpId,
        role: 'user',
        content: textToSend || '[Image attached]',
        attachments: localPreviews,
      },
    ]);
    if (overridePrompt === null) {
      setInput('');
      setAttachedImages([]);
    }

    setSending(true);
    setStreamingStarted(false);

    const formData = new FormData();
    if (activeChatId) formData.append('chat_id', String(activeChatId));
    if (textToSend) formData.append('message', textToSend);
    for (const item of filesToSend) {
      formData.append('files', item.file);
    }

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      let receivedDelta = false;
      await api.sparklyChatStream(formData, {
        signal: controller.signal,
        onEvent: (ev) => {
          if (ev.type === 'meta') {
            if (ev.chat_id && ev.chat_id !== activeChatId) {
              setActiveChatId(ev.chat_id);
              setUrlChat(ev.chat_id);
            }
            if (Array.isArray(ev.user_attachments) && ev.user_attachments.length > 0) {
              setMessages((prev) =>
                prev.map((m) => (m.id === userTmpId ? { ...m, attachments: ev.user_attachments } : m))
              );
            }
            if (typeof ev.remaining_today === 'number') {
              setStatusData((prev) => ({ ...prev, remaining_today: ev.remaining_today }));
            }
          } else if (ev.type === 'delta' && ev.text) {
            if (!receivedDelta) {
              receivedDelta = true;
              setStreamingStarted(true);
              setMessages((prev) => [
                ...prev,
                { id: streamReplyId, role: 'model', content: ev.text },
              ]);
            } else {
              setMessages((prev) =>
                prev.map((m) => (m.id === streamReplyId ? { ...m, content: (m.content || '') + ev.text } : m))
              );
            }
          } else if (ev.type === 'done') {
            if (ev.chat_id) {
              setActiveChatId(ev.chat_id);
              setUrlChat(ev.chat_id);
            }
            if (typeof ev.remaining_today === 'number') {
              setStatusData((prev) => ({ ...prev, remaining_today: ev.remaining_today }));
            }
            setMessages((prev) => {
              const exists = prev.some((m) => m.id === streamReplyId);
              const finalMsg = {
                id: streamReplyId,
                role: 'model',
                content: ev.reply || '',
                model_id: ev.model,
              };
              if (!exists) return [...prev, finalMsg];
              return prev.map((m) => (m.id === streamReplyId ? finalMsg : m));
            });
            refreshChats();
          }
        },
      });
    } catch (err) {
      if (err?.name === 'AbortError') {
        setMessages((prev) => {
          const hasStream = prev.some((m) => m.id === streamReplyId);
          if (hasStream) return prev;
          return [...prev, { id: `stop-${Date.now()}`, role: 'model', content: '*Generation stopped.*' }];
        });
      } else {
        setError(err.message || 'Sparkly request failed.');
      }
    } finally {
      abortRef.current = null;
      setSending(false);
      setStreamingStarted(false);
    }
  }

  // =========================================================================
  // ACCESS GATE (Loading / Paused / Request Access / Pending / Revoked)
  // =========================================================================
  if (loadingStatus) {
    return (
      <div className="fixed inset-0 z-40 flex items-center justify-center bg-white dark:bg-slate-950 text-slate-500">
        <Loader2 className="w-5 h-5 animate-spin mr-2 text-indigo-500" />
        <span className="text-sm font-medium">Loading Sparkly...</span>
      </div>
    );
  }

  if (!statusData.enabled || statusData.access_status !== 'approved') {
    const isPending = statusData.access_status === 'pending';
    const isRevoked = statusData.access_status === 'revoked';
    return (
      <div className="fixed inset-0 z-40 flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
        <header className="shrink-0 h-14 px-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 flex items-center justify-between">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 dark:text-slate-300 hover:text-indigo-600"
          >
            <ArrowLeft className="w-4 h-4" /> Back to Study
          </button>
          <button
            type="button"
            onClick={onToggleDark}
            aria-label="Toggle dark mode"
            className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
          </button>
        </header>

        <main className="flex-1 flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl p-6 sm:p-8 text-center space-y-5">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-gradient-to-br from-fuchsia-500 via-indigo-500 to-sky-500 flex items-center justify-center text-white shadow-lg">
              <Sparkles className="w-7 h-7" />
            </div>

            <div className="space-y-1.5">
              <h1 className="text-2xl font-extrabold tracking-tight">Meet Sparkly</h1>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                Your personal QuizSpark AI study tutor — tracks your weak topics, explains questions from screenshots, and suggests what to practice next.
              </p>
            </div>

            {!statusData.enabled ? (
              <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-4 text-xs sm:text-sm text-amber-800 dark:text-amber-200 flex items-center justify-center gap-2">
                <Lock className="w-4 h-4 shrink-0" />
                <span>Sparkly is temporarily paused by your administrator.</span>
              </div>
            ) : isPending ? (
              <div className="rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 p-4 space-y-1.5 text-indigo-800 dark:text-indigo-200">
                <div className="inline-flex items-center gap-1.5 text-sm font-bold">
                  <Clock className="w-4 h-4" /> Request Pending Approval
                </div>
                <p className="text-xs text-indigo-600 dark:text-indigo-300">
                  Your admin has been notified. Check back soon or refresh once approved!
                </p>
              </div>
            ) : isRevoked ? (
              <div className="rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 p-4 text-xs sm:text-sm text-rose-700 dark:text-rose-200">
                Your Sparkly access is currently disabled. Contact your admin if you need it re-enabled.
              </div>
            ) : (
              <form onSubmit={handleRequestAccess} className="space-y-3 text-left">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Short note for your admin (optional)
                  </label>
                  <textarea
                    rows={2}
                    value={requestNote}
                    onChange={(e) => setRequestNote(e.target.value)}
                    placeholder="e.g., Preparing for upcoming midterm exams..."
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                {error && <p className="text-xs text-rose-500 font-medium">{error}</p>}
                {requestMsg && <p className="text-xs text-emerald-600 font-medium">{requestMsg}</p>}
                <button
                  type="submit"
                  disabled={submittingRequest}
                  className="w-full rounded-xl bg-gradient-to-r from-indigo-600 to-fuchsia-600 hover:from-indigo-700 hover:to-fuchsia-700 disabled:opacity-60 text-white font-semibold py-2.5 text-sm inline-flex items-center justify-center gap-2 shadow-md transition"
                >
                  {submittingRequest ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  <span>Request Sparkly Access</span>
                </button>
              </form>
            )}
          </div>
        </main>
      </div>
    );
  }

  // =========================================================================
  // APPROVED STUDENT SPARKLY CHAT WORKSPACE
  // =========================================================================
  const SidebarContent = (
    <div className="flex flex-col h-full bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100">
      <div className="shrink-0 p-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-fuchsia-500 via-indigo-500 to-sky-500 flex items-center justify-center text-white">
            <Sparkles className="w-4 h-4" />
          </div>
          <span className="font-extrabold text-sm">Sparkly</span>
        </div>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="lg:hidden p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="shrink-0 p-3">
        <button
          type="button"
          onClick={startNewChat}
          className="w-full rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-2 px-3 text-xs inline-flex items-center justify-center gap-1.5 transition"
        >
          <Plus className="w-4 h-4" /> New Chat
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-2 pb-3 space-y-1">
        {chats.length === 0 ? (
          <p className="text-xs text-slate-400 text-center py-6 px-3">No past chats yet.</p>
        ) : (
          chats.map((c) => {
            const active = c.id === activeChatId;
            return (
              <div
                key={c.id}
                onClick={() => openChat(c.id)}
                className={`group flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs cursor-pointer transition ${
                  active
                    ? 'bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 font-semibold'
                    : 'hover:bg-slate-200/70 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-300'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <MessageSquare className="w-3.5 h-3.5 shrink-0 opacity-70" />
                  <span className="truncate">{c.title}</span>
                </div>
                <button
                  type="button"
                  onClick={(e) => handleDeleteChat(e, c.id)}
                  aria-label="Delete chat"
                  className="p-1 text-slate-400 hover:text-rose-500 opacity-70 group-hover:opacity-100 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })
        )}
      </div>

      <div className="shrink-0 p-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
        <div className="flex items-center justify-between text-[11px] text-slate-500">
          <span>Daily messages left</span>
          <span className="font-bold text-indigo-600 dark:text-indigo-400">
            {statusData.remaining_today} / {statusData.daily_limit}
          </span>
        </div>
        <button
          type="button"
          onClick={() => navigate('/')}
          className="w-full rounded-xl border border-slate-200 dark:border-slate-700 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:border-indigo-400 inline-flex items-center justify-center gap-1.5 transition"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to QuizSpark
        </button>
      </div>
    </div>
  );

  return (
    <div
      style={vpStyle ? { height: vpStyle.height, top: vpStyle.top } : undefined}
      className="fixed inset-x-0 top-0 h-[100dvh] z-40 flex bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden"
    >
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 border-r border-slate-200 dark:border-slate-800 h-full">
        {SidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {sidebarOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="w-72 max-w-[82vw] h-full shadow-2xl">{SidebarContent}</div>
          <div className="flex-1 bg-slate-950/60" onClick={() => setSidebarOpen(false)} />
        </div>
      )}

      {/* Main Chat Column */}
      <div className="flex-1 flex flex-col min-w-0 h-full">
        <header className="shrink-0 h-14 px-2.5 sm:px-4 border-b border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open chat history"
              className="lg:hidden p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => navigate('/')}
              title="Back to Study"
              className="hidden sm:inline-flex lg:hidden p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-1.5 min-w-0">
              <Sparkles className="w-4 h-4 text-fuchsia-500 shrink-0" />
              <span className="font-extrabold text-sm sm:text-base truncate">Sparkly</span>
              <span className="hidden sm:inline-block rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 px-2 py-0.5 text-[10px] font-bold">
                {statusData.remaining_today} left today
              </span>
            </div>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={startNewChat}
              title="New Chat"
              className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Plus className="w-4 h-4" />
            </button>
            {fullscreenSupported && (
              <button
                type="button"
                onClick={toggleFullscreen}
                title={isFullscreen ? 'Exit full screen' : 'Full screen'}
                className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
            )}
            <button
              type="button"
              onClick={onToggleDark}
              aria-label="Toggle theme"
              className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {error && (
          <div className="shrink-0 mx-3 sm:mx-6 mt-2 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2 text-xs text-rose-700 dark:text-rose-200 flex items-center justify-between gap-2">
            <span>{error}</span>
            <button type="button" onClick={() => setError('')} className="p-0.5">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <main className="flex-1 overflow-y-auto px-3 sm:px-6 py-4">
          <div className="max-w-3xl mx-auto space-y-5">
            {loadingChat ? (
              <div className="py-16 flex items-center justify-center gap-2 text-sm text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin" /> Loading chat...
              </div>
            ) : messages.length === 0 ? (
              <div className="min-h-[52vh] flex flex-col items-center justify-center text-center px-2 space-y-5">
                <div className="w-13 h-13 rounded-2xl bg-gradient-to-br from-fuchsia-500 via-indigo-500 to-sky-500 flex items-center justify-center text-white shadow-lg p-3">
                  <Sparkles className="w-7 h-7" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-xl sm:text-2xl font-extrabold">
                    Hi {learner?.name?.split(' ')[0] || 'there'}, I'm Sparkly!
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                    {statusData.stats?.total_answered > 0
                      ? `Accuracy: ${statusData.stats.overall_accuracy}% across ${statusData.stats.total_answered} MCQs. Ask anything or upload up to 5 question images.`
                      : 'Ask me to explain any concept, check a question screenshot (up to 5 images), or suggest what to practice.'}
                  </p>
                </div>

                {/* 3 Progress-Based Startup Suggestions */}
                {Array.isArray(statusData.suggestions) && statusData.suggestions.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 w-full max-w-2xl pt-1">
                    {statusData.suggestions.slice(0, 3).map((sug, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleSend(null, sug.prompt)}
                        className="text-left rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/70 hover:border-indigo-400 dark:hover:border-indigo-500 p-3.5 transition space-y-1"
                      >
                        <div className="text-xs font-bold text-indigo-600 dark:text-indigo-400">
                          {sug.title}
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-3 leading-relaxed">
                          {sug.prompt}
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              messages.map((m, idx) => {
                const isUser = m.role === 'user';
                const atts = Array.isArray(m.attachments) ? m.attachments : [];
                return (
                  <div key={m.id || idx} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
                    {isUser ? (
                      <div className="max-w-[88%] sm:max-w-[78%] space-y-1.5 flex flex-col items-end">
                        {atts.length > 0 && (
                          <div className="flex flex-wrap justify-end gap-1.5">
                            {atts.map((a) => (
                              <button
                                key={a.id}
                                type="button"
                                onClick={() => setLightboxImg(a.url)}
                                className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 w-20 h-20 bg-slate-100 dark:bg-slate-800 hover:opacity-90 transition"
                              >
                                <img src={a.url} alt={a.file_name} className="w-full h-full object-cover" />
                              </button>
                            ))}
                          </div>
                        )}
                        {m.content && m.content !== '[Image attached]' && (
                          <div className="rounded-2xl rounded-tr-sm bg-indigo-600 text-white px-4 py-2.5 text-sm whitespace-pre-wrap break-words shadow-xs">
                            {m.content}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="w-full space-y-2">
                        <div className="text-sm sm:text-[15px] leading-relaxed text-slate-800 dark:text-slate-100">
                          <MarkdownView content={m.content} />
                        </div>
                        <div className="flex items-center gap-3 text-[11px] text-slate-400">
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(m.content || '');
                              setCopiedIdx(idx);
                              setTimeout(() => setCopiedIdx(null), 1500);
                            }}
                            className="inline-flex items-center gap-1 hover:text-slate-700 dark:hover:text-slate-200"
                          >
                            {copiedIdx === idx ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                            <span>{copiedIdx === idx ? 'Copied' : 'Copy'}</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}

            {sending && !streamingStarted && (
              <div className="space-y-2.5 py-1">
                <div className="inline-flex items-center gap-2 text-xs font-semibold text-fuchsia-600 dark:text-fuchsia-400">
                  <Sparkles className="w-4 h-4 animate-pulse" />
                  <span>Sparkly is thinking{thinkingSec > 0 ? ` (${thinkingSec}s)` : ''}...</span>
                </div>
                <div className="space-y-2 pl-1">
                  <div className="h-2.5 w-3/4 rounded-full bg-slate-200/80 dark:bg-slate-800 animate-pulse" />
                  <div className="h-2.5 w-1/2 rounded-full bg-slate-200/60 dark:bg-slate-800/70 animate-pulse" />
                </div>
              </div>
            )}

            <div ref={bottomRef} />
          </div>
        </main>

        {/* Bottom Composer */}
        <footer className="shrink-0 px-3 sm:px-6 pb-3 pt-1.5 bg-white dark:bg-slate-950">
          <div className="max-w-3xl mx-auto">
            {attachedImages.length > 0 && (
              <div className="flex flex-wrap gap-2 mb-2 px-1">
                {attachedImages.map((img, i) => (
                  <div key={i} className="relative w-14 h-14 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700">
                    <img src={img.previewUrl} alt={img.file.name} className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => removeAttachedImage(i)}
                      className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-slate-900/80 text-white flex items-center justify-center"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
                <span className="self-end text-[10px] text-slate-400">
                  {attachedImages.length}/{MAX_IMAGES} images
                </span>
              </div>
            )}

            <form
              onSubmit={(e) => handleSend(e)}
              className="rounded-3xl bg-slate-100 dark:bg-[#1e1f20] border border-slate-200/80 dark:border-white/10 px-3 py-2 focus-within:border-indigo-500 dark:focus-within:border-indigo-400 transition shadow-sm"
            >
              <div className="flex items-end gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  multiple
                  onChange={handleImagePick}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={sending || attachedImages.length >= MAX_IMAGES}
                  onClick={() => fileInputRef.current?.click()}
                  title={`Attach images (max ${MAX_IMAGES})`}
                  className="shrink-0 w-9 h-9 rounded-full hover:bg-slate-200/80 dark:hover:bg-slate-800 disabled:opacity-40 flex items-center justify-center text-slate-600 dark:text-slate-300 transition"
                >
                  <ImageIcon className="w-4 h-4" />
                </button>

                <textarea
                  ref={textareaRef}
                  rows={1}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSend();
                    }
                  }}
                  placeholder="Ask Sparkly anything about your studies..."
                  className={`flex-1 bg-transparent resize-none outline-none text-sm sm:text-[15px] leading-relaxed py-1.5 max-h-40 placeholder:text-slate-400 ${
                    !input ? 'overflow-hidden whitespace-nowrap' : 'overflow-y-auto'
                  }`}
                />

                {sending ? (
                  <button
                    type="button"
                    onClick={() => abortRef.current?.abort()}
                    aria-label="Stop generating"
                    className="relative shrink-0 w-9 h-9 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-950 flex items-center justify-center transition hover:scale-105"
                  >
                    <span className="absolute -inset-0.5 rounded-full border-2 border-fuchsia-500 border-t-transparent animate-spin" />
                    <span className="w-3 h-3 rounded-[3px] bg-current" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!input.trim() && attachedImages.length === 0}
                    aria-label="Send message"
                    className="shrink-0 w-9 h-9 rounded-full bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 dark:disabled:bg-slate-700 disabled:text-slate-500 text-white flex items-center justify-center transition"
                  >
                    <ArrowUp className="w-5 h-5 stroke-[2.5]" />
                  </button>
                )}
              </div>
            </form>
          </div>
        </footer>
      </div>

      {/* Image Lightbox */}
      {lightboxImg && (
        <div
          onClick={() => setLightboxImg(null)}
          className="fixed inset-0 z-50 bg-slate-950/90 flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setLightboxImg(null)}
            className="absolute top-4 right-4 p-2 rounded-full bg-white/10 text-white hover:bg-white/20"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxImg}
            alt="Uploaded preview"
            className="max-w-full max-h-[88vh] rounded-xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
