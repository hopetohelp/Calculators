/* Hidden install page and download addresses of calc.hopetohelp.net (worker/calc-site/worker.js). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const dir = path.join(__dirname, '..', 'worker', 'calc-site');
let workerPromise;
function worker() {
  if (!workerPromise) {
    const src = fs.readFileSync(path.join(dir, 'worker.js'), 'utf8')
      + '\nconst INBOX_HTML = "inbox";\nconst INSTALL_HTML = ' + JSON.stringify(fs.readFileSync(path.join(dir, 'install.html'), 'utf8'))
      + ';\nconst COMPASS_HTML = "<html>site</html>";\n';
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'calc-worker-')), 'worker.mjs');
    fs.writeFileSync(file, src);
    workerPromise = import(pathToFileURL(file).href).then((m) => m.default);
  }
  return workerPromise;
}

function bucket(files) {
  const obj = (body) => ({ size: Buffer.byteLength(body), body, text: async () => body });
  return {
    async get(key) { return key in files ? obj(files[key]) : null; },
    async head(key) { return key in files ? { size: Buffer.byteLength(files[key]) } : null; },
  };
}

async function get(env, p) {
  const w = await worker();
  return w.fetch(new Request('https://calc.hopetohelp.net' + p), env);
}

test('the install page is served, hidden from search engines and not linked from the site', async () => {
  const r = await get({}, '/install');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('x-robots-tag'), /noindex/);
  const html = await r.text();
  assert.match(html, /<meta name="robots" content="noindex/);
  assert.match(html, /lang="he" dir="rtl"/);
  const site = fs.readFileSync(path.join(__dirname, '..', 'compass', 'index.html'), 'utf8');
  assert.ok(!site.includes('/install'), 'the site itself must not link to /install');
});

test('without the storage bucket nothing is offered and nothing breaks', async () => {
  const d = await (await get({}, '/api/downloads')).json();
  assert.deepEqual(d, { android: null, windows: null });
  assert.equal((await get({}, '/api/android/latest')).status, 404);
  assert.equal((await get({}, '/download/android')).status, 404);
  assert.equal((await get({}, '/updates/windows/latest.yml')).status, 404);
});

test('with files in the bucket, versions and downloads are served', async () => {
  const env = { DOWNLOADS: bucket({
    'android/latest.json': JSON.stringify({ versionCode: 3, versionName: '1.0.2', minSdk: 23, size: 2097152 }),
    'android/calc.apk': 'APK',
    'windows/latest.yml': 'version: 1.0.4\nfiles:\n  - url: Calc-Setup-1.0.4.exe\npath: Calc-Setup-1.0.4.exe\nsha512: x\n',
    'windows/Calc-Setup-1.0.4.exe': 'EXE',
    'windows/Calc-Setup-1.0.4.exe.blockmap': 'MAP',
  }) };
  const d = await (await get(env, '/api/downloads')).json();
  assert.deepEqual(d, { android: { version: '1.0.2', size: 2097152 }, windows: { version: '1.0.4', size: 3 } });
  assert.deepEqual(await (await get(env, '/api/android/latest')).json(), { versionCode: 3, versionName: '1.0.2', minSdk: 23 });
  const apk = await get(env, '/download/android');
  assert.equal(apk.headers.get('content-type'), 'application/vnd.android.package-archive');
  assert.match(apk.headers.get('content-disposition'), /attachment/);
  assert.equal(await apk.text(), 'APK');
  assert.equal(await (await get(env, '/download/windows')).text(), 'EXE');
  assert.equal(await (await get(env, '/updates/windows/Calc-Setup-1.0.4.exe.blockmap')).text(), 'MAP');
});

test('only the update files by name can be read from the bucket', async () => {
  const env = { DOWNLOADS: bucket({ 'windows/secret.txt': 'no', 'android/calc.apk': 'APK' }) };
  for (const p of ['/updates/windows/secret.txt', '/updates/windows/..%2Fandroid%2Fcalc.apk', '/updates/windows/', '/download/other']) {
    assert.equal((await get(env, p)).status, 404, p);
  }
  const post = await (await worker()).fetch(new Request('https://calc.hopetohelp.net/download/android', { method: 'POST' }), env);
  assert.equal(post.status, 405);
});
