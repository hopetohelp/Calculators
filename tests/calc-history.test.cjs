/* "כל תרחיש שהיה": the history engine, run on the site's own data. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { html, load } = require('./load-calc.cjs');

const data = JSON.parse(/<script id="raw-data" type="application\/json">([\s\S]*?)<\/script>/.exec(html)[1]);
const H = load(['calc-history-engine']).CompassHistory;
const prep = H.prepare(data);

function plan(over) {
  return Object.assign({ initial: '10000', deposit: '500', annualRate: '6', months: 240, frequency: 'MONTHLY', timing: 'END',
    depositFee: '0', balanceFee: '0', inflation: '0', taxType: 'NONE', taxRate: '0', includeDepositFeeInBasis: false }, over);
}

test('the data starts in January 1957, and the bank rate in December 1992', () => {
  assert.equal(prep.start, '1957-01');
  assert.equal(prep.bankFrom, '1992-12');
  assert.equal(prep.stock[0], null);
  assert.ok(prep.stock.slice(1).every((f) => f > 0.4 && f < 2)); // February 1962: the lira was devalued by two thirds in one day
});

test('the forecast with no inflation matches the calculator (₪258,790.67)', () => {
  assert.equal(Math.round(H.forecast(plan()).end * 100) / 100, 258790.67);
});

test('with no growth and no inflation, the end sum is what was deposited', () => {
  const p = plan({ months: 24 });
  const ones = new Array(24).fill(1);
  const r = H.replay(p, ones, ones, true);
  assert.equal(r.end, 10000 + 24 * 500);
  assert.equal(r.contributed, r.end);
  assert.equal(r.path.length, 25);
});

test('tax on a real gain only, and fees lower the result', () => {
  const p = plan({ months: 12, frequency: 'NONE', deposit: '0' });
  const grow = new Array(12).fill(Math.pow(1.1, 1 / 12)), flat = new Array(12).fill(1);
  assert.ok(Math.abs(H.replay(p, grow, flat).end - 11000) < 1e-6);
  assert.ok(Math.abs(H.replay(Object.assign({}, p, { taxType: 'REAL', taxRate: '25' }), grow, flat).end - 10750) < 1e-6);
  assert.ok(H.replay(Object.assign({}, p, { balanceFee: '1' }), grow, flat).end < 11000);
});

test('every 30-year period since 1957 is checked, worst ≤ median ≤ best', () => {
  const r = H.run({ prep, plans: [plan({ months: 360 })], bank: true });
  const s = r.plans[0].summary;
  assert.equal(s.count, r.plans[0].cases.length);
  assert.equal(r.plans[0].cases[0].start, '1957-01');
  assert.ok(s.count > 400);
  assert.ok(s.worst.end <= s.median.end && s.median.end <= s.best.end);
  assert.ok(s.reached >= 0 && s.reached <= s.count);
  assert.equal(r.plans[0].cases[0].path.length, 361);
  assert.ok(r.plans[0].medianRate > 0 && r.plans[0].medianRate < 20);
  assert.ok(r.plans[0].bank.compared > 0 && r.plans[0].bank.compared <= r.plans[0].bank.count);
});

test('comparing two plans counts the periods where each did better', () => {
  const r = H.run({ prep, plans: [plan(), plan({ balanceFee: '1' })] });
  assert.equal(r.compare.count, r.plans[0].cases.length);
  assert.equal(r.compare.aWins, r.compare.count);
  const same = H.run({ prep, plans: [plan(), plan({ annualRate: '3' })] });
  assert.equal(same.compare.aWins + same.compare.bWins, 0);
});

test('the typical past return for 20 years is a sensible number', () => {
  const t = H.typicalRate(prep, 20);
  assert.ok(t.count > 500);
  assert.ok(t.median > 2 && t.median < 12);
});
