// בדיקה של העוזר: node assistant.test.mjs <תיקייה עם node_modules של jsdom ו-axe-core>
// השירותים והשרת מדומים: שום בקשה לא יוצאת לרשת.
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
const mods = process.argv[2] || process.cwd();
const require = createRequire(path.join(mods, 'x.js'));
const { JSDOM } = require('jsdom');
const axeSrc = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const KIT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const read = (p) => fs.readFileSync(path.join(KIT, p), 'utf8');
const html = `<!doctype html><html lang="he" dir="rtl" data-kit="testkit"><head><title>אתר בדיקה</title><style>${read('theme/theme.css')}${read('chat/widget/chat.css')}${read('assistant/assistant.css')}</style></head>
<body><header>${read('chat/widget/chat-markup.html')}${read('assistant/assistant-markup.html')}</header><main id="main-content"><h1>אתר בדיקה</h1><p id="bal">יתרה: 1,234 ש״ח</p></main>
<footer><section id="privacy"><h2>פרטיות</h2></section></footer></body></html>`;

const calls = []; let script = []; const chatDb = [{ id: 1, author: 'owner', kind: 'message', text: 'שלום מהצוות', via: null, created_at: '2026-12-11T10:00:00Z' }];
function res(status, body) { return { ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) }; }
const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://test.hopetohelp.net/', beforeParse(w) {
  w.matchMedia = () => ({ matches: false, addEventListener() {} });
  w.confirm = () => true;
  w.fetch = async (u, o = {}) => {
    u = String(u); const body = o.body ? JSON.parse(o.body) : null; calls.push({ u, o, body });
    if (u.includes('/api/chat/thread')) return res(200, { ok: true, messages: chatDb });
    if (u.includes('/api/chat/send')) { chatDb.push({ id: chatDb.length + 1, author: 'visitor', kind: 'message', text: body.text, via: body.via || null, created_at: '2026-12-11T11:00:00Z' }); return res(200, { ok: true, id: chatDb.length, created_at: 'x' }); }
    if (/\/v1\/models|\/v1beta\/models\?|openrouter\.ai\/api\/v1\/(key|models)/.test(u)) {
      if (u.includes('anthropic')) return o.headers['x-api-key'] === 'sk-ant-good' ? res(200, { data: [{ id: 'claude-haiku-5-5' }, { id: 'claude-sonnet-5-5' }] }) : res(401, { error: { type: 'authentication_error', message: 'invalid x-api-key' } });
      if (u.includes('openai')) return res(200, { data: [{ id: 'gpt-5.4-mini' }, { id: 'gpt-6-luna' }, { id: 'gpt-audio-mini' }, { id: 'text-embedding-3' }] });
      if (u.includes('googleapis')) return res(200, { models: [{ name: 'models/gemini-3.5-flash', supportedGenerationMethods: ['generateContent'] }, { name: 'models/gemini-3.5-flash-image', supportedGenerationMethods: ['generateContent'] }] });
    }
    const next = script.shift(); if (!next) throw new Error('unexpected call ' + u);
    return typeof next === 'function' ? next(u, o, body) : next;
  };
} });
const w = dom.window; w.eval(axeSrc);
const d = w.document, $ = (id) => d.getElementById(id), wait = (ms = 60) => new Promise((r) => setTimeout(r, ms));
async function until(f, ms = 2000) { const t = Date.now(); while (Date.now() - t < ms) { if (f()) return true; await wait(20); } return false; }
let fails = 0; const ok = (c, m) => { console.log(c ? 'OK  ' : 'FAIL', m); if (!c) fails++; };
for (const s of ['chat/widget/chat.js', 'assistant/assistant.js']) { const e = d.createElement('script'); e.textContent = read(s); d.body.appendChild(e); }
await wait(100);

// 1. פתיחה בלי מפתח: ההגדרות נפתחות, וההוראות מוצגות
$('asstBtn').click(); await wait();
ok(!$('asstPanel').hidden && !$('asstSetup').hidden, 'opens with setup when no key');
ok($('asstHelp').textContent.includes('platform.claude.com'), 'Claude key instructions shown');
$('asstProv').value = 'gemini'; $('asstProv').dispatchEvent(new w.Event('change'));
ok($('asstHelp').textContent.includes('לשפר את המוצרים'), 'Gemini free-tier privacy warning shown');
ok([...d.querySelectorAll('#asstHelp a')].every((a) => a.rel.includes('noopener') && a.target === '_blank'), 'help links open safely');
let r = await w.axe.run(d.getElementById('asstPanel'), { rules: { 'color-contrast': { enabled: false } } });
ok(r.violations.length === 0, 'axe: setup open ' + JSON.stringify(r.violations.map((v) => v.id)));

