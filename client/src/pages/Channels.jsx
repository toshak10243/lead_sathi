import React, { useEffect, useState } from 'react';
import { api } from '../api/index.js';
import { confirmAction, Icon, CHANNELS } from '../components/ui.jsx';
import { WhatsAppWizard, PagesWizard, WebsiteModal } from './channel-wizards.jsx';

const INFO = {
  whatsapp: { what: 'The AI replies to Click-to-WhatsApp ads and every direct message.', btn: 'Connect WhatsApp number' },
  instagram: { what: 'Instagram DMs and chats from "Send message" ads.', btn: 'Connect Instagram' },
  messenger: { what: 'Messages on your Facebook page and Messenger ads.', btn: 'Connect Facebook page' },
  leadform: { what: 'Meta Lead Form ads land here instantly, and the AI starts the chat on WhatsApp.', btn: 'Connect lead forms' },
  website: { what: 'A chat bubble on your website. One line of code.', btn: 'Get the code' },
};

export default function Channels({ me, say, go }) {
  const [failure,setFailure]=useState('');
  const [list, setList] = useState([]);
  const [open, setOpen] = useState(null);
  const [checking, setChecking] = useState('');
  const [replaying, setReplaying] = useState('');
  const [operations, setOperations] = useState({ jobs:[],messages:[] });
  const canOperate = me?.user?.role === 'owner' && api.mode === 'real';
  const load = () => api.channels().then(data=>{setList(data);setFailure('')}).catch(e=>setFailure(e.message));
  useEffect(() => { load(); }, []);
  useEffect(() => {
    if (!canOperate) return undefined;
    const refresh = () => api.channelOperations().then(setOperations).catch(e => say(e.message));
    refresh();
    const timer = setInterval(refresh,15000);
    return () => clearInterval(timer);
  }, [canOperate]);
  const byType = Object.fromEntries(list.filter(c => c.status === 'connected').map(c => [c.type, c]));
  const check = async type => {
    setChecking(type);
    try { await api.checkChannelHealth(type); await load(); say('Channel health checked'); }
    catch (error) { await load(); say(error.message); }
    finally { setChecking(''); }
  };
  const replay = async id => {
    setReplaying(id);
    try { await api.replayInboundJob(id); setOperations(await api.channelOperations()); say('Inbound job queued for replay'); }
    catch (error) { say(error.message); }
    finally { setReplaying(''); }
  };

  return (
    <div className="page">
      <div className="pagehead">
        <div style={{ flex: 1 }}>
          <h2>Channels</h2>
          <p>Manage connected accounts, permissions and message delivery.</p>
        </div>
      </div>

      {failure&&<div role="alert">{failure} <button className="btn" onClick={load}>Retry</button></div>}
      <details className="channel-help"><summary>How connections work</summary><div className="trust">
        <Icon name="shield" />
        <div><b>We never ask for your password.</b>
          <span>Connect opens Meta’s own official window. You log in there and grant permission. We only receive a secure token, which you can remove any time from here or from your Facebook settings.</span></div>
      </div></details>

      <section className="chgrid">
        {['whatsapp', 'instagram', 'messenger', 'leadform', 'website'].map(t => {
          const ch = CHANNELS[t], on = byType[t], saved = list.find(item => item.type === t);
          const health = on?.health || { state:on ? 'unknown' : 'disconnected',reason:on ? 'Check this connection.' : 'Not connected.' };
          return (
            <div key={t} className="card chcard">
              <div className="top">
                <div className="chlogo" style={{ background: ch.color }}><Icon name={ch.icon} /></div>
                <div style={{ flex: 1 }}><b>{ch.label}</b>
                  <span className={'status ' + (on ? health.state : 'off')}><i />{on ? ({healthy:'Healthy',warning:'Warning',error:'Needs attention',unknown:'Needs check'}[health.state] || 'Connected') : 'Not connected'}</span></div>
              </div>
              <p>{INFO[t].what}</p>
              {on && <div className="connected">{on.display_name}</div>}
              {on && <div className="channel-health" role="status">
                <span>{health.reason}</span>
                {on.token_expires_at && <span>Token expires {new Date(on.token_expires_at).toLocaleDateString('en-IN')}</span>}
                {on.data_access_expires_at && <span>Data access expires {new Date(on.data_access_expires_at).toLocaleDateString('en-IN')}</span>}
                {on.last_success_at && <span>Last successful send {new Date(on.last_success_at).toLocaleString()}</span>}
                {on.health_checked_at && <span>Checked {new Date(on.health_checked_at).toLocaleString('en-IN')}</span>}
                {on.failed_messages > 0 && <span>{on.failed_messages} failed message{on.failed_messages === 1 ? '' : 's'} in 30 days</span>}
              </div>}
              {!on && saved?.status === 'error' && saved.last_error_reason && <div className="channel-health">{saved.last_error_reason}</div>}
              <div style={{ display: 'flex', gap: 8 }}>
                {on ? (
                  <>
                    {t === 'website' && <button className="btn sm" onClick={() => setOpen('website')}>View code</button>}
                    {canOperate && t !== 'website' && <button className="btn sm" disabled={!!checking} onClick={() => check(t)}>{checking === t ? 'Checking…' : 'Check health'}</button>}
                    <button className="btn sm danger" onClick={async () => {
                      if (!await confirmAction('Disconnect ' + ch.label + ' from this workspace?', 'Disconnect')) return;
                      try { await api.disconnect(t); load(); say(ch.label + ' disconnected'); }
                      catch (error) { say(error.message); }
                    }}>Disconnect</button>
                  </>
                ) : (
                  <button className={'btn sm ' + (t === 'whatsapp' ? 'sun' : '')} onClick={async () => { try { if (t === 'website' && api.mode === 'real') { await api.reconnectWebsite(); await load(); } setOpen(t); } catch(e) { say(e.message); } }}><Icon name="plus" />{INFO[t].btn}</button>
                )}
              </div>
            </div>
          );
        })}
      </section>

      {canOperate && <section className="card channel-operations">
        <div className="card-h"><h3>Delivery and inbound failures</h3><button className="btn sm" onClick={() => api.channelOperations().then(setOperations).catch(e => say(e.message))}>Refresh</button></div>
        <div className="card-b">
          <h4>Failed inbound jobs</h4>
          {!operations.jobs.length && <p className="muted">No failed inbound jobs for this business.</p>}
          {operations.jobs.map(job => <div className="channel-operation" key={job.id}>
            <div><b>{job.source_type || 'Meta webhook'}</b><span>{job.last_error || 'Processing failed'} · {new Date(job.created_at).toLocaleString('en-IN')} · {job.attempts} attempts</span></div>
            <button className="btn sm" disabled={!job.replayable || !!replaying} onClick={() => replay(job.id)}>{replaying === job.id ? 'Queuing…' : job.replayable ? 'Replay' : 'Payload expired'}</button>
          </div>)}
          <h4>Failed messages · last 30 days</h4>
          {!operations.messages.length && <p className="muted">No failed messages.</p>}
          {operations.messages.map(message => <div className="channel-operation" key={message.id}>
            <div><b>{message.name || message.channel_type} · {message.sender}</b><span>{message.error || 'Delivery failed'} · {new Date(message.created_at).toLocaleString('en-IN')}</span></div>
            <button className="btn sm" onClick={() => go?.('inbox',message.conversation_id)}>Open chat</button>
          </div>)}
        </div>
      </section>}

      <div>
        <div className="eyebrow" style={{ marginBottom: 10 }}>How a lead reaches you when your ad runs</div>
        <section className="flow">
          <Flow steps={['Click-to-WhatsApp ad', 'Customer messages on WhatsApp', 'AI replies']}
            text="In Ads Manager, pick WhatsApp as the destination and choose the number connected here. The ad headline also shows in the chat." />
          <Flow steps={['Instant Form ad', 'Form submitted', 'Lead here + first WhatsApp message']}
            text="Name and number arrive instantly. Meta requires the first WhatsApp message to be an approved template; once the customer replies, the AI takes over." />
          <Flow steps={['Instagram / Messenger ad', 'DM arrives', 'AI replies']}
            text={'Use a "Send message" button on the ad. Once the page and Instagram account are connected, every DM shows up here.'} />
        </section>
      </div>

      {open === 'whatsapp' && <WhatsAppWizard me={me} onClose={() => setOpen(null)} onDone={() => { load(); say('WhatsApp connected'); }} />}
      {['instagram', 'messenger', 'leadform'].includes(open) && <PagesWizard me={me} first={open} onClose={() => setOpen(null)} onDone={() => { load(); say('Facebook page connected'); }} />}
      {open === 'website' && <WebsiteModal me={me} onClose={() => { setOpen(null); load(); }} say={say} />}
    </div>
  );
}

function Flow({ steps, text }) {
  return (
    <div className="card flowcard">
      <div className="path">{steps.map((s, i) => <React.Fragment key={s}>{i > 0 && <Icon name="arrow" />}<span>{s}</span></React.Fragment>)}</div>
      <p>{text}</p>
    </div>
  );
}

