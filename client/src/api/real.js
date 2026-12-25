// Talks to the Node/Postgres backend in /server.
// On live domain (lead-sarthi.digiinksolutions.com), relative calls like '/api/...' work directly with Nginx.
const BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
// Sessions live only in an HttpOnly cookie; clear tokens saved by older versions.
try { sessionStorage.removeItem('ls_token'); localStorage.removeItem('ls_token'); } catch {}
let currentRole = null;
const listeners = {};
let es = null;

async function call(path, { method = 'GET', body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    cache: 'no-store',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(method !== 'GET' ? { 'X-Requested-With': 'XMLHttpRequest' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && path.startsWith('/api')) { currentRole = null; es?.close(); es = null; location.reload(); }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

async function upload(path, file) {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(BASE + path, {
    method: 'POST',
    cache: 'no-store',
    credentials: 'include',
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
    body: form,
  });
  if (res.status === 401) { currentRole = null; es?.close(); es = null; location.reload(); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Upload failed (${res.status})`);
  return data;
}

const mapConv = c => ({
  id: c.id, createdAt:c.created_at, channel: c.channel_type, name: c.name || c.phone || 'Customer', phone: c.phone || '—',
  tag: c.tag, ai: c.ai_enabled, unread: c.unread, summary: c.summary, lead: c.lead_fields || {},
  assignedTo: c.assigned_to, assignedName: c.assigned_name,
  followupDueAt: c.followup_due_at, followupNote: c.followup_note || '', followupRemindedAt: c.followup_reminded_at,
  crmState:c.crm_state || {}, alert: c.owner_alert, adSource: c.ad_source, lastAt: c.last_message_at, lastBody: c.last_body, lastSender: c.last_sender, test: !!c.is_test,
  messages: c.messages?.map(m => ({ id: m.id, sender: m.sender, body: m.body, at: m.created_at, status: m.status, error: m.error, media: m.media || [] })),
});

function connectEvents() {
  if (es || !['owner','manager'].includes(currentRole)) return;
  es = new EventSource(`${BASE}/api/events`, { withCredentials: true });
  for (const type of ['message', 'conversation', 'typing', 'notification', 'ai-status', 'positive-customer', 'call-log']) {
    es.addEventListener(type, e => (listeners[type] || []).forEach(fn => fn(JSON.parse(e.data))));
  }
}

async function logout() {
  await call('/auth/logout', { method: 'POST' });
  currentRole = null; es?.close(); es = null;
}

export const realApi = {
  mode: 'real',
  sales: (path,params)=>call('/api/sales/'+path+'?'+new URLSearchParams(params)),
  salesAction: (id,body)=>call('/api/sales/leads/'+id,{method:'POST',body}),
  spend: body=>call('/api/sales/spend',{method:'PUT',body}),
  customer: (id, search='', cursor='') => call('/api/customers/'+id+'?'+new URLSearchParams({search,cursor})),
  customerLink: (id,target,action) => call('/api/customers/'+id+'/links',{method:'POST',body:{target,action}}),
  isLoggedIn: () => false,
  async session() {
    try {
      const result = await call('/auth/session');
      currentRole = result.user.role;
      return true;
    } catch { return false; }
  },
  async login(email, password) {
    const r = await call('/auth/login', { method: 'POST', body: { email, password } });
    currentRole = r.user.role; return r.user;
  },
  signup: payload => call('/auth/signup', { method: 'POST', body: payload }),
  verifyEmail: token => call('/auth/verify-email', { method: 'POST', body: { token } }).then(r => { currentRole = r.user.role; return r.user; }),
  resendVerification: email => call('/auth/resend-verification', { method: 'POST', body: { email } }),
  forgotPassword: email => call('/auth/forgot-password', { method: 'POST', body: { email } }),
  resetPassword: (token, password) => call('/auth/reset-password', { method: 'POST', body: { token, password } }),
  async inviteInfo(inviteToken) {
    const res = await fetch(`${BASE}/auth/invite/lookup`, {
      method: 'POST',
      cache: 'no-store',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify({ token: inviteToken }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
    return data;
  },
  async acceptInvite(inviteToken, password) {
    return call('/auth/invite', { method: 'POST', body: { token: inviteToken, password } });
  },
  logout,
  me: () => call('/api/me'),
  platform: params=>call('/api/platform?'+new URLSearchParams(params)),
  platformHistory: id=>call('/api/platform/'+id+'/history'),
  decidePlan: (id,body)=>call('/api/platform/'+id+'/decision',{method:'POST',body}),
  recordReceipt: (id,body)=>call('/api/platform/'+id+'/receipts',{method:'POST',body}),
  plan: () => call('/api/plan'),
  requestPlan: plan => call('/api/plan/request',plan?{method:'PUT',body:{plan}}:{method:'DELETE'}),
  overview: (start,end)=>call('/api/overview?'+new URLSearchParams({start,end,zone:Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'})),
  async stats() {
    const s = await call('/api/stats');
    const days = {};
    for (const r of s.byDay) { days[r.day] ??= { day: r.day }; if (r.channel) days[r.day][r.channel] = r.n; }
    return {
      today: s.today, hot: s.hot, total: s.total,
      aiHandledPct: s.total ? Math.round((s.ai_handled / s.total) * 100) : 0,
      avgReplySecs: s.avgReplySecs, byDay: Object.values(days),
      funnel: { inquiries: s.total, qualified: s.qualified, hot: s.hot, visits: s.visits },
    };
  },
  workspaceCounts: () => call('/api/workspace-counts'),
  async workList(options) {
    const result=await call('/api/work-list?'+new URLSearchParams(options));
    return {...result,items:result.items.map(mapConv)};
  },
  leadPage: async ({ tag = 'all', q = '', limit = 25, cursor,channel='',since='',until='',sort='priority' } = {}) => {
    const params = new URLSearchParams({ tag, q, channel,since,until,sort, limit: String(limit) });
    if (cursor) params.set('cursor', cursor);
    const result = await call(`/api/conversations?${params}`);
    return { ...result, items: result.items.map(mapConv) };
  },
  previewConversation: async id => mapConv(await call(`/api/conversations/${id}`)),
  conversation: async id => {
    const conv = await call(`/api/conversations/${id}`);
    await call(`/api/conversations/${id}/read`, { method: 'POST' });
    return mapConv({ ...conv, unread: false });
  },
  callLogs: (id, offset = 0) => call(`/api/conversations/${id}/calls?offset=${offset}`),
  createCallLog: (id, via) => call(`/api/conversations/${id}/calls`, { method: 'POST', body: { via } }),
  updateCallLog: (id, body) => call(`/api/calls/${id}`, { method: 'PATCH', body }),
  customerSay: (id, text) => call(`/api/conversations/${id}/customer`, { method: 'POST', body: { text } }),
  sendOwner: (id, text) => call(`/api/conversations/${id}/messages`, { method: 'POST', body: { text } }),
  update: (id, changes) => {
    const body = {};
    if ('ai' in changes) body.ai_enabled = changes.ai;
    if ('ai_enabled' in changes) body.ai_enabled = changes.ai_enabled;
    if ('tag' in changes) body.tag = changes.tag;
    if ('assigned_to' in changes) body.assigned_to = changes.assigned_to;
    return call(`/api/conversations/${id}`, { method: 'PATCH', body });
  },
  dueFollowups: () => call('/api/follow-ups/due'),
  saveFollowup: (id, due_at, note) => call(`/api/conversations/${id}/follow-up`, { method:'PATCH', body:{ due_at, note } }),
  conversionReport: days => call(`/api/reports/conversions?days=${days}`),
  testChat: text => call('/api/test-chat', { method: 'POST', body: { text } }),
  knowledge: () => call('/api/knowledge'),
  saveKnowledge: (content, structured) => call('/api/knowledge', { method: 'PUT', body: { content, structured } }),
  mediaCatalog: () => call('/api/media'),
  createCatalogItem: body => call('/api/media/products', { method: 'POST', body }),
  importCatalogItems: rows => call('/api/media/products/import', { method: 'POST', body: { rows } }),
  updateCatalogItem: (id, body) => call(`/api/media/products/${id}`, { method: 'PATCH', body }),
  deleteCatalogItem: id => call(`/api/media/products/${id}`, { method: 'DELETE' }),
  uploadCatalogMedia: (id, file) => upload(`/api/media/products/${id}/media`, file),
  deleteCatalogMedia: (itemId, mediaId) => call(`/api/media/products/${itemId}/media/${mediaId}`, { method: 'DELETE' }),
  team: (month = new Date().toISOString().slice(0, 7)) => call(`/api/team?month=${encodeURIComponent(month)}`),
  positiveCustomerCount: () => call('/api/positive-customers/count'),
  positiveCustomers: async () => (await call('/api/positive-customers?limit=100')).items,
  positiveCustomerPage: ({ theme = 'all', status = 'all', score = 'all', q = '', limit = 25, cursor } = {}) => {
    const params = new URLSearchParams({ theme, status, score, q, limit: String(limit) });
    if (cursor) params.set('cursor', cursor);
    return call(`/api/positive-customers?${params}`);
  },
  updatePositiveCustomer: (id, body) => call(`/api/positive-customers/${id}`, { method: 'PATCH', body }),
  addMember: m => call('/api/team', { method: 'POST', body: m }),
  updateTeamMember: (id, body) => call(`/api/team/${id}`, { method: 'PATCH', body }),
  resendTeamInvite: id => call(`/api/team/${id}/invite`, { method: 'POST' }),
  updateSalaryPayment: (id, body) => call(`/api/team/${id}/payment`, { method: 'PUT', body }),
  async exportTeamPayroll(month) {
    const res = await fetch(`${BASE}/api/team/payroll.csv?month=${encodeURIComponent(month)}`, {
      cache: 'no-store', credentials: 'include',
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Payroll export failed');
    const url = URL.createObjectURL(await res.blob());
    const a = Object.assign(document.createElement('a'), { href: url, download: `team-payroll-${month}.csv` });
    a.click(); setTimeout(() => URL.revokeObjectURL(url), 2000);
  },
  removeMember: id => call(`/api/team/${id}`, { method: 'DELETE' }),
  async exportCsv() {
    const res = await fetch(`${BASE}/api/export.csv`, { cache: 'no-store', credentials: 'include' });
    if (!res.ok) throw new Error('Export failed');
    const url = URL.createObjectURL(await res.blob());
    const a = Object.assign(document.createElement('a'), { href: url, download: 'leads.csv' });
    a.click(); setTimeout(() => URL.revokeObjectURL(url), 2000);
  },
  async exportCustomer(id) {
    const res = await fetch(`${BASE}/api/privacy/customers/${encodeURIComponent(id)}/export`,
      { cache:'no-store', credentials:'include' });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Customer export failed');
    const url = URL.createObjectURL(await res.blob());
    const a = Object.assign(document.createElement('a'), { href:url, download:`customer-${id}.json` });
    a.click(); setTimeout(() => URL.revokeObjectURL(url),2000);
  },
  deleteCustomer: id => call(`/api/privacy/customers/${encodeURIComponent(id)}`, { method:'DELETE' }),
  importLeads: (rows, duplicateMode) => call('/api/leads/import', { method: 'POST', body: { rows, duplicateMode } }),
  crmConnection: () => call('/api/integrations/connection'),
  saveCrmConnection: body => call('/api/integrations/connection',{method:'PUT',body}),
  testCrmConnection: () => call('/api/integrations/connection/test',{method:'POST'}),
  previewCrm: body => call('/api/integrations/preview',{method:'POST',body}),
  rotateCrmCallback: () => call('/api/integrations/connection/callback-secret',{method:'POST'}),
  crmCatalog: () => call('/api/integrations/catalog'),
  crmEvents: () => call('/api/integrations/callback-events'),
  deliveries: (page=1,failed=false) => call('/api/integrations/deliveries?'+new URLSearchParams({page,failed})),
  retryDelivery: id => call(`/api/integrations/deliveries/${id}/retry`, { method: 'POST' }),
  syncLead: id => call(`/api/integrations/sync/${id}`, { method: 'POST' }),
  reconnectWebsite: () => call('/api/channels/website/connect', { method: 'POST' }),
  channels: () => call('/api/channels'),
  channelOperations: () => call('/api/channels/operations'),
  checkChannelHealth: type => call(`/api/channels/${encodeURIComponent(type)}/check`, { method:'POST' }),
  replayInboundJob: id => call(`/api/channels/inbound/${encodeURIComponent(id)}/replay`, { method:'POST' }),
  connectWhatsApp: payload => call('/api/channels/whatsapp/connect', { method: 'POST', body: payload }),
  pages: userAccessToken => call('/api/channels/pages', { method: 'POST', body: { userAccessToken } }),
  connectPage: (pageId, types) => call('/api/channels/pages/connect', { method: 'POST', body: { pageId, types } }),
  disconnect: type => call(`/api/channels/${type}`, { method: 'DELETE' }),
  notifications: () => call('/api/notifications'),
  readNotifications: () => call('/api/notifications/read', { method: 'POST' }),
  saveSettings: s => call('/api/settings', { method: 'PUT', body: s }),
  on(type, fn) {
    connectEvents();
    (listeners[type] ||= []).push(fn);
    return () => { listeners[type] = listeners[type].filter(f => f !== fn); };
  },
};
