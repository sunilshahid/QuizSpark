const API_BASE = '/api';

export function getLearnerToken() {
  return localStorage.getItem('mcq_learner_token') || '';
}

export function setLearnerToken(token) {
  if (token) localStorage.setItem('mcq_learner_token', token);
  else localStorage.removeItem('mcq_learner_token');
}

export function getAdminToken() {
  return localStorage.getItem('mcq_admin_token') || '';
}

export function setAdminToken(token) {
  if (token) localStorage.setItem('mcq_admin_token', token);
  else localStorage.removeItem('mcq_admin_token');
}

async function request(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  const isFormData = options.body instanceof FormData;

  if (!isFormData && options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const learnerToken = getLearnerToken();
  if (learnerToken) headers['x-learner-token'] = learnerToken;

  const adminToken = getAdminToken();
  if (adminToken && !headers.Authorization) {
    headers.Authorization = `Bearer ${adminToken}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    body: !isFormData && options.body && typeof options.body !== 'string'
      ? JSON.stringify(options.body)
      : options.body,
  });

  if (options.rawResponse) {
    if (!res.ok) throw new Error('Request failed');
    return res;
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  // System Health / Version
  getHealth: () => request('/health'),

  // Learners & Recovery
  createLearner: (payload) => request('/learners', { method: 'POST', body: payload }),
  loginLearner: (payload) => request('/learners/login', { method: 'POST', body: payload }),
  submitSupportRequest: (payload) => request('/learners/requests', { method: 'POST', body: payload }),
  getCurrentLearner: () => request('/learners/me'),
  updateLearnerProfile: (payload) => request('/learners/me', { method: 'PATCH', body: payload }),
  getLearnerProgress: () => request('/learners/progress'),

  // MCQs & Practice
  getMeta: () => request('/mcqs/meta'),
  countMcqs: (params) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/mcqs/count?${qs}`);
  },
  getPracticeMcqs: (params) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/mcqs/practice?${qs}`);
  },
  submitPracticeAnswer: (payload) => request('/mcqs/practice/answer', { method: 'POST', body: payload }),

  // Self-Tests & Published Tests
  startTest: (payload) => request('/tests/start', { method: 'POST', body: payload }),
  submitTest: (sessionId, answers) => request(`/tests/${sessionId}/submit`, { method: 'POST', body: { answers } }),
  getPublishedTests: () => request('/tests/published'),
  startPublishedTest: (id) => request(`/tests/published/${id}/start`, { method: 'POST' }),

  // Admin Published Tests & Results
  getAdminPublishedTests: () => request('/tests/admin/published'),
  createPublishedTest: (payload) => request('/tests/admin/published', { method: 'POST', body: payload }),
  togglePublishedTest: (id, is_active) => request(`/tests/admin/published/${id}`, { method: 'PATCH', body: { is_active } }),
  deletePublishedTest: (id) => request(`/tests/admin/published/${id}`, { method: 'DELETE' }),
  getPublishedTestResults: (id) => request(`/tests/admin/published/${id}/results`),
  getAdminSessionAnswers: (sessionId) => request(`/tests/admin/sessions/${sessionId}/answers`),

  // Admin Auth & Team
  adminLogin: (payload) => request('/auth/login', { method: 'POST', body: payload }),
  getAdminMe: () => request('/auth/me'),
  getAdmins: () => request('/auth/admins'),
  createAdmin: (payload) => request('/auth/admins', { method: 'POST', body: payload }),
  updateAdminPermissions: (id, payload) => request(`/auth/admins/${id}`, { method: 'PATCH', body: payload }),
  deleteAdmin: (id) => request(`/auth/admins/${id}`, { method: 'DELETE' }),

  // Admin Taxonomy (Books, Units, Chapters, Topics, Tags)
  getTaxonomy: () => request('/mcqs/taxonomy'),
  addTaxonomy: (payload) => request('/mcqs/taxonomy', { method: 'POST', body: payload }),
  deleteTaxonomy: (id) => request(`/mcqs/taxonomy/${id}`, { method: 'DELETE' }),
  deleteTaxonomyItem: (payload) => request('/mcqs/taxonomy/delete', { method: 'POST', body: payload }),
  clearDummyData: () => request('/mcqs/clear-dummy', { method: 'POST' }),

  // Admin Uploader, Drafts & Bank Management
  parseTextMcqs: (payload) => request('/mcqs/parse-text', { method: 'POST', body: payload }),
  parsePdfMcqs: (formData) => request('/mcqs/parse-pdf', { method: 'POST', body: formData }),
  parseImageMcqs: (formData) => request('/mcqs/parse-images', { method: 'POST', body: formData }),
  bulkSaveMcqs: (items, status = 'published') =>
    request('/mcqs/bulk-save', { method: 'POST', body: { items, status } }),
  publishDrafts: (payload) => request('/mcqs/publish-drafts', { method: 'POST', body: payload }),
  manageMcqs: (params) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/mcqs/manage?${qs}`);
  },
  updateMcq: (id, payload) => request(`/mcqs/${id}`, { method: 'PUT', body: payload }),
  deleteMcq: (id) => request(`/mcqs/${id}`, { method: 'DELETE' }),

  // Admin Analytics, Learner Deletion & Support Requests
  getAdminAnalytics: (search = '') =>
    request(`/admin/analytics?search=${encodeURIComponent(search)}`),
  getAdminLearnerDetail: (id) => request(`/admin/learners/${id}`),
  deleteAdminLearner: (id) => request(`/admin/learners/${id}`, { method: 'DELETE' }),
  getAdminRequests: () => request('/admin/requests'),
  resetLearnerPasswordFromRequest: (id, payload) =>
    request(`/admin/requests/${id}/reset-password`, { method: 'POST', body: payload }),
  resolveAdminRequest: (id, payload) =>
    request(`/admin/requests/${id}`, { method: 'PATCH', body: payload }),
  exportLearnersCsv: () => request('/admin/export-learners', { rawResponse: true }),

  // Admin AI Assistant (Saved Chats, Personas, Usage & Models)
  getAiStatus: () => request('/ai/status'),
  getAiModels: () => request('/ai/models'),
  addAiModel: (payload) => request('/ai/models', { method: 'POST', body: payload }),
  deleteAiModel: (id) => request(`/ai/models/${id}`, { method: 'DELETE' }),
  getAiChats: () => request('/ai/chats'),
  getAiChat: (id) => request(`/ai/chats/${id}`),
  updateAiChat: (id, payload) => request(`/ai/chats/${id}`, { method: 'PATCH', body: payload }),
  deleteAiChat: (id) => request(`/ai/chats/${id}`, { method: 'DELETE' }),
  getAiPersonas: () => request('/ai/personas'),
  createAiPersona: (payload) => request('/ai/personas', { method: 'POST', body: payload }),
  updateAiPersona: (id, payload) => request(`/ai/personas/${id}`, { method: 'PUT', body: payload }),
  deleteAiPersona: (id) => request(`/ai/personas/${id}`, { method: 'DELETE' }),
  getAiUsage: () => request('/ai/usage'),
  getAiMemories: () => request('/ai/memories'),
  addAiMemory: (content) => request('/ai/memories', { method: 'POST', body: { content } }),
  deleteAiMemory: (id) => request(`/ai/memories/${id}`, { method: 'DELETE' }),
  updateAdminAiProfile: (payload) => {
    const body = typeof payload === 'string' ? { ai_about_me: payload } : payload;
    return request('/auth/me/ai-profile', { method: 'PATCH', body });
  },
  // Bookly LM (NotebookLM-style Book + Syllabus RAG & Continuous Chat)
  getBooklyStatus: () => request('/bookly/status'),
  getBooklyNotebooks: () => request('/bookly/notebooks'),
  createBooklyNotebook: (payload) => request('/bookly/notebooks', { method: 'POST', body: payload }),
  getBooklyNotebook: (id) => request(`/bookly/notebooks/${id}`),
  updateBooklyNotebook: (id, payload) => request(`/bookly/notebooks/${id}`, { method: 'PATCH', body: payload }),
  deleteBooklyNotebook: (id) => request(`/bookly/notebooks/${id}`, { method: 'DELETE' }),
  clearBooklyChat: (id) => request(`/bookly/notebooks/${id}/messages`, { method: 'DELETE' }),
  uploadBooklySource: (notebookId, file) => {
    const fd = new FormData();
    fd.append('file', file);
    return request(`/bookly/notebooks/${notebookId}/sources`, { method: 'POST', body: fd });
  },
  deleteBooklySource: (notebookId, sourceId) =>
    request(`/bookly/notebooks/${notebookId}/sources/${sourceId}`, { method: 'DELETE' }),
  deleteBooklySourcePart: (notebookId, sourceId, partId) =>
    request(`/bookly/notebooks/${notebookId}/sources/${sourceId}/parts/${partId}`, { method: 'DELETE' }),
  splitBooklySourcePart: (notebookId, sourceId, partId) =>
    request(`/bookly/notebooks/${notebookId}/sources/${sourceId}/parts/${partId}/split`, { method: 'POST' }),
  booklyChatStream: async (notebookId, payload, { signal, onEvent } = {}) => {
    const headers = { 'Content-Type': 'application/json' };
    const learnerToken = getLearnerToken();
    if (learnerToken) headers['x-learner-token'] = learnerToken;
    const adminToken = getAdminToken();
    if (adminToken) headers.Authorization = `Bearer ${adminToken}`;

    const res = await fetch(`${API_BASE}/bookly/notebooks/${notebookId}/chat/stream`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal,
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `Request failed (${res.status})`);
    }
    if (!res.body) throw new Error('Streaming not supported by browser.');

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    const dispatchChunk = (rawBlock) => {
      const line = rawBlock.trim();
      if (!line.startsWith('data:')) return;
      const jsonStr = line.slice(5).trim();
      if (!jsonStr) return;
      const ev = JSON.parse(jsonStr);
      if (ev.type === 'error') throw new Error(ev.error || 'Bookly LM stream error.');
      onEvent?.(ev);
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n\n');
      buffer = parts.pop() || '';
      for (const part of parts) {
        try {
          dispatchChunk(part);
        } catch (parseErr) {
          if (parseErr?.message && !String(parseErr.message).includes('JSON')) throw parseErr;
        }
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) {
      try {
        dispatchChunk(buffer);
      } catch (parseErr) {
        if (parseErr?.message && !String(parseErr.message).includes('JSON')) throw parseErr;
      }
    }
  },

  // Sparkly (Request-based Student AI + Admin Control Portal)
  getSparklyStatus: () => request('/sparkly/status'),
  requestSparklyAccess: (note = '') =>
    request('/sparkly/request', { method: 'POST', body: JSON.stringify({ note }) }),
  getSparklyChats: () => request('/sparkly/chats'),
  getSparklyChat: (chatId) => request(`/sparkly/chats/${chatId}`),
  deleteSparklyChat: (chatId) => request(`/sparkly/chats/${chatId}`, { method: 'DELETE' }),
  sparklyChatStream: async (formData, { signal, onEvent } = {}) => {
    const headers = {};
    const learnerToken = getLearnerToken();
    if (learnerToken) headers['x-learner-token'] = learnerToken;

    const res = await fetch(`${API_BASE}/sparkly/chat/stream`, {
      method: 'POST',
      headers,
      body: formData,
      signal,
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `Request failed (${res.status})`);
    }
    if (!res.body) throw new Error('Streaming not supported by browser.');

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    const dispatchChunk = (rawBlock) => {
      const line = rawBlock.trim();
      if (!line.startsWith('data:')) return;
      const jsonStr = line.slice(5).trim();
      if (!jsonStr) return;
      const ev = JSON.parse(jsonStr);
      if (ev.type === 'error') throw new Error(ev.error || 'Sparkly stream error.');
      onEvent?.(ev);
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n\n');
      buffer = parts.pop() || '';
      for (const part of parts) {
        try {
          dispatchChunk(part);
        } catch (parseErr) {
          if (parseErr?.message && !String(parseErr.message).includes('JSON')) throw parseErr;
        }
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) {
      try {
        dispatchChunk(buffer);
      } catch (parseErr) {
        if (parseErr?.message && !String(parseErr.message).includes('JSON')) throw parseErr;
      }
    }
  },
  getAdminBadgeCounts: () => request('/sparkly/admin/badge-counts'),
  getSparklyAdminOverview: () => request('/sparkly/admin/overview'),
  updateSparklyAdminSettings: (payload) =>
    request('/sparkly/admin/settings', { method: 'PATCH', body: JSON.stringify(payload) }),
  updateSparklyLearnerAccess: (learnerId, payload) =>
    request(`/sparkly/admin/learners/${learnerId}`, { method: 'PATCH', body: JSON.stringify(payload) }),

  sendAiChat: (formData) => request('/ai/chat', { method: 'POST', body: formData }),
  aiChat: (formData, signal) => request('/ai/chat', { method: 'POST', body: formData, signal }),
  aiChatStream: async (formData, { signal, onEvent } = {}) => {
    const headers = {};
    const learnerToken = getLearnerToken();
    if (learnerToken) headers['x-learner-token'] = learnerToken;
    const adminToken = getAdminToken();
    if (adminToken) headers.Authorization = `Bearer ${adminToken}`;

    const res = await fetch(`${API_BASE}/ai/chat/stream`, {
      method: 'POST',
      headers,
      body: formData,
      signal,
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `Request failed (${res.status})`);
    }
    if (!res.body) {
      throw new Error('Streaming not supported by browser.');
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    const dispatchChunk = (rawBlock) => {
      const line = rawBlock.trim();
      if (!line.startsWith('data:')) return;
      const jsonStr = line.slice(5).trim();
      if (!jsonStr) return;
      const ev = JSON.parse(jsonStr);
      if (ev.type === 'error') {
        throw new Error(ev.error || 'AI stream error.');
      }
      onEvent?.(ev);
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n\n');
      buffer = parts.pop() || '';
      for (const part of parts) {
        try {
          dispatchChunk(part);
        } catch (parseErr) {
          if (parseErr?.message && !String(parseErr.message).includes('JSON')) {
            throw parseErr;
          }
        }
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) {
      try {
        dispatchChunk(buffer);
      } catch (parseErr) {
        if (parseErr?.message && !String(parseErr.message).includes('JSON')) {
          throw parseErr;
        }
      }
    }
  },
};
