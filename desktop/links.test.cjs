const test = require('node:test');
const assert = require('node:assert/strict');
const { isSitePage, isAllowedRequest, isExternalAllowed } = require('./links.cjs');

test('the window shows only calc.hopetohelp.net', () => {
  assert.ok(isSitePage('https://calc.hopetohelp.net/'));
  assert.ok(isSitePage('https://calc.hopetohelp.net/#calc'));
  assert.ok(!isSitePage('http://calc.hopetohelp.net/'));
  assert.ok(!isSitePage('https://calc.hopetohelp.net.evil.example/'));
  assert.ok(!isSitePage('https://user:pw@calc.hopetohelp.net/'));
  assert.ok(!isSitePage('https://accounts.google.com/'));
  assert.ok(!isSitePage('nonsense'));
});

test('requests go only to the site, or to data and blob addresses', () => {
  assert.ok(isAllowedRequest('https://calc.hopetohelp.net/api/account/me'));
  assert.ok(isAllowedRequest('blob:https://calc.hopetohelp.net/123'));
  assert.ok(isAllowedRequest('data:image/png;base64,AAAA'));
  assert.ok(!isAllowedRequest('https://cdn.example.com/x.js'));
});

test('only the contact address opens outside', () => {
  assert.ok(isExternalAllowed('mailto:hopetohelp.il@gmail.com'));
  assert.ok(!isExternalAllowed('mailto:someone@example.com'));
  assert.ok(!isExternalAllowed('https://shillerdata.com/'));
});
