/* כפתור יום/לילה: מחליף מצב, זוכר את הבחירה במכשיר, ומעדכן כיתוב וסמל.
   בלי בחירה, האתר הולך לפי הגדרת המכשיר. */
(function(){
  "use strict";
  var root = document.documentElement, P = root.getAttribute('data-kit') || 'site', KEY = P + '-theme';
  var btn = document.getElementById('themeToggle'); if (!btn) return;
  var label = document.getElementById('themeLabel'), icon = document.getElementById('themeIcon');
  var mq = window.matchMedia('(prefers-color-scheme: dark)');
  function current(){ return root.getAttribute('data-theme') || (mq.matches ? 'dark' : 'light'); }
  function paint(){
    var dark = current() === 'dark';
    if (label) label.textContent = dark ? 'מצב כהה' : 'מצב בהיר';
    if (icon) icon.firstElementChild.setAttribute('href', dark ? '#i-moon' : '#i-sun');
    btn.setAttribute('aria-pressed', dark ? 'true' : 'false');
    btn.setAttribute('aria-label', dark ? 'מצב כהה פעיל. מעבר למצב בהיר' : 'מצב בהיר פעיל. מעבר למצב כהה');
  }
  btn.addEventListener('click', function(){
    var next = current() === 'dark' ? 'light' : 'dark';
    root.setAttribute('data-theme', next);
    try { localStorage.setItem(KEY, next); } catch (e) {}
    paint();
    window.dispatchEvent(new CustomEvent('kit-theme', { detail: next }));
  });
  if (mq.addEventListener) mq.addEventListener('change', paint);
  paint();
})();
