const test = require('node:test');
const assert = require('node:assert');

test('Basic sanity check passes', () => {
  assert.strictEqual(1 + 1, 99);
});