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
  // Learners
  createLearner: (payload) => request('/learners', { method: 'POST', body: payload }),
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

  // Tests
  startTest: (payload) => request('/tests/start', { method: 'POST', body: payload }),
  submitTest: (sessionId, answers) => request(`/tests/${sessionId}/submit`, { method: 'POST', body: { answers } }),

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

  // Admin Uploader & Bank Management
  parseTextMcqs: (payload) => request('/mcqs/parse-text', { method: 'POST', body: payload }),
  parsePdfMcqs: (formData) => request('/mcqs/parse-pdf', { method: 'POST', body: formData }),
  parseImageMcqs: (formData) => request('/mcqs/parse-images', { method: 'POST', body: formData }),
  bulkSaveMcqs: (items) => request('/mcqs/bulk-save', { method: 'POST', body: { items } }),
  manageMcqs: (params) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/mcqs/manage?${qs}`);
  },
  updateMcq: (id, payload) => request(`/mcqs/${id}`, { method: 'PUT', body: payload }),
  deleteMcq: (id) => request(`/mcqs/${id}`, { method: 'DELETE' }),

  // Admin Analytics
  getAdminAnalytics: (search = '') =>
    request(`/admin/analytics?search=${encodeURIComponent(search)}`),
  getAdminLearnerDetail: (id) => request(`/admin/learners/${id}`),
  exportLearnersCsv: () => request('/admin/export-learners', { rawResponse: true }),
};