// 2. מפתח שגוי ואז מפתח טוב
$('asstProv').value = 'anthropic'; $('asstProv').dispatchEvent(new w.Event('change'));
$('asstKey').value = 'sk-ant-bad'; $('asstSave').click(); await until(() => /לא התקבל/.test($('asstStatus').textContent));
ok(/לא התקבל/.test($('asstStatus').textContent), 'bad key -> clear Hebrew error');
ok(!w.localStorage.getItem('testkit-assistant-key') && !w.sessionStorage.getItem('testkit-assistant-key'), 'bad key not stored');
$('asstKey').value = 'sk-ant-good'; $('asstSave').click(); await until(() => /עובד/.test($('asstStatus').textContent));
ok(/claude-haiku-5-5/.test($('asstStatus').textContent), 'good key -> default model picked');
ok(w.sessionStorage.getItem('testkit-assistant-key') === 'sk-ant-good' && !w.localStorage.getItem('testkit-assistant-key'), 'key in session only (remember off)');
ok(calls.filter((c) => c.u.includes('hopetohelp')).every((c) => !JSON.stringify(c).includes('sk-ant-good')), 'key never sent to the site server');

// 3. שיחה עם כלים: קריאת צ׳אט הצוות, הצעה לשלוח, אישור, תשובה
w.KIT_ASSISTANT = undefined; w.localStorage.setItem('calcChatKey', 'a'.repeat(32));
script = [
  (u, o, b) => { ok(o.headers['anthropic-dangerous-direct-browser-access'] === 'true' && b.tools.some((t) => t.name === 'read_team_chat'), 'anthropic request has browser header and team tools');
    return res(200, { content: [{ type: 'text', text: 'בודק' }, { type: 'tool_use', id: 'tu1', name: 'read_team_chat', input: {} }], stop_reason: 'tool_use' }); },
  (u, o, b) => { const tr = b.messages.at(-1).content[0]; ok(tr.type === 'tool_result' && tr.tool_use_id === 'tu1' && tr.content.includes('שלום מהצוות'), 'tool result carries team chat');
    return res(200, { content: [{ type: 'tool_use', id: 'tu2', name: 'send_to_team_chat', input: { text: 'יש תקלה בדף היתרה' } }], stop_reason: 'tool_use' }); },
  (u, o, b) => { const tr = b.messages.at(-1).content[0]; ok(JSON.parse(tr.content).sent === true, 'send result returned to model');
    return res(200, { content: [{ type: 'text', text: 'שלחתי לצוות.' }], stop_reason: 'end_turn' }); },
];
$('asstSetup').hidden = true;
$('asstText').value = 'יש תקלה, תגידו לצוות'; $('asstForm').dispatchEvent(new w.Event('submit', { cancelable: true }));
await until(() => d.querySelector('.asst-confirm'));
ok(!!d.querySelector('.asst-confirm') && d.querySelector('.asst-confirm blockquote').textContent === 'יש תקלה בדף היתרה', 'confirmation card shows exact text');
ok(!calls.some((c) => c.u.includes('/api/chat/send')), 'nothing sent before approval');
r = await w.axe.run(d.getElementById('asstPanel'), { rules: { 'color-contrast': { enabled: false } } });
ok(r.violations.length === 0, 'axe: confirm card ' + JSON.stringify(r.violations.map((v) => v.id)));
d.querySelector('.asst-confirm .asst-primary').click();
await until(() => /שלחתי לצוות/.test($('asstMsgs').textContent));
const sent = calls.find((c) => c.u.includes('/api/chat/send'));
ok(sent && sent.body.via === 'assistant' && sent.body.text === 'יש תקלה בדף היתרה', 'sent to team chat with via=assistant');
ok(/שלחתי לצוות/.test($('asstMsgs').textContent), 'final answer shown');
ok(d.querySelectorAll('.asst-tool').length === 2, 'tool steps shown to user');

// 4. דחייה: לא נשלח
script = [
  res(200, { content: [{ type: 'tool_use', id: 'tu3', name: 'send_to_team_chat', input: { text: 'עוד הודעה' } }], stop_reason: 'tool_use' }),
  (u, o, b) => { ok(JSON.parse(b.messages.at(-1).content[0].content).sent === false, 'declined -> sent:false'); return res(200, { content: [{ type: 'text', text: 'בסדר, לא שלחתי.' }] }); },
];
const before = calls.filter((c) => c.u.includes('/api/chat/send')).length;
$('asstText').value = 'עוד משהו'; $('asstForm').dispatchEvent(new w.Event('submit', { cancelable: true }));
await until(() => d.querySelector('.asst-confirm')); d.querySelector('.asst-confirm .asst-ghost').click();
await until(() => /לא שלחתי/.test($('asstMsgs').textContent));
ok(calls.filter((c) => c.u.includes('/api/chat/send')).length === before, 'declined -> nothing sent');

// 5. שגיאת יתרה מתורגמת, והשאלה חוזרת לתיבה
script = [res(400, { error: { type: 'invalid_request_error', message: 'Your credit balance is too low' } })];
$('asstText').value = 'שאלה'; $('asstForm').dispatchEvent(new w.Event('submit', { cancelable: true }));
await until(() => d.querySelector('.asst-msg.err'));
ok(/יתרה/.test(d.querySelector('.asst-msg.err').textContent) && $('asstText').value === 'שאלה', 'billing error in Hebrew, question restored');

