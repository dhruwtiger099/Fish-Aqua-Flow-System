import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

function sheet(initial) {
  const rows = structuredClone(initial);
  return {
    rows,
    getDataRange: () => ({
      getDisplayValues: () => rows.map((row) => row.map(String)),
      getValues: () => rows,
    }),
    getLastColumn: () => Math.max(1, ...rows.map((row) => row.length)),
    getLastRow: () => rows.length,
    hideSheet() {},
    appendRow(row) {
      rows.push([...row]);
    },
    getRange(row, column, height = 1, width = 1) {
      return {
        getDisplayValues: () =>
          Array.from({ length: height }, (_, i) =>
            Array.from({ length: width }, (_, j) =>
              String(rows[row - 1 + i]?.[column - 1 + j] ?? ''),
            ),
          ),
        setValue(value) {
          while (rows.length < row) rows.push([]);
          rows[row - 1][column - 1] = value;
        },
        setValues(values) {
          values.forEach((entry, i) =>
            entry.forEach((value, j) => {
              while (rows.length < row + i) rows.push([]);
              rows[row - 1 + i][column - 1 + j] = value;
            }),
          );
        },
      };
    },
  };
}

export function harness(role = 'admin') {
  const sheets = {
    Inventory: sheet([
      ['Item Name', 'SKU Code', 'Current Stock'],
      ['Pellets', 'FEED-1', 100],
    ]),
    'Feed Cycle': sheet([
      ['Date', 'Time', 'Cycle', 'Fish Name / Species', 'Pond', 'Feed Type', 'Quantity (kg)'],
    ]),
    'Purchase Order': sheet([['Purchase Type', 'Quantity', 'Total Purchase Amount']]),
    'Farm Expenses & Maintenance': sheet([['Expense No']]),
    Harvesting: sheet([['Sale No']]),
    'Fish Lifecycle': sheet([
      ['Fish Lifecycle'],
      [
        'Timestamps',
        'Cycle',
        'Fish Name',
        'Weight',
        'Qty Of Fish',
        'Date',
        'Weight',
        'Qty Of Fish',
        'Date',
        'Weight',
        'Qty Of Fish',
        'Date',
        'Stage',
      ],
    ]),
  };
  const properties = {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'public',
    AUTHORIZED_USERS: JSON.stringify({ 'user-1': role }),
  };
  const cache = new Map();
  let authenticated = true;
  let locked = false;
  const spreadsheet = {
    getName: () => 'Test farm',
    getSheetByName: (name) => sheets[name],
    insertSheet: (name) => (sheets[name] = sheet([])),
  };
  const context = vm.createContext({
    console: { error() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (name) => properties[name] }) },
    UrlFetchApp: {
      fetch: () => ({
        getResponseCode: () => (authenticated ? 200 : 401),
        getContentText: () => JSON.stringify({ id: 'user-1' }),
      }),
    },
    LockService: {
      getScriptLock: () => ({
        tryLock() {
          assert.equal(locked, false);
          locked = true;
          return true;
        },
        releaseLock() {
          locked = false;
        },
      }),
    },
    CacheService: {
      getScriptCache: () => ({
        get: (key) => cache.get(key),
        put: (key, value) => cache.set(key, value),
      }),
    },
    SpreadsheetApp: { openById: () => spreadsheet, flush() {} },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (value) => ({ setMimeType: () => JSON.parse(value) }),
    },
    Utilities: {
      base64Decode: (value) => [...Buffer.from(value, 'base64')],
      base64Encode: (value) => Buffer.from(value).toString('base64'),
      DigestAlgorithm: { SHA_256: 'sha256' },
      computeDigest: (_, value) => [...createHash('sha256').update(value).digest()],
    },
  });
  vm.runInContext(
    readFileSync('google-apps-script/Code.gs', 'utf8') +
      '\n' +
      readFileSync('google-apps-script/Security.gs', 'utf8'),
    context,
  );
  let serial = 0;
  return {
    context,
    sheets,
    properties,
    invalidateToken() {
      authenticated = false;
    },
    request(body) {
      return context.doPost({
        postData: {
          contents: JSON.stringify({
            accessToken: 'verified-token',
            requestId: `request-id-${String(++serial).padStart(8, '0')}`,
            ...body,
          }),
        },
      });
    },
  };
}
