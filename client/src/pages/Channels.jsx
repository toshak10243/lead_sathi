import React, { useEffect, useState } from 'react';
import { api } from '../api/index.js';
import { Icon, CHANNELS } from '../components/ui.jsx';
import { WhatsAppWizard, PagesWizard, WebsiteModal } from './channel-wizards.jsx';

const INFO = {
  whatsapp: { what: 'The AI replies to Click-to-WhatsApp ads and every direct message.', btn: 'Connect WhatsApp number' },
  instagram: { what: 'Instagram DMs and chats from "Send message" ads.', btn: 'Connect Instagram' },
  messenger: { what: 'Messages on your Facebook page and Messenger ads.', btn: 'Connect Facebook page' },
  leadform: { what: 'Meta Lead Form ads land here instantly, and the AI starts the chat on WhatsApp.', btn: 'Connect lead forms' },
  website: { what: 'A chat bubble on your website. One line of code.', btn: 'Get the code' },
};

export default function Channels({ me, say }) {
  const [list, setList] = useState([]);
  const [open, setOpen] = useState(null);
  const load = () => api.channels().then(setList);
  useEffect(() => { load(); }, []);
  const byType = Object.fromEntries(list.filter(c => c.status === 'connected').map(c => [c.type, c]));

  return (
    <div className="page">
      <div className="pagehead">
        <div style={{ flex: 1 }}>
          <h2>Connect your channels</h2>
          <p>Wherever customers message you from, connect it here. Each channel takes 2–3 minutes.</p>
        </div>
      </div>

      <div className="trust">
        <Icon name="shield" />
        <div><b>We never ask for your password.</b>
          <span>Connect opens Meta’s own official window. You log in there and grant permission. We only receive a secure token, which you can remove any time from here or from your Facebook settings.</span></div>
      </div>

      <section className="chgrid">
        {['whatsapp', 'instagram', 'messenger', 'leadform', 'website'].map(t => {
          const ch = CHANNELS[t], on = byType[t];
          return (
            <div key={t} className="card chcard">
              <div className="top">
                <div className="chlogo" style={{ background: ch.color }}><Icon name={ch.icon} /></div>
                <div style={{ flex: 1 }}><b>{ch.label}</b>
                  <span className={'status ' + (on ? 'on' : 'off')}><i />{on ? 'Connected' : 'Not connected'}</span></div>
              </div>
              <p>{INFO[t].what}</p>
              {on && <div className="connected">{on.display_name}</div>}
              <div style={{ display: 'flex', gap: 8 }}>
                {on ? (
                  <>
                    {t === 'website' && <button className="btn sm" onClick={() => setOpen('website')}>View code</button>}
                    <button className="btn sm ghost" onClick={async () => { await api.disconnect(t); load(); say(ch.label + ' disconnected'); }}>Disconnect</button>
                  </>
                ) : (
                  <button className={'btn sm ' + (t === 'whatsapp' ? 'sun' : '')} onClick={async () => { try { if (t === 'website' && api.mode === 'real') { await api.reconnectWebsite(); await load(); } setOpen(t); } catch(e) { say(e.message); } }}><Icon name="plus" />{INFO[t].btn}</button>
                )}
              </div>
            </div>
          );
        })}
      </section>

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

