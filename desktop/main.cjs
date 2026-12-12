// The Windows app: one window that shows calc.hopetohelp.net, and nothing else.
// It updates itself from calc.hopetohelp.net/updates/windows/ (see package.json, "publish").
const { app, BrowserWindow, session, shell } = require('electron');
const { autoUpdater } = require('electron-updater');
const { SITE, isSitePage, isAllowedRequest, isExternalAllowed } = require('./links.cjs');

const OFFLINE = 'data:text/html;charset=utf-8,' + encodeURIComponent(`<!doctype html>
<html lang="he" dir="rtl"><head><meta charset="utf-8"><title>מצפן כלכלי</title>
<style>
  :root { color-scheme: light dark; --bg: #fbfaf8; --ink: #1c1a33; --accent: #24206b; --accent-ink: #fff; }
  @media (prefers-color-scheme: dark) { :root { --bg: #11111c; --ink: #f1f0fb; --accent: #d9d7ff; --accent-ink: #11111c; } }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: var(--bg); color: var(--ink); font: 17px/1.6 system-ui, sans-serif; text-align: center; }
  button { font: inherit; font-weight: 700; padding: 10px 22px; border-radius: 12px; border: 0; background: var(--accent); color: var(--accent-ink); cursor: pointer; }
  button:focus-visible { outline: 3px solid var(--accent); outline-offset: 3px; }
</style></head><body><main>
  <h1>אין חיבור לאתר</h1>
  <p>מצפן כלכלי צריך חיבור לאינטרנט. כשהחיבור יחזור, לוחצים על הכפתור.</p>
  <button type="button" autofocus onclick="location.href='${SITE}/'">לנסות שוב</button>
</main></body></html>`);

function openOutside(url) {
  if (isExternalAllowed(url)) shell.openExternal(url).catch(() => {});
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else app.whenReady().then(() => {
  // Nothing loads from anywhere but the site, and the page gets no camera, location or other permission.
  session.defaultSession.webRequest.onBeforeRequest((details, done) => {
    done({ cancel: !(details.url === OFFLINE || isAllowedRequest(details.url)) });
  });
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, done) => done(false));
  session.defaultSession.setPermissionCheckHandler(() => false);

  const window = new BrowserWindow({
    width: 1100,
    height: 860,
    minWidth: 360,
    minHeight: 480,
    backgroundColor: '#fbfaf8',
    autoHideMenuBar: true,
    title: 'מצפן כלכלי',
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, spellcheck: false }
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    openOutside(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => {
    if (isSitePage(url)) return;
    event.preventDefault();
    openOutside(url);
  });
  window.webContents.on('did-fail-load', (_event, code, _text, url, isMainFrame) => {
    if (isMainFrame && code !== -3 && isSitePage(url)) window.loadURL(OFFLINE);
  });
  window.loadURL(SITE + '/');

  app.on('second-instance', () => {
    if (window.isDestroyed()) return;
    if (window.isMinimized()) window.restore();
    window.focus();
  });

  // Updates only for the installed, signed app.
  if (app.isPackaged) autoUpdater.checkForUpdatesAndNotify().catch(() => {});
});

app.on('window-all-closed', () => app.quit());
