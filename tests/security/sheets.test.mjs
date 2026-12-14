import test from 'node:test';
import assert from 'node:assert/strict';
import { harness } from './sheets-harness.mjs';

test('GET, missing tokens, invalid tokens and unapproved accounts fail closed', () => {
  const h = harness();
  assert.equal(h.context.doGet().code, 'UNAUTHORIZED');
  assert.equal(
    h.request({ action: 'list', sheet: 'Inventory', accessToken: '' }).code,
    'UNAUTHORIZED',
  );
  h.invalidateToken();
  assert.equal(h.request({ action: 'list', sheet: 'Inventory' }).code, 'UNAUTHORIZED');
  const unapproved = harness('owner');
  assert.equal(unapproved.request({ action: 'list', sheet: 'Inventory' }).code, 'FORBIDDEN');
});

test('staff cannot read sales or change inventory; staff can record feed and expenses', () => {
  const h = harness('user');
  assert.equal(h.request({ action: 'list', sheet: 'Harvesting' }).code, 'FORBIDDEN');
  assert.equal(
    h.request({ action: 'updateStock', currentStock: 500, expectedStock: 100, sku: 'FEED-1' }).code,
    'FORBIDDEN',
  );
  assert.equal(
    h.request({
      action: 'addFeedCycle',
      item: { feedItem: 'Pellets', feedSku: 'FEED-1', quantityKg: 5 },
    }).ok,
    true,
  );
  assert.equal(
    h.request({ action: 'addExpense', item: { amount: 100, category: 'Labour' } }).ok,
    true,
  );
});

test('read cap applies with omitted limits; page mode preserves access to all rows', () => {
  const h = harness();
  h.sheets.Inventory.rows.push(...Array.from({ length: 600 }, (_, i) => ['Feed', `OTHER-${i}`, 1]));
  assert.equal(h.request({ action: 'list', sheet: 'Inventory' }).rows.length, 500);
  assert.equal(
    h.request({ action: 'list', sheet: 'Inventory', mode: 'page', offset: 500, limit: 500 }).rows
      .length,
    101,
  );
  assert.equal(h.request({ action: 'list', sheet: '_Security Requests' }).code, 'FORBIDDEN');
});

test('negative stock and stale stock edits fail without mutation', () => {
  const h = harness();
  assert.equal(
    h.request({ action: 'updateStock', sku: 'FEED-1', currentStock: -1, expectedStock: 100 }).code,
    'INVALID_REQUEST',
  );
  assert.equal(
    h.request({ action: 'updateStock', sku: 'FEED-1', currentStock: 99, expectedStock: 90 }).code,
    'CONFLICT',
  );
  assert.equal(h.sheets.Inventory.rows[1][2], 100);
});

test('feed deduction uses current server stock, rejects overspend and deduplicates retries', () => {
  const h = harness();
  const body = {
    action: 'addFeedCycle',
    requestId: 'same-request-000001',
    item: { feedItem: 'Pellets', feedSku: 'FEED-1', quantityKg: 20 },
  };
  assert.equal(h.request(body).currentStock, 80);
  assert.equal(h.request(body).currentStock, 80);
  assert.equal(h.sheets['Feed Cycle'].rows.length, 2);
  assert.equal(h.request({ ...body, item: { ...body.item, quantityKg: 30 } }).code, 'CONFLICT');
  assert.equal(
    h.request({ action: 'addFeedCycle', item: { feedItem: 'Pellets', quantityKg: 10 } })
      .currentStock,
    70,
  );
  assert.equal(
    h.request({ action: 'addFeedCycle', item: { feedItem: 'Pellets', quantityKg: 80 } }).code,
    'CONFLICT',
  );
  assert.equal(h.sheets.Inventory.rows[1][2], 70);
});

test('feed save failure restores stock and marks submission for review', () => {
  const h = harness();
  h.sheets['Feed Cycle'].appendRow = () => {
    throw new Error('Write failed');
  };
  assert.equal(
    h.request({ action: 'addFeedCycle', item: { feedItem: 'Pellets', quantityKg: 20 } }).ok,
    false,
  );
  assert.equal(h.sheets.Inventory.rows[1][2], 100);
  assert.equal(h.sheets['_Security Requests'].rows[1][2], 'REVIEW');
});

