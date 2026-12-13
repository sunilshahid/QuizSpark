import React, { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowUp,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  FileText,
  FolderPlus,
  Image as ImageIcon,
  Layers,
  Loader2,
  Maximize2,
  MessageSquare,
  Minimize2,
  Moon,
  Plus,
  RotateCcw,
  Save,
  Scissors,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  X,
  AlertCircle,
} from 'lucide-react';
import { api } from '../api';
import MarkdownView from './MarkdownView';
import { useFullscreen } from '../utils/fullscreen';

const ACCEPTED_SOURCE_FILES =
  '.pdf,.pptx,.ppt,.docx,.doc,.xlsx,.xls,.csv,.txt,.md,.html,.htm,.json,.rtf,.png,.jpg,.jpeg,.webp,.gif';

function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

function formatTokens(n) {
  const num = Number(n || 0);
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}k`;
  return String(num);
}

export default function BooklyLmWorkspace({
  darkMode,
  onToggleDarkMode,
  canManageBank,
  onExit,
  onSavedMcqs,
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const { isFullscreen, isSupported: fullscreenSupported, toggleFullscreen } = useFullscreen();
  const restoredNotebookRef = useRef(false);

  // Global state
  const [configured, setConfigured] = useState(true);
  const [models, setModels] = useState([]);
  const [notebooks, setNotebooks] = useState([]);
  const [loadingHome, setLoadingHome] = useState(true);
  const [error, setError] = useState('');

  // Active notebook state
  const [activeNotebook, setActiveNotebook] = useState(null);
  const [sources, setSources] = useState([]);
  const [messages, setMessages] = useState([]);
  const [loadingNotebook, setLoadingNotebook] = useState(false);
  const [mobileTab, setMobileTab] = useState('chat'); // 'chat' | 'sources'
  const [expandedSources, setExpandedSources] = useState({});
  const [deselectedSourceIds, setDeselectedSourceIds] = useState([]);
  const [deselectedPartIds, setDeselectedPartIds] = useState([]);

  // Model & Thinking picker
  const [selectedModel, setSelectedModel] = useState('');
  const [thinkingLevel, setThinkingLevel] = useState('low');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [thinkingMenuOpen, setThinkingMenuOpen] = useState(false);

  // Create Notebook 2-step modal
  const [createOpen, setCreateOpen] = useState(false);
  const [createStep, setCreateStep] = useState(1); // 1 = name, 2 = sources
  const [newName, setNewName] = useState('');
  const [newDefaultBook, setNewDefaultBook] = useState('');
  const [creatingNb, setCreatingNb] = useState(false);
  const [createdNb, setCreatedNb] = useState(null);
  const [createdSources, setCreatedSources] = useState([]);

  // Source uploading progress (sequential for free-tier stability)
  const [uploadingStatus, setUploadingStatus] = useState('');
  const [uploadingSource, setUploadingSource] = useState(false);

  // Chat composer & streaming
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [streamingStarted, setStreamingStarted] = useState(false);
  const [thinkingSec, setThinkingSec] = useState(0);
  const [copiedMsgIdx, setCopiedMsgIdx] = useState(null);
  const [savingMcqKey, setSavingMcqKey] = useState('');
  const [savedMcqKeys, setSavedMcqKeys] = useState({});
  const [vpStyle, setVpStyle] = useState(null);

  const abortRef = useRef(null);
  const textareaRef = useRef(null);
  const bottomRef = useRef(null);
  const sourceInputRef = useRef(null);
  const createSourceInputRef = useRef(null);

  // Lock viewport height smoothly for mobile browsers
  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const prevHtml = html.style.overflow;
    const prevBody = body.style.overflow;
    const prevOverscroll = body.style.overscrollBehavior;
    html.style.overflow = 'hidden';
    body.style.overflow = 'hidden';
    body.style.overscrollBehavior = 'none';

    const sync = () => {
      const vv = window.visualViewport;
      if (vv) {
        setVpStyle({
          height: `${Math.round(vv.height)}px`,
          top: `${Math.round(vv.offsetTop)}px`,
        });
      }
    };
    sync();
    window.visualViewport?.addEventListener('resize', sync);
    window.visualViewport?.addEventListener('scroll', sync);
    return () => {
      window.visualViewport?.removeEventListener('resize', sync);
      window.visualViewport?.removeEventListener('scroll', sync);
      html.style.overflow = prevHtml;
      body.style.overflow = prevBody;
      body.style.overscrollBehavior = prevOverscroll;
    };
  }, []);

  useEffect(() => {
    if (!sending) {
      setThinkingSec(0);
      return;
    }
    const started = Date.now();
    const timer = setInterval(() => {
      setThinkingSec(Number(((Date.now() - started) / 1000).toFixed(1)));
    }, 200);
    return () => clearInterval(timer);
  }, [sending]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = !input ? '36px' : `${Math.min(el.scrollHeight, 150)}px`;
  }, [input]);

  async function loadHome() {
    setLoadingHome(true);
    setError('');
    try {
      const [statusRes, nbRes] = await Promise.all([api.getBooklyStatus(), api.getBooklyNotebooks()]);
      setConfigured(Boolean(statusRes.configured));
      const mList = statusRes.models || [];
      setModels(mList);
      const defModel = mList.find((m) => m.is_default)?.model_id || mList[0]?.model_id || '';
      setSelectedModel((prev) => prev || defModel);
      setNotebooks(nbRes.notebooks || []);
    } catch (err) {
      setError(err.message || 'Could not load Bookly LM.');
    } finally {
      setLoadingHome(false);
    }
  }

  useEffect(() => {
    loadHome();
  }, []);

  // Restore open notebook from URL ?notebook=<id> on page reload
  useEffect(() => {
    if (loadingHome || restoredNotebookRef.current) return;
    restoredNotebookRef.current = true;
    const urlNbId = Number(searchParams.get('notebook'));
    if (urlNbId && notebooks.some((n) => n.id === urlNbId)) {
      openNotebook(urlNbId, { updateUrl: false });
    }
  }, [loadingHome, notebooks]);

  // Auto-poll every 4s while any source or part is indexing in the background
  useEffect(() => {
    if (!activeNotebook) return;
    const hasIndexing = sources.some(
      (s) => s.status === 'indexing' || (Array.isArray(s.parts) && s.parts.some((p) => p.status === 'indexing'))
    );
    if (!hasIndexing) return;
    const timer = setInterval(() => {
      api.getBooklyNotebook(activeNotebook.id)
        .then((fresh) => {
          if (Array.isArray(fresh.sources)) setSources(fresh.sources);
        })
        .catch(() => {});
    }, 4000);
    return () => clearInterval(timer);
  }, [activeNotebook?.id, sources]);

  async function openNotebook(id, { updateUrl = true } = {}) {
    setLoadingNotebook(true);
    setError('');
    setMobileTab('chat');
    setSavedMcqKeys({});
    try {
      const res = await api.getBooklyNotebook(id);
      setActiveNotebook(res.notebook);
      setSources(res.sources || []);
      setExpandedSources({});
      setDeselectedSourceIds([]);
      setDeselectedPartIds([]);
      setMessages(res.messages || []);
      if (res.notebook?.model_id) setSelectedModel(res.notebook.model_id);
      if (updateUrl) {
        const next = new URLSearchParams(searchParams);
        next.set('tab', 'bookly_lm');
        next.set('notebook', String(id));
        setSearchParams(next, { replace: true });
      }
    } catch (err) {
      setError(err.message || 'Could not open notebook.');
    } finally {
      setLoadingNotebook(false);
    }
  }

  function closeNotebook() {
    abortRef.current?.abort();
    const next = new URLSearchParams(searchParams);
    next.delete('notebook');
    setSearchParams(next, { replace: true });
    setActiveNotebook(null);
    setSources([]);
    setExpandedSources({});
    setDeselectedSourceIds([]);
    setDeselectedPartIds([]);
    setMessages([]);
    setPickerOpen(false);
    loadHome();
  }

  function openCreateModal() {
    setCreateStep(1);
    setNewName('');
    setNewDefaultBook('');
    setCreatedNb(null);
    setCreatedSources([]);
    setUploadingStatus('');
    setError('');
    setCreateOpen(true);
  }

  async function handleCreateNotebookStep1(e) {
    e.preventDefault();
    if (!newName.trim() || creatingNb) return;
    setCreatingNb(true);
    setError('');
    try {
      const res = await api.createBooklyNotebook({
        name: newName.trim(),
        default_book: newDefaultBook.trim() || newName.trim(),
        model_id: selectedModel,
      });
      setCreatedNb(res.notebook);
      setNotebooks((prev) => [res.notebook, ...prev]);
      setCreateStep(2);
    } catch (err) {
      setError(err.message || 'Could not create notebook.');
    } finally {
      setCreatingNb(false);
    }
  }

  async function uploadFilesSequentially(notebookId, fileList, onUploaded) {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;
    setUploadingSource(true);
    setError('');
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const isLargePdf = file.name.toLowerCase().endsWith('.pdf') && file.size > 2 * 1024 * 1024;
        setUploadingStatus(
          isLargePdf
            ? `Splitting & indexing ${i + 1}/${files.length}: ${file.name}...`
            : `Uploading & indexing ${i + 1}/${files.length}: ${file.name}...`
        );
        const res = await api.uploadBooklySource(notebookId, file);
        if (res.source) onUploaded(res.source);
      }
      setUploadingStatus('');
    } catch (err) {
      setError(err.message || 'Source upload failed.');
      setUploadingStatus('');
      // Refresh notebook sources so any newly failed source card & its error reason show up immediately
      if (activeNotebook && activeNotebook.id === notebookId) {
        api.getBooklyNotebook(notebookId)
          .then((fresh) => {
            if (Array.isArray(fresh.sources)) setSources(fresh.sources);
          })
          .catch(() => {});
      }
    } finally {
      setUploadingSource(false);
    }
  }

  async function handleDeleteNotebook(e, nb) {
    e.stopPropagation();
    if (!window.confirm(`Delete notebook "${nb.name}" and all its uploaded sources?`)) return;
    try {
      await api.deleteBooklyNotebook(nb.id);
      setNotebooks((prev) => prev.filter((item) => item.id !== nb.id));
    } catch (err) {
      setError(err.message || 'Could not delete notebook.');
    }
  }

  async function handleDeleteSource(sourceId) {
    if (!activeNotebook) return;
    if (!window.confirm('Remove this source (and all its parts) from the notebook?')) return;
    try {
      await api.deleteBooklySource(activeNotebook.id, sourceId);
      setSources((prev) => prev.filter((s) => s.id !== sourceId));
      setDeselectedSourceIds((prev) => prev.filter((id) => id !== sourceId));
    } catch (err) {
      setError(err.message || 'Could not delete source.');
    }
  }

  async function handleDeleteSourcePart(sourceId, partId) {
    if (!activeNotebook) return;
    if (!window.confirm('Remove this part from the notebook?')) return;
    try {
      await api.deleteBooklySourcePart(activeNotebook.id, sourceId, partId);
      setDeselectedPartIds((prev) => prev.filter((id) => id !== partId));
      const fresh = await api.getBooklyNotebook(activeNotebook.id);
      if (Array.isArray(fresh.sources)) setSources(fresh.sources);
    } catch (err) {
      setError(err.message || 'Could not delete part.');
    }
  }

  async function handleSplitSourcePart(sourceId, partId) {
    if (!activeNotebook) return;
    setError('');
    try {
      await api.splitBooklySourcePart(activeNotebook.id, sourceId, partId);
      const fresh = await api.getBooklyNotebook(activeNotebook.id);
      if (Array.isArray(fresh.sources)) setSources(fresh.sources);
    } catch (err) {
      setError(err.message || 'Could not split failed part.');
    }
  }

  function isPartSelected(partId) {
    return !deselectedPartIds.includes(partId);
  }

  function getSourceSelectionState(src) {
    const readyParts = (src.parts || []).filter((p) => p.status === 'ready');
    if (readyParts.length > 0) {
      const checkedCount = readyParts.filter((p) => isPartSelected(p.id)).length;
      if (checkedCount === 0) return 'none';
      if (checkedCount === readyParts.length) return 'all';
      return 'some';
    }
    if (src.status !== 'ready') return 'none';
    return deselectedSourceIds.includes(src.id) ? 'none' : 'all';
  }

  function toggleSourceSelection(src) {
    const readyParts = (src.parts || []).filter((p) => p.status === 'ready');
    if (readyParts.length > 0) {
      const state = getSourceSelectionState(src);
      const partIds = readyParts.map((p) => p.id);
      if (state === 'all') {
        setDeselectedPartIds((prev) => [...new Set([...prev, ...partIds])]);
      } else {
        setDeselectedPartIds((prev) => prev.filter((id) => !partIds.includes(id)));
      }
      return;
    }
    if (src.status !== 'ready') return;
    setDeselectedSourceIds((prev) =>
      prev.includes(src.id) ? prev.filter((id) => id !== src.id) : [...prev, src.id]
    );
  }

  function togglePartSelection(partId) {
    setDeselectedPartIds((prev) =>
      prev.includes(partId) ? prev.filter((id) => id !== partId) : [...prev, partId]
    );
  }

  function toggleSelectAllSources() {
    const allReadySingleIds = sources
      .filter((s) => !(s.parts && s.parts.length > 0) && s.status === 'ready')
      .map((s) => s.id);
    const allReadyPartIds = sources.flatMap((s) =>
      (s.parts || []).filter((p) => p.status === 'ready').map((p) => p.id)
    );
    const totalUnits = allReadySingleIds.length + allReadyPartIds.length;
    if (totalUnits === 0) return;

    const currentlyAllSelected =
      allReadySingleIds.every((id) => !deselectedSourceIds.includes(id)) &&
      allReadyPartIds.every((id) => !deselectedPartIds.includes(id));

    if (currentlyAllSelected) {
      setDeselectedSourceIds(allReadySingleIds);
      setDeselectedPartIds(allReadyPartIds);
    } else {
      setDeselectedSourceIds([]);
      setDeselectedPartIds([]);
    }
  }

  function buildSelectionPayload() {
    const selectedSourceIds = [];
    const selectedPartIds = [];
    let totalUnits = 0;
    let selectedUnits = 0;

    for (const s of sources) {
      const readyParts = (s.parts || []).filter((p) => p.status === 'ready');
      if (readyParts.length > 0) {
        totalUnits += readyParts.length;
        const checkedParts = readyParts.filter((p) => !deselectedPartIds.includes(p.id));
        selectedUnits += checkedParts.length;
        if (checkedParts.length === readyParts.length) {
          selectedSourceIds.push(s.id);
        } else {
          for (const p of checkedParts) selectedPartIds.push(p.id);
        }
      } else if (s.status === 'ready') {
        totalUnits += 1;
        if (!deselectedSourceIds.includes(s.id)) {
          selectedUnits += 1;
          selectedSourceIds.push(s.id);
        }
      }
    }

    const selectionActive = totalUnits > 0 && selectedUnits < totalUnits;
    return {
      selection_active: selectionActive,
      selected_source_ids: selectedSourceIds,
      selected_part_ids: selectedPartIds,
      selectedUnits,
      totalUnits,
    };
  }

  async function handleClearChat() {
    if (!activeNotebook || messages.length === 0) return;
    if (!window.confirm('Clear chat history in this notebook? Your uploaded sources will stay intact.')) return;
    try {
      await api.clearBooklyChat(activeNotebook.id);
      setMessages([]);
    } catch (err) {
      setError(err.message || 'Could not clear chat.');
    }
  }

  async function handleSend(e) {
    e?.preventDefault();
    if (!activeNotebook || sending) return;
    const trimmed = input.trim();
    if (!trimmed) return;

    const readySources = sources.filter((s) => s.status === 'ready' || s.status === 'partial');
    if (readySources.length === 0) {
      setError('Upload at least one ready source file in the Sources tab before chatting.');
      setMobileTab('sources');
      return;
    }

    const sel = buildSelectionPayload();
    if (sel.selectedUnits === 0) {
      setError('Select at least one source or part in the Sources tab before chatting.');
      setMobileTab('sources');
      return;
    }

    setError('');
    const userTmpId = `u-${Date.now()}`;
    const streamReplyId = `m-${Date.now()}`;

    setMessages((prev) => [...prev, { id: userTmpId, role: 'user', content: trimmed }]);
    setInput('');
    setSending(true);
    setStreamingStarted(false);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      let receivedDelta = false;
      await api.booklyChatStream(
        activeNotebook.id,
        {
          message: trimmed,
          model: selectedModel,
          thinking_level: thinkingLevel,
          selection_active: sel.selection_active,
          selected_source_ids: sel.selected_source_ids,
          selected_part_ids: sel.selected_part_ids,
        },
        {
          signal: controller.signal,
          onEvent: (ev) => {
            if (ev.type === 'delta' && ev.text) {
              if (!receivedDelta) {
                receivedDelta = true;
                setStreamingStarted(true);
                setMessages((prev) => [
                  ...prev,
                  {
                    id: streamReplyId,
                    role: 'model',
                    content: ev.text,
                    model_id: selectedModel,
                    citations: [],
                    mcqs: null,
                    total_tokens: 0,
                  },
                ]);
              } else {
                setMessages((prev) =>
                  prev.map((m) => (m.id === streamReplyId ? { ...m, content: (m.content || '') + ev.text } : m))
                );
              }
            } else if (ev.type === 'done') {
              setMessages((prev) => {
                const exists = prev.some((m) => m.id === streamReplyId);
                const finalMsg = {
                  id: streamReplyId,
                  role: 'model',
                  content: ev.reply || '',
                  model_id: ev.model || selectedModel,
                  citations: Array.isArray(ev.citations) ? ev.citations : [],
                  mcqs: Array.isArray(ev.mcqs) ? ev.mcqs : null,
                  total_tokens: ev.usage?.total_tokens || 0,
                };
                if (!exists) return [...prev, finalMsg];
                return prev.map((m) => (m.id === streamReplyId ? finalMsg : m));
              });
            }
          },
        }
      );
    } catch (err) {
      if (err?.name === 'AbortError') {
        setMessages((prev) => {
          const hasStream = prev.some((m) => m.id === streamReplyId);
          if (hasStream) return prev;
          return [
            ...prev,
            { id: `stopped-${Date.now()}`, role: 'model', content: '*Generation stopped.*', model_id: selectedModel },
          ];
        });
      } else {
        setError(err.message || 'Bookly LM request failed.');
      }
    } finally {
      abortRef.current = null;
      setSending(false);
      setStreamingStarted(false);
    }
  }

  async function handleSaveMcqs(msgKey, mcqs, status) {
    setSavingMcqKey(`${msgKey}-${status}`);
    try {
      const res = await api.bulkSaveMcqs(mcqs, status);
      setSavedMcqKeys((prev) => ({
        ...prev,
        [msgKey]: status === 'published' ? `Published ${res.inserted} MCQs to Bank` : `Saved ${res.inserted} MCQs to Drafts`,
      }));
      onSavedMcqs?.();
    } catch (err) {
      setError(err.message || 'Could not save MCQs.');
    } finally {
      setSavingMcqKey('');
    }
  }

  const activeModelObj = models.find((m) => m.model_id === selectedModel) || models[0] || null;
  const readyCount = sources.filter((s) => s.status === 'ready' || s.status === 'partial').length;
  const selectionInfo = buildSelectionPayload();

  // =========================================================================
  // VIEW 1: BOOKLY LM HOME SCREEN (NOTEBOOKS LIST)
  // =========================================================================
  if (!activeNotebook) {
    return (
      <div
        style={vpStyle ? { height: vpStyle.height, top: vpStyle.top } : undefined}
        className="fixed inset-x-0 top-0 h-[100dvh] z-40 flex flex-col bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden"
      >
        <header className="shrink-0 h-14 px-3 sm:px-5 border-b border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onExit}
              aria-label="Back to Admin"
              className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-emerald-500 via-teal-500 to-indigo-600 flex items-center justify-center text-white shrink-0 shadow-sm">
                <BookOpen className="w-4 h-4" />
              </div>
              <span className="font-extrabold text-base tracking-tight truncate">Bookly LM</span>
            </div>
          </div>

          <div className="flex items-center gap-1">
            {fullscreenSupported && (
              <button
                type="button"
                onClick={toggleFullscreen}
                title={isFullscreen ? 'Exit full screen' : 'Full screen'}
                className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
            )}
            <button
              type="button"
              onClick={onToggleDarkMode}
              aria-label="Toggle theme"
              className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              {darkMode ? <Sun className="w-5 h-5 text-amber-400" /> : <Moon className="w-5 h-5" />}
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
          <div className="max-w-5xl mx-auto space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">Your Notebooks</h1>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
                  Upload textbooks, scanned PDFs, and syllabi once — then chat or generate grounded MCQs anytime.
                </p>
              </div>
              <button
                type="button"
                onClick={openCreateModal}
                disabled={!configured}
                className="inline-flex items-center justify-center gap-2 rounded-2xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-semibold px-4 py-2.5 text-sm shadow-sm transition shrink-0"
              >
                <FolderPlus className="w-4 h-4" />
                <span>New Notebook</span>
              </button>
            </div>

            {!configured && (
              <div className="rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-xs sm:text-sm text-amber-800 dark:text-amber-200">
                <code>GEMINI_API_KEY</code> is not configured on the server yet.
              </div>
            )}

            {error && (
              <div className="rounded-2xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs sm:text-sm text-rose-700 dark:text-rose-200 flex items-center justify-between gap-2">
                <span>{error}</span>
                <button type="button" onClick={() => setError('')} className="p-1">
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {loadingHome ? (
              <div className="py-16 flex items-center justify-center gap-2 text-sm text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin" /> Loading notebooks...
              </div>
            ) : notebooks.length === 0 ? (
              <div className="rounded-3xl border border-dashed border-slate-300 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 p-10 text-center space-y-4">
                <div className="w-12 h-12 mx-auto rounded-2xl bg-indigo-100 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                  <BookOpen className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-lg font-bold">No notebooks yet</h2>
                  <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
                    Create your first subject notebook, upload your book PDF and syllabus, and ask Bookly LM to explain concepts or build MCQs straight into your bank.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="inline-flex items-center gap-2 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold px-5 py-2.5 text-sm transition"
                >
                  <Plus className="w-4 h-4" /> Create Notebook
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {notebooks.map((nb) => (
                  <div
                    key={nb.id}
                    onClick={() => openNotebook(nb.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => e.key === 'Enter' && openNotebook(nb.id)}
                    className="group cursor-pointer rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70 hover:border-indigo-400 dark:hover:border-indigo-500 p-4 flex flex-col justify-between gap-4 transition shadow-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500/15 to-emerald-500/15 border border-indigo-500/20 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0">
                          <BookOpen className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="font-bold text-sm sm:text-base truncate group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition">
                            {nb.name}
                          </h3>
                          {nb.default_book && nb.default_book !== nb.name && (
                            <p className="text-[11px] text-slate-500 truncate">Book: {nb.default_book}</p>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => handleDeleteNotebook(e, nb)}
                        aria-label="Delete notebook"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                      <span className="inline-flex items-center gap-1">
                        <Layers className="w-3.5 h-3.5 text-emerald-500" />
                        {nb.ready_source_count || 0} source{Number(nb.ready_source_count) === 1 ? '' : 's'}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MessageSquare className="w-3.5 h-3.5 text-indigo-500" />
                        {nb.message_count || 0} msg{Number(nb.message_count) === 1 ? '' : 's'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </main>

        {/* Create Notebook 2-Step Modal */}
        {createOpen && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="w-full max-w-lg rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h2 className="font-bold text-base">
                  {createStep === 1 ? 'Create Notebook (Step 1 of 2)' : `Add Sources — ${createdNb?.name}`}
                </h2>
                <button
                  type="button"
                  disabled={uploadingSource}
                  onClick={() => setCreateOpen(false)}
                  className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {createStep === 1 ? (
                <form onSubmit={handleCreateNotebookStep1} className="p-5 space-y-4">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                      Notebook Name
                    </label>
                    <input
                      required
                      autoFocus
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="e.g. Basic Physiology"
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                      Default Book Name for MCQs (Optional)
                    </label>
                    <input
                      value={newDefaultBook}
                      onChange={(e) => setNewDefaultBook(e.target.value)}
                      placeholder="Defaults to notebook name if left blank"
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500"
                    />
                  </div>

                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setCreateOpen(false)}
                      className="rounded-xl px-4 py-2 text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={creatingNb || !newName.trim()}
                      className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-semibold px-5 py-2 text-sm"
                    >
                      {creatingNb && <Loader2 className="w-4 h-4 animate-spin" />}
                      <span>Next: Add Sources</span>
                    </button>
                  </div>
                </form>
              ) : (
                <div className="p-5 space-y-4">
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                    Upload your textbook PDF (including scanned image PDFs), syllabus, or notes (up to 100 MB each). Files are indexed one at a time.
                  </p>

                  <input
                    ref={createSourceInputRef}
                    type="file"
                    multiple
                    accept={ACCEPTED_SOURCE_FILES}
                    onChange={(e) => {
                      const picked = e.target.files;
                      if (picked?.length && createdNb) {
                        uploadFilesSequentially(createdNb.id, picked, (src) =>
                          setCreatedSources((prev) => [...prev, src])
                        );
                      }
                      e.target.value = '';
                    }}
                    className="hidden"
                  />

                  <button
                    type="button"
                    disabled={uploadingSource}
                    onClick={() => createSourceInputRef.current?.click()}
                    className="w-full rounded-2xl border-2 border-dashed border-indigo-300 dark:border-indigo-800 bg-indigo-50/50 dark:bg-indigo-950/30 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 p-5 flex flex-col items-center gap-2 text-indigo-700 dark:text-indigo-300 transition"
                  >
                    {uploadingSource ? (
                      <>
                        <Loader2 className="w-6 h-6 animate-spin" />
                        <span className="text-xs font-semibold text-center">{uploadingStatus || 'Indexing...'}</span>
                      </>
                    ) : (
                      <>
                        <Upload className="w-6 h-6" />
                        <span className="text-sm font-semibold">Select Book PDF, Syllabus, or Notes</span>
                        <span className="text-[11px] text-slate-500 text-center">PDF (auto-split if &gt;2 MB), PPTX, DOCX, XLSX, CSV, TXT, MD, Images · up to 100 MB</span>
                      </>
                    )}
                  </button>

                  {createdSources.length > 0 && (
                    <div className="space-y-1.5 max-h-40 overflow-y-auto">
                      {createdSources.map((s) => (
                        <div
                          key={s.id}
                          className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs"
                        >
                          <span className="truncate font-medium">{s.file_name}</span>
                          <span className="text-emerald-600 dark:text-emerald-400 font-semibold shrink-0">Ready</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      disabled={uploadingSource}
                      onClick={() => {
                        const targetId = createdNb?.id;
                        setCreateOpen(false);
                        if (targetId) openNotebook(targetId);
                      }}
                      className="rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-semibold px-5 py-2 text-sm"
                    >
                      {createdSources.length > 0 ? 'Open Notebook' : 'Skip for Now'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // VIEW 2: INSIDE A NOTEBOOK (SOURCES PANEL + CONTINUOUS CHAT)
  // =========================================================================
  const SourcesPanel = (
    <div className="flex flex-col h-full bg-slate-50/70 dark:bg-slate-900/50">
      <div className="shrink-0 p-3.5 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Layers className="w-4 h-4 text-emerald-500 shrink-0" />
          <span className="font-bold text-sm truncate">Sources ({sources.length})</span>
          {selectionInfo.totalUnits > 0 && (
            <button
              type="button"
              onClick={toggleSelectAllSources}
              className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline shrink-0"
            >
              {selectionInfo.selectedUnits === selectionInfo.totalUnits ? 'Unselect all' : 'Select all'}
            </button>
          )}
        </div>
        <input
          ref={sourceInputRef}
          type="file"
          multiple
          accept={ACCEPTED_SOURCE_FILES}
          onChange={(e) => {
            const picked = e.target.files;
            if (picked?.length && activeNotebook) {
              uploadFilesSequentially(activeNotebook.id, picked, (src) =>
                setSources((prev) => [...prev, src])
              );
            }
            e.target.value = '';
          }}
          className="hidden"
        />
        <button
          type="button"
          disabled={uploadingSource}
          onClick={() => sourceInputRef.current?.click()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white px-3 py-1.5 text-xs font-semibold transition"
        >
          {uploadingSource ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
          <span>Add</span>
        </button>
      </div>

      {error && (
        <div className="shrink-0 mx-3 mt-3 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-200 flex items-start justify-between gap-2">
          <span className="break-words">{error}</span>
          <button type="button" onClick={() => setError('')} className="p-0.5 shrink-0">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {uploadingSource && (
        <div className="shrink-0 mx-3 mt-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 px-3 py-2 text-xs text-indigo-700 dark:text-indigo-300 flex items-center gap-2">
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          <span className="truncate">{uploadingStatus || 'Indexing source...'}</span>
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {sources.length === 0 ? (
          <div className="py-10 px-4 text-center space-y-3">
            <FileText className="w-8 h-8 mx-auto text-slate-400" />
            <p className="text-xs text-slate-500">
              No sources uploaded yet. Add your textbook PDF or syllabus to start chatting.
            </p>
            <button
              type="button"
              onClick={() => sourceInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-300 dark:border-indigo-700 text-indigo-600 dark:text-indigo-400 px-3.5 py-2 text-xs font-semibold"
            >
              <Upload className="w-3.5 h-3.5" /> Upload Source
            </button>
          </div>
        ) : (
          sources.map((src) => {
            const parts = Array.isArray(src.parts) ? src.parts : [];
            const hasParts = parts.length > 1;
            const isExpanded = Boolean(expandedSources[src.id]);
            const selState = getSourceSelectionState(src);
            const canSelect = src.status === 'ready' || src.status === 'partial';

            return (
              <div
                key={src.id}
                className="rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 overflow-hidden"
              >
                <div className="p-3 flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <input
                      type="checkbox"
                      disabled={!canSelect}
                      checked={selState === 'all'}
                      ref={(el) => {
                        if (el) el.indeterminate = selState === 'some';
                      }}
                      onChange={() => toggleSourceSelection(src)}
                      aria-label={`Select ${src.file_name}`}
                      className="mt-0.5 rounded border-slate-300 dark:border-slate-700 text-indigo-600 disabled:opacity-40 cursor-pointer shrink-0"
                    />
                    {src.mime_type?.startsWith('image/') ? (
                      <ImageIcon className="w-4 h-4 text-indigo-500 shrink-0 mt-0.5" />
                    ) : (
                      <FileText className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                        {src.file_name}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-0.5 text-[11px] text-slate-500">
                        <span>{formatBytes(src.size_bytes)}</span>
                        <span>·</span>
                        {src.status === 'ready' ? (
                          <span className="text-emerald-600 dark:text-emerald-400 font-semibold">Ready</span>
                        ) : src.status === 'partial' ? (
                          <span className="text-amber-600 dark:text-amber-400 font-semibold">
                            Partial ({parts.filter((p) => p.status === 'ready').length}/{parts.length})
                          </span>
                        ) : src.status === 'error' ? (
                          <span className="text-rose-500 font-semibold inline-flex items-center gap-1">
                            <AlertCircle className="w-3 h-3" /> Failed
                          </span>
                        ) : (
                          <span className="text-indigo-500 font-semibold">Indexing...</span>
                        )}
                        {hasParts && (
                          <>
                            <span>·</span>
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedSources((prev) => ({ ...prev, [src.id]: !prev[src.id] }))
                              }
                              className="inline-flex items-center gap-0.5 font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                            >
                              {isExpanded ? (
                                <ChevronDown className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5" />
                              )}
                              <span>{parts.length} parts</span>
                            </button>
                          </>
                        )}
                      </div>
                      {src.error_message && (
                        <p className="mt-1.5 text-[11px] leading-snug text-rose-600 dark:text-rose-400 break-words">
                          {src.error_message}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    {hasParts && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedSources((prev) => ({ ...prev, [src.id]: !prev[src.id] }))
                        }
                        aria-label={isExpanded ? 'Collapse parts' : 'Expand parts'}
                        className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      >
                        {isExpanded ? (
                          <ChevronDown className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeleteSource(src.id)}
                      aria-label="Remove source"
                      className="p-1 text-slate-400 hover:text-rose-500"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {hasParts && isExpanded && (
                  <div className="border-t border-slate-100 dark:border-slate-800/80 bg-slate-50/80 dark:bg-slate-900/50 divide-y divide-slate-100 dark:divide-slate-800/70">
                    {parts.map((part) => {
                      const partReady = part.status === 'ready';
                      return (
                        <div key={part.id} className="px-3 py-2 pl-7 flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2 min-w-0 flex-1">
                            <input
                              type="checkbox"
                              disabled={!partReady}
                              checked={partReady && isPartSelected(part.id)}
                              onChange={() => togglePartSelection(part.id)}
                              aria-label={`Select ${part.part_label}`}
                              className="mt-0.5 rounded border-slate-300 dark:border-slate-700 text-indigo-600 disabled:opacity-40 cursor-pointer shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 flex-wrap">
                                <span>{part.part_label}</span>
                                {part.page_range && (
                                  <span className="text-slate-400 font-normal">({part.page_range})</span>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5 text-[10px] text-slate-500 mt-0.5">
                                <span>{formatBytes(part.size_bytes)}</span>
                                <span>·</span>
                                {partReady ? (
                                  <span className="text-emerald-600 dark:text-emerald-400 font-semibold">Ready</span>
                                ) : part.status === 'error' ? (
                                  <span className="text-rose-500 font-semibold">Failed</span>
                                ) : (
                                  <span className="text-indigo-500 font-semibold">Indexing...</span>
                                )}
                              </div>
                              {part.error_message && (
                                <p className="mt-1 text-[10px] leading-snug text-rose-600 dark:text-rose-400 break-words">
                                  {part.error_message}
                                </p>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {part.status === 'error' && part.can_split && (
                              <button
                                type="button"
                                onClick={() => handleSplitSourcePart(src.id, part.id)}
                                title="Split this failed part in half and re-index"
                                className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/70 text-indigo-700 dark:text-indigo-300 px-2 py-0.5 text-[10px] font-semibold transition"
                              >
                                <Scissors className="w-3 h-3" />
                                <span>Split</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDeleteSourcePart(src.id, part.id)}
                              aria-label={`Remove ${part.part_label}`}
                              className="p-1 text-slate-400 hover:text-rose-500"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <div
      style={vpStyle ? { height: vpStyle.height, top: vpStyle.top } : undefined}
      className="fixed inset-x-0 top-0 h-[100dvh] z-40 flex flex-col bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden"
    >
      {/* Top Header */}
      <header className="shrink-0 h-14 px-2.5 sm:px-4 border-b border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={closeNotebook}
            aria-label="Back to Notebooks"
            className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <span className="font-bold text-sm sm:text-base truncate">{activeNotebook.name}</span>
        </div>

        {/* Center: Model + Thinking Selector */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setPickerOpen((o) => !o)}
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition max-w-[170px] sm:max-w-xs"
          >
            <Sparkles className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            <span className="truncate">{activeModelObj?.display_name || selectedModel}</span>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          </button>

          {pickerOpen && (
            <>
              <div className="fixed inset-0 z-20" onClick={() => setPickerOpen(false)} />
              <div className="absolute right-0 sm:left-1/2 sm:-translate-x-1/2 mt-2 w-64 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-3 z-30 space-y-2.5">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-2 mb-1">Model</div>
                  <div className="space-y-0.5 max-h-40 overflow-y-auto">
                    {models.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setSelectedModel(m.model_id);
                          setPickerOpen(false);
                        }}
                        className={`w-full text-left px-2.5 py-2 rounded-xl text-xs font-semibold flex items-center justify-between ${
                          selectedModel === m.model_id
                            ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                            : 'hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span className="truncate">{m.display_name}</span>
                        {selectedModel === m.model_id && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="border-t border-slate-200 dark:border-slate-800 pt-2">
                  <button
                    type="button"
                    onClick={() => setThinkingMenuOpen((o) => !o)}
                    className="w-full flex items-center justify-between px-2 py-1.5 rounded-xl text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <span>
                      Thinking:{' '}
                      <span className="text-indigo-600 dark:text-indigo-400 capitalize">{thinkingLevel}</span>
                    </span>
                    <ChevronDown className={`w-3.5 h-3.5 transition ${thinkingMenuOpen ? 'rotate-180' : ''}`} />
                  </button>
                  {thinkingMenuOpen && (
                    <div className="mt-1 space-y-0.5">
                      {[
                        { id: 'low', label: 'Low', desc: 'Fast and efficient' },
                        { id: 'medium', label: 'Medium', desc: 'Balanced depth' },
                        { id: 'high', label: 'High', desc: 'Extra thorough' },
                      ].map((lvl) => (
                        <button
                          key={lvl.id}
                          type="button"
                          onClick={() => {
                            setThinkingLevel(lvl.id);
                            setThinkingMenuOpen(false);
                          }}
                          className={`w-full text-left px-2.5 py-1.5 rounded-xl flex items-center justify-between ${
                            thinkingLevel === lvl.id
                              ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                              : 'hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <div>
                            <div className="text-xs font-semibold">{lvl.label}</div>
                            <div className="text-[10px] text-slate-500">{lvl.desc}</div>
                          </div>
                          {thinkingLevel === lvl.id && <Check className="w-3.5 h-3.5 shrink-0" />}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Right: Clear Chat + Fullscreen + Theme */}
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={handleClearChat}
            disabled={messages.length === 0 || sending}
            title="Clear chat history"
            className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          {fullscreenSupported && (
            <button
              type="button"
              onClick={toggleFullscreen}
              title={isFullscreen ? 'Exit full screen' : 'Full screen'}
              className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          )}
          <button
            type="button"
            onClick={onToggleDarkMode}
            aria-label="Toggle theme"
            className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          >
            {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Mobile Tab Switcher: Chat | Sources */}
      <div className="lg:hidden shrink-0 px-3 py-2 border-b border-slate-200/80 dark:border-slate-800/80 flex justify-center bg-slate-50/70 dark:bg-slate-900/50">
        <div className="inline-flex rounded-full bg-slate-200/70 dark:bg-slate-800 p-0.5">
          <button
            type="button"
            onClick={() => setMobileTab('chat')}
            className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1 text-xs font-semibold transition ${
              mobileTab === 'chat'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" /> Chat
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('sources')}
            className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1 text-xs font-semibold transition ${
              mobileTab === 'sources'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Layers className="w-3.5 h-3.5" /> Sources ({sources.length})
          </button>
        </div>
      </div>

      {/* Main Split Body */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Desktop Left Sources Sidebar */}
        <aside className="hidden lg:block w-80 shrink-0 border-r border-slate-200 dark:border-slate-800 h-full overflow-hidden">
          {SourcesPanel}
        </aside>

        {/* Mobile Sources View */}
        {mobileTab === 'sources' && (
          <div className="lg:hidden flex-1 h-full overflow-hidden">{SourcesPanel}</div>
        )}

        {/* Chat Column */}
        <div className={`${mobileTab === 'sources' ? 'hidden lg:flex' : 'flex'} flex-1 flex-col min-w-0 h-full`}>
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
              {loadingNotebook ? (
                <div className="py-16 flex items-center justify-center gap-2 text-sm text-slate-400">
                  <Loader2 className="w-4 h-4 animate-spin" /> Opening notebook...
                </div>
              ) : messages.length === 0 ? (
                <div className="min-h-[48vh] flex flex-col items-center justify-center text-center px-2 space-y-4">
                  <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-emerald-500 via-teal-500 to-indigo-600 flex items-center justify-center text-white shadow-lg">
                    <BookOpen className="w-6 h-6" />
                  </div>
                  <div className="space-y-1">
                    <h2 className="text-xl sm:text-2xl font-bold">{activeNotebook.name}</h2>
                    <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                      {readyCount > 0
                        ? `${readyCount} source${readyCount === 1 ? '' : 's'} indexed. Ask anything or ask to generate MCQs.`
                        : 'Add your book PDF & syllabus in the Sources tab to begin.'}
                    </p>
                  </div>
                  {readyCount > 0 ? (
                    <div className="flex flex-wrap justify-center gap-2 max-w-lg pt-1">
                      {[
                        'Summarize the units in my syllabus',
                        'Make 10 high-yield MCQs from Unit 1 based on the syllabus',
                        'Explain the key concepts from my uploaded book',
                      ].map((chip) => (
                        <button
                          key={chip}
                          type="button"
                          onClick={() => setInput(chip)}
                          className="rounded-full border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 hover:border-indigo-400 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 transition"
                        >
                          {chip}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setMobileTab('sources')}
                      className="lg:hidden rounded-full bg-indigo-600 text-white px-4 py-2 text-xs font-semibold"
                    >
                      Go to Sources Tab
                    </button>
                  )}
                </div>
              ) : (
                messages.map((m, idx) => {
                  const msgKey = String(m.id || idx);
                  if (m.role === 'user') {
                    return (
                      <div key={msgKey} className="flex justify-end">
                        <div className="max-w-[85%] sm:max-w-[75%] rounded-3xl rounded-tr-lg bg-indigo-600 text-white px-4 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap">
                          {m.content}
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div key={msgKey} className="w-full space-y-2.5">
                      <MarkdownView content={m.content} />

                      {/* Grounded Source Citations */}
                      {Array.isArray(m.citations) && m.citations.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <span className="text-[11px] font-semibold text-slate-400">Sources:</span>
                          {m.citations.map((c, ci) => (
                            <span
                              key={ci}
                              className="inline-flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/70 dark:border-emerald-800/60 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300"
                            >
                              <FileText className="w-3 h-3 shrink-0" />
                              <span className="truncate max-w-[180px]">{c}</span>
                            </span>
                          ))}
                        </div>
                      )}

                      {/* Inline Generated MCQs Review & Publish Card */}
                      {Array.isArray(m.mcqs) && m.mcqs.length > 0 && (
                        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 p-4 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                              Generated {m.mcqs.length} MCQ{m.mcqs.length === 1 ? '' : 's'}
                            </span>
                            {savedMcqKeys[msgKey] ? (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                                <CheckCircle2 className="w-4 h-4" /> {savedMcqKeys[msgKey]}
                              </span>
                            ) : (
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={Boolean(savingMcqKey)}
                                  onClick={() => handleSaveMcqs(msgKey, m.mcqs, 'draft')}
                                  className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold hover:border-indigo-500 transition"
                                >
                                  <Save className="w-3.5 h-3.5" /> Save Drafts
                                </button>
                                {canManageBank && (
                                  <button
                                    type="button"
                                    disabled={Boolean(savingMcqKey)}
                                    onClick={() => handleSaveMcqs(msgKey, m.mcqs, 'published')}
                                    className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white px-3 py-1.5 text-xs font-semibold transition"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" /> Publish to Bank
                                  </button>
                                )}
                              </div>
                            )}
                          </div>

                          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                            {m.mcqs.map((q, qi) => (
                              <div
                                key={qi}
                                className="rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3 text-xs space-y-1"
                              >
                                <div className="font-semibold text-slate-900 dark:text-white">
                                  {qi + 1}. {q.question_text}
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-slate-600 dark:text-slate-300 pt-0.5">
                                  {['A', 'B', 'C', 'D'].map((opt) => (
                                    <div
                                      key={opt}
                                      className={q.correct_option === opt ? 'font-bold text-emerald-600 dark:text-emerald-400' : ''}
                                    >
                                      {opt}) {q[`option_${opt.toLowerCase()}`]}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Footer */}
                      <div className="flex items-center gap-3 text-[11px] text-slate-400 pt-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(m.content || '');
                            setCopiedMsgIdx(idx);
                            setTimeout(() => setCopiedMsgIdx(null), 1500);
                          }}
                          className="inline-flex items-center gap-1 hover:text-slate-700 dark:hover:text-slate-200 transition"
                        >
                          {copiedMsgIdx === idx ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{copiedMsgIdx === idx ? 'Copied' : 'Copy'}</span>
                        </button>
                        {m.model_id && <span>{m.model_id}</span>}
                        {m.total_tokens > 0 && <span>· {formatTokens(m.total_tokens)} tokens</span>}
                      </div>
                    </div>
                  );
                })
              )}

              {sending && !streamingStarted && (
                <div className="py-2 space-y-2.5 max-w-md">
                  <div className="inline-flex items-center gap-2.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/70 dark:border-emerald-800/60 px-3.5 py-1.5">
                    <span className="relative flex h-4 w-4 items-center justify-center">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60" />
                      <Sparkles className="relative w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 animate-pulse" />
                    </span>
                    <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                      Searching sources ({thinkingLevel.charAt(0).toUpperCase() + thinkingLevel.slice(1)})
                    </span>
                    <span className="text-[11px] font-mono text-emerald-500/80">{thinkingSec}s</span>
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
            {selectionInfo.totalUnits > 0 && (
              <div className="max-w-3xl mx-auto mb-1.5 flex items-center justify-between px-1 text-[11px] text-slate-500">
                <button
                  type="button"
                  onClick={() => setMobileTab('sources')}
                  className="inline-flex items-center gap-1.5 hover:text-indigo-600 dark:hover:text-indigo-400 transition"
                >
                  <Layers className="w-3 h-3 text-emerald-500" />
                  <span>
                    {selectionInfo.selection_active
                      ? `Using ${selectionInfo.selectedUnits} of ${selectionInfo.totalUnits} selected sources/parts`
                      : `Using all ${selectionInfo.totalUnits} ready source${selectionInfo.totalUnits === 1 ? '' : 's/parts'}`}
                  </span>
                </button>
              </div>
            )}
            <form
              onSubmit={handleSend}
              className="max-w-3xl mx-auto rounded-3xl bg-slate-100 dark:bg-[#1e1f20] border border-slate-200/80 dark:border-white/10 px-3.5 py-2 focus-within:border-indigo-500 dark:focus-within:border-indigo-400 transition shadow-sm"
            >
              <div className="flex items-end gap-2">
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
                  placeholder={
                    readyCount > 0
                      ? 'Ask your sources or say "Make 10 MCQs from Unit 1"...'
                      : 'Upload sources first to start chatting...'
                  }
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
                    <span className="absolute -inset-0.5 rounded-full border-2 border-emerald-500 border-t-transparent animate-spin" />
                    <span className="w-3 h-3 rounded-[3px] bg-current" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!input.trim() || readyCount === 0}
                    aria-label="Send message"
                    className="shrink-0 w-9 h-9 rounded-full bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 dark:disabled:bg-slate-700 disabled:text-slate-500 text-white flex items-center justify-center transition"
                  >
                    <ArrowUp className="w-5 h-5 stroke-[2.5]" />
                  </button>
                )}
              </div>
            </form>
          </footer>
        </div>
      </div>
    </div>
  );
}
