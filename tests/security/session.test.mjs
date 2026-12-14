import test from 'node:test';
import assert from 'node:assert/strict';
import { bindFarmCache, clearFarmData, FARM_DATA_KEYS } from '../../src/services/sessionData.js';
import { csvCell, safeAttachmentUrl } from '../../src/shared/utils/security.js';

function storage() {
  const data = new Map();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  };
}

test('logout clears all farm data and preserves unrelated preferences', () => {
  const store = storage();
  FARM_DATA_KEYS.forEach((key) => store.setItem(key, 'private'));
  store.setItem('fms.sidebar', 'collapsed');
  clearFarmData(store);
  FARM_DATA_KEYS.forEach((key) => assert.equal(store.getItem(key), null));
  assert.equal(store.getItem('fms.sidebar'), 'collapsed');
});

test('changing verified account cannot hydrate another account cache', () => {
  const store = storage();
  bindFarmCache('user-a', store);
  store.setItem('aquaflow_expenses', 'private');
  bindFarmCache('user-a', store);
  assert.equal(store.getItem('aquaflow_expenses'), 'private');
  bindFarmCache('user-b', store);
  assert.equal(store.getItem('aquaflow_expenses'), null);
  assert.equal(store.getItem('aquaflow_cache_owner'), 'user-b');
});

test('only a backend-approved admin may migrate unowned legacy records', () => {
  const staff = storage();
  staff.setItem('aquaflow_expenses', 'private');
  bindFarmCache('user', staff);
  assert.equal(staff.getItem('aquaflow_expenses'), null);
  const admin = storage();
  admin.setItem('aquaflow_expenses', 'legacy');
  bindFarmCache('owner', admin, true);
  assert.equal(admin.getItem('aquaflow_expenses'), 'legacy');
});

test('CSV text cannot execute formulas and negative numeric amounts remain numeric', () => {
  assert.equal(csvCell('=SUM(1,1)'), '"\'=SUM(1,1)"');
  assert.equal(csvCell('  @SUM(1)'), '"\'  @SUM(1)"');
  assert.equal(csvCell(-50), '"-50"');
  assert.equal(csvCell('a"b'), '"a""b"');
});

test('attachment links reject script and insecure URLs', () => {
  assert.equal(safeAttachmentUrl('javascript:alert(1)'), null);
  assert.equal(safeAttachmentUrl('http://example.test/file'), null);
  assert.equal(
    safeAttachmentUrl('https://drive.google.com/file/test'),
    'https://drive.google.com/file/test',
  );
});