test('purchase increments stock once, calculates totals and harvest saves successfully', () => {
  const h = harness();
  const purchase = {
    action: 'addPurchaseOrder',
    requestId: 'purchase-request-0001',
    item: {
      itemName: 'Pellets',
      itemSku: 'FEED-1',
      purchaseType: 'Feed',
      status: 'Received',
      quantity: 25,
      unitPrice: 10,
      taxRate: 5,
      totalAmount: 1,
    },
  };
  assert.equal(h.request(purchase).currentStock, 125);
  assert.equal(h.request(purchase).currentStock, 125);
  assert.equal(h.sheets['Purchase Order'].rows.length, 2);
  assert.equal(h.sheets['Purchase Order'].rows[1][2], 262.5);
  assert.equal(
    h.request({
      action: 'addHarvest',
      item: { weightKg: 100, pricePerKg: 150, buyerName: 'Buyer', saleNo: 'Sale - 001' },
    }).ok,
    true,
  );
});

test('formula text is neutralized and unsupported uploads are rejected before file creation', () => {
  const h = harness();
  const result = h.request({ action: 'add', item: { name: '=SUM(1,1)', stockQty: 5 } });
  assert.equal(result.ok, true);
  assert.equal(h.sheets.Inventory.rows.at(-1)[0], "'=SUM(1,1)");
  assert.equal(
    h.request({
      action: 'uploadAttachment',
      mimeType: 'image/png',
      data: Buffer.from('not a PNG').toString('base64'),
    }).code,
    'INVALID_REQUEST',
  );
  assert.equal(h.request({ action: 'uploadAttachment', data: 'AAAA' }).code, 'INVALID_REQUEST');
});

test('new catalog purchases persist inventory and fish purchases persist their lifecycle', () => {
  const h = harness();
  assert.equal(
    h.request({
      action: 'addPurchaseOrder',
      item: {
        itemName: 'New Pellets',
        purchaseType: 'Feed',
        status: 'Received',
        quantity: 30,
        unitPrice: 10,
      },
    }).ok,
    true,
  );
  assert.equal(h.sheets.Inventory.rows.at(-1)[0], 'New Pellets');
  assert.equal(h.sheets.Inventory.rows.at(-1)[2], 30);
  const fish = h.request({
    action: 'addPurchaseOrder',
    item: {
      purchaseType: 'Fish Species',
      fishName: 'Rohu',
      status: 'Received',
      quantity: 5,
      fishWeight: 5,
      fishCount: 100,
      unitPrice: 200,
    },
  });
  assert.equal(fish.ok, true);
  assert.equal(fish.lifecycleCycle.id, 'Cycle - 001');
  assert.equal(h.sheets['Fish Lifecycle'].rows.at(-1)[2], 'Rohu');
  assert.equal(h.sheets['Fish Lifecycle'].rows.at(-1)[4], 100);
});

test('duplicate business references are rejected and only approved roles can obtain a farm session', () => {
  const h = harness();
  assert.equal(h.request({ action: 'session' }).role, 'admin');
  assert.equal(
    h.request({ action: 'addExpense', item: { amount: 10, expenseNo: 'Exp - 001' } }).ok,
    true,
  );
  assert.equal(
    h.request({ action: 'addExpense', item: { amount: 20, expenseNo: 'Exp - 001' } }).code,
    'CONFLICT',
  );
  const unapproved = harness(null);
  assert.equal(unapproved.request({ action: 'session' }).code, 'FORBIDDEN');
});

test('malformed role configuration returns an actionable error without leaking its contents', () => {
  const h = harness();
  h.properties.AUTHORIZED_USERS = '{broken-private-config';
  const result = h.request({ action: 'session' });
  assert.equal(result.code, 'CONFIGURATION');
  assert.match(result.error, /AUTHORIZED_USERS is not valid JSON/);
  assert(!result.error.includes('broken-private-config'));
});

test('configuration whitespace is accepted and missing external-fetch permission is explained', () => {
  const h = harness();
  h.properties.SUPABASE_URL = '  https://example.supabase.co/  ';
  h.properties.SUPABASE_PUBLISHABLE_KEY = ' public ';
  assert.equal(h.request({ action: 'session' }).ok, true);
  h.context.UrlFetchApp.fetch = () => { throw new Error('You do not have permission to call UrlFetchApp.fetch. Required scope external_request.'); };
  const result = h.request({ action: 'session' });
  assert.equal(result.code, 'SCRIPT_AUTHORIZATION');
  assert.match(result.error, /checkSecuritySetup/);
});

test('editor setup check verifies configuration and spreadsheet access without changing records', () => {
  const h = harness();
  h.context.console.log = () => {};
  const result = h.context.checkSecuritySetup();
  assert.equal(result.ok, true);
  assert.equal(result.approvedAccountCount, 1);
  assert.equal(h.sheets.Inventory.rows.length, 2);
  assert.equal(h.sheets['_Security Requests'], undefined);
});
