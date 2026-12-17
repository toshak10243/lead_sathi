import React, { useMemo, useState } from 'react';
import { api } from '../api/index.js';
import { autoMapping, csvCell, normalizePreviewPhone, parseCsv } from '../lib/csv.js';
import { Icon, Modal, Tag } from './ui.jsx';

const BASE_FIELDS = [
  ['name', 'Name'], ['phone', 'Phone'], ['status', 'Status'], ['channel', 'Channel'],
  ['looking_for', 'Looking for'], ['budget', 'Budget'], ['preferred_area', 'Preferred area'], ['notes', 'Notes'],
];

function downloadCsv(filename, rows) {
  const content = '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: filename });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export default function ImportLeadsModal({ me, onClose, onImported }) {
  const [step, setStep] = useState(0);
  const [file, setFile] = useState(null);
  const [parsed, setParsed] = useState(null);
  const [mapping, setMapping] = useState([]);
  const [duplicateMode, setDuplicateMode] = useState('skip');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const fields = useMemo(() => {
    const options = [...BASE_FIELDS];
    for (const field of me?.business?.lead_fields || []) {
      if (field?.key && !BASE_FIELDS.some(([key]) => key === field.key)) {
        options.push([`lead:${field.key}`, field.label || field.key]);
      }
    }
    return options;
  }, [me?.business?.lead_fields]);
  const mappedRows = useMemo(() => {
    if (!parsed) return [];
    return parsed.rows.map(source => {
      const row = { rowNumber: source.rowNumber, leadFields: {} };
      mapping.forEach((destination, index) => {
        const value = String(source.cells[index] ?? '').trim();
        if (!destination || !value) return;
        if (destination.startsWith('lead:')) {
          const key = destination.slice(5);
          if (!row.leadFields[key]) row.leadFields[key] = value;
        } else if (['looking_for', 'budget', 'preferred_area'].includes(destination)) {
          row.leadFields[destination] = row.leadFields[destination] || value;
        } else if (destination === 'notes') {
          row.notes = row.notes || value;
        } else {
          row[destination] = row[destination] || value;
        }
      });
      return row;
    });
  }, [parsed, mapping]);

  const loadFile = async selected => {
    if (!selected) return;
    setError('');
    setResult(null);
    setFile(null);
    setParsed(null);
    setMapping([]);
    if (!selected.name.toLowerCase().endsWith('.csv')) {
      setError('Choose a .csv file. Excel (.xlsx) files are not supported yet.');
      return;
    }
    if (selected.size > 5 * 1024 * 1024) {
      setError('CSV files must be 5 MB or smaller.');
      return;
    }
    try {
      const next = parseCsv(await selected.text());
      if (!next.rows.length) throw new Error('The CSV needs a header row and at least one data row.');
      if (next.rows.length > 5000) throw new Error('A single import is limited to 5,000 rows.');
      setFile(selected);
      setParsed(next);
      setMapping(autoMapping(next.headers, fields));
      setStep(0);
    } catch (e) {
      setFile(null);
      setParsed(null);
      setError(e.message);
    }
  };

  const importRows = async () => {
    setBusy(true);
    setError('');
    try {
      const imported = await api.importLeads(mappedRows, duplicateMode);
      setResult(imported);
      onImported();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const phoneMapped = mapping.includes('phone');
  const footer = result
    ? <button className="btn sun" onClick={onClose}>Done</button>
    : step === 0
      ? <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn sun" disabled={!parsed} onClick={() => setStep(1)}>Map columns</button>
        </>
      : step === 1
        ? <>
            <button className="btn" onClick={() => setStep(0)}>Back</button>
            <button className="btn sun" disabled={!phoneMapped} onClick={() => setStep(2)}>Preview import</button>
          </>
        : <>
            <button className="btn" disabled={busy} onClick={() => setStep(1)}>Back</button>
            <button className="btn sun" disabled={busy} onClick={importRows}>{busy ? 'Importing…' : `Import ${mappedRows.length} rows`}</button>
          </>;

  return (
    <Modal title="Import leads from CSV" onClose={onClose} footer={footer} steps={result ? undefined : 3} step={step}>
      {result ? (
        <>
          <div className="done">
            <div className="big"><Icon name="checkCircle" /></div>
            <h4>Import complete</h4>
            <p className="muted">Your lead list has been refreshed.</p>
          </div>
          <div className="import-summary">
            <div><b>{result.imported}</b><span>Imported</span></div>
            <div><b>{result.updated}</b><span>Updated</span></div>
            <div><b>{result.skipped}</b><span>Skipped</span></div>
          </div>
          {result.errors?.length > 0 && (
            <button className="btn" onClick={() => downloadCsv('lead-import-errors.csv', [
              ['row_number', 'phone', 'error'],
              ...result.errors.map(item => [item.rowNumber, item.phone, item.reason]),
            ])}>Download error report</button>
          )}
        </>
      ) : step === 0 ? (
        <>
          <p className="muted">Upload a CSV with your existing leads. Excel files are not supported yet.</p>
          <div className="import-drop" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); loadFile(e.dataTransfer.files[0]); }}>
            <Icon name="upload" />
            <b>{file ? file.name : 'Drop your CSV here'}</b>
            <span className="muted">or</span>
            <label className="btn sm">Choose CSV<input className="sr" type="file" accept=".csv,text/csv" onChange={e => { loadFile(e.target.files[0]); e.target.value = ''; }} /></label>
            {file && <span className="muted">{parsed?.rows.length} data rows</span>}
          </div>
          <button className="btn ghost sm" style={{ alignSelf: 'flex-start' }} onClick={() => downloadCsv('leads-sample.csv', [
            ['name', 'phone', 'status', 'channel', 'looking_for', 'budget', 'preferred_area', 'notes'],
            ['Asha Sharma', '+91 98765 43210', 'New', 'Imported', '3 BHK', '₹1.2 Cr', 'Whitefield', 'Looking to move this summer'],
          ])}><Icon name="download" />Download sample CSV</button>
        </>
      ) : step === 1 ? (
        <>
          <p className="muted">Choose which LeadSathi field each CSV column should fill. Matching column names are selected automatically.</p>
          <div className="import-map">
            {parsed.headers.map((header, index) => (
              <label className="import-map-row" key={`${header}-${index}`}>
                <span title={header}>{header}</span>
                <select className="select" value={mapping[index] || ''} onChange={e => setMapping(current => current.map((value, i) => i === index ? e.target.value : value))}>
                  <option value="">Skip column</option>
                  {fields.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
              </label>
            ))}
          </div>
          {!phoneMapped && <p className="import-warning">Map a column to Phone to continue. Phone is required for every lead.</p>}
        </>
      ) : (
        <>
          <p className="muted">Previewing the first {Math.min(10, mappedRows.length)} of {mappedRows.length} rows. Phone numbers are normalized to 10 digits.</p>
          <label className="field">
            <span>When a phone number already exists</span>
            <select className="select" value={duplicateMode} onChange={e => setDuplicateMode(e.target.value)}>
              <option value="skip">Skip duplicate</option>
              <option value="update">Update existing lead</option>
            </select>
          </label>
          <div className="tablewrap import-preview-wrap">
            <table className="import-preview">
              <thead><tr><th>Row</th><th>Name</th><th>Phone</th><th>Status</th><th>Channel</th><th>Looking for</th><th>Budget</th><th>Preferred area</th><th>Notes</th></tr></thead>
              <tbody>
                {mappedRows.slice(0, 10).map(row => {
                  const phone = normalizePreviewPhone(row.phone);
                  return <tr key={row.rowNumber}>
                    <td>{row.rowNumber}</td><td>{row.name || '—'}</td>
                    <td className={phone ? 'mono' : 'import-invalid'}>{phone || 'Invalid phone'}</td>
                    <td>{row.status || 'New'}</td><td>{row.channel || 'Imported'}</td>
                    <td>{row.looking_for || row.leadFields.looking_for || '—'}</td>
                    <td>{row.budget || row.leadFields.budget || '—'}</td>
                    <td>{row.preferred_area || row.leadFields.preferred_area || '—'}</td>
                    <td>{row.notes || '—'}</td>
                  </tr>;
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
      {error && <p className="import-error" role="alert">{error}</p>}
    </Modal>
  );
}
