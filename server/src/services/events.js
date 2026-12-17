// Tiny in-process pub/sub → Server-Sent Events, so the dashboard updates live.
// (For more than one server instance, swap this for Postgres LISTEN/NOTIFY or Redis.)
const clients = new Map(); // businessId -> Set<res>

export function subscribe(businessId, res) {
  if (!clients.has(businessId)) clients.set(businessId, new Set());
  clients.get(businessId).add(res);
  return () => clients.get(businessId)?.delete(res);
}

export function publish(businessId, type, payload = {}) {
  const set = clients.get(businessId);
  if (!set) return;
  const line = `event: ${type}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of set) res.write(line);
}
