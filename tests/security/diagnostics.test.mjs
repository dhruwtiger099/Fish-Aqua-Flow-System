import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

test('connection diagnostic preserves original Google errors without using credentials', () => {
  const original = new Error('Original Google permission or policy error');
  const context = vm.createContext({
    console: { log() {} },
    UrlFetchApp: { fetch(url, options) {
      assert.equal(url, 'https://www.google.com/generate_204');
      assert.equal(options.headers, undefined);
      throw original;
    } },
  });
  vm.runInContext(readFileSync('google-apps-script/Diagnostics.gs', 'utf8'), context);
  assert.throws(() => context.testGoogleConnection(), (error) => error === original);
});
