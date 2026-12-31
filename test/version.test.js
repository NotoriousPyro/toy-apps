// Run with: node --test
const test = require('node:test');
const assert = require('node:assert');
const v = require('../version.js');

test('a packed copy names number and build', () => {
  assert.strictEqual(v.label('0.1', 'a1b2c3d', 'localhost'), '0.1 \u00b7 build a1b2c3d');
});

test('an unfilled build reads dev', () => {
  assert.strictEqual(v.label('0.1', '$Format:%h$', ''), '0.1 \u00b7 build dev');
});

test('GitHub Pages shows the number only', () => {
  assert.strictEqual(v.label('0.1', '$Format:%h$', 'someone.github.io'), '0.1');
});
