import { randomUUID } from 'node:crypto';
import path from 'node:path';
import multer from 'multer';
import { z } from 'zod';
import { Router } from '../middleware/router.js';
import { requireOwner } from './auth.js';
import { config } from '../config.js';
import { many, one, q, withTransaction } from '../db.js';
import { deleteMediaObject, isMediaStorageConfigured, uploadMediaObject } from '../services/media-storage.js';
import { validateMediaFile } from '../services/media-validation.js';

const r = Router();
const MB = 1024 * 1024;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * MB, files: 1, fields: 10, parts: 11, fieldSize: 16 * 1024 } });
const itemSchema = z.object({
  name: z.string().trim().min(1).max(200),
  category: z.string().trim().max(120).default(''),
  collection: z.string().trim().max(120).default(''),
  price_min: z.coerce.number().min(0).nullable().optional(),
  price_max: z.coerce.number().min(0).nullable().optional(),
  description: z.string().trim().max(3000).default(''),
  tags: z.array(z.string().trim().min(1).max(40)).max(30).default([]),
  stock_status: z.enum(['in_stock', 'out_of_stock']).default('in_stock'),
}).refine(value => value.price_min == null || value.price_max == null || value.price_max >= value.price_min, {
  message: 'Maximum price must be greater than or equal to minimum price.',
}).refine(value => value.price_max == null || value.price_min != null, {
  message: 'Enter a starting price when setting a price range.',
});

const itemFields = `id, name, category, collection, price_min, price_max, description, tags, stock_status, created_at, updated_at`;
const assetFields = `id, item_id, public_url, original_name, mime_type, media_type, size_bytes, created_at`;

function uploadSingle(req, res, next) {
  upload.single('file')(req, res, error => {
    if (!error) return next();
    const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    return res.status(status).json({ error: error.code === 'LIMIT_FILE_SIZE' ? 'File exceeds the server upload limit of 100 MB.' : error.message });
  });
}

async function listItems(businessId) {
  return many(`
    SELECT i.${itemFields.split(', ').join(', i.')},
      COALESCE((SELECT json_agg(json_build_object(
        'id', m.id, 'item_id', m.item_id, 'public_url', m.public_url, 'original_name', m.original_name,
        'mime_type', m.mime_type, 'media_type', m.media_type, 'size_bytes', m.size_bytes, 'created_at', m.created_at
      ) ORDER BY m.created_at) FROM catalog_media m WHERE m.business_id=i.business_id AND m.item_id=i.id), '[]'::json) AS media
    FROM catalog_items i WHERE i.business_id=$1 ORDER BY i.updated_at DESC, i.name
  `, [businessId]);
}

async function storageStats(businessId) {
  const [business, usage] = await Promise.all([
    one('SELECT plan FROM businesses WHERE id=$1', [businessId]),
    one('SELECT COALESCE(sum(size_bytes),0)::bigint AS used_bytes FROM catalog_media WHERE business_id=$1', [businessId]),
  ]);
  const limitBytes = Number(config.media.storageLimits[business?.plan?.toLowerCase()] ?? config.media.storageLimits.default);
  return { usedBytes: Number(usage?.used_bytes || 0), limitBytes, configured: isMediaStorageConfigured() };
}

r.get('/', async (req, res) => {
  const [items, storage] = await Promise.all([listItems(req.businessId), storageStats(req.businessId)]);
  res.json({ items, storage });
});

r.post('/products', requireOwner, async (req, res) => {
  const parsed = itemSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues.map(issue => issue.message).join(', ') });
  const data = parsed.data;
  const item = await one(`INSERT INTO catalog_items (business_id,name,category,collection,price_min,price_max,description,tags,stock_status)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING ${itemFields}`,
  [req.businessId, data.name, data.category, data.collection, data.price_min ?? null, data.price_max ?? null, data.description, data.tags, data.stock_status]);
  res.status(201).json({ ...item, media: [] });
});

