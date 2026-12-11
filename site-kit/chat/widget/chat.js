/* Chat with the site owner (replaces the old mail button). Messages go to
   calc.hopetohelp.net/api; each device keeps its own random key, so a visitor
   sees only their own conversation. Report mode lets the visitor tap the spot
   on the page that is broken, and attach a screenshot. */
(function(){
  "use strict";
  /* הגדרה: לפני הקובץ הזה אפשר לכתוב
     <script>window.CHAT_WIDGET = { api: 'https://chat.example.com' };</script>
     api ריק = השרת נמצא באותו דומיין כמו האתר. */
  var CFG = window.CHAT_WIDGET || {};
  var BASE = (CFG.api || '').replace(/\/$/, '');
  var API = BASE + '/api/chat/';
  var $ = function(id){ return document.getElementById(id); };
  var btn = $('chatBtn'), panel = $('chatPanel'), list = $('chatMsgs'), form = $('chatForm'), ta = $('chatText');
  var attachBox = $('chatAttach'), statusEl = $('chatStatus'), dot = $('chatDot'), sendBtn = $('chatSend');
  var layer = $('pickLayer'), box = $('pickBox');
  if (!btn || !panel) return;
  var KEY_NAME = 'calcChatKey', SEEN_NAME = 'calcChatSeen';
  /* החשבון (account/) שומר את הכניסה תחת <data-kit>-session */
  var SESSION_KEY = (document.documentElement.getAttribute('data-kit') || 'site') + '-session';
  function authHeaders(h){ var s = store(SESSION_KEY); if (s) h['x-session'] = s; return h; }
  function store(k, v){ try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }
  function myKey(create){
    var k = store(KEY_NAME);
    if (!k && create) {
      var a = new Uint8Array(16); (window.crypto || window.msCrypto).getRandomValues(a);
      k = Array.prototype.map.call(a, function(x){ return ('0' + x.toString(16)).slice(-2); }).join('');
      store(KEY_NAME, k);
    }
    return k;
  }
  var msgs = [], lastId = 0, point = null, image = null, pollTimer = null, imgUrls = {};

  function el(tag, cls, text){ var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function fmt(s){ try { return new Date(s).toLocaleString('he-IL', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } }
  function say(t){ statusEl.textContent = t || ''; }
  function post(path, data){
    return fetch(API + path, { method: 'POST', headers: authHeaders({ 'content-type': 'application/json' }), body: JSON.stringify(data) })
      .then(function(r){ return r.json().then(function(j){ if (!r.ok || !j.ok) throw j; return j; }); });
  }
  function activeTab(){
    var b = document.querySelector('nav.tabs button[aria-selected="true"]');
    var n = b && b.querySelector('.t-name');
    return { id: b ? b.getAttribute('data-tab') : '', name: n ? n.textContent.trim() : '' };
  }
  function pageInfo(){
    var t = activeTab();
    return { tab: t.id, tabName: t.name, w: window.innerWidth, h: window.innerHeight,
      theme: (document.documentElement.getAttribute('data-theme') || (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')),
      url: location.href.slice(0, 200), ua: navigator.userAgent.slice(0, 160) };
  }

  /* ---------- rendering ---------- */
  function welcome(){
    var w = el('div', 'chat-welcome');
    w.appendChild(el('p', null, 'שלום! כאן כותבים לנו ישירות. אם משהו באתר לא עובד או נראה לא נכון, סמנו את המקום ואפשר לצרף צילום מסך.'));
    var q = el('div', 'chat-quick');
    var a = el('button', null, 'שאלה או הערה'); a.type = 'button'; a.onclick = function(){ ta.focus(); };
    var b = el('button', null, 'דיווח על תקלה'); b.type = 'button'; b.onclick = startPick;
    q.appendChild(a); q.appendChild(b); w.appendChild(q);
    return w;
  }
  function pointLine(p){
    if (!p) return '';
    var parts = [];
    if (p.tabName) parts.push(p.tabName);
    if (p.label) parts.push('"' + p.label + '"');
    return 'המקום שסימנתם: ' + (parts.join(' · ') || 'נקודה במסך');
  }
  function showImage(m, bubble){
    if (m.localImage) { var i = new Image(); i.alt = 'צילום מסך'; i.src = m.localImage; bubble.appendChild(i); return; }
    if (!m.image_id) return;
    var img = new Image(); img.alt = 'צילום מסך'; bubble.appendChild(img);
    if (imgUrls[m.image_id]) { img.src = imgUrls[m.image_id]; return; }
    fetch(API + 'img/' + m.image_id, { headers: authHeaders({ authorization: 'Bearer ' + (myKey(false) || '') }) })
      .then(function(r){ return r.ok ? r.blob() : null; })
      .then(function(b){ if (b) { imgUrls[m.image_id] = URL.createObjectURL(b); img.src = imgUrls[m.image_id]; } });
  }
  function render(){
    if ($('chatDelete')) setTimeout(syncDelete, 0);
    list.innerHTML = '';
    list.appendChild(welcome());
    msgs.forEach(function(m){
      var mine = m.author === 'visitor';
      var b = el('div', 'chat-msg ' + (mine ? 'me' : 'owner'));
      if (m.kind === 'bug') b.appendChild(el('span', 'chat-tag', 'דיווח על תקלה'));
      if (m.text) b.appendChild(document.createTextNode(m.text));
      if (m.point) b.appendChild(el('span', 'chat-pt', pointLine(m.point)));
      showImage(m, b);
      b.appendChild(el('span', 'chat-meta', (mine ? (m.via === 'assistant' ? 'אני, דרך העוזר' : 'אני') : (m.via === 'claude' ? 'Claude, העוזר של צוות האתר' : 'צוות האתר')) + ' · ' + (m.pending ? 'נשלח…' : fmt(m.created_at))));
      list.appendChild(b);
    });
    list.scrollTop = list.scrollHeight;
  }
  function renderAttach(){
    attachBox.innerHTML = '';
    if (point) {
      var c = el('span', 'chat-chip'); c.appendChild(el('span', null, pointLine(point)));
      var x = el('button', null, '✕'); x.type = 'button'; x.setAttribute('aria-label', 'הסרת הסימון'); x.onclick = function(){ point = null; renderAttach(); };
      c.appendChild(x); attachBox.appendChild(c);
    }
    if (image) {
      var d = el('span', 'chat-chip img'); var im = new Image(); im.src = image; im.alt = 'צילום מסך מצורף'; d.appendChild(im);
      var y = el('button', null, '✕'); y.type = 'button'; y.setAttribute('aria-label', 'הסרת התמונה'); y.onclick = function(){ image = null; renderAttach(); };
      d.appendChild(y); attachBox.appendChild(d);
    }
    attachBox.hidden = !point && !image;
  }

  /* ---------- talking to the server ---------- */
  function refresh(){
    var k = myKey(false) || (store(SESSION_KEY) ? myKey(true) : null);
    if (!k) { render(); return Promise.resolve(); }
    return post('thread', { key: k, since: 0 }).then(function(j){
      msgs = j.messages || [];
      lastId = msgs.length ? msgs[msgs.length - 1].id : 0;
      render(); markSeen();
    }, function(){ render(); });
  }
  function syncDelete(){ $('chatDelete').hidden = !msgs.some(function(m){ return m.id; }); }
  function markSeen(){
    var ownerIds = msgs.filter(function(m){ return m.author === 'owner'; }).map(function(m){ return m.id; });
    if (ownerIds.length) store(SEEN_NAME, String(Math.max.apply(null, ownerIds)));
    dot.hidden = true;
  }
  function checkUnread(){
    var k = myKey(false) || (store(SESSION_KEY) ? myKey(true) : null);
    if (!k || !panel.hidden) return;
    post('thread', { key: k, since: Number(store(SEEN_NAME) || 0) }).then(function(j){
      dot.hidden = !(j.messages || []).some(function(m){ return m.author === 'owner'; });
    }, function(){});
  }

  form.addEventListener('submit', function(e){
    e.preventDefault();
    var text = ta.value.trim();
    if (!text && !point && !image) { ta.focus(); return; }
    var data = { key: myKey(true), text: text, kind: point ? 'bug' : 'message', point: point, image: image, page: pageInfo() };
    var local = { author: 'visitor', kind: data.kind, text: text, point: point, localImage: image, pending: true };
    msgs.push(local); render();
    sendBtn.disabled = true; say('');
    post('send', data).then(function(j){
      local.pending = false; local.id = j.id; local.created_at = j.created_at;
      ta.value = ''; point = null; image = null; renderAttach(); autoGrow(); render();
      say('נשלח. התשובה תופיע כאן, גם אם תחזרו מאוחר יותר.');
    }, function(err){
      msgs.pop(); render();
      say(err && err.error === 'rate' ? 'נשלחו הרבה הודעות בשעה האחרונה. אפשר לנסות שוב מאוחר יותר.' :
          err && err.error === 'image_too_big' ? 'התמונה גדולה מדי. אפשר לנסות תמונה אחרת.' : 'ההודעה לא נשלחה. בדקו את החיבור ונסו שוב.');
    }).then(function(){ sendBtn.disabled = false; });
  });
  function autoGrow(){ ta.style.height = 'auto'; ta.style.height = Math.min(130, ta.scrollHeight + 2) + 'px'; }
  ta.addEventListener('input', autoGrow);
  ta.addEventListener('keydown', function(e){
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && window.matchMedia('(hover: hover)').matches) { e.preventDefault(); form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', { cancelable: true })); }
  });

  /* ---------- open / close ---------- */
  function open(){
    panel.hidden = false; btn.setAttribute('aria-expanded', 'true');
    if (window.matchMedia('(max-width: 720px)').matches) panel.setAttribute('aria-modal', 'true'); else panel.removeAttribute('aria-modal');
    refresh();
    clearInterval(pollTimer); pollTimer = setInterval(function(){ if (myKey(false)) refresh(); }, 15000);
    setTimeout(function(){ if (window.matchMedia('(hover: hover)').matches) ta.focus(); }, 50);
  }
  function close(){
    panel.hidden = true; btn.setAttribute('aria-expanded', 'false');
    clearInterval(pollTimer); pollTimer = null;
    btn.focus();
  }
  btn.addEventListener('click', function(){ if (panel.hidden) open(); else close(); });
  $('chatClose').addEventListener('click', close);
  $('chatDelete').addEventListener('click', function(){
    var k = myKey(false) || myKey(true);
    if (!k || !window.confirm('למחוק את כל השיחה, כולל צילומי המסך? אי אפשר לשחזר אותה.')) return;
    post('delete', { key: k }).then(function(){
      try { localStorage.removeItem(KEY_NAME); localStorage.removeItem(SEEN_NAME); } catch (e) {}
      msgs = []; lastId = 0; point = null; image = null; renderAttach(); render();
      say('השיחה נמחקה.');
    }, function(){ say('המחיקה לא הצליחה. בדקו את החיבור ונסו שוב.'); });
  });
  document.addEventListener('keydown', function(e){
    if (e.key !== 'Escape') return;
    if (!layer.hidden) stopPick(); else if (!panel.hidden) close();
  });

  /* ---------- image: compress to jpeg so it fits the server limit ---------- */
  function toJpeg(canvas){
    var q = 0.82, out = canvas.toDataURL('image/jpeg', q);
    while (out.length > 1800000 && q > 0.4) { q -= 0.12; out = canvas.toDataURL('image/jpeg', q); }
    return out.length > 1950000 ? null : out;
  }
  function scaleCanvas(src, w, h){
    var s = Math.min(1, 1600 / Math.max(w, h));
    var c = document.createElement('canvas'); c.width = Math.round(w * s); c.height = Math.round(h * s);
    var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(src, 0, 0, c.width, c.height);
    return c;
  }
  $('chatFile').addEventListener('change', function(){
    var f = this.files && this.files[0]; this.value = '';
    if (!f) return;
    if (!/^image\//.test(f.type)) { say('אפשר לצרף רק תמונה.'); return; }
    var url = URL.createObjectURL(f), im = new Image();
    im.onload = function(){ var out = toJpeg(scaleCanvas(im, im.naturalWidth, im.naturalHeight)); URL.revokeObjectURL(url); if (out) { image = out; renderAttach(); say(''); } else say('התמונה גדולה מדי.'); };
    im.onerror = function(){ URL.revokeObjectURL(url); say('לא הצלחתי לקרוא את התמונה.'); };
    im.src = url;
  });

  /* ---------- report mode: tap the broken spot ---------- */
  function under(x, y){
    var els = document.elementsFromPoint ? document.elementsFromPoint(x, y) : [document.elementFromPoint(x, y)];
    for (var i = 0; i < els.length; i++) {
      var e = els[i];
      if (!e || e === layer || layer.contains(e) || panel.contains(e) || e === document.documentElement || e === document.body) continue;
      return e;
    }
    return null;
  }
  function labelOf(e){
    var t = e.getAttribute && (e.getAttribute('aria-label') || e.getAttribute('title'));
    var n = e;
    while (!t && n && n !== document.body) {
      var s = (n.innerText || n.textContent || '').replace(/\s+/g, ' ').trim();
      if (s) { t = s; break; }
      n = n.parentElement;
    }
    return (t || e.tagName.toLowerCase()).slice(0, 80);
  }
  function pathOf(e){
    var parts = [];
    for (var n = e, i = 0; n && n.nodeType === 1 && n !== document.body && i < 6; n = n.parentElement, i++) {
      if (n.id) { parts.unshift('#' + n.id); break; }
      var c = (typeof n.className === 'string' ? n.className : (n.className && n.className.baseVal) || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).join('.');
      parts.unshift(n.tagName.toLowerCase() + (c ? '.' + c : ''));
    }
    return parts.join(' > ').slice(0, 280);
  }
  var hoverEl = null;
  function showBox(e){
    hoverEl = e;
    if (!e) { box.style.display = 'none'; return; }
    var r = e.getBoundingClientRect();
    box.style.display = 'block'; box.style.left = r.left - 3 + 'px'; box.style.top = r.top - 3 + 'px';
    box.style.width = r.width + 6 + 'px'; box.style.height = r.height + 6 + 'px';
  }
  function startPick(){
    panel.hidden = true;
    layer.hidden = false; showBox(null); kbIndex = -1;
    setTimeout(function(){ layer.focus(); }, 30);
  }
  /* keyboard: Tab / Shift+Tab walks the parts of the page, Enter picks */
  var kbIndex = -1;
  function candidates(){
    var sel = 'header button, header a, main button, main a, main input, main select, main [role="tab"], main canvas, main svg.chart, main h2, main h3, main table, main .stat-tile, main .card, footer a, footer summary';
    return Array.prototype.filter.call(document.querySelectorAll(sel), function(e){
      if (panel.contains(e) || layer.contains(e)) return false;
      var r = e.getBoundingClientRect(); return r.width > 4 && r.height > 4 && e.offsetParent !== null;
    });
  }
  layer.addEventListener('keydown', function(e){
    if (e.key === 'Tab') {
      e.preventDefault();
      var c = candidates(); if (!c.length) return;
      kbIndex = (kbIndex + (e.shiftKey ? -1 : 1) + c.length) % c.length;
      var t = c[kbIndex];
      t.scrollIntoView({ block: 'center' });
      showBox(t);
      say('');
      layer.setAttribute('aria-label', 'נבחר: ' + labelOf(t) + '. Enter לבחירה, Tab למעבר, Escape לביטול.');
    } else if ((e.key === 'Enter' || e.key === ' ') && hoverEl) {
      e.preventDefault();
      var r = hoverEl.getBoundingClientRect();
      pickAt(hoverEl, Math.round(r.left + r.width / 2), Math.round(r.top + Math.min(r.height / 2, 40)));
    }
  });
  function stopPick(){
    layer.hidden = true; showBox(null);
    panel.hidden = false; btn.setAttribute('aria-expanded', 'true');
  }
  $('chatPick').addEventListener('click', startPick);
  $('pickCancel').addEventListener('click', function(e){ e.stopPropagation(); stopPick(); });
  layer.addEventListener('pointermove', function(e){ if (e.target.closest && e.target.closest('.pick-hint')) return; showBox(under(e.clientX, e.clientY)); });
  layer.addEventListener('click', function(e){
    if (e.target.closest && e.target.closest('.pick-hint')) return;
    pickAt(under(e.clientX, e.clientY), e.clientX, e.clientY);
  });
  function pickAt(target, x, y){
    showBox(target);
    var t = activeTab();
    point = { tab: t.id, tabName: t.name, label: target ? labelOf(target) : '', selector: target ? pathOf(target) : '',
      x: Math.round(1000 * (window.innerWidth - x) / window.innerWidth) / 10, y: Math.round(1000 * y / window.innerHeight) / 10,
      px: Math.round(x), py: Math.round(y), pageY: Math.round(y + window.pageYOffset) };
    say('מצלם את המסך…');
    capture(x, y).then(function(img){
      if (img) image = img;
      say((img ? 'סימנתי את המקום וצילמתי את המסך. אפשר לכתוב מה לא עובד ולשלוח.' : 'סימנתי את המקום. אפשר לצרף צילום מסך ולכתוב מה לא עובד.') + (/[?&]debug\b/.test(location.search) && capErr ? ' [' + capErr + ']' : ''));
    }).then(function(){ layer.hidden = true; showBox(null); panel.hidden = false; btn.setAttribute('aria-expanded', 'true'); renderAttach(); refresh(); setTimeout(function(){ ta.focus(); }, 50); });
  }

  /* Screenshot of what the visitor sees, with the chosen spot circled. Uses
     html-to-image (served from this site's own server, so no third party is
     contacted) and only when someone reports a problem. */
  var libPromise = null, capErr = '';
  function lib(){
    if (window.htmlToImage) return Promise.resolve(window.htmlToImage);
    if (!libPromise) libPromise = new Promise(function(res, rej){
      var s = document.createElement('script');
      s.src = BASE + '/lib/h2i.js';
      s.onload = function(){ window.htmlToImage ? res(window.htmlToImage) : rej(); };
      s.onerror = function(){ libPromise = null; rej(); };
      document.head.appendChild(s);
    });
    return libPromise;
  }
  function capture(x, y){
    var vw = window.innerWidth, vh = window.innerHeight, sy = window.pageYOffset;
    var bg = getComputedStyle(document.body).backgroundColor || '#fbfaf8';
    var job = lib().then(function(h){
      return h.toCanvas(document.body, {
        backgroundColor: bg, pixelRatio: 1, cacheBust: false, skipFonts: false,
        width: document.documentElement.clientWidth, height: Math.min(document.body.scrollHeight, sy + vh + 50),
        filter: function(n){
          if (n.nodeType !== 1) return true;
          if (n === panel || n === layer || n.hidden || n.tagName === 'SCRIPT' || n.tagName === 'NOSCRIPT') return false;
          /* leave out what is not on screen (other tabs, closed sections), so the picture is quick */
          if (n.tagName !== 'OPTION' && n.tagName !== 'BODY' && !(n instanceof SVGElement) && n.getClientRects().length === 0) return false;
          return true;
        }
      });
    }).then(function(full){
      var c = document.createElement('canvas'); c.width = vw; c.height = vh;
      var g = c.getContext('2d'); g.fillStyle = bg; g.fillRect(0, 0, vw, vh);
      g.drawImage(full, 0, sy, full.width, vh, 0, 0, full.width, vh);
      g.lineWidth = 4; g.strokeStyle = '#e0362f';
      g.beginPath(); g.arc(x, y, 26, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.fillStyle = '#e0362f'; g.fill();
      return toJpeg(scaleCanvas(c, vw, vh));
    });
    var timeout = new Promise(function(res){ setTimeout(function(){ capErr = 'timeout'; res(null); }, 12000); });
    var t0 = Date.now();
    return Promise.race([job, timeout]).catch(function(e){ capErr = String((e && (e.message || e.type)) || e) + ' @' + (Date.now() - t0) + 'ms'; return null; });
  }

  /* signing in or out moves the conversation to or from the account */
  window.addEventListener('kit-account', function(){ msgs = []; lastId = 0; if (!panel.hidden) refresh(); else checkUnread(); });
  /* unread replies: look once now and then every two minutes */
  checkUnread(); setInterval(checkUnread, 120000);

  /* גשר לעוזר של האתר (assistant/): קריאת השיחה עם הצוות וכתיבה בה, בשם הגולש.
     העוזר שולח רק אחרי שהגולש אישר בכפתור, וההודעה מסומנת via = 'assistant'. */
  window.KitChat = {
    thread: function(){
      var k = myKey(false) || (store(SESSION_KEY) ? myKey(true) : null);
      if (!k) return Promise.resolve([]);
      return post('thread', { key: k, since: 0 }).then(function(j){ return j.messages || []; });
    },
    send: function(text){
      return post('send', { key: myKey(true), text: String(text || '').slice(0, 4000), kind: 'message', via: 'assistant', page: pageInfo() })
        .then(function(j){ if (!panel.hidden) refresh(); return j; });
    },
    open: function(){ if (panel.hidden) open(); }
  };
})();