// 6. Gemini: כלים, החזרת החלקים המקוריים, ונתוני הדף מהאתר
w.localStorage.clear(); w.sessionStorage.clear(); w.localStorage.setItem('calcChatKey', 'a'.repeat(32));
w.eval(`window.KIT_ASSISTANT={siteName:'בדיקה',context:function(){return document.getElementById('bal').textContent;},tools:[{name:'get_balance',description:'יתרה',run:function(){return {balance:1234};}}]}`);
$('asstSettings').click(); $('asstProv').value = 'gemini'; $('asstProv').dispatchEvent(new w.Event('change'));
$('asstKey').value = 'AIzaGood'; $('asstRemember').checked = true; $('asstSave').click();
await until(() => /עובד/.test($('asstStatus').textContent));
ok(/gemini-3\.5-flash\./.test($('asstStatus').textContent) && w.localStorage.getItem('testkit-assistant-key') === 'AIzaGood', 'gemini key saved (remember on), model picked');
script = [
  (u, o, b) => { ok(u.includes('gemini-3.5-flash:generateContent') && o.headers['x-goog-api-key'] === 'AIzaGood' && b.systemInstruction.parts[0].text.includes('1,234'), 'gemini call has key header and page context');
    return res(200, { candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'get_balance', args: {} }, thoughtSignature: 'SIG' }] } }] }); },
  (u, o, b) => { const m = b.contents.at(-2), t = b.contents.at(-1); ok(m.parts[0].thoughtSignature === 'SIG' && t.parts[0].functionResponse.response.result.balance === 1234, 'gemini echoes model parts and site tool result');
    return res(200, { candidates: [{ content: { role: 'model', parts: [{ text: 'היתרה 1,234 ש״ח.' }] } }] }); },
];
$('asstSetup').hidden = true;
$('asstText').value = 'מה היתרה?'; $('asstForm').dispatchEvent(new w.Event('submit', { cancelable: true }));
await until(() => /היתרה 1,234/.test($('asstMsgs').textContent));
ok(/היתרה 1,234/.test($('asstMsgs').textContent), 'gemini answer shown');

// 7. OpenAI: בחירת מודל זול אוטומטית, ופורמט כלים
$('asstSettings').click(); $('asstProv').value = 'openai'; $('asstProv').dispatchEvent(new w.Event('change'));
$('asstKey').value = 'sk-good'; $('asstSave').click(); await until(() => /עובד/.test($('asstStatus').textContent));
ok(/gpt-6-luna|gpt-5\.4-mini/.test($('asstStatus').textContent), 'openai cheap model auto-picked: ' + $('asstStatus').textContent);
ok($('asstMsgs').querySelectorAll('.asst-msg').length === 0, 'switching provider starts a new conversation');
script = [
  (u, o, b) => { ok(o.headers.authorization === 'Bearer sk-good' && b.messages[0].role === 'system' && b.tools[0].type === 'function', 'openai request format');
    return res(200, { choices: [{ message: { content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'get_balance', arguments: '{}' } }] } }] }); },
  (u, o, b) => { const t = b.messages.at(-1); ok(t.role === 'tool' && t.tool_call_id === 'c1', 'openai tool message'); return res(200, { choices: [{ message: { content: 'יתרה 1,234' } }] }); },
];
$('asstSetup').hidden = true;
$('asstText').value = 'יתרה?'; $('asstForm').dispatchEvent(new w.Event('submit', { cancelable: true }));
await until(() => /יתרה 1,234/.test($('asstMsgs').textContent));
ok(/יתרה 1,234/.test($('asstMsgs').textContent), 'openai answer shown');

// 8. צ׳אט הצוות מציג הודעה שנשלחה דרך העוזר
$('chatBtn').click(); await until(() => /דרך העוזר/.test($('chatMsgs').textContent));
ok(/אני, דרך העוזר/.test($('chatMsgs').textContent), 'team chat labels assistant-sent message');
r = await w.axe.run(d, { rules: { 'color-contrast': { enabled: false } } });
ok(r.violations.length === 0, 'axe: whole page with both panels ' + JSON.stringify(r.violations.map((v) => v.id + ':' + v.nodes.map(n=>n.target).join(','))));

// 9. Escape סוגר, מחיקת מפתח
d.getElementById('asstPanel').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await wait();
ok($('asstPanel').hidden, 'Escape closes assistant');
$('asstBtn').click(); await wait(); $('asstSettings').click(); $('asstForget').click();
ok(!w.localStorage.getItem('testkit-assistant-key') && !w.sessionStorage.getItem('testkit-assistant-key'), 'forget removes key');
console.log(fails ? fails + ' failed' : 'all passed'); process.exit(fails ? 1 : 0);
