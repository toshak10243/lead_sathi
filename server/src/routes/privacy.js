import { Router } from '../middleware/router.js';
import { exportCustomer, deleteCustomer } from '../services/privacy.js';
import { logAudit } from '../services/audit.js';
import { publish } from '../services/events.js';

const r = Router();
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

r.get('/customers/:id/export', async (req,res) => {
  if (!uuid.test(req.params.id)) return res.status(400).json({ error:'Invalid conversation ID.' });
  const data = await exportCustomer(req.businessId,req.params.id);
  if (!data) return res.sendStatus(404);
  logAudit(req,{ action:'export_customer',entityType:'privacy',details:{ conversations:data.conversations.length } });
  res.set({ 'Cache-Control':'no-store', 'Content-Disposition':`attachment; filename="customer-${req.params.id}.json"` }).json(data);
});

r.delete('/customers/:id', async (req,res) => {
  if (!uuid.test(req.params.id)) return res.status(400).json({ error:'Invalid conversation ID.' });
  const result = await deleteCustomer(req.businessId,req.params.id);
  if (!result) return res.sendStatus(404);
  if (result.blocked) return res.status(409).json({ error:'A customer job is currently processing. Try again shortly.' });
  const { deleted_ids, ...receipt } = result;
  logAudit(req,{ action:'delete_customer',entityType:'privacy',details:receipt });
  for (const conversationId of deleted_ids) publish(req.businessId,'conversation',{ conversationId,deleted:true });
  res.json(receipt);
});

export default r;
