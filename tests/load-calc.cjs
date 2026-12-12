/* Loads the calculator engine straight out of compass/index.html, so the tests
   check exactly the code that the site serves. */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'compass', 'index.html'), 'utf8');

function script(id) {
  const m = new RegExp('<script id="' + id + '">([\\s\\S]*?)</script>').exec(html);
  if (!m) throw new Error('script #' + id + ' not found in compass/index.html');
  return m[1];
}

function load(ids) {
  const context = vm.createContext({});
  context.self = context;
  ids.forEach((id) => vm.runInContext(script(id), context, { filename: id + '.js' }));
  return context;
}

module.exports = { html, script, load };
