/* תפריט נגישות: גודל טקסט, ניגודיות, הדגשת קישורים, גופן קריא, עצירת אנימציות.
   ההגדרות נשמרות במכשיר בלבד. בנוסף: קישור עם data-open-details פותח את ה-<details> שהוא מצביע עליו. */
(function(){
  "use strict";
  var $ = function(id){ return document.getElementById(id); };
  var root = document.documentElement, KEY = (root.getAttribute('data-kit') || 'site') + '-a11y';
  var btn = $('a11yBtn'), panel = $('a11yPanel');
  function load(){ try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; } }
  function save(s){ try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {} }
  var s = load();
  var SIZES = ['100%', '115%', '130%', '150%'];
  function apply(){
    if (s.text) root.setAttribute('data-a11y-text', s.text); else root.removeAttribute('data-a11y-text');
    ['contrast', 'links', 'font', 'still'].forEach(function(k){
      if (s[k]) root.setAttribute('data-a11y-' + k, ''); else root.removeAttribute('data-a11y-' + k);
    });
    if (!panel) return;
    $('a11yTextVal').textContent = SIZES[s.text || 0];
    $('a11yTextDown').disabled = !s.text; $('a11yTextUp').disabled = (s.text || 0) >= 3;
    Array.prototype.forEach.call(panel.querySelectorAll('.a11y-opt'), function(b){
      b.setAttribute('aria-pressed', s[b.getAttribute('data-a11y')] ? 'true' : 'false');
    });
    window.dispatchEvent(new Event('resize'));
  }
  if (btn && panel) {
    function openP(){ panel.hidden = false; btn.setAttribute('aria-expanded', 'true'); var f = panel.querySelector('button'); if (f) f.focus(); }
    function closeP(back){ panel.hidden = true; btn.setAttribute('aria-expanded', 'false'); if (back) btn.focus(); }
    btn.addEventListener('click', function(){ panel.hidden ? openP() : closeP(false); });
    document.addEventListener('keydown', function(e){ if (e.key === 'Escape' && !panel.hidden) closeP(true); });
    document.addEventListener('click', function(e){ if (!panel.hidden && !panel.contains(e.target) && !btn.contains(e.target)) closeP(false); });
    $('a11yTextUp').addEventListener('click', function(){ s.text = Math.min(3, (s.text || 0) + 1); save(s); apply(); });
    $('a11yTextDown').addEventListener('click', function(){ s.text = Math.max(0, (s.text || 0) - 1); if (!s.text) delete s.text; save(s); apply(); });
    panel.addEventListener('click', function(e){
      var b = e.target.closest && e.target.closest('.a11y-opt'); if (!b) return;
      var k = b.getAttribute('data-a11y'); s[k] = !s[k]; if (!s[k]) delete s[k]; save(s); apply();
    });
    $('a11yReset').addEventListener('click', function(){ s = {}; save(s); apply(); });
  }
  apply();
  /* קישור הדילוג מעביר את המיקוד לתוכן הראשי בלי לשנות את הכתובת, כדי שיעבוד גם באתר שמנווט לפי # (למשל #/מסך) */
  document.addEventListener('click', function(e){
    var a = e.target.closest && e.target.closest('a.skip-link'); if (!a) return;
    var t = document.getElementById((a.getAttribute('href') || '').slice(1)); if (!t) return;
    e.preventDefault();
    if (!t.hasAttribute('tabindex')) t.setAttribute('tabindex', '-1');
    t.focus(); t.scrollIntoView({ block: 'start' });
  });
  /* links to a footer section open it and move focus there */
  document.addEventListener('click', function(e){
    var a = e.target.closest && e.target.closest('a[data-open-details], a[href="#legal"]'); if (!a) return;
    var id = (a.getAttribute('href') || '').slice(1), d = document.getElementById(id === 'legal' ? 'legal-details' : id);
    if (!d || d.tagName !== 'DETAILS') return;
    e.preventDefault();
    if (panel && !panel.hidden) { panel.hidden = true; btn.setAttribute('aria-expanded', 'false'); }
    /* בטלפון, חלון הצ׳אט מכסה את הדף, אז סוגרים אותו */
    var cp = $('chatPanel'); if (cp && !cp.hidden && window.matchMedia('(max-width: 720px)').matches) { var cx = $('chatClose'); if (cx) cx.click(); }
    d.open = true;
    d.scrollIntoView({ block: 'start' });
    var sm = d.querySelector('summary'); if (sm) sm.focus();
  });
})();
