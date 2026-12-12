import React, { useEffect, useRef, useState } from 'react';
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
  Trash2,
  Copy,
  Check,
  ChevronDown,
  MessageSquare,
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
} from 'lucide-react';
import { api } from '../api';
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
  });

  // Chats & Messages
  const [chats, setChats] = useState([]);
  const [activeChatId, setActiveChatId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loadingChat, setLoadingChat] = useState(false);

  // Composer
  const [mode, setMode] = useState('chat'); // 'chat' | 'extract_mcqs'
  const [input, setInput] = useState('');
  const [files, setFiles] = useState([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  // UI overlays
  const [sidebarOpen, setSidebarOpen] = useState(false);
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

  useEffect(() => {
    if (settingsOpen && settingsTab === 'usage') {
      loadUsage();
    }
  }, [settingsOpen, settingsTab]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  // Auto-grow textarea height smoothly without clipping
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input]);

  function startNewChat() {
    setActiveChatId(null);
    setMessages([]);
    setFiles([]);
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
    setFiles((prev) => [...prev, ...picked].slice(0, 5));
    e.target.value = '';
  }

  async function handleSend(e) {
    e?.preventDefault();
    if (sending) return;
    const trimmed = input.trim();
    if (!trimmed && files.length === 0) return;

    setError('');
    const currentFiles = [...files];
    const optimisticUser = {
      id: `tmp-${Date.now()}`,
      role: 'user',
      content: trimmed || (mode === 'extract_mcqs' ? 'Extract MCQs from attached file(s)' : 'Analyze attached file(s)'),
      attachments: currentFiles.map((f) => ({ name: f.name, type: f.type })),
      mode,
    };

    setMessages((prev) => [...prev, optimisticUser]);
    setInput('');
    setFiles([]);
    setSending(true);

    try {
      const formData = new FormData();
      if (activeChatId) formData.append('chat_id', String(activeChatId));
      if (selectedPersonaId) formData.append('persona_id', String(selectedPersonaId));
      if (selectedModel) formData.append('model', selectedModel);
      formData.append('mode', mode);
      formData.append('message', trimmed);
      currentFiles.forEach((f) => formData.append('files', f));

      const res = await api.aiChat(formData);
      setActiveChatId(res.chat_id);
      setMessages((prev) => [
        ...prev,
        {
          id: `reply-${Date.now()}`,
          role: 'model',
          content: res.reply,
          model_id: res.model,
          mode: res.mode,
          mcqs: Array.isArray(res.mcqs) ? res.mcqs : null,
          total_tokens: res.usage?.total_tokens || 0,
        },
      ]);
      refreshChats();
    } catch (err) {
      setError(err.message || 'AI request failed.');
    } finally {
      setSending(false);
    }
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

  // Group chats into Today vs Earlier
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const todayChats = chats.filter((c) => new Date(c.updated_at) >= startOfToday);
  const earlierChats = chats.filter((c) => new Date(c.updated_at) < startOfToday);

  return (
    <div className="fixed inset-0 z-40 h-[100dvh] w-full flex flex-col bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* ===================================================================
       * SINGLE SLIM TOP BAR (Zero double-hamburger)
       * ================================================================= */}
      <header className="shrink-0 h-14 px-3 sm:px-4 flex items-center justify-between border-b border-slate-200/80 dark:border-slate-800/80 bg-white/95 dark:bg-slate-950/95 backdrop-blur relative z-20">
        {/* Left: Single AI Sidebar Hamburger */}
        <button
          type="button"
          onClick={() => setSidebarOpen(true)}
          aria-label="Open AI sidebar"
          className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition"
        >
          <Menu className="w-5 h-5" />
        </button>

        {/* Center: Compact Model & Persona Pill */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setTopPickerOpen((o) => !o)}
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs sm:text-sm font-semibold hover:bg-slate-100 dark:hover:bg-slate-800/90 transition max-w-[230px] sm:max-w-xs"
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
                    Manage Models
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Right: New Chat + Theme Toggle */}
        <div className="flex items-center gap-1">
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
       * SLIDE-OUT AI SIDEBAR DRAWER (Chats, Persona Selector, Settings, Back)
       * ================================================================= */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-xs" onClick={() => setSidebarOpen(false)} />
          <aside className="relative z-10 w-[82vw] max-w-xs h-full bg-slate-50 dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col shadow-2xl">
            {/* Drawer Header */}
            <div className="p-3.5 flex items-center justify-between border-b border-slate-200/80 dark:border-slate-800">
              <div className="flex items-center gap-2 font-bold text-sm">
                <Sparkles className="w-4 h-4 text-indigo-500" />
                <span>QuizSpark AI</span>
              </div>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                className="p-1.5 rounded-full hover:bg-slate-200 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* New Chat + Persona Selector Button */}
            <div className="p-3 space-y-2 border-b border-slate-200/80 dark:border-slate-800">
              <button
                type="button"
                onClick={startNewChat}
                className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-2.5 text-sm transition"
              >
                <Plus className="w-4 h-4" /> New Chat
              </button>

              {/* Persona Picker Toggle right in Sidebar */}
              <button
                type="button"
                onClick={() => setSidebarPersonaOpen((o) => !o)}
                className="w-full flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-semibold bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 transition"
              >
                <span className="inline-flex items-center gap-2 truncate">
                  <UserCircle2 className="w-4 h-4 text-indigo-500 shrink-0" />
                  <span className="truncate">Persona: {activePersona?.name || 'QuizSpark AI'}</span>
                </span>
                <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition ${sidebarPersonaOpen ? 'rotate-180' : ''}`} />
              </button>

              {sidebarPersonaOpen && (
                <div className="rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-1.5 space-y-0.5 max-h-44 overflow-y-auto">
                  {personas.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleSelectPersona(p)}
                      className={`w-full text-left px-2.5 py-2 rounded-lg text-xs font-semibold flex items-center justify-between ${
                        activePersona?.id === p.id
                          ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                          : 'hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span className="truncate">{p.name}</span>
                      {activePersona?.id === p.id && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => openSettings('personas')}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40"
                  >
                    + Create / Edit Personas
                  </button>
                </div>
              )}
            </div>

            {/* Previous Chats List */}
            <div className="flex-1 overflow-y-auto p-3 space-y-4">
              {chats.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-8">No previous chats yet.</p>
              ) : (
                <>
                  {todayChats.length > 0 && (
                    <div className="space-y-1">
                      <div className="px-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Today
                      </div>
                      {todayChats.map((c) => (
                        <div
                          key={c.id}
                          onClick={() => openChat(c.id)}
                          className={`group flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-xs cursor-pointer transition ${
                            activeChatId === c.id
                              ? 'bg-indigo-100/80 dark:bg-indigo-950/70 text-indigo-800 dark:text-indigo-200 font-semibold'
                              : 'hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <MessageSquare className="w-3.5 h-3.5 shrink-0 opacity-60" />
                            <span className="truncate">{c.title}</span>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => handleDeleteChat(e, c.id)}
                            aria-label="Delete chat"
                            className="p-1 rounded-lg text-slate-400 hover:text-rose-500 opacity-70 sm:opacity-0 group-hover:opacity-100 transition shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {earlierChats.length > 0 && (
                    <div className="space-y-1">
                      <div className="px-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Earlier
                      </div>
                      {earlierChats.map((c) => (
                        <div
                          key={c.id}
                          onClick={() => openChat(c.id)}
                          className={`group flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-xs cursor-pointer transition ${
                            activeChatId === c.id
                              ? 'bg-indigo-100/80 dark:bg-indigo-950/70 text-indigo-800 dark:text-indigo-200 font-semibold'
                              : 'hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <MessageSquare className="w-3.5 h-3.5 shrink-0 opacity-60" />
                            <span className="truncate">{c.title}</span>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => handleDeleteChat(e, c.id)}
                            aria-label="Delete chat"
                            className="p-1 rounded-lg text-slate-400 hover:text-rose-500 opacity-70 sm:opacity-0 group-hover:opacity-100 transition shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Sidebar Footer: Settings + Back to Admin */}
            <div className="p-3 border-t border-slate-200/80 dark:border-slate-800 space-y-1.5">
              <button
                type="button"
                onClick={() => openSettings('usage')}
                className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition"
              >
                <Settings className="w-4 h-4 text-slate-500" />
                <span>Settings, Usage & Personas</span>
              </button>
              <button
                type="button"
                onClick={onExit}
                className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition"
              >
                <ArrowLeft className="w-4 h-4 text-slate-500" />
                <span>Back to Admin Dashboard</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* ===================================================================
       * FULL-BLEED CHAT CANVAS (Edge-to-Edge, No Nested Box)
       * ================================================================= */}
      <main className="flex-1 overflow-y-auto px-4 sm:px-6">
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
            <div className="min-h-[55vh] flex flex-col items-center justify-center text-center px-2 space-y-5">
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
                  'Summarize a PDF or textbook image',
                  'Generate 10 high-yield MCQs from my notes',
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
                return (
                  <div key={msgKey} className="flex flex-col items-end gap-1.5">
                    {Array.isArray(m.attachments) && m.attachments.length > 0 && (
                      <div className="flex flex-wrap justify-end gap-1.5 max-w-[85%]">
                        {m.attachments.map((att, ai) => (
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

                  {/* Subtle Footer: Model, Tokens & Copy */}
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

          {sending && (
            <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400 py-2">
              <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
              <span>Thinking...</span>
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </main>

      {/* ===================================================================
       * FLOATING PILL COMPOSER AT BOTTOM (Auto-growing, Zero Clipping)
       * ================================================================= */}
      <footer className="shrink-0 px-3 sm:px-6 pb-3 pt-2 bg-gradient-to-t from-white via-white dark:from-slate-950 dark:via-slate-950 to-transparent">
        <div className="max-w-3xl mx-auto space-y-2">
          {/* Compact Mode Switcher Pill */}
          <div className="flex items-center justify-between gap-2 px-1">
            <div className="inline-flex items-center rounded-full bg-slate-100 dark:bg-slate-900 p-0.5 border border-slate-200/80 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setMode('chat')}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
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
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                  mode === 'extract_mcqs'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Extract MCQs
              </button>
            </div>
            {files.length > 0 && (
              <span className="text-[11px] font-medium text-slate-400">{files.length}/5 files attached</span>
            )}
          </div>

          {/* Attached Files Strip */}
          {files.length > 0 && (
            <div className="flex flex-wrap gap-1.5 px-1">
              {files.map((f, idx) => (
                <span
                  key={idx}
                  className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 px-2.5 py-1 text-xs font-medium text-indigo-700 dark:text-indigo-300"
                >
                  <span className="truncate max-w-[160px]">{f.name}</span>
                  <button
                    type="button"
                    onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                    className="hover:text-rose-500"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              ))}
            </div>
          )}

          {/* Rounded Pill Input Bar */}
          <form
            onSubmit={handleSend}
            className="flex items-end gap-2 rounded-3xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-2.5 py-2 focus-within:border-indigo-500 dark:focus-within:border-indigo-500 transition shadow-sm"
          >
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
              className="shrink-0 w-9 h-9 rounded-full flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 transition"
            >
              <Paperclip className="w-5 h-5" />
            </button>

            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={
                mode === 'extract_mcqs'
                  ? 'Paste notes or attach PDF/images to extract MCQs...'
                  : `Ask ${activePersona?.name || 'QuizSpark AI'}...`
              }
              className="flex-1 bg-transparent resize-none outline-none text-sm sm:text-[15px] leading-relaxed py-1.5 max-h-40 placeholder:text-slate-400"
            />

            <button
              type="submit"
              disabled={sending || (!input.trim() && files.length === 0)}
              aria-label="Send message"
              className="shrink-0 w-9 h-9 rounded-full bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white flex items-center justify-center transition"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      </footer>

      {/* ===================================================================
       * AI SETTINGS MODAL (Token Usage, Your Info, Personas, Models)
       * ================================================================= */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6">
          <div className="fixed inset-0 bg-black/60 backdrop-blur-xs" onClick={() => setSettingsOpen(false)} />
          <div className="relative z-10 w-full max-w-2xl max-h-[88dvh] rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-base">
                <Settings className="w-5 h-5 text-indigo-500" />
                <span>AI Settings</span>
              </div>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Settings Tabs */}
            <div className="px-4 pt-3 pb-2 border-b border-slate-200 dark:border-slate-800 flex gap-1.5 overflow-x-auto">
              {[
                { id: 'usage', label: 'Token Usage', icon: BarChart3 },
                { id: 'profile', label: 'Your Info', icon: User },
                { id: 'personas', label: 'Personas', icon: UserCircle2 },
                { id: 'models', label: 'Models', icon: Cpu },
              ].map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSettingsTab(id)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition ${
                    settingsTab === id
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* TAB 1: TOKEN USAGE */}
              {settingsTab === 'usage' && (
                <div className="space-y-4">
                  {loadingUsage || !usage ? (
                    <div className="py-10 text-center text-sm text-slate-400">Loading token usage...</div>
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
                            className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 p-4"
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
                            <table className="w-full text-left text-xs">
                              <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-500">
                                <tr>
                                  <th className="px-3.5 py-2.5 font-semibold">Model</th>
                                  <th className="px-3.5 py-2.5 font-semibold">Replies</th>
                                  <th className="px-3.5 py-2.5 font-semibold">Total Tokens</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                                {usage.by_model.map((row) => (
                                  <tr key={row.model_id}>
                                    <td className="px-3.5 py-2.5 font-mono font-medium">{row.model_id}</td>
                                    <td className="px-3.5 py-2.5">{row.replies}</td>
                                    <td className="px-3.5 py-2.5 font-semibold">{formatNumber(row.total_tokens)}</td>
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
                  <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 p-4 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-bold text-sm">{adminProfile.name}</div>
                      <div className="text-xs text-slate-500">{adminProfile.email}</div>
                    </div>
                    <span className="rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 px-3 py-1 text-xs font-bold">
                      {adminProfile.is_super_admin ? 'Super Admin' : 'Admin (AI Enabled)'}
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
                      rows={4}
                      value={aboutMeDraft}
                      onChange={(e) => setAboutMeDraft(e.target.value)}
                      placeholder="Example: Keep answers concise with bullet points. I prefer clean Markdown tables for comparisons..."
                      className="w-full rounded-2xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3.5 text-sm outline-none focus:border-indigo-500"
                    />
                  </div>

                  {profileMsg && <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">{profileMsg}</p>}

                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-semibold px-5 py-2.5 text-xs sm:text-sm transition"
                  >
                    {savingProfile ? 'Saving...' : 'Save Info'}
                  </button>
                </form>
              )}

              {/* TAB 3: PERSONAS */}
              {settingsTab === 'personas' && (
                <div className="space-y-5">
                  <form onSubmit={handleSavePersona} className="rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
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
                        className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs sm:text-sm"
                      />
                      <select
                        value={pModel}
                        onChange={(e) => setPModel(e.target.value)}
                        className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs sm:text-sm"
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
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs sm:text-sm"
                    />
                    <textarea
                      rows={3}
                      value={pPrompt}
                      onChange={(e) => setPPrompt(e.target.value)}
                      placeholder="System instructions (how this persona should think, write, and format responses)..."
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 text-xs sm:text-sm"
                    />
                    {personaMsg && <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">{personaMsg}</p>}
                    <button
                      type="submit"
                      className="rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold px-4 py-2 text-xs sm:text-sm transition"
                    >
                      {editingPersonaId ? 'Save Changes' : 'Create Persona'}
                    </button>
                  </form>

                  <div className="space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Your Personas ({personas.length})</h3>
                    {personas.map((p) => (
                      <div
                        key={p.id}
                        className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 flex items-start justify-between gap-3"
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
                  <form onSubmit={handleAddModel} className="rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                    <h3 className="text-sm font-bold">Add Gemini Model</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        required
                        value={newModelId}
                        onChange={(e) => setNewModelId(e.target.value)}
                        placeholder="Model ID (e.g. gemini-3.8-flash)"
                        className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs sm:text-sm font-mono"
                      />
                      <input
                        value={newModelName}
                        onChange={(e) => setNewModelName(e.target.value)}
                        placeholder="Display Name (optional)"
                        className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs sm:text-sm"
                      />
                    </div>
                    {modelMsg && <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">{modelMsg}</p>}
                    <button
                      type="submit"
                      className="rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold px-4 py-2 text-xs sm:text-sm transition"
                    >
                      Add Model
                    </button>
                  </form>

                  <div className="space-y-2">
                    {models.map((m) => (
                      <div
                        key={m.id}
                        className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 flex items-center justify-between gap-3"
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
    </div>
  );
}