r.post('/products/import', requireOwner, async (req, res) => {
  const rows = req.body?.rows;
  if (!Array.isArray(rows) || !rows.length || rows.length > 1000) {
    return res.status(400).json({ error: 'Choose a CSV with 1 to 1,000 product rows.' });
  }
  const result = await withTransaction(async client => {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`catalog-import:${req.businessId}`]);
    const summary = { imported: 0, updated: 0, skipped: 0, errors: [] };
    for (const [index, row] of rows.entries()) {
      const parsed = itemSchema.safeParse(row);
      if (!parsed.success) {
        summary.skipped++;
        summary.errors.push({ rowNumber: row?.rowNumber || index + 2, name: String(row?.name || ''), reason: parsed.error.issues.map(issue => issue.message).join('; ') });
        continue;
      }
      const item = parsed.data;
      const params = [req.businessId, item.name, item.category, item.collection, item.price_min ?? null,
        item.price_max ?? null, item.description, item.tags, item.stock_status];
      const existing = await client.query('SELECT id FROM catalog_items WHERE business_id=$1 AND lower(name)=lower($2::text) ORDER BY created_at LIMIT 1', params.slice(0, 2));
      if (existing.rowCount) {
        await client.query(`UPDATE catalog_items SET name=$2,category=$3,collection=$4,price_min=$5,price_max=$6,
          description=$7,tags=$8,stock_status=$9,updated_at=now() WHERE id=$10 AND business_id=$1`,
        [...params, existing.rows[0].id]);
        summary.updated++;
      } else {
        await client.query(`INSERT INTO catalog_items
          (business_id,name,category,collection,price_min,price_max,description,tags,stock_status)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, params);
        summary.imported++;
      }
    }
    return summary;
  });
  res.json(result);
});

r.patch('/products/:id', requireOwner, async (req, res) => {
  const current = await one(`SELECT ${itemFields} FROM catalog_items WHERE business_id=$1 AND id=$2`, [req.businessId, req.params.id]);
  if (!current) return res.sendStatus(404);
  const parsed = itemSchema.safeParse({ ...current, ...req.body });
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues.map(issue => issue.message).join(', ') });
  const data = parsed.data;
  const item = await one(`UPDATE catalog_items SET name=$3,category=$4,collection=$5,price_min=$6,price_max=$7,description=$8,tags=$9,stock_status=$10,updated_at=now()
    WHERE business_id=$1 AND id=$2 RETURNING ${itemFields}`,
  [req.businessId, req.params.id, data.name, data.category, data.collection, data.price_min ?? null, data.price_max ?? null, data.description, data.tags, data.stock_status]);
  res.json(item);
});

r.delete('/products/:id', requireOwner, async (req, res) => {
  const assets = await many('SELECT storage_path FROM catalog_media WHERE business_id=$1 AND item_id=$2', [req.businessId, req.params.id]);
  if (!await one('SELECT id FROM catalog_items WHERE business_id=$1 AND id=$2', [req.businessId, req.params.id])) return res.sendStatus(404);
  for (const asset of assets) await deleteMediaObject(asset.storage_path);
  await q('DELETE FROM catalog_items WHERE business_id=$1 AND id=$2', [req.businessId, req.params.id]);
  res.sendStatus(204);
});

r.post('/products/:id/media', requireOwner, uploadSingle, async (req, res, next) => {
  if (!req.file) return res.status(400).json({ error: 'Choose a photo, video, or PDF to upload.' });
  let definition;
  try { definition = validateMediaFile(req.file); }
  catch (error) { return res.status(error.status || 415).json({ error: error.message }); }

  const mediaId = randomUUID();
  const safeName = path.basename(req.file.originalname.replace(/\\/g, '/')).replace(/[\u0000-\u001f]/g, '').slice(0, 200) || `upload${definition.extension}`;
  const storagePath = `${req.businessId}/${req.params.id}/${mediaId}${definition.extension}`;
  let uploaded = false;
  try {
    const asset = await withTransaction(async client => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [req.businessId]);
      const item = await client.query('SELECT id FROM catalog_items WHERE business_id=$1 AND id=$2 FOR UPDATE', [req.businessId, req.params.id]);
      if (!item.rowCount) {
        const error = new Error('Catalog item not found.');
        error.status = 404;
        throw error;
      }
      const plan = await client.query('SELECT plan FROM businesses WHERE id=$1', [req.businessId]);
      const usage = await client.query('SELECT COALESCE(sum(size_bytes),0)::bigint AS used_bytes FROM catalog_media WHERE business_id=$1', [req.businessId]);
      const limit = Number(config.media.storageLimits[plan.rows[0]?.plan?.toLowerCase()] ?? config.media.storageLimits.default);
      if (Number(usage.rows[0].used_bytes) + req.file.size > limit) {
        const error = new Error('This upload would exceed your plan’s media storage limit.');
        error.status = 413;
        throw error;
      }
      const publicUrl = await uploadMediaObject(storagePath, req.file);
      uploaded = true;
      const result = await client.query(`INSERT INTO catalog_media
        (id,business_id,item_id,storage_path,public_url,original_name,mime_type,media_type,size_bytes)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
        RETURNING ${assetFields}`,
      [mediaId, req.businessId, req.params.id, storagePath, publicUrl, safeName, req.file.mimetype, definition.mediaType, req.file.size]);
      await client.query('UPDATE catalog_items SET updated_at=now() WHERE business_id=$1 AND id=$2', [req.businessId, req.params.id]);
      return result.rows[0];
    });
    const storage = await storageStats(req.businessId);
    res.status(201).json({ ...asset, storage });
  } catch (error) {
    if (uploaded) {
      try { await deleteMediaObject(storagePath); }
      catch (cleanupError) { console.error('[media] failed to clean up uploaded object:', cleanupError.message); }
    }
    if (error.status) return res.status(error.status).json({ error: error.message });
    next(error);
  }
});

r.delete('/products/:id/media/:mediaId', requireOwner, async (req, res) => {
  const asset = await one('SELECT id,storage_path FROM catalog_media WHERE business_id=$1 AND item_id=$2 AND id=$3', [req.businessId, req.params.id, req.params.mediaId]);
  if (!asset) return res.sendStatus(404);
  await deleteMediaObject(asset.storage_path);
  await q('DELETE FROM catalog_media WHERE business_id=$1 AND item_id=$2 AND id=$3', [req.businessId, req.params.id, req.params.mediaId]);
  res.sendStatus(204);
});

export default r;
