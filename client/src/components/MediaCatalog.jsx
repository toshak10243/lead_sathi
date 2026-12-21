import React, { useEffect, useState } from 'react';
import { api } from '../api/index.js';
import { csvCell, parseCsv } from '../lib/csv.js';
import { confirmAction, Icon } from './ui.jsx';

const EMPTY_ITEM = { name: '', category: '', collection: '', price_min: '', price_max: '', description: '', tags: '', stock_status: 'in_stock' };
const DEFAULT_RULES = { max_images_per_reply: 3, share_prices: true };
const CSV_FIELDS = ['name', 'category', 'collection', 'price_min', 'price_max', 'description', 'tags', 'stock_status'];

function downloadCsv(filename, rows) {
  const content = '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: filename });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function bytes(value) {
  if (!value) return '0 B';
  if (value < 1024 * 1024) return `${Math.max(1, Math.round(value / 1024))} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function itemPayload(item) {
  return {
    name: item.name.trim(),
    category: item.category || '',
    collection: item.collection || '',
    price_min: item.price_min === '' || item.price_min == null ? null : Number(item.price_min),
    price_max: item.price_max === '' || item.price_max == null ? null : Number(item.price_max),
    description: item.description || '',
    tags: Array.isArray(item.tags) ? item.tags : item.tags.split(',').map(tag => tag.trim()).filter(Boolean),
    stock_status: item.stock_status,
  };
}

export default function MediaCatalog({ me, say }) {
  const [catalog, setCatalog] = useState({ items: [], storage: { usedBytes: 0, limitBytes: 0, configured: false } });
  const [draft, setDraft] = useState(EMPTY_ITEM);
  const [rules, setRules] = useState({ ...DEFAULT_RULES, ...(me?.business?.settings?.media_catalog || {}) });
  const [busy, setBusy] = useState(false);
  const [savingRules, setSavingRules] = useState(false);
  const [importReport, setImportReport] = useState(null);
  const owner = me?.user?.role === 'owner' || api.mode === 'demo';

  const load = async () => setCatalog(await api.mediaCatalog());
  useEffect(() => { load().catch(error => say(error.message)); }, []);
  useEffect(() => {
    api.me().then(profile => setRules({ ...DEFAULT_RULES, ...(profile.business?.settings?.media_catalog || {}) }))
      .catch(error => say(error.message));
  }, []);

  const create = async event => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await api.createCatalogItem(itemPayload(draft));
      setDraft(EMPTY_ITEM);
      await load();
      say('Catalog item added.');
    } catch (error) { say(error.message); }
    setBusy(false);
  };

  const importCsv = async file => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv') || file.size > 2 * 1024 * 1024) {
      say('Choose a CSV file no larger than 2 MB.');
      return;
    }
    setBusy(true);
    try {
      const parsed = parseCsv(await file.text());
      if (!parsed.rows.length || parsed.rows.length > 1000) throw new Error('Choose a CSV with 1 to 1,000 products.');
      const headers = parsed.headers.map(header => header.toLowerCase().trim().replace(/[\s-]+/g, '_'));
      if (!headers.includes('name')) throw new Error('The CSV needs a name column.');
      const rows = parsed.rows.map(source => {
        const values = Object.fromEntries(headers.map((header, index) => [header, source.cells[index]?.trim() || '']));
        return {
          rowNumber: source.rowNumber,
          name: values.name, category: values.category, collection: values.collection,
          price_min: values.price_min === '' ? null : values.price_min,
          price_max: values.price_max === '' ? null : values.price_max,
          description: values.description,
          tags: (values.tags || '').split(',').map(tag => tag.trim()).filter(Boolean),
          stock_status: (values.stock_status || 'in_stock').toLowerCase().replace(/[\s-]+/g, '_'),
        };
      });
      const report = await api.importCatalogItems(rows);
      setImportReport(report);
      await load();
      say(`${report.imported} products imported, ${report.updated} updated, ${report.skipped} skipped.`);
    } catch (error) { say(error.message); }
    setBusy(false);
  };

  const saveItem = async item => {
    setBusy(true);
    try {
      await api.updateCatalogItem(item.id, itemPayload(item));
      await load();
      say('Catalog item saved.');
    } catch (error) { say(error.message); }
    setBusy(false);
  };

  const uploadFiles = async (item, fileList) => {
    const files = [...fileList];
    if (!files.length) return;
    setBusy(true);
    let uploaded = 0;
    const errors = [];
    try {
      for (const file of files) {
        try {
          await api.uploadCatalogMedia(item.id, file);
          uploaded++;
        } catch (error) { errors.push(`${file.name}: ${error.message}`); }
      }
      await load();
      say(`${uploaded} file${uploaded === 1 ? '' : 's'} uploaded.${errors.length ? ` ${errors.length} failed: ${errors.join('; ')}` : ''}`);
    } catch (error) {
      say(`${uploaded} uploaded. Catalog refresh failed: ${error.message}`);
    }
    setBusy(false);
  };

  const removeItem = async item => {
    if (!await confirmAction(`Delete "${item.name}" and its media?`)) return;
    setBusy(true);
    try { await api.deleteCatalogItem(item.id); await load(); say('Catalog item deleted.'); }
    catch (error) { say(error.message); }
    setBusy(false);
  };

  const removeMedia = async (item, asset) => {
    setBusy(true);
    try { await api.deleteCatalogMedia(item.id, asset.id); await load(); say('Media deleted.'); }
    catch (error) { say(error.message); }
    setBusy(false);
  };

  const saveRules = async () => {
    setSavingRules(true);
    try {
      await api.saveSettings({ settings: { media_catalog: rules } });
      say('AI catalog rules saved.');
    } catch (error) { say(error.message); }
    setSavingRules(false);
  };

  const updateItem = (id, key, value) => setCatalog(current => ({
    ...current,
    items: current.items.map(item => item.id === id ? { ...item, [key]: value } : item),
  }));
  const usedPercent = catalog.storage.limitBytes
    ? Math.min(100, Math.round(catalog.storage.usedBytes / catalog.storage.limitBytes * 100))
    : 0;

  return (
    <div className="media-catalog">
      <section className="card">
        <div className="card-h"><h3>AI sharing rules</h3><span className="muted" style={{ marginLeft: 'auto' }}>Applies to WhatsApp and Instagram replies</span></div>
        <div className="card-b media-rules">
          <label className="field">
            <span>Maximum photos per reply</span>
            <select className="select" value={rules.max_images_per_reply} disabled={!owner}
              onChange={event => setRules(current => ({ ...current, max_images_per_reply: Number(event.target.value) }))}>
              {[0, 1, 2, 3, 5, 10].map(count => <option key={count} value={count}>{count === 0 ? 'Do not send photos' : count}</option>)}
            </select>
          </label>
          <label className="media-rule-check">
            <input type="checkbox" checked={rules.share_prices} disabled={!owner}
              onChange={event => setRules(current => ({ ...current, share_prices: event.target.checked }))} />
            Let the AI share catalog prices
          </label>
          {owner && <button className="btn sm" disabled={savingRules} onClick={saveRules}>{savingRules ? 'Saving…' : 'Save rules'}</button>}
        </div>
      </section>

      <section className="card">
        <div className="card-h"><h3>Storage</h3><span className="muted" style={{ marginLeft: 'auto' }}>{bytes(catalog.storage.usedBytes)} of {bytes(catalog.storage.limitBytes)} used</span></div>
        <div className="card-b">
          <div className="media-progress" role="progressbar" aria-label="Media storage used" aria-valuenow={usedPercent} aria-valuemin={0} aria-valuemax={100}>
            <span style={{ width: `${usedPercent}%` }} />
          </div>
          {!catalog.storage.configured && <p className="hint" role="status">Supabase Storage is not configured on the server. Add the storage settings before uploading.</p>}
          <p className="hint">JPG, PNG, or static WebP up to 5 MB; MP4 up to 16 MB; PDF up to 100 MB. WhatsApp videos need H.264 video and AAC audio.</p>
        </div>
      </section>

      {owner && <section className="card">
        <div className="card-h"><h3>Import products</h3></div>
        <div className="card-b catalog-import">
          <label className="btn sm">Import product CSV<input className="sr" type="file" accept=".csv,text/csv" disabled={busy} onChange={event => { importCsv(event.target.files[0]); event.target.value = ''; }} /></label>
          <button className="btn sm" onClick={() => downloadCsv('products-sample.csv', [CSV_FIELDS,
            ['Red silk saree', 'Silk', 'Wedding collection', '4200', '4800', 'Banarasi silk', 'red, silk, wedding', 'in_stock']])}>Download sample CSV</button>
          {importReport && <span className="muted">{importReport.imported} imported · {importReport.updated} updated · {importReport.skipped} skipped</span>}
          {importReport?.errors?.length > 0 && <button className="btn sm" onClick={() => downloadCsv('product-import-errors.csv', [
            ['row_number', 'name', 'error'], ...importReport.errors.map(error => [error.rowNumber, error.name, error.reason]),
          ])}>Download errors</button>}
        </div>
      </section>}

      {owner && (
        <form className="card" onSubmit={create}>
          <div className="card-h"><h3>Add product or catalog item</h3></div>
          <div className="card-b catalog-form">
            <label className="field"><span>Name *</span><input className="input" required maxLength={200} value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} placeholder="Banarasi silk saree" /></label>
            <label className="field"><span>Category</span><input className="input" maxLength={120} value={draft.category} onChange={event => setDraft({ ...draft, category: event.target.value })} placeholder="Silk, Wedding collection…" /></label>
            <label className="field"><span>Collection</span><input className="input" maxLength={120} value={draft.collection} onChange={event => setDraft({ ...draft, collection: event.target.value })} placeholder="Wedding collection" /></label>
            <label className="field"><span>Price from (₹)</span><input className="input" type="number" min="0" step="0.01" value={draft.price_min} onChange={event => setDraft({ ...draft, price_min: event.target.value })} placeholder="2500" /></label>
            <label className="field"><span>Price to (₹)</span><input className="input" type="number" min="0" step="0.01" value={draft.price_max} onChange={event => setDraft({ ...draft, price_max: event.target.value })} placeholder="5000 (optional)" /></label>
            <label className="field catalog-wide"><span>Description</span><textarea className="textarea" rows={2} maxLength={3000} value={draft.description} onChange={event => setDraft({ ...draft, description: event.target.value })} placeholder="Fabric, color, occasion, and other details" /></label>
            <label className="field"><span>Tags (comma-separated)</span><input className="input" value={draft.tags} onChange={event => setDraft({ ...draft, tags: event.target.value })} placeholder="red, silk, wedding" /></label>
            <label className="field"><span>Stock</span><select className="select" value={draft.stock_status} onChange={event => setDraft({ ...draft, stock_status: event.target.value })}><option value="in_stock">In stock</option><option value="out_of_stock">Out of stock</option></select></label>
            <div className="catalog-wide"><button className="btn sun" disabled={busy || !draft.name.trim()}><Icon name="plus" />Add item</button></div>
          </div>
        </form>
      )}

      <section className="catalog-list" aria-label="Media catalog items">
        {catalog.items.length === 0 && <div className="card card-b muted">No catalog items yet. Add a product above, then attach photos, videos, or a PDF catalog.</div>}
        {catalog.items.map(item => (
          <article className="card catalog-item" key={item.id}>
            <div className="card-h">
              <span className={'stock-dot ' + item.stock_status} />
              <h3>{item.name}</h3>
              <span className="muted">{item.stock_status === 'in_stock' ? 'In stock' : 'Out of stock'}</span>
              {owner && <button className="iconbtn" aria-label={`Delete ${item.name}`} disabled={busy} onClick={() => removeItem(item)}><Icon name="trash" /></button>}
            </div>
            <div className="card-b">
              {owner ? (
                <div className="catalog-form">
                  <label className="field"><span>Name</span><input className="input" value={item.name} onChange={event => updateItem(item.id, 'name', event.target.value)} /></label>
                  <label className="field"><span>Category</span><input className="input" value={item.category} onChange={event => updateItem(item.id, 'category', event.target.value)} /></label>
                  <label className="field"><span>Collection</span><input className="input" maxLength={120} value={item.collection || ''} onChange={event => updateItem(item.id, 'collection', event.target.value)} /></label>
                  <label className="field"><span>Price from (₹)</span><input className="input" type="number" min="0" step="0.01" value={item.price_min ?? ''} onChange={event => updateItem(item.id, 'price_min', event.target.value)} /></label>
                  <label className="field"><span>Price to (₹)</span><input className="input" type="number" min="0" step="0.01" value={item.price_max ?? ''} onChange={event => updateItem(item.id, 'price_max', event.target.value)} /></label>
                  <label className="field catalog-wide"><span>Description</span><textarea className="textarea" rows={2} value={item.description} onChange={event => updateItem(item.id, 'description', event.target.value)} /></label>
                  <label className="field"><span>Tags</span><input className="input" value={(item.tags || []).join(', ')} onChange={event => updateItem(item.id, 'tags', event.target.value)} /></label>
                  <label className="field"><span>Stock</span><select className="select" value={item.stock_status} onChange={event => updateItem(item.id, 'stock_status', event.target.value)}><option value="in_stock">In stock</option><option value="out_of_stock">Out of stock</option></select></label>
                  <div className="catalog-wide"><button className="btn sm" disabled={busy || !item.name.trim()} onClick={() => saveItem(item)}>Save item</button></div>
                </div>
              ) : <p className="muted">{item.description}</p>}

              <div className="catalog-assets">
                {(item.media || []).map(asset => (
                  <div className="catalog-asset" key={asset.id}>
                    {asset.media_type === 'image' ? <img src={asset.public_url} alt={`${item.name} product`} loading="lazy" /> :
                      asset.media_type === 'video' ? <video src={asset.public_url} controls preload="metadata" /> :
                        <a className="catalog-pdf" href={asset.public_url} target="_blank" rel="noreferrer"><Icon name="form" />{asset.original_name}</a>}
                    <span className="catalog-asset-name" title={asset.original_name}>{asset.original_name} · {bytes(Number(asset.size_bytes))}</span>
                    {owner && <button className="iconbtn" aria-label={`Remove ${asset.original_name}`} disabled={busy} onClick={() => removeMedia(item, asset)}><Icon name="trash" /></button>}
                  </div>
                ))}
                {owner && <label className="catalog-upload">
                  <Icon name="plus" /><span>Add files</span>
                  <input type="file" accept=".jpg,.jpeg,.png,.webp,.mp4,.pdf,image/jpeg,image/png,image/webp,video/mp4,application/pdf" multiple disabled={busy}
                    onChange={event => { uploadFiles(item, event.target.files); event.target.value = ''; }} />
                </label>}
              </div>
            </div>
          </article>
        ))}
      </section>
    </div>
  );
}
