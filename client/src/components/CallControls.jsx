import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api/index.js';
import { Icon } from './ui.jsx';

function callDestination(phone) {
  let digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 10) digits = `91${digits}`;
  if (digits.length < 11 || digits.length > 15) return null;
  return digits;
}

function isMobileDevice() {
  return navigator.userAgentData?.mobile || /Android|iPhone|iPad|iPod|IEMobile|Windows Phone/i.test(navigator.userAgent);
}

export function CallButton({ conversationId, phone, name, say, compact = false }) {
  const [busy, setBusy] = useState(false);
  const destination = callDestination(phone);
  const demo = api.mode === 'demo';
  if (!destination && (!demo || !phone || phone === '—')) return null;

  const start = async event => {
    event.stopPropagation();
    if (busy) return;
    setBusy(true);
    const mobile = demo || isMobileDevice();
    const externalWindow = mobile || demo ? null : window.open('about:blank', '_blank');
    if (externalWindow) externalWindow.opener = null;
    try {
      const call = await api.createCallLog(conversationId, mobile ? 'phone' : 'auto');
      if (demo) {
        say?.('Demo call attempt logged');
        return;
      }
      if (call.handoff === 'provider') {
        externalWindow?.close();
        say?.(`Calling your phone first, then ${name || 'the customer'}`);
      } else {
        const target = mobile ? `tel:+${destination}` : `https://wa.me/${destination}`;
        if (mobile) window.location.assign(target);
        else if (externalWindow && !externalWindow.closed) externalWindow.location.replace(target);
        else window.location.assign(target);
        say?.(mobile ? `Call attempt logged for ${name || 'customer'}` : 'Call attempt logged. Start the voice call in WhatsApp.');
      }
    } catch (error) {
      externalWindow?.close();
      say?.(error.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <button className={`btn call-button${compact ? ' call-button-compact' : ''}`} disabled={busy} onClick={start}
      aria-label={`Call ${name || 'customer'}`} title={demo ? 'Demo call logging only' : 'Mobile opens the phone dialer; desktop calls through the configured provider or opens WhatsApp'}>
      <Icon name="phone" />{compact ? null : busy ? 'Logging…' : 'Call'}
    </button>
  );
}

const LABELS = { initiated: 'Initiated', connected: 'Connected', missed: 'Missed', no_answer: 'No answer' };
const durationLabel = seconds => {
  if (seconds == null) return '—';
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
};

export function CallHistory({ conversationId, say }) {
  const [logs, setLogs] = useState([]);
  const [editing, setEditing] = useState('');
  const [status, setStatus] = useState('connected');
  const [duration, setDuration] = useState('0');
  const [saving, setSaving] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const first = await api.callLogs(conversationId);
      setLogs(first);
      setHasMore(first.length === 50);
    }
    catch (error) { say?.(error.message); }
  }, [conversationId, say]);

  useEffect(() => {
    refresh();
    return api.on('call-log', event => {
      if (event?.conversationId === conversationId) refresh();
    });
  }, [conversationId, refresh]);

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const next = await api.callLogs(conversationId, logs.length);
      setLogs(current => [...current, ...next]);
      setHasMore(next.length === 50);
    } catch (error) { say?.(error.message); }
    finally { setLoadingMore(false); }
  };

  const edit = log => {
    setEditing(log.id);
    setStatus(log.status === 'initiated' ? 'connected' : log.status);
    setDuration(String(log.duration_seconds ?? 0));
  };
  const save = async event => {
    event.preventDefault();
    setSaving(true);
    try {
      await api.updateCallLog(editing, {
        status,
        duration_seconds: status === 'connected' ? Number(duration) : null,
      });
      setEditing('');
      await refresh();
      say?.('Call outcome saved');
    } catch (error) {
      say?.(error.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="call-history" aria-label="Call history">
      <div className="call-history-heading"><b>Call history</b><span>{logs.length}</span></div>
      {logs.length === 0 && <p className="muted call-empty">No calls logged yet</p>}
      {logs.map(log => (
        <div className="call-log" key={log.id}>
          <div className="call-log-line">
            <div className="call-log-main">
              <b className={`call-status ${log.status}`}>{LABELS[log.status] || log.status}</b>
              <span>{new Date(log.started_at).toLocaleString()}</span>
              <span>{log.caller_name} · {log.via === 'twilio' ? 'Click-to-call' : log.via === 'whatsapp' ? 'WhatsApp' : 'Phone'}</span>
            </div>
            <div className="call-log-side">
              <span>{log.status === 'initiated' ? 'Outcome pending' : durationLabel(log.duration_seconds)}</span>
              {log.via !== 'twilio' && <button className="btn sm" onClick={() => edit(log)}>{log.status === 'initiated' ? 'Record outcome' : 'Edit'}</button>}
            </div>
          </div>
          {editing === log.id && (
            <form className="call-outcome" onSubmit={save}>
              <label>Status
                <select className="select" value={status} onChange={event => setStatus(event.target.value)}>
                  <option value="connected">Connected</option>
                  <option value="missed">Missed</option>
                  <option value="no_answer">No answer</option>
                </select>
              </label>
              {status === 'connected' && <label>Duration (seconds)
                <input className="input" type="number" min="0" max="86400" value={duration} onChange={event => setDuration(event.target.value)} />
              </label>}
              <button className="btn sun" disabled={saving}>{saving ? 'Saving…' : 'Save outcome'}</button>
              <button className="btn" type="button" disabled={saving} onClick={() => setEditing('')}>Cancel</button>
            </form>
          )}
        </div>
      ))}
      {hasMore && <button className="btn sm" disabled={loadingMore} onClick={loadMore}>{loadingMore ? 'Loading…' : 'Load older calls'}</button>}
    </section>
  );
}
