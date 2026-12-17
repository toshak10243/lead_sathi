// Talks to the Node/Postgres backend in /server.
// On live domain (lead-sarthi.digiinksolutions.com), relative calls like '/api/...' work directly with Nginx.
const BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
let token = sessionStorage.getItem('ls_token'); try { localStorage.removeItem('ls_token'); } catch {}
const listeners = {};
let es = null;

async function call(path, { method = 'GET', body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && path.startsWith('/api')) { logout(); location.reload(); }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

const mapConv = c => ({
  id: c.id, channel: c.channel_type, name: c.name || c.phone || 'Customer', phone: c.phone || '—',
  tag: c.tag, ai: c.ai_enabled, unread: c.unread, summary: c.summary, lead: c.lead_fields || {},
  crmState:c.crm_state || {}, alert: c.owner_alert, adSource: c.ad_source, lastAt: c.last_message_at, lastBody: c.last_body, lastSender: c.last_sender, test: !!c.is_test,
  messages: c.messages?.map(m => ({ id: m.id, sender: m.sender, body: m.body, at: m.created_at, status: m.status, error: m.error })),
});

function connectEvents() {
  if (es || !token) return;
  es = new EventSource(`${BASE}/api/events?token=${encodeURIComponent(token)}`);
  for (const type of ['message', 'conversation', 'typing', 'notification', 'ai-status']) {
    es.addEventListener(type, e => (listeners[type] || []).forEach(fn => fn(JSON.parse(e.data))));
  }
}

function logout() { token = null; sessionStorage.removeItem('ls_token'); es?.close(); es = null; }

export const realApi = {
  mode: 'real',
  isLoggedIn: () => !!token,
  async login(email, password) {
    const r = await call('/auth/login', { method: 'POST', body: { email, password } });
    token = r.token; sessionStorage.setItem('ls_token', token); return r.user;
  },
  async signup(payload) {
    const r = await call('/auth/signup', { method: 'POST', body: payload });
    token = r.token; sessionStorage.setItem('ls_token', token); return r.user;
  },
  logout,
  me: () => call('/api/me'),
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
  conversations: async tag => (await call(`/api/conversations?tag=${tag || 'all'}`)).map(mapConv),
  conversation: async id => mapConv(await call(`/api/conversations/${id}`)),
  customerSay: (id, text) => call(`/api/conversations/${id}/customer`, { method: 'POST', body: { text } }),
  sendOwner: (id, text) => call(`/api/conversations/${id}/messages`, { method: 'POST', body: { text } }),
  update: (id, { ai, tag }) => call(`/api/conversations/${id}`, { method: 'PATCH', body: { ai_enabled: ai, tag } }),
  testChat: text => call('/api/test-chat', { method: 'POST', body: { text } }),
  knowledge: () => call('/api/knowledge'),
  saveKnowledge: (content, structured) => call('/api/knowledge', { method: 'PUT', body: { content, structured } }),
  team: () => call('/api/team'),
  addMember: m => call('/api/team', { method: 'POST', body: m }),
  removeMember: id => call(`/api/team/${id}`, { method: 'DELETE' }),
  async exportCsv() {
    const res = await fetch(`${BASE}/api/export.csv`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error('Export failed');
    const url = URL.createObjectURL(await res.blob());
    const a = Object.assign(document.createElement('a'), { href: url, download: 'leads.csv' });
    a.click(); setTimeout(() => URL.revokeObjectURL(url), 2000);
  },
  crmConnection: () => call('/api/integrations/connection'),
  saveCrmConnection: body => call('/api/integrations/connection',{method:'PUT',body}),
  testCrmConnection: () => call('/api/integrations/connection/test',{method:'POST'}),
  previewCrm: body => call('/api/integrations/preview',{method:'POST',body}),
  rotateCrmCallback: () => call('/api/integrations/connection/callback-secret',{method:'POST'}),
  crmCatalog: () => call('/api/integrations/catalog'),
  crmEvents: () => call('/api/integrations/callback-events'),
  deliveries: () => call('/api/integrations/deliveries'),
  retryDelivery: id => call(`/api/integrations/deliveries/${id}/retry`, { method: 'POST' }),
  syncLead: id => call(`/api/integrations/sync/${id}`, { method: 'POST' }),
  reconnectWebsite: () => call('/api/channels/website/connect', { method: 'POST' }),
  channels: () => call('/api/channels'),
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
