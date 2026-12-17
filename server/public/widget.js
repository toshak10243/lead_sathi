/* LeadSathi website chat bubble.
   Paste on any website, before </body>:
   <script src="https://api.yourdomain.com/widget.js" data-key="YOUR_WIDGET_KEY" async></script> */
(function () {
  var s = document.currentScript; var KEY = s && s.getAttribute('data-key'); if (!KEY) return;
  var API = s.src.replace(/\/widget\.js.*$/, '') + '/widget/' + KEY;
  var vid;
  try { vid = localStorage.getItem('ls_vid'); } catch (e) {}
  if (!vid) { var bytes = new Uint8Array(16); crypto.getRandomValues(bytes); vid = Array.from(bytes).map(function(b) { return b.toString(16).padStart(2,'0'); }).join(''); }
  try { localStorage.setItem('ls_vid', vid); } catch (e) {}
  var since = '1970-01-01T00:00:00.000Z', afterId = '', open = false, polling = false;
  var seen = {};


  var css = '.ls-b{position:fixed;right:20px;bottom:20px;width:60px;height:60px;border-radius:50%;border:0;cursor:pointer;z-index:2147483000;background:linear-gradient(135deg,#FFB020,#F26B1D);box-shadow:0 10px 30px rgba(242,107,29,.4);color:#fff;font:600 24px system-ui}' +
    '.ls-p{position:fixed;right:20px;bottom:92px;width:min(360px,calc(100vw - 40px));height:min(520px,70vh);background:#fff;border-radius:18px;box-shadow:0 20px 60px rgba(16,20,48,.25);display:none;flex-direction:column;overflow:hidden;z-index:2147483000;font:15px/1.45 system-ui,sans-serif;color:#141833}' +
    '.ls-h{padding:16px 18px;background:#141833;color:#fff;font-weight:600}.ls-h small{display:block;font-weight:400;opacity:.7;font-size:12px}' +
    '.ls-m{flex:1;overflow:auto;padding:14px;display:flex;flex-direction:column;gap:8px;background:#F5F6FB}' +
    '.ls-x{max-width:80%;padding:8px 12px;border-radius:14px;white-space:pre-wrap}.ls-c{align-self:flex-end;background:#141833;color:#fff}.ls-a{align-self:flex-start;background:#fff;border:1px solid #E3E5F0}' +
    '.ls-f{display:flex;gap:8px;padding:10px;border-top:1px solid #E3E5F0}.ls-f input{flex:1;border:1px solid #E3E5F0;border-radius:10px;padding:10px;font:inherit}.ls-f button{border:0;border-radius:10px;background:#F26B1D;color:#fff;padding:0 14px;font-weight:600}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  var btn = el('button', 'ls-b', '💬'); var panel = el('div', 'ls-p');
  var head = el('div', 'ls-h', 'Chat'); var sub = el('small', null, 'Usually replies in a few seconds'); head.appendChild(sub);
  var list = el('div', 'ls-m'); var form = el('form', 'ls-f'); var inp = el('input'); inp.placeholder = 'Type your question…';
  var send = el('button', null, 'Send'); form.appendChild(inp); form.appendChild(send);
  panel.appendChild(head); panel.appendChild(list); panel.appendChild(form);
  document.body.appendChild(panel); document.body.appendChild(btn);

  var status = el('small', null, ''); status.setAttribute('role','status'); panel.insertBefore(status,form);
  fetch(API + '/config').then(function (r) { if (!r.ok) throw new Error(); return r.json(); }).then(function (c) {
    head.firstChild.textContent = c.name;
    add('a', c.greeting);
  }).catch(function () { status.textContent = 'Chat is unavailable. Please contact the business directly.'; });
  function poll() {
    if (polling) return Promise.resolve();
    polling = true;
    return fetch(API + '/messages?visitorId=' + encodeURIComponent(vid) + '&since=' + encodeURIComponent(since) + '&afterId=' + encodeURIComponent(afterId)).then(function(r) {
      if (!r.ok) throw new Error(); return r.json();
    }).then(function(rows) {
      rows.forEach(function(m) {
        if (!seen[m.id]) { add(m.sender === 'customer' ? 'c' : 'a',m.body); seen[m.id]=true; }
        since=m.created_at; afterId=m.id;
      });
    }).finally(function() { polling=false; });
  }
  btn.onclick = function () {
    open = !open; panel.style.display = open ? 'flex' : 'none';
    if(open) { inp.focus(); poll().catch(function(){ status.textContent='Unable to load chat. Please try again.'; }); }
  };
  form.onsubmit = function (e) {
    e.preventDefault(); var t=inp.value.trim(); if(!t || send.disabled) return;
    send.disabled=true; status.textContent='Sending...';
    fetch(API + '/messages', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({visitorId:vid,text:t})})
      .then(function(r) { if(!r.ok) throw new Error(); return r.json(); })
      .then(function() { inp.value=''; status.textContent=''; return poll(); })
      .catch(function() { status.textContent='We could not confirm your message. Check the chat before retrying.'; })
      .finally(function() { send.disabled=false; });
  };
  setInterval(function() { if(open) poll().catch(function(){}); },3000);
  function add(who, text) { var d = el('div', 'ls-x ' + (who === 'c' ? 'ls-c' : 'ls-a'), text); list.appendChild(d); list.scrollTop = list.scrollHeight; }
  function el(t, c, x) { var e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; }
})();
