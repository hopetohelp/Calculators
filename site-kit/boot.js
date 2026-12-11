/* ערכה אחידה: אותו קוד כמו הסקריפט שבתוך head.html, כקובץ נפרד.
   לאתר עם מדיניות אבטחת תוכן (Content-Security-Policy) שחוסמת סקריפט בתוך הדף:
   במקום הסקריפט שב-head.html מדביקים בתוך <head>, לפני קובצי ה-CSS:
   <script src="boot.js"></script>
   (בלי async או defer, כדי שמצב יום/לילה והנגישות יוחלו לפני שהדף מצויר) */
(function(){ try {
  var r = document.documentElement, P = r.getAttribute('data-kit') || 'site';
  var t = localStorage.getItem(P + '-theme');
  if (t === 'dark' || t === 'light') r.setAttribute('data-theme', t);
  var s = JSON.parse(localStorage.getItem(P + '-a11y') || '{}');
  if (s.text) r.setAttribute('data-a11y-text', s.text);
  ['contrast','links','font','still'].forEach(function(k){ if (s[k]) r.setAttribute('data-a11y-' + k, ''); });
} catch (e) {} })();
