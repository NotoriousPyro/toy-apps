// Run with: node --test
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const apps = fs.readdirSync(root).filter((d) => fs.existsSync(path.join(root, d, 'index.html')));
const pages = ['index.html', ...apps.map((d) => d + '/index.html')];

// Exact names only: GitHub Pages tells capitals apart.
function exists(file) {
  let dir = root;
  return file.split(path.sep).every((part) => {
    const found = fs.existsSync(dir) && fs.statSync(dir).isDirectory() && fs.readdirSync(dir).includes(part);
    dir = path.join(dir, part);
    return found;
  });
}

// Fails unless a link written in `from` leads to a file of this site.
function assertLink(link, from) {
  if (/^([a-z]+:|\/\/|#)/i.test(link)) return;
  assert.ok(!link.startsWith('/'), from + ': ' + link + ' must be relative');
  let file = path.normalize(path.join(path.dirname(from), link.split(/[?#]/)[0]));
  if (link.endsWith('/') || file === '.') file = path.join(file, 'index.html');
  assert.ok(exists(file), from + ': ' + link + ' leads nowhere');
}

// Runs the start page's scripts on a stand-in page and returns what they made.
function startPage() {
  const element = () => ({ children: [], appendChild(child) { this.children.push(child); } });
  const byId = {};
  const context = vm.createContext({
    location: { hostname: 'localhost' },
    document: {
      createElement: element,
      getElementById: (id) => (byId[id] = byId[id] || element())
    }
  });
  for (const [, src, code] of read('index.html').matchAll(/<script(?:\s+src="([^"]+)")?>([\s\S]*?)<\/script>/g)) {
    vm.runInContext(src ? read(src) : code, context);
  }
  return byId.apps.children;
}

test('the start page has one card for each app', () => {
  const linked = startPage().map((card) => card.href).sort();
  assert.deepStrictEqual(linked, apps.map((d) => d + '/').sort());
});

test('every card opens its app and shows its picture', () => {
  for (const card of startPage()) {
    assertLink(card.href, 'index.html');
    assertLink(card.children[0].src, 'index.html');
  }
});

test('every file a page asks for is there', () => {
  for (const page of pages) {
    for (const [, link] of read(page).matchAll(/<[a-z][^<>]*?\s(?:src|href)="([^"]*)"/gi)) {
      assertLink(link, page);
    }
  }
});

test('every script can be read by the browser', () => {
  for (const app of apps) {
    for (const name of fs.readdirSync(path.join(root, app), { recursive: true })) {
      if (name.endsWith('.js')) new vm.Script(read(path.join(app, name)), { filename: app + '/' + name });
    }
  }
});
