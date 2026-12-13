import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Menu,
  X,
  Plus,
  Send,
  Paperclip,
  Sparkles,
  Settings,
  UserCircle2,
  ArrowLeft,
  ArrowUp,
  Trash2,
  Copy,
  Check,
  ChevronDown,
  FileText,
  Image as ImageIcon,
  Sun,
  Moon,
  SquarePen,
  BarChart3,
  Cpu,
  User,
  Edit3,
  CheckCircle2,
  Loader2,
  Save,
  Search,
  Maximize2,
  Minimize2,
  Brain,
} from 'lucide-react';
import { api } from '../api';
import { useFullscreen } from '../utils/fullscreen';
import MarkdownView from './MarkdownView';

function formatNumber(n) {
  const num = Number(n || 0);
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}k`;
  return String(num);
}

export default function AiWorkspace({
  admin,
  darkMode,
  onToggleDarkMode,
  canManageBank,
  onExit,
  onSavedMcqs,
}) {
  // Core AI state
  const [configured, setConfigured] = useState(true);
  const [models, setModels] = useState([]);
  const [personas, setPersonas] = useState([]);
  const [selectedModel, setSelectedModel] = useState('');
  const [selectedPersonaId, setSelectedPersonaId] = useState(null);
  const [adminProfile, setAdminProfile] = useState({
    name: admin?.name || '',
    email: admin?.email || '',
    is_super_admin: Boolean(admin?.is_super_admin),
    ai_about_me: admin?.ai_about_me || '',
    ai_memory_enabled: admin?.ai_memory_enabled !== false,
  });
  const [searchParams, setSearchParams] = useSearchParams();
  const restoredChatRef = useRef(false);
  const { isFullscreen, isSupported: fullscreenSupported, toggleFullscreen } = useFullscreen();
  const [memories, setMemories] = useState([]);
  const [loadingMemories, setLoadingMemories] = useState(false);
  const [newMemoryText, setNewMemoryText] = useState('');
  const [togglingMemory, setTogglingMemory] = useState(false);
  const [lightboxImg, setLightboxImg] = useState(null);
  const [streamingStarted, setStreamingStarted] = useState(false);

  // Chats & Messages
  const [chats, setChats] = useState([]);
  const [activeChatId, setActiveChatId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loadingChat, setLoadingChat] = useState(false);

  // Composer & File Previews
  const [mode, setMode] = useState('chat'); // 'chat' | 'extract_mcqs'
  const [input, setInput] = useState('');
  const [attachedFiles, setAttachedFiles] = useState([]); // { file, previewUrl }
  const [sending, setSending] = useState(false);
  const [thinkingLevel, setThinkingLevel] = useState('low'); // 'low' | 'medium' | 'high'
  const [thinkingMenuOpen, setThinkingMenuOpen] = useState(false);
  const [thinkingSec, setThinkingSec] = useState(0);
  const [vpStyle, setVpStyle] = useState(null);
  const abortRef = useRef(null);
  const [error, setError] = useState('');

  // UI overlays
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarSearchOpen, setSidebarSearchOpen] = useState(false);
  const [sidebarQuery, setSidebarQuery] = useState('');
  const [topPickerOpen, setTopPickerOpen] = useState(false);
  const [sidebarPersonaOpen, setSidebarPersonaOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState('usage'); // 'usage' | 'profile' | 'personas' | 'models'
  const [copiedMsgIdx, setCopiedMsgIdx] = useState(null);
  const [savingMcqKey, setSavingMcqKey] = useState('');
  const [savedMcqKeys, setSavedMcqKeys] = useState({});

  // Settings data
  const [usage, setUsage] = useState(null);
  const [loadingUsage, setLoadingUsage] = useState(false);
  const [aboutMeDraft, setAboutMeDraft] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState('');

  // Persona editor
  const [editingPersonaId, setEditingPersonaId] = useState(null);
  const [pName, setPName] = useState('');
  const [pDesc, setPDesc] = useState('');
  const [pPrompt, setPPrompt] = useState('');
  const [pModel, setPModel] = useState('');
  const [personaMsg, setPersonaMsg] = useState('');

  // Model editor
  const [newModelId, setNewModelId] = useState('');
  const [newModelName, setNewModelName] = useState('');
  const [modelMsg, setModelMsg] = useState('');

  const fileInputRef = useRef(null);
  const textareaRef = useRef(null);
  const bottomRef = useRef(null);

  const activePersona =
    personas.find((p) => p.id === selectedPersonaId) ||
    personas.find((p) => p.is_system) ||
    personas[0] ||
    null;

  const activeModelObj = models.find((m) => m.model_id === selectedModel) || models[0] || null;

  // Pin AI workspace cleanly to window.visualViewport so mobile Chrome URL bar / keyboard never jumps
  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const prevHtmlOverflow = html.style.overflow;
    const prevBodyOverflow = body.style.overflow;
    const prevBodyOverscroll = body.style.overscrollBehavior;
    html.style.overflow = 'hidden';
    body.style.overflow = 'hidden';
    body.style.overscrollBehavior = 'none';

    const syncViewport = () => {
      const vv = window.visualViewport;
      if (vv) {
        setVpStyle({
          height: `${Math.round(vv.height)}px`,
          top: `${Math.round(vv.offsetTop)}px`,
        });
      }
    };
    syncViewport();
    window.visualViewport?.addEventListener('resize', syncViewport);
    window.visualViewport?.addEventListener('scroll', syncViewport);

    return () => {
      window.visualViewport?.removeEventListener('resize', syncViewport);
      window.visualViewport?.removeEventListener('scroll', syncViewport);
      html.style.overflow = prevHtmlOverflow;
      body.style.overflow = prevBodyOverflow;
      body.style.overscrollBehavior = prevBodyOverscroll;
    };
  }, []);

  // Live elapsed thinking timer while model is generating
  useEffect(() => {
    if (!sending) {
      setThinkingSec(0);
      return;
    }
    const start = Date.now();
    const id = setInterval(() => {
      setThinkingSec(((Date.now() - start) / 1000).toFixed(1));
    }, 100);
    return () => clearInterval(id);
  }, [sending]);

  async function loadInitial() {
    try {
      const [statusRes, chatsRes] = await Promise.all([api.getAiStatus(), api.getAiChats()]);
      setConfigured(Boolean(statusRes.configured));
      const mList = statusRes.models || [];
      const pList = statusRes.personas || [];
      setModels(mList);
      setPersonas(pList);
      if (statusRes.admin_profile) {
        setAdminProfile(statusRes.admin_profile);
        setAboutMeDraft(statusRes.admin_profile.ai_about_me || '');
      }
      const defModel = mList.find((m) => m.is_default)?.model_id || mList[0]?.model_id || '';
      setSelectedModel((prev) => prev || defModel);
      const defPersona = pList.find((p) => p.is_system) || pList[0];
      setSelectedPersonaId((prev) => prev || (defPersona ? defPersona.id : null));
      setChats(chatsRes.chats || []);
    } catch (err) {
      setError(err.message || 'Failed to load AI workspace.');
    }
  }

  async function refreshChats() {
    try {
      const res = await api.getAiChats();
      setChats(res.chats || []);
    } catch (_e) {}
  }

  async function loadUsage() {
    setLoadingUsage(true);
    try {
      const res = await api.getAiUsage();
      setUsage(res);
    } catch (_e) {
    } finally {
      setLoadingUsage(false);
    }
  }

  useEffect(() => {
    loadInitial();
  }, []);

  async function loadMemories() {
    setLoadingMemories(true);
    try {
      const res = await api.getAiMemories();
      setMemories(res.memories || []);
      if (typeof res.enabled === 'boolean') {
        setAdminProfile((prev) => ({ ...prev, ai_memory_enabled: res.enabled }));
      }
    } catch (_e) {
    } finally {
      setLoadingMemories(false);
    }
  }

  async function handleToggleCrossChatMemory() {
    if (togglingMemory) return;
    const nextVal = !adminProfile.ai_memory_enabled;
    setTogglingMemory(true);
    setAdminProfile((prev) => ({ ...prev, ai_memory_enabled: nextVal }));
    try {
      const res = await api.updateAdminAiProfile({ ai_memory_enabled: nextVal });
      if (res.admin) {
        setAdminProfile((prev) => ({ ...prev, ai_memory_enabled: res.admin.ai_memory_enabled !== false }));
      }
    } catch (err) {
      setAdminProfile((prev) => ({ ...prev, ai_memory_enabled: !nextVal }));
      setProfileMsg(err.message || 'Could not update memory setting.');
    } finally {
      setTogglingMemory(false);
    }
  }

  async function handleAddMemory(e) {
    e.preventDefault();
    const clean = newMemoryText.trim();
    if (!clean) return;
    try {
      const res = await api.addAiMemory(clean);
      if (res.memory) {
        setMemories((prev) => [res.memory, ...prev]);
        setNewMemoryText('');
      }
    } catch (err) {
      setProfileMsg(err.message || 'Could not save memory.');
    }
  }

  async function handleDeleteMemory(id) {
    try {
      await api.deleteAiMemory(id);
      setMemories((prev) => prev.filter((m) => m.id !== id));
    } catch (err) {
      setProfileMsg(err.message || 'Could not delete memory.');
    }
  }

  useEffect(() => {
    if (settingsOpen && settingsTab === 'usage') {
      loadUsage();
    }
    if (settingsOpen && settingsTab === 'profile') {
      loadMemories();
    }
  }, [settingsOpen, settingsTab]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  // Auto-grow textarea smoothly without clipping or unwanted scrollbar when empty
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    if (!input) {
      el.style.height = '36px';
    } else {
      el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
    }
  }, [input]);

  function setUrlChatId(cid) {
    const next = new URLSearchParams(searchParams);
    next.set('tab', 'ai');
    if (cid) next.set('chat', String(cid));
    else next.delete('chat');
    setSearchParams(next, { replace: true });
  }

  // Restore open chat from URL ?chat=<id> on reload
  useEffect(() => {
    if (restoredChatRef.current || chats.length === 0) return;
    restoredChatRef.current = true;
    const urlChatId = Number(searchParams.get('chat'));
    if (urlChatId && chats.some((c) => c.id === urlChatId)) {
      openChat(urlChatId);
    }
  }, [chats]);

  function startNewChat() {
    setUrlChatId(null);
    setActiveChatId(null);
    setMessages([]);
    attachedFiles.forEach((a) => a.previewUrl && URL.revokeObjectURL(a.previewUrl));
    setAttachedFiles([]);
    setError('');
    setSidebarOpen(false);
    setTopPickerOpen(false);
  }

  async function openChat(chatId) {
    setLoadingChat(true);
    setError('');
    setSidebarOpen(false);
    try {
      const res = await api.getAiChat(chatId);
      setActiveChatId(res.chat.id);
      setUrlChatId(res.chat.id);
      if (res.chat.persona_id) setSelectedPersonaId(res.chat.persona_id);
      if (res.chat.model_id) setSelectedModel(res.chat.model_id);
      setMessages(
        (res.messages || []).map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          model_id: m.model_id,
          mode: m.mode,
          attachments: Array.isArray(m.attachments) ? m.attachments : [],
          mcqs: Array.isArray(m.mcqs) ? m.mcqs : null,
          total_tokens: m.total_tokens || 0,
        }))
      );
    } catch (err) {
      setError(err.message || 'Could not load chat.');
    } finally {
      setLoadingChat(false);
    }
  }

  async function handleDeleteChat(e, chatId) {
    e.stopPropagation();
    if (!window.confirm('Delete this chat permanently?')) return;
    try {
      await api.deleteAiChat(chatId);
      if (activeChatId === chatId) startNewChat();
      await refreshChats();
    } catch (err) {
      setError(err.message);
    }
  }

  function handleSelectPersona(persona) {
    setSelectedPersonaId(persona.id);
    if (persona.default_model) {
      setSelectedModel(persona.default_model);
    }
    setTopPickerOpen(false);
    setSidebarPersonaOpen(false);
  }

  function handleFileChange(e) {
    const picked = Array.from(e.target.files || []);
    if (picked.length === 0) return;
    const MAX_FILES = 10;
    const remaining = Math.max(0, MAX_FILES - attachedFiles.length);
    if (picked.length > remaining) {
      setError(`More than ${MAX_FILES} files are not supported — kept the first ${MAX_FILES} files.`);
    } else {
      setError('');
    }
    const allowed = picked.slice(0, remaining);
    if (allowed.length > 0) {
      const mapped = allowed.map((file) => ({
        file,
        previewUrl: file.type.startsWith('image/') ? URL.createObjectURL(file) : null,
      }));
      setAttachedFiles((prev) => [...prev, ...mapped].slice(0, MAX_FILES));
    }
    e.target.value = '';
  }

  function removeAttachedFile(idx) {
    setAttachedFiles((prev) => {
      const target = prev[idx];
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((_, i) => i !== idx);
    });
  }

  async function handleSend(e) {
    e?.preventDefault();
    if (sending) return;
    const trimmed = input.trim();
    if (!trimmed && attachedFiles.length === 0) return;

    setError('');
    const currentAttached = [...attachedFiles];
    const userMsgTmpId = `tmp-${Date.now()}`;
    const streamReplyId = `stream-${Date.now()}`;
    const optimisticUser = {
      id: userMsgTmpId,
      role: 'user',
      content: trimmed || (mode === 'extract_mcqs' ? 'Extract MCQs from attached file(s)' : 'Analyze attached file(s)'),
      attachments: currentAttached.map((a) => ({
        name: a.file.name,
        type: a.file.type,
        previewUrl: a.previewUrl,
      })),
      mode,
    };

    setMessages((prev) => [...prev, optimisticUser]);
    setInput('');
    setAttachedFiles([]);
    setSending(true);
    setStreamingStarted(false);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const formData = new FormData();
      if (activeChatId) formData.append('chat_id', String(activeChatId));
      if (selectedPersonaId) formData.append('persona_id', String(selectedPersonaId));
      if (selectedModel) formData.append('model', selectedModel);
      formData.append('thinking_level', thinkingLevel);
      formData.append('mode', mode);
      formData.append('message', trimmed);
      currentAttached.forEach((a) => formData.append('files', a.file));

      if (mode === 'chat') {
        let receivedDelta = false;
        await api.aiChatStream(formData, {
          signal: controller.signal,
          onEvent: (ev) => {
            if (ev.type === 'meta') {
              if (ev.chat_id) setActiveChatId(ev.chat_id);
              if (Array.isArray(ev.attachments) && ev.attachments.length > 0) {
                setMessages((prev) =>
                  prev.map((m) => (m.id === userMsgTmpId ? { ...m, attachments: ev.attachments } : m))
                );
              }
            } else if (ev.type === 'delta' && ev.text) {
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
                    mode: 'chat',
                    total_tokens: 0,
                  },
                ]);
              } else {
                setMessages((prev) =>
                  prev.map((m) => (m.id === streamReplyId ? { ...m, content: (m.content || '') + ev.text } : m))
                );
              }
            } else if (ev.type === 'done') {
              if (ev.chat_id) setActiveChatId(ev.chat_id);
              setMessages((prev) => {
                const exists = prev.some((m) => m.id === streamReplyId);
                if (!exists) {
                  return [
                    ...prev,
                    {
                      id: streamReplyId,
                      role: 'model',
                      content: ev.reply || '',
                      model_id: ev.model || selectedModel,
                      mode: 'chat',
                      total_tokens: ev.usage?.total_tokens || 0,
                    },
                  ];
                }
                return prev.map((m) =>
                  m.id === streamReplyId
                    ? {
                        ...m,
                        content: ev.reply || m.content,
                        model_id: ev.model || m.model_id,
                        total_tokens: ev.usage?.total_tokens || 0,
                      }
                    : m
                );
              });
            }
          },
        });
        refreshChats();
      } else {
        const res = await api.aiChat(formData, controller.signal);
        setActiveChatId(res.chat_id);
        setMessages((prev) => {
          const updated = Array.isArray(res.attachments) && res.attachments.length > 0
            ? prev.map((m) => (m.id === userMsgTmpId ? { ...m, attachments: res.attachments } : m))
            : prev;
          return [
            ...updated,
            {
              id: `reply-${Date.now()}`,
              role: 'model',
              content: res.reply,
              model_id: res.model,
              mode: res.mode,
              mcqs: Array.isArray(res.mcqs) ? res.mcqs : null,
              total_tokens: res.usage?.total_tokens || 0,
            },
          ];
        });
        refreshChats();
      }
    } catch (err) {
      if (err?.name === 'AbortError') {
        setMessages((prev) => {
          const hasStream = prev.some((m) => m.id === streamReplyId);
          if (hasStream) return prev;
          return [
            ...prev,
            { id: `stopped-${Date.now()}`, role: 'model', content: '*Generation stopped.*', model_id: selectedModel, mode },
          ];
        });
      } else {
        setError(err.message || 'AI request failed.');
      }
    } finally {
      abortRef.current = null;
      setSending(false);
      setStreamingStarted(false);
    }
  }

  function handleStopGenerating() {
    abortRef.current?.abort();
  }

  function handleKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  async function handleSaveExtractedMcqs(msgKey, mcqs, targetStatus) {
    setSavingMcqKey(`${msgKey}-${targetStatus}`);
    try {
      const res = await api.bulkSaveMcqs(mcqs, targetStatus);
      setSavedMcqKeys((prev) => ({
        ...prev,
        [msgKey]: targetStatus === 'published' ? `Published ${res.inserted} MCQs to Bank` : `Saved ${res.inserted} MCQs to Drafts`,
      }));
      onSavedMcqs?.();
    } catch (err) {
      setError(err.message || 'Failed to save MCQs.');
    } finally {
      setSavingMcqKey('');
    }
  }

  async function handleSaveProfile(e) {
    e.preventDefault();
    setSavingProfile(true);
    setProfileMsg('');
    try {
      const res = await api.updateAdminAiProfile(aboutMeDraft);
      setAdminProfile((prev) => ({ ...prev, ai_about_me: res.admin?.ai_about_me ?? aboutMeDraft }));
      setProfileMsg('Saved! Personas will use this context.');
    } catch (err) {
      setProfileMsg(err.message);
    } finally {
      setSavingProfile(false);
    }
  }

  function startEditPersona(p) {
    setEditingPersonaId(p.id);
    setPName(p.name);
    setPDesc(p.description || '');
    setPPrompt(p.system_prompt || '');
    setPModel(p.default_model || '');
    setPersonaMsg('');
  }

  function resetPersonaForm() {
    setEditingPersonaId(null);
    setPName('');
    setPDesc('');
    setPPrompt('');
    setPModel('');
  }

  async function handleSavePersona(e) {
    e.preventDefault();
    if (!pName.trim()) return;
    setPersonaMsg('');
    try {
      const payload = {
        name: pName.trim(),
        description: pDesc.trim(),
        system_prompt: pPrompt.trim(),
        default_model: pModel.trim(),
      };
      if (editingPersonaId) {
        await api.updateAiPersona(editingPersonaId, payload);
        setPersonaMsg('Persona updated!');
      } else {
        const res = await api.createAiPersona(payload);
        setPersonaMsg('Persona created!');
        if (res.persona?.id) setSelectedPersonaId(res.persona.id);
      }
      resetPersonaForm();
      const pRes = await api.getAiPersonas();
      setPersonas(pRes.personas || []);
    } catch (err) {
      setPersonaMsg(err.message);
    }
  }

  async function handleDeletePersona(id) {
    if (!window.confirm('Delete this persona?')) return;
    try {
      await api.deleteAiPersona(id);
      const pRes = await api.getAiPersonas();
      const list = pRes.personas || [];
      setPersonas(list);
      if (selectedPersonaId === id) {
        const def = list.find((p) => p.is_system) || list[0];
        setSelectedPersonaId(def ? def.id : null);
      }
    } catch (err) {
      setPersonaMsg(err.message);
    }
  }

  async function handleAddModel(e) {
    e.preventDefault();
    if (!newModelId.trim()) return;
    setModelMsg('');
    try {
      await api.addAiModel({
        model_id: newModelId.trim(),
        display_name: newModelName.trim() || newModelId.trim(),
      });
      setNewModelId('');
      setNewModelName('');
      setModelMsg('Model added!');
      const res = await api.getAiModels();
      setModels(res.models || []);
    } catch (err) {
      setModelMsg(err.message);
    }
  }

  async function handleDeleteModel(id) {
    if (!window.confirm('Remove this model?')) return;
    try {
      await api.deleteAiModel(id);
      const res = await api.getAiModels();
      const list = res.models || [];
      setModels(list);
      if (!list.some((m) => m.model_id === selectedModel) && list[0]) {
        setSelectedModel(list[0].model_id);
      }
    } catch (err) {
      setModelMsg(err.message);
    }
  }

  function openSettings(tab = 'usage') {
    setSettingsTab(tab);
    setSettingsOpen(true);
    setSidebarOpen(false);
    setTopPickerOpen(false);
  }

  const filteredChats = useMemo(() => {
    const q = sidebarQuery.trim().toLowerCase();
    if (!q) return chats;
    return chats.filter((c) => (c.title || '').toLowerCase().includes(q));
  }, [chats, sidebarQuery]);

  const adminInitial = (adminProfile.name || 'A').trim().charAt(0).toUpperCase();

  return (
    <div style={vpStyle || undefined} className="fixed inset-x-0 top-0 bottom-0 z-40 w-full flex flex-col bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 overscroll-none">
      {/* ===================================================================
       * SINGLE SLIM TOP BAR
       * ================================================================= */}
      <header className="shrink-0 h-14 px-3 sm:px-4 flex items-center justify-between border-b border-slate-200/70 dark:border-slate-800/70 bg-white/95 dark:bg-slate-950/95 backdrop-blur relative z-20">
        <button
          type="button"
          onClick={() => setSidebarOpen(true)}
          aria-label="Open AI sidebar"
          className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition"
        >
          <Menu className="w-5 h-5" />
        </button>

        {/* Center: Compact Persona · Model Pill */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setTopPickerOpen((o) => !o)}
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs sm:text-sm font-semibold hover:bg-slate-100 dark:hover:bg-slate-800/90 transition max-w-[220px] sm:max-w-xs"
          >
            <Sparkles className="w-4 h-4 text-indigo-500 shrink-0" />
            <span className="truncate">{activePersona?.name || 'QuizSpark AI'}</span>
            <span className="text-slate-400 font-normal hidden sm:inline">·</span>
            <span className="text-slate-500 dark:text-slate-400 font-normal truncate hidden sm:inline">
              {activeModelObj?.display_name || selectedModel}
            </span>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          </button>

          {topPickerOpen && (
            <>
              <div className="fixed inset-0 z-20" onClick={() => setTopPickerOpen(false)} />
              <div className="absolute left-1/2 -translate-x-1/2 mt-2 w-72 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-3 z-30 space-y-3">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-2 mb-1">
                    Persona
                  </div>
                  <div className="space-y-0.5 max-h-36 overflow-y-auto">
                    {personas.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleSelectPersona(p)}
                        className={`w-full text-left px-2.5 py-2 rounded-xl text-xs font-semibold flex items-center justify-between transition ${
                          activePersona?.id === p.id
                            ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                            : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        <span className="truncate">{p.name}</span>
                        {activePersona?.id === p.id && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="border-t border-slate-200 dark:border-slate-800 pt-2.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-2 mb-1">
                    Model
                  </div>
                  <div className="space-y-0.5 max-h-36 overflow-y-auto">
                    {models.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setSelectedModel(m.model_id);
                          setTopPickerOpen(false);
                        }}
                        className={`w-full text-left px-2.5 py-2 rounded-xl text-xs font-semibold flex items-center justify-between transition ${
                          selectedModel === m.model_id
                            ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                            : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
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
                    className="w-full flex items-center justify-between px-2 py-1.5 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                  >
                    <span>
                      Thinking level:{' '}
                      <span className="text-indigo-600 dark:text-indigo-400 capitalize">{thinkingLevel}</span>
                    </span>
                    <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition ${thinkingMenuOpen ? 'rotate-180' : ''}`} />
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
                          className={`w-full text-left px-2.5 py-2 rounded-xl flex items-center justify-between transition ${
                            thinkingLevel === lvl.id
                              ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                              : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          <div>
                            <div className="text-xs font-semibold">{lvl.label}</div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">{lvl.desc}</div>
                          </div>
                          {thinkingLevel === lvl.id && <Check className="w-3.5 h-3.5 shrink-0" />}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="border-t border-slate-200 dark:border-slate-800 pt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={() => openSettings('personas')}
                    className="flex-1 text-center text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 rounded-xl py-1.5"
                  >
                    + Personas
                  </button>
                  <button
                    type="button"
                    onClick={() => openSettings('models')}
                    className="flex-1 text-center text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl py-1.5"
                  >
                    Models
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Right: Fullscreen + New Chat + Theme Toggle */}
        <div className="flex items-center gap-1">
          {fullscreenSupported && (
            <button
              type="button"
              onClick={toggleFullscreen}
              title={isFullscreen ? 'Exit full screen' : 'Full screen'}
              aria-label={isFullscreen ? 'Exit full screen' : 'Full screen'}
              className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition"
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          )}
          <button
            type="button"
            onClick={startNewChat}
            title="New Chat"
            aria-label="New Chat"
            className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition"
          >
            <SquarePen className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={onToggleDarkMode}
            title="Toggle theme"
            aria-label="Toggle theme"
            className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition"
          >
            {darkMode ? <Sun className="w-5 h-5 text-amber-400" /> : <Moon className="w-5 h-5" />}
          </button>
        </div>
      </header>

      {/* ===================================================================
       * SLEEK GEMINI-STYLE SIDEBAR DRAWER
       * ================================================================= */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 flex overscroll-none">
          <div className="fixed inset-0 bg-black/55 backdrop-blur-xs touch-none" onClick={() => setSidebarOpen(false)} />
          <aside className="relative z-10 w-[84vw] max-w-xs h-full bg-white dark:bg-[#131314] border-r border-slate-200 dark:border-white/10 flex flex-col shadow-2xl">
            {/* Clean Minimal Header: Brand + Search + Close */}
            <div className="h-14 px-4 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2 font-bold text-base tracking-tight">
                <Sparkles className="w-5 h-5 text-indigo-500" />
                <span>QuizSpark AI</span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setSidebarSearchOpen((o) => !o);
                    if (sidebarSearchOpen) setSidebarQuery('');
                  }}
                  aria-label="Search chats"
                  className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-white/10 text-slate-600 dark:text-slate-300 transition"
                >
                  <Search className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setSidebarOpen(false)}
                  aria-label="Close sidebar"
                  className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-white/10 text-slate-600 dark:text-slate-300 transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {sidebarSearchOpen && (
              <div className="px-3 pb-2 shrink-0">
                <input
                  autoFocus
                  value={sidebarQuery}
                  onChange={(e) => setSidebarQuery(e.target.value)}
                  placeholder="Search chats..."
                  className="w-full rounded-full bg-slate-100 dark:bg-white/10 px-3.5 py-2 text-xs outline-none placeholder:text-slate-400"
                />
              </div>
            )}

            {/* Flat Action Rows: New Chat + Persona Switcher */}
            <div className="px-2.5 pb-2 space-y-0.5 shrink-0">
              <button
                type="button"
                onClick={startNewChat}
                className="w-full flex items-center gap-3 rounded-full px-3.5 py-2.5 text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/10 transition"
              >
                <SquarePen className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                <span>New chat</span>
              </button>

              <button
                type="button"
                onClick={() => setSidebarPersonaOpen((o) => !o)}
                className="w-full flex items-center justify-between gap-2 rounded-full px-3.5 py-2.5 text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/10 transition"
              >
                <span className="flex items-center gap-3 min-w-0">
                  <UserCircle2 className="w-4 h-4 text-indigo-500 shrink-0" />
                  <span className="truncate">{activePersona?.name || 'QuizSpark AI'}</span>
                </span>
                <ChevronDown className={`w-4 h-4 text-slate-400 shrink-0 transition ${sidebarPersonaOpen ? 'rotate-180' : ''}`} />
              </button>

              {sidebarPersonaOpen && (
                <div className="mx-2 my-1 rounded-2xl bg-slate-50 dark:bg-white/5 p-1.5 space-y-0.5 max-h-44 overflow-y-auto">
                  {personas.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleSelectPersona(p)}
                      className={`w-full text-left px-3 py-2 rounded-xl text-xs font-medium flex items-center justify-between transition ${
                        activePersona?.id === p.id
                          ? 'bg-indigo-100/80 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 font-semibold'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-white/10'
                      }`}
                    >
                      <span className="truncate">{p.name}</span>
                      {activePersona?.id === p.id && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => openSettings('personas')}
                    className="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-500/10"
                  >
                    + Manage Personas
                  </button>
                </div>
              )}
            </div>

            {/* Clean Flat Chat History List */}
            <div className="flex-1 overflow-y-auto overscroll-contain px-2.5 py-1 space-y-0.5">
              {filteredChats.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-10">
                  {sidebarQuery ? 'No matching chats.' : 'No recent chats yet.'}
                </p>
              ) : (
                filteredChats.map((c) => {
                  const isActive = activeChatId === c.id;
                  return (
                    <div
                      key={c.id}
                      onClick={() => openChat(c.id)}
                      className={`group flex items-center justify-between gap-2 rounded-full px-3.5 py-2.5 text-sm cursor-pointer transition ${
                        isActive
                          ? 'bg-slate-100 dark:bg-white/10 text-slate-900 dark:text-white font-semibold'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-white/5'
                      }`}
                    >
                      <span className="truncate">{c.title}</span>
                      <button
                        type="button"
                        onClick={(e) => handleDeleteChat(e, c.id)}
                        aria-label="Delete chat"
                        className="p-1 rounded-full text-slate-400 hover:text-rose-500 opacity-75 sm:opacity-0 group-hover:opacity-100 transition shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            {/* Clean Gemini-Style Footer: User Avatar + Name + Settings Gear + Back Pill */}
            <div className="p-3 border-t border-slate-200/80 dark:border-white/10 space-y-2.5 shrink-0">
              <div className="flex items-center justify-between gap-2 px-1">
                <button
                  type="button"
                  onClick={() => openSettings('profile')}
                  className="flex items-center gap-2.5 min-w-0 text-left"
                >
                  <div className="w-9 h-9 rounded-full bg-indigo-600 text-white font-bold text-sm flex items-center justify-center shrink-0">
                    {adminInitial}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold truncate">{adminProfile.name || 'Admin'}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {adminProfile.is_super_admin ? 'Super Admin' : 'AI Access'}
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => openSettings('usage')}
                  title="AI Settings"
                  aria-label="AI Settings"
                  className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-white/10 text-slate-600 dark:text-slate-300 transition shrink-0"
                >
                  <Settings className="w-5 h-5" />
                </button>
              </div>

              <button
                type="button"
                onClick={onExit}
                className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-slate-100 dark:bg-white/10 hover:bg-slate-200 dark:hover:bg-white/15 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 transition"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Admin</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* ===================================================================
       * FULL-BLEED CHAT CANVAS (overscroll-contain prevents browser bar jump)
       * ================================================================= */}
      <main className="flex-1 overflow-y-auto overscroll-contain px-4 sm:px-6">
        <div className="max-w-3xl mx-auto py-5 space-y-6">
          {!configured && (
            <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 p-4 text-xs text-amber-800 dark:text-amber-200">
              <strong>GEMINI_API_KEY</strong> is not set in your server <code>.env</code>. Add it to start chatting.
            </div>
          )}

          {error && (
            <div className="rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 p-3.5 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2">
              <span>{error}</span>
              <button type="button" onClick={() => setError('')} className="p-1">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {loadingChat ? (
            <div className="py-16 flex items-center justify-center gap-2 text-sm text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin" /> Loading conversation...
            </div>
          ) : messages.length === 0 ? (
            <div className="min-h-[52vh] flex flex-col items-center justify-center text-center px-2 space-y-5">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-500 via-purple-500 to-sky-500 flex items-center justify-center shadow-lg shadow-indigo-500/20">
                <Sparkles className="w-6 h-6 text-white" />
              </div>
              <div className="space-y-1.5">
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                  Where should we start?
                </h1>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                  Using <span className="font-semibold text-indigo-600 dark:text-indigo-400">{activePersona?.name || 'QuizSpark AI'}</span> · {activeModelObj?.display_name || selectedModel}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 max-w-lg pt-1">
                {[
                  'Summarize a PDF or image',
                  'Generate 10 high-yield MCQs',
                  'Explain a tricky concept simply',
                ].map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    onClick={() => setInput(suggestion)}
                    className="rounded-full border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 hover:border-indigo-400 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 transition"
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m, idx) => {
              const msgKey = String(m.id || idx);
              if (m.role === 'user') {
                const imgAtts = (m.attachments || []).filter((a) => a.url || a.previewUrl);
                const otherAtts = (m.attachments || []).filter((a) => !(a.url || a.previewUrl));
                return (
                  <div key={msgKey} className="flex flex-col items-end gap-2">
                    {imgAtts.length > 0 && (
                      <div className="flex flex-wrap justify-end gap-2 max-w-[85%]">
                        {imgAtts.map((att, ai) => {
                          const imgSrc = att.url || att.previewUrl;
                          return (
                            <button
                              key={ai}
                              type="button"
                              onClick={() => setLightboxImg({ src: imgSrc, name: att.name })}
                              className="group relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 shadow-xs hover:ring-2 hover:ring-indigo-500 transition"
                            >
                              <img
                                src={imgSrc}
                                alt={att.name || 'Uploaded image'}
                                className="w-28 h-24 sm:w-36 sm:h-28 object-cover block"
                              />
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {otherAtts.length > 0 && (
                      <div className="flex flex-wrap justify-end gap-1.5 max-w-[85%]">
                        {otherAtts.map((att, ai) => (
                          <span
                            key={ai}
                            className="inline-flex items-center gap-1 rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300"
                          >
                            {att.type?.startsWith('image/') ? <ImageIcon className="w-3 h-3 text-indigo-500" /> : <FileText className="w-3 h-3 text-indigo-500" />}
                            <span className="truncate max-w-[160px]">{att.name}</span>
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="max-w-[85%] sm:max-w-[75%] rounded-3xl rounded-tr-lg bg-indigo-600 text-white px-4 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap">
                      {m.content}
                    </div>
                  </div>
                );
              }

              return (
                <div key={msgKey} className="w-full space-y-2.5">
                  <MarkdownView content={m.content} />

                  {/* Extracted MCQs Review Card */}
                  {Array.isArray(m.mcqs) && m.mcqs.length > 0 && (
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                          Extracted {m.mcqs.length} MCQ{m.mcqs.length === 1 ? '' : 's'}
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
                              onClick={() => handleSaveExtractedMcqs(msgKey, m.mcqs, 'draft')}
                              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold hover:border-indigo-500 transition"
                            >
                              <Save className="w-3.5 h-3.5" /> Save Drafts
                            </button>
                            {canManageBank && (
                              <button
                                type="button"
                                disabled={Boolean(savingMcqKey)}
                                onClick={() => handleSaveExtractedMcqs(msgKey, m.mcqs, 'published')}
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
                          <div key={qi} className="rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3 text-xs space-y-1">
                            <div className="font-semibold text-slate-900 dark:text-white">
                              {qi + 1}. {q.question_text}
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-slate-600 dark:text-slate-300 pt-0.5">
                              {['A', 'B', 'C', 'D'].map((opt) => (
                                <div key={opt} className={q.correct_option === opt ? 'font-bold text-emerald-600 dark:text-emerald-400' : ''}>
                                  {opt}) {q[`option_${opt.toLowerCase()}`]}
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Subtle Footer: Copy, Model, Tokens */}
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
                    {m.total_tokens > 0 && <span>· {formatNumber(m.total_tokens)} tokens</span>}
                  </div>
                </div>
              );
            })
          )}

          {sending && !streamingStarted && (
            <div className="py-2 space-y-2.5 max-w-md">
              <div className="inline-flex items-center gap-2.5 rounded-full bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200/70 dark:border-indigo-800/60 px-3.5 py-1.5">
                <span className="relative flex h-4 w-4 items-center justify-center">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-indigo-400 opacity-60" />
                  <Sparkles className="relative w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 animate-pulse" />
                </span>
                <span className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                  Thinking ({thinkingLevel.charAt(0).toUpperCase() + thinkingLevel.slice(1)})
                </span>
                <span className="text-[11px] font-mono text-indigo-500/80 dark:text-indigo-400/80">
                  {thinkingSec}s
                </span>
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

      {/* ===================================================================
       * CENTERED MODE PILL + GEMINI-STYLE COMPOSER WITH IMAGE THUMBNAILS
       * ================================================================= */}
      <footer className="shrink-0 px-3 sm:px-6 pb-3 pt-1.5 bg-white dark:bg-slate-950">
        <div className="max-w-3xl mx-auto space-y-2">
          {/* Centered Chat | Extract MCQs Toggle */}
          <div className="flex items-center justify-center">
            <div className="inline-flex items-center rounded-full bg-slate-100 dark:bg-slate-900 p-0.5 border border-slate-200/80 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setMode('chat')}
                className={`rounded-full px-4 py-1 text-xs font-semibold transition ${
                  mode === 'chat'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Chat
              </button>
              <button
                type="button"
                onClick={() => setMode('extract_mcqs')}
                className={`rounded-full px-4 py-1 text-xs font-semibold transition ${
                  mode === 'extract_mcqs'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Extract MCQs
              </button>
            </div>
          </div>

          {/* Unified Rounded Composer Card (Thumbnails inside top + Input row below) */}
          <form
            onSubmit={handleSend}
            className="rounded-3xl bg-slate-100 dark:bg-[#1e1f20] border border-slate-200/80 dark:border-white/10 px-3 py-2 focus-within:border-indigo-500 dark:focus-within:border-indigo-400 transition shadow-sm"
          >
            {/* Horizontal Image / File Thumbnail Strip inside Composer */}
            {attachedFiles.length > 0 && (
              <div className="flex items-center gap-2.5 overflow-x-auto pb-2.5 pt-1 mb-1">
                {attachedFiles.map((att, idx) => (
                  <div key={idx} className="relative shrink-0">
                    {att.previewUrl ? (
                      <div className="w-24 h-14 rounded-2xl overflow-hidden border border-slate-300/80 dark:border-white/15 bg-black/20">
                        <img
                          src={att.previewUrl}
                          alt={att.file.name}
                          className="w-full h-full object-cover"
                        />
                      </div>
                    ) : (
                      <div className="h-14 max-w-[160px] rounded-2xl border border-slate-300/80 dark:border-white/15 bg-white dark:bg-slate-900 px-3 flex items-center gap-2">
                        <FileText className="w-4 h-4 text-indigo-500 shrink-0" />
                        <span className="text-xs font-medium truncate">{att.file.name}</span>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => removeAttachedFile(idx)}
                      aria-label="Remove file"
                      className="absolute -top-1.5 -right-1.5 w-6 h-6 rounded-full bg-white dark:bg-slate-100 text-slate-900 shadow-md flex items-center justify-center hover:scale-105 transition"
                    >
                      <X className="w-3.5 h-3.5 stroke-[2.5]" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-end gap-2">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,.txt,.md"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="Attach image or PDF"
                className="shrink-0 w-9 h-9 rounded-full flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-white/10 transition"
              >
                <Plus className="w-5 h-5" />
              </button>

              <textarea
                ref={textareaRef}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={
                  mode === 'extract_mcqs'
                    ? 'Paste notes or attach files...'
                    : `Ask ${activePersona?.name || 'QuizSpark AI'}...`
                }
                className={`flex-1 bg-transparent resize-none outline-none text-sm sm:text-[15px] leading-relaxed py-1.5 max-h-40 placeholder:text-slate-400 ${
                  !input ? 'overflow-hidden whitespace-nowrap' : 'overflow-y-auto'
                }`}
              />

              {sending ? (
                <button
                  type="button"
                  onClick={handleStopGenerating}
                  aria-label="Stop generating"
                  title="Stop generating"
                  className="relative shrink-0 w-9 h-9 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-950 flex items-center justify-center transition hover:scale-105"
                >
                  <span className="absolute -inset-0.5 rounded-full border-2 border-indigo-500 border-t-transparent animate-spin" />
                  <span className="w-3 h-3 rounded-[3px] bg-current" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim() && attachedFiles.length === 0}
                  aria-label="Send message"
                  className="shrink-0 w-9 h-9 rounded-full bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 dark:disabled:bg-slate-700 disabled:text-slate-500 text-white flex items-center justify-center transition shadow-xs"
                >
                  <ArrowUp className="w-5 h-5 stroke-[2.5]" />
                </button>
              )}
            </div>
          </form>
        </div>
      </footer>

      {/* ===================================================================
       * TRUE FULL-SCREEN AI SETTINGS PAGE (No Clipping, Fits All 4 Tabs)
       * ================================================================= */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 flex flex-col bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 overscroll-none">
          {/* Full-screen Settings Header */}
          <header className="shrink-0 h-14 px-3 sm:px-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                aria-label="Back to chat"
                className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <span className="font-bold text-base">AI Settings</span>
            </div>
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              <X className="w-5 h-5" />
            </button>
          </header>

          {/* 4-Column Non-Clipping Tab Strip */}
          <div className="shrink-0 px-3 sm:px-5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
            <div className="max-w-3xl mx-auto grid grid-cols-4 gap-1.5">
              {[
                { id: 'usage', label: 'Usage', icon: BarChart3 },
                { id: 'profile', label: 'Info', icon: User },
                { id: 'personas', label: 'Personas', icon: UserCircle2 },
                { id: 'models', label: 'Models', icon: Cpu },
              ].map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSettingsTab(id)}
                  className={`flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 rounded-2xl py-2 px-1 text-[11px] sm:text-xs font-semibold transition ${
                    settingsTab === id
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Full-screen Settings Body */}
          <div className="flex-1 overflow-y-auto overscroll-contain px-4 sm:px-6 py-5">
            <div className="max-w-3xl mx-auto space-y-5">
              {/* TAB 1: TOKEN USAGE */}
              {settingsTab === 'usage' && (
                <div className="space-y-5">
                  {loadingUsage || !usage ? (
                    <div className="py-12 text-center text-sm text-slate-400">Loading token usage...</div>
                  ) : (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        {[
                          { label: 'Today', data: usage.today },
                          { label: 'Last 30 Days', data: usage.last_30_days },
                          { label: 'All Time', data: usage.all_time },
                        ].map((card) => (
                          <div
                            key={card.label}
                            className="rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4"
                          >
                            <div className="text-xs font-semibold text-slate-500">{card.label}</div>
                            <div className="text-2xl font-extrabold text-indigo-600 dark:text-indigo-400 mt-1">
                              {formatNumber(card.data?.total_tokens)}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-1">
                              In: {formatNumber(card.data?.input_tokens)} · Out: {formatNumber(card.data?.output_tokens)}
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="space-y-2">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Usage by Model</h3>
                        {usage.by_model?.length === 0 ? (
                          <p className="text-xs text-slate-400">No AI replies recorded yet.</p>
                        ) : (
                          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                            <table className="w-full text-left text-xs sm:text-sm">
                              <thead className="bg-slate-50 dark:bg-slate-900 text-slate-500">
                                <tr>
                                  <th className="px-4 py-3 font-semibold">Model</th>
                                  <th className="px-4 py-3 font-semibold">Replies</th>
                                  <th className="px-4 py-3 font-semibold">Total Tokens</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                                {usage.by_model.map((row) => (
                                  <tr key={row.model_id}>
                                    <td className="px-4 py-3 font-mono font-medium">{row.model_id}</td>
                                    <td className="px-4 py-3">{row.replies}</td>
                                    <td className="px-4 py-3 font-semibold">{formatNumber(row.total_tokens)}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* TAB 2: YOUR INFO */}
              {settingsTab === 'profile' && (
                <form onSubmit={handleSaveProfile} className="space-y-4">
                  <div className="rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-full bg-indigo-600 text-white font-bold flex items-center justify-center shrink-0">
                        {adminInitial}
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-sm truncate">{adminProfile.name}</div>
                        <div className="text-xs text-slate-500 truncate">{adminProfile.email}</div>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 px-3 py-1 text-xs font-bold">
                      {adminProfile.is_super_admin ? 'Super Admin' : 'AI Access'}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                      About You / Global Context (Optional)
                    </label>
                    <p className="text-xs text-slate-500">
                      Shared silently with any persona you use (e.g., preferred formatting, exam style, or subjects).
                    </p>
                    <textarea
                      rows={5}
                      value={aboutMeDraft}
                      onChange={(e) => setAboutMeDraft(e.target.value)}
                      placeholder="Example: Keep answers concise with bullet points. I prefer clean Markdown tables for comparisons..."
                      className="w-full rounded-2xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3.5 text-sm outline-none focus:border-indigo-500"
                    />
                  </div>

                  {profileMsg && <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">{profileMsg}</p>}

                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-semibold px-5 py-2.5 text-sm transition"
                  >
                    {savingProfile ? 'Saving...' : 'Save Info'}
                  </button>

                  {/* Cross-Chat Memory Toggle & Manager */}
                  <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                    <div className="rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex items-center justify-between gap-3">
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-2 font-bold text-sm">
                          <Brain className="w-4 h-4 text-indigo-500 shrink-0" />
                          <span>Cross-Chat Memory</span>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Remember key facts and preferences across separate chats (in-chat 40-message memory always stays on).
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={Boolean(adminProfile.ai_memory_enabled)}
                        disabled={togglingMemory}
                        onClick={handleToggleCrossChatMemory}
                        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
                          adminProfile.ai_memory_enabled ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition ${
                            adminProfile.ai_memory_enabled ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>

                    <div className="space-y-2.5">
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={newMemoryText}
                          onChange={(e) => setNewMemoryText(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddMemory(e);
                            }
                          }}
                          placeholder="Add a memory manually (e.g. Keep math step-by-step)..."
                          className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs sm:text-sm outline-none focus:border-indigo-500"
                        />
                        <button
                          type="button"
                          onClick={handleAddMemory}
                          className="rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 font-semibold px-3.5 py-2 text-xs sm:text-sm hover:opacity-90 transition shrink-0"
                        >
                          Add
                        </button>
                      </div>

                      {loadingMemories ? (
                        <div className="text-xs text-slate-400 py-2">Loading saved memories...</div>
                      ) : memories.length === 0 ? (
                        <div className="text-xs text-slate-400 py-1">
                          No cross-chat memories saved yet.
                        </div>
                      ) : (
                        <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                          {memories.map((mem) => (
                            <div
                              key={mem.id}
                              className="flex items-start justify-between gap-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-3 py-2 text-xs"
                            >
                              <span className="text-slate-700 dark:text-slate-200 leading-relaxed">{mem.content}</span>
                              <button
                                type="button"
                                onClick={() => handleDeleteMemory(mem.id)}
                                aria-label="Delete memory"
                                className="p-1 text-slate-400 hover:text-rose-500 shrink-0"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </form>
              )}

              {/* TAB 3: PERSONAS */}
              {settingsTab === 'personas' && (
                <div className="space-y-5">
                  <form onSubmit={handleSavePersona} className="rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-bold">
                        {editingPersonaId ? 'Edit Persona' : 'Create New Persona'}
                      </h3>
                      {editingPersonaId && (
                        <button type="button" onClick={resetPersonaForm} className="text-xs text-slate-500 hover:underline">
                          Cancel Edit
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        required
                        value={pName}
                        onChange={(e) => setPName(e.target.value)}
                        placeholder="Persona name (e.g. Strict MCQ Writer)"
                        className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm"
                      />
                      <select
                        value={pModel}
                        onChange={(e) => setPModel(e.target.value)}
                        className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm"
                      >
                        <option value="">Default Model (Auto)</option>
                        {models.map((m) => (
                          <option key={m.id} value={m.model_id}>{m.display_name}</option>
                        ))}
                      </select>
                    </div>
                    <input
                      value={pDesc}
                      onChange={(e) => setPDesc(e.target.value)}
                      placeholder="Short description (optional)"
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm"
                    />
                    <textarea
                      rows={4}
                      value={pPrompt}
                      onChange={(e) => setPPrompt(e.target.value)}
                      placeholder="System instructions (how this persona should think, write, and format responses)..."
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-sm"
                    />
                    {personaMsg && <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">{personaMsg}</p>}
                    <button
                      type="submit"
                      className="rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold px-4 py-2.5 text-sm transition"
                    >
                      {editingPersonaId ? 'Save Changes' : 'Create Persona'}
                    </button>
                  </form>

                  <div className="space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Your Personas ({personas.length})</h3>
                    {personas.map((p) => (
                      <div
                        key={p.id}
                        className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-sm">{p.name}</span>
                            {p.is_system && (
                              <span className="rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 px-2 py-0.5 text-[10px] font-bold">
                                Default
                              </span>
                            )}
                          </div>
                          {p.description && <p className="text-xs text-slate-500">{p.description}</p>}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleSelectPersona(p)}
                            className="rounded-lg px-2.5 py-1 text-xs font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-indigo-600 hover:text-white transition"
                          >
                            {activePersona?.id === p.id ? 'Active' : 'Use'}
                          </button>
                          {(!p.is_system || adminProfile.is_super_admin) && (
                            <button
                              type="button"
                              onClick={() => startEditPersona(p)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-500"
                              title="Edit"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                          )}
                          {!p.is_system && (
                            <button
                              type="button"
                              onClick={() => handleDeletePersona(p.id)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500"
                              title="Delete"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* TAB 4: MODELS */}
              {settingsTab === 'models' && (
                <div className="space-y-4">
                  <form onSubmit={handleAddModel} className="rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                    <h3 className="text-sm font-bold">Add Gemini Model</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        required
                        value={newModelId}
                        onChange={(e) => setNewModelId(e.target.value)}
                        placeholder="Model ID (e.g. gemini-3.8-flash)"
                        className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm font-mono"
                      />
                      <input
                        value={newModelName}
                        onChange={(e) => setNewModelName(e.target.value)}
                        placeholder="Display Name (optional)"
                        className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm"
                      />
                    </div>
                    {modelMsg && <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">{modelMsg}</p>}
                    <button
                      type="submit"
                      className="rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold px-4 py-2.5 text-sm transition"
                    >
                      Add Model
                    </button>
                  </form>

                  <div className="space-y-2">
                    {models.map((m) => (
                      <div
                        key={m.id}
                        className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex items-center justify-between gap-3"
                      >
                        <div>
                          <div className="font-bold text-sm">{m.display_name}</div>
                          <div className="text-xs font-mono text-slate-500">{m.model_id}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteModel(m.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500"
                          title="Delete model"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Full-Screen Image Lightbox for Saved Screenshots */}
      {lightboxImg && (
        <div
          className="fixed inset-0 z-[60] bg-black/90 flex items-center justify-center p-4"
          onClick={() => setLightboxImg(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxImg(null)}
            aria-label="Close image preview"
            className="absolute top-4 right-4 p-2.5 rounded-full bg-white/15 hover:bg-white/25 text-white transition"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxImg.src}
            alt={lightboxImg.name || 'Preview'}
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[88vh] rounded-2xl object-contain shadow-2xl"
          />
        </div>
      )}
    </div>
  );
}
