// Which addresses the Windows app may load or open. Kept apart from Electron so it can be tested.
const SITE = 'https://calc.hopetohelp.net';
const MAIL = 'mailto:hopetohelp.il@gmail.com';

function parse(url) {
  try { return new URL(url); } catch (_) { return null; }
}

/** The window shows only the site itself. */
function isSitePage(url) {
  const u = parse(url);
  return !!u && u.origin === SITE && !u.username && !u.password;
}

/** What the page itself may fetch: the site, plus data and blob addresses that it makes (images, the background worker). */
function isAllowedRequest(url) {
  const u = parse(url);
  if (!u) return false;
  if (u.protocol === 'data:' || u.protocol === 'blob:') return true;
  return u.protocol === 'devtools:' || isSitePage(url);
}

/** Opened outside, only after a click: the site's contact address. */
function isExternalAllowed(url) {
  return url === MAIL;
}

module.exports = { SITE, isSitePage, isAllowedRequest, isExternalAllowed };
