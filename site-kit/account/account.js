/* חשבונות (מייל וסיסמה, וכניסה עם גוגל כשהיא מוגדרת) והיסטוריית חישובים.
   כל חישוב נשמר: במכשיר עד שהגולש נכנס, ובחשבון אחרי זה, כך שהוא מופיע בכל המכשירים.

   הגדרות (לפני טעינת הקובץ, הכול רשות):
   window.ACCOUNT_KIT = {
     api: 'https://כתובת-השרת',   // ריק אם השרת והאתר באותו דומיין
     panels: '.tabpanel',          // כל מחשבון יושב באלמנט כזה, עם id שמתחיל ב-tab-
     skip: ['raw'],                // לשוניות שלא נשמרות בהיסטוריה
     name: function(tab){},        // שם המחשבון לתצוגה (ברירת מחדל: #tabbtn-<tab> .t-name)
     snapshot: function(tab){},    // מצב מותאם אישית: { state, title, result }
     restore: function(item){}     // פתיחה מותאמת של חישוב שמור
   };  */
(function(){
  "use strict";
  var $ = function(id){ return document.getElementById(id); };
  var CFG = window.ACCOUNT_KIT || {};
  var API = (CFG.api || '').replace(/\/$/, '') + '/api/account/';
  var PANELS = CFG.panels || '.tabpanel', SKIP = CFG.skip || ['raw'];
  var KIT = document.documentElement.getAttribute('data-kit') || 'site';
  var btn = $('acctBtn'), panel = $('acctPanel');
  if (!btn || !panel) return;
  var S_KEY = KIT + '-session', U_KEY = KIT + '-user', H_KEY = KIT + '-history';
  function store(k, v){ try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { return null; } }
  function session(){ return store(S_KEY); }
  function say(t){ $('acctStatus').textContent = t || ''; }
  function el(tag, cls, text){ var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function fmt(s){ try { return new Date(s).toLocaleString('he-IL', { day: 'numeric', month: 'numeric', year: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } }
  function call(path, data){
    var h = { 'content-type': 'application/json' }, s = session(); if (s) h['x-session'] = s;
    return fetch(API + path, { method: 'POST', headers: h, body: JSON.stringify(data || {}) })
      .then(function(r){ return r.json().catch(function(){ return { ok: false, error: 'server' }; }).then(function(j){
        if (r.status === 401 && j.error === 'auth') { signedOut(); }
        if (!j.ok) throw j; return j; }); });
  }
  var ERR = {
    email: 'כתובת המייל לא נראית תקינה.', password: 'הסיסמה צריכה להיות באורך 8 תווים לפחות.',
    exists: 'המייל הזה כבר רשום. אפשר להיכנס בלשונית "כניסה".', wrong: 'המייל או הסיסמה לא נכונים.',
    google_only: 'החשבון הזה נפתח עם גוגל. אפשר להיכנס בכפתור של גוגל.', rate: 'היו הרבה ניסיונות בשעה האחרונה. אפשר לנסות שוב מאוחר יותר.',
    expired: 'עבר יותר מדי זמן. אפשר ללחוץ שוב על הכפתור של גוגל.', google: 'הכניסה עם גוגל לא הצליחה. אפשר לנסות שוב.'
  };
  function errText(e){ return (e && ERR[e.error]) || 'משהו לא הצליח. בדקו את החיבור ונסו שוב.'; }

  /* ---------- calculation snapshots ---------- */
  function tabName(tab){ if (CFG.name) return CFG.name(tab) || tab; var n = document.querySelector('#tabbtn-' + tab + ' .t-name'); return n ? n.textContent.trim() : tab; }
  function visible(e){ return !!(e.offsetParent || e.getClientRects().length); }
  function labelFor(inp){
    var l = inp.id && document.querySelector('label[for="' + inp.id + '"]');
    var t = (l && l.textContent) || inp.getAttribute('aria-label') || '';
    return t.replace(/\s+/g, ' ').trim();
  }
  function snapshot(tab){
    if (CFG.snapshot) { var c = CFG.snapshot(tab); return c ? { tab: tab, state: c.state, title: c.title || '', result: c.result || '' } : null; }
    var sec = $('tab-' + tab); if (!sec) return null;
    var st = { i: {}, r: {}, p: [] }, parts = [], any = false;
    Array.prototype.forEach.call(sec.querySelectorAll('.radiogroup[id]'), function(g){
      var b = g.querySelector('button[aria-pressed="true"]'); if (!b) return;
      st.r[g.id] = b.getAttribute('data-val'); any = true;
      if (visible(g)) parts.push(b.textContent.replace(/\s+/g, ' ').trim());
    });
    Array.prototype.forEach.call(sec.querySelectorAll('button[id][aria-pressed]'), function(b){
      if (b.closest('.radiogroup') || b.closest('#chatPanel')) return;
      if (b.getAttribute('aria-pressed') === 'true') { st.p.push(b.id); any = true; if (visible(b)) parts.push(b.textContent.replace(/\s+/g, ' ').trim()); }
    });
    Array.prototype.forEach.call(sec.querySelectorAll('input[id], select[id]'), function(inp){
      if (inp.type === 'file' || inp.type === 'search') return;
      st.i[inp.id] = inp.value; any = true;
      if (!visible(inp)) return;
      var v = inp.tagName === 'SELECT' ? (inp.options[inp.selectedIndex] || {}).text : inp.value;
      var lab = labelFor(inp);
      parts.push(lab && inp.type !== 'range' ? lab + ': ' + v : v);
    });
    if (!any) return null;
    var res = sec.querySelector('#' + tab + 'Results > *, #big > *, .stat-grid > *, .calc-cards > *');
    var result = res ? (res.innerText || res.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 160) : '';
    return { tab: tab, state: st, title: parts.join(' · ').slice(0, 190), result: result };
  }
  function sameState(a, b){ return a && b && a.tab === b.tab && JSON.stringify(a.state) === JSON.stringify(b.state); }

  var local = []; try { local = JSON.parse(store(H_KEY) || '[]') || []; } catch (e) { local = []; }
  var remote = null;          /* the account's list, newest first, once loaded */
  var last = null;            /* the newest entry this page saved: {tab, state, at, id} */
  function saveLocal(){ store(H_KEY, JSON.stringify(local.slice(0, 50))); }

  function record(tab){
    var snap = snapshot(tab); if (!snap) return;
    var list = session() ? (remote || []) : local;
    if (list[0] && sameState(list[0], snap)) return;
    var replace = last && last.tab === tab && (Date.now() - last.at) < 120000 && list[0] && list[0].tab === tab ? list[0] : null;
    var item = { tab: tab, state: snap.state, title: snap.title, result: snap.result, created_at: new Date().toISOString() };
    if (replace) { item.id = replace.id; list[0] = item; } else list.unshift(item);
    last = { tab: tab, at: Date.now() };
    if (session()) {
      var data = { tab: tab, state: item.state, title: item.title, result: item.result };
      if (replace && replace.id) data.replace_id = replace.id;
      call('history/add', data).then(function(j){ item.id = j.ids && j.ids[0]; }, function(){});
    } else { saveLocal(); }
    if (!panel.hidden) renderLists();
  }
  var timer = null, pendingTab = null;
  function schedule(tab, ms){
    if (!tab || SKIP.indexOf(tab) >= 0) return;
    if (pendingTab && pendingTab !== tab) record(pendingTab);
    pendingTab = tab; clearTimeout(timer);
    timer = setTimeout(function(){ var t = pendingTab; pendingTab = null; record(t); }, ms);
  }
  function tabOf(e){ var s = e.target.closest && e.target.closest(PANELS); return s ? s.id.replace(/^tab-/, '') : null; }
  document.addEventListener('click', function(e){
    if (!e.isTrusted) return;
    var t = tabOf(e); if (!t) return;
    if (e.target.closest('.btn-primary')) schedule(t, 800);
    else if (e.target.closest('.radiogroup button, button[aria-pressed]')) schedule(t, 2500);
  }, true);
  ['input', 'change'].forEach(function(ev){
    document.addEventListener(ev, function(e){
      if (!e.isTrusted || !e.target.matches || !e.target.matches(PANELS + ' input, ' + PANELS + ' select')) return;
      schedule(tabOf(e), 2500);
    }, true);
  });
  window.addEventListener('pagehide', function(){ if (pendingTab) { clearTimeout(timer); record(pendingTab); pendingTab = null; } });

  /* open a saved calculation again */
  function restore(item){
    closeP(false);
    if (CFG.restore) { CFG.restore(item); last = null; return; }
    var tb = $('tabbtn-' + item.tab); if (tb && tb.getAttribute('aria-selected') !== 'true') tb.click();
    var sec = $('tab-' + item.tab); if (!sec) return;
    var st = item.state || {};
    Object.keys(st.r || {}).forEach(function(id){
      var b = document.querySelector('#' + CSS.escape(id) + ' button[data-val="' + String(st.r[id]).replace(/"/g, '') + '"]');
      if (b && b.getAttribute('aria-pressed') !== 'true') b.click();
    });
    (st.p || []).forEach(function(id){ var b = $(id); if (b && b.getAttribute('aria-pressed') !== 'true') b.click(); });
    Object.keys(st.i || {}).forEach(function(id){
      var inp = $(id); if (!inp || !sec.contains(inp)) return;
      inp.value = st.i[id];
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.dispatchEvent(new Event('change', { bubbles: true }));
    });
    var go = sec.querySelector('.btn-primary'); if (go) go.click();
    last = null;
    setTimeout(function(){ sec.scrollIntoView({ block: 'start' }); var h = sec.querySelector('h2'); if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); } }, 60);
  }

  /* ---------- panel ---------- */
  function renderList(ul, items, removable){
    ul.innerHTML = '';
    if (!items.length) { ul.appendChild(el('li', 'acct-empty', 'עוד אין חישובים. כל חישוב שתעשו יופיע כאן.')); return; }
    items.slice(0, 200).forEach(function(it){
      var li = el('li'), main = el('div', 'acct-item');
      var top = el('p', 'acct-item-top'); top.appendChild(el('strong', null, tabName(it.tab))); top.appendChild(el('span', 'acct-date', fmt(it.created_at)));
      main.appendChild(top);
      if (it.title) main.appendChild(el('p', 'acct-item-title', it.title));
      if (it.result) main.appendChild(el('p', 'acct-item-res', it.result));
      li.appendChild(main);
      var acts = el('div', 'acct-item-acts');
      var o = el('button', null, 'פתיחה'); o.type = 'button'; o.setAttribute('aria-label', 'פתיחת החישוב: ' + tabName(it.tab) + ', ' + (it.title || '')); o.onclick = function(){ restore(it); };
      acts.appendChild(o);
      if (removable) {
        var d = el('button', 'acct-del', '✕'); d.type = 'button'; d.setAttribute('aria-label', 'מחיקת החישוב: ' + tabName(it.tab) + ', ' + (it.title || ''));
        d.onclick = function(){
          if (session()) { if (!it.id) return; call('history/delete', { id: it.id }).then(function(){ remote = remote.filter(function(x){ return x !== it; }); renderLists(); }, function(e){ say(errText(e)); }); }
          else { local = local.filter(function(x){ return x !== it; }); saveLocal(); renderLists(); }
        };
        acts.appendChild(d);
      }
      li.appendChild(acts); ul.appendChild(li);
    });
  }
  function renderLists(){
    var inside = !!session();
    $('acctOut').hidden = inside; $('acctIn').hidden = !inside;
    $('acctLocal').hidden = inside || !local.length;
    if (inside) renderList($('acctHist'), remote || [], true);
    else renderList($('acctLocalHist'), local, true);
  }
  function paintBtn(){
    var u = store(U_KEY);
    $('acctLabel').textContent = session() ? 'החשבון שלי' : 'כניסה';
    if (u) $('acctEmailShow').textContent = u;
  }
  function loadRemote(){
    return call('history').then(function(j){ remote = j.items || []; renderLists(); }, function(e){ if (session()) say(errText(e)); });
  }
  function signedIn(j, msg){
    store(S_KEY, j.token); store(U_KEY, j.user.email);
    $('acctPwOldLabel').hidden = $('acctPwOld').hidden = !j.user.password;
    paintBtn();
    var up = local.slice();
    var p = up.length ? call('history/add', { items: up }).then(function(){ local = []; saveLocal(); }, function(){}) : Promise.resolve();
    p.then(loadRemote);
    $('acctPass').value = ''; $('acctLinkPass').value = ''; $('acctLinkForm').hidden = true;
    say(msg || 'נכנסתם לחשבון. החישובים שלכם נשמרים בו מעכשיו.');
    window.dispatchEvent(new Event('kit-account'));
    renderLists();
    var h = $('acctTitle'); h.setAttribute('tabindex', '-1'); h.focus();
  }
  function signedOut(){
    store(S_KEY, null); store(U_KEY, null); remote = null; paintBtn(); renderLists();
    window.dispatchEvent(new Event('kit-account'));
  }

  var mode = 'in';
  function setMode(m){
    mode = m;
    $('acctModeIn').setAttribute('aria-selected', m === 'in' ? 'true' : 'false');
    $('acctModeUp').setAttribute('aria-selected', m === 'up' ? 'true' : 'false');
    $('acctSubmit').textContent = m === 'in' ? 'כניסה' : 'פתיחת חשבון';
    $('acctPass').setAttribute('autocomplete', m === 'in' ? 'current-password' : 'new-password');
    say('');
  }
  $('acctModeIn').onclick = function(){ setMode('in'); };
  $('acctModeUp').onclick = function(){ setMode('up'); };
  $('acctShowPass').onclick = function(){
    var p = $('acctPass'), show = p.type === 'password';
    p.type = show ? 'text' : 'password';
    this.setAttribute('aria-pressed', show ? 'true' : 'false'); this.textContent = show ? 'הסתר' : 'הצג';
  };
  function chatKey(){ try { return localStorage.getItem('calcChatKey') || undefined; } catch (e) { return undefined; } }
  $('acctForm').addEventListener('submit', function(e){
    e.preventDefault();
    var email = $('acctEmail').value.trim(), pass = $('acctPass').value;
    if (!email) { say(ERR.email); $('acctEmail').focus(); return; }
    if (mode === 'up' && pass.length < 8) { say(ERR.password); $('acctPass').focus(); return; }
    $('acctSubmit').disabled = true; say('רגע…');
    call(mode === 'in' ? 'login' : 'register', { email: email, password: pass, key: chatKey() })
      .then(function(j){ signedIn(j, mode === 'up' ? 'החשבון נפתח. כל חישוב שתעשו יישמר בו.' : null); }, function(err){ say(errText(err)); })
      .then(function(){ $('acctSubmit').disabled = false; });
  });
  $('acctLogout').onclick = function(){ call('logout').then(signedOut, signedOut); say('יצאתם מהחשבון.'); };
  $('acctClearHist').onclick = function(){
    if (!window.confirm('למחוק את כל היסטוריית החישובים בחשבון?')) return;
    call('history/delete', { all: true }).then(function(){ remote = []; renderLists(); say('ההיסטוריה נמחקה.'); }, function(e){ say(errText(e)); });
  };
  $('acctPwForm').addEventListener('submit', function(e){
    e.preventDefault();
    var nw = $('acctPwNew').value;
    if (nw.length < 8) { say(ERR.password); return; }
    call('password', { password: $('acctPwOld').value, new_password: nw }).then(function(){ $('acctPwOld').value = $('acctPwNew').value = ''; say('הסיסמה עודכנה. במכשירים אחרים צריך להיכנס מחדש.'); }, function(err){ say(errText(err)); });
  });
  $('acctDelete').onclick = function(){
    var needPass = !$('acctPwOld').hidden;
    if (!window.confirm('למחוק את החשבון, את כל היסטוריית החישובים ואת השיחה בצ׳אט? אי אפשר לשחזר.')) return;
    var pw = needPass ? window.prompt('כדי למחוק, הקלידו את הסיסמה:') : '';
    if (needPass && !pw) return;
    call('delete', { password: pw }).then(function(){ signedOut(); say('החשבון וכל המידע שבו נמחקו.'); }, function(err){ say(errText(err)); });
  };

  /* ---------- Google (shown only once the site has a Google client ID) ---------- */
  var gState = 0, gLink = null;
  function googleSetup(){
    if (gState) return; gState = 1;
    call('config').then(function(j){
      if (!j.google_client_id) return;
      var s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
      s.onload = function(){
        if (!window.google || !google.accounts) return;
        google.accounts.id.initialize({ client_id: j.google_client_id, callback: onGoogle, ux_mode: 'popup', locale: 'he' });
        google.accounts.id.renderButton($('acctGoogle'), { theme: 'outline', size: 'large', text: 'continue_with', locale: 'he', width: 280 });
        $('acctGoogleWrap').hidden = false;
      };
      document.head.appendChild(s);
    }, function(){ gState = 0; });
  }
  function onGoogle(resp){
    say('רגע…');
    call('google', { credential: resp.credential, key: chatKey() }).then(function(j){ signedIn(j); }, function(err){
      if (err && err.error === 'need_password') {
        gLink = err.link;
        $('acctLinkText').textContent = 'המייל ' + err.email + ' כבר רשום עם סיסמה. הקלידו אותה פעם אחת, ומעכשיו אפשר להיכנס גם עם גוגל.';
        $('acctLinkForm').hidden = false; say(''); $('acctLinkPass').focus();
      } else say(errText(err));
    });
  }
  $('acctLinkForm').addEventListener('submit', function(e){
    e.preventDefault();
    call('google-link', { link: gLink, password: $('acctLinkPass').value, key: chatKey() })
      .then(function(j){ signedIn(j, 'גוגל חובר לחשבון. מעכשיו אפשר להיכנס בשתי הדרכים.'); }, function(err){ say(errText(err)); });
  });

  function openP(){
    panel.hidden = false; btn.setAttribute('aria-expanded', 'true');
    if (window.matchMedia('(max-width: 720px)').matches) panel.setAttribute('aria-modal', 'true'); else panel.removeAttribute('aria-modal');
    say(''); renderLists();
    if (session()) loadRemote(); else googleSetup();
    setTimeout(function(){ var f = session() ? $('acctClose') : $('acctEmail'); if (f && window.matchMedia('(hover: hover)').matches) f.focus(); else $('acctClose').focus(); }, 40);
  }
  function closeP(back){ panel.hidden = true; btn.setAttribute('aria-expanded', 'false'); if (back) btn.focus(); }
  btn.addEventListener('click', function(){ panel.hidden ? openP() : closeP(false); });
  $('acctClose').addEventListener('click', function(){ closeP(true); });
  document.addEventListener('keydown', function(e){ if (e.key === 'Escape' && !panel.hidden) closeP(true); });
  /* other panels close this one */
  ['chatBtn', 'a11yBtn'].forEach(function(id){ var b = $(id); if (b) b.addEventListener('click', function(){ if (!panel.hidden) closeP(false); }); });
  btn.addEventListener('click', function(){ var c = $('chatPanel'); if (c && !c.hidden && $('chatClose')) $('chatClose').click(); var a = $('a11yPanel'); if (a && !a.hidden) { a.hidden = true; $('a11yBtn').setAttribute('aria-expanded', 'false'); } }, true);

  paintBtn();
  if (session()) call('me').then(function(j){ store(U_KEY, j.user.email); $('acctPwOldLabel').hidden = $('acctPwOld').hidden = !j.user.password; paintBtn(); }, function(){});
})();
