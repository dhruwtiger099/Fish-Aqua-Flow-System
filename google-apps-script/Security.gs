// Deploy together with Code.gs. Secrets/config belong in Script Properties, never VITE_*.
const ACTION_SHEETS = {
  add: 'Inventory', updateStock: 'Inventory', addFeedCycle: 'Feed Cycle',
  addPurchaseOrder: 'Purchase Order', addExpense: 'Farm Expenses & Maintenance',
  addHarvest: 'Harvesting', addFishLifecycleCycle: 'Fish Lifecycle',
  updateFishLifecycleCycle: 'Fish Lifecycle',
};
const USER_READ_SHEETS = ['Inventory', 'Feed Cycle', 'Fish Lifecycle', 'Master', 'Farm Expenses & Maintenance'];

function securityError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function sendJson(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  if (e && e.parameter && e.parameter.action === 'securityStatus')
    return sendJson({ ok: true, securityVersion: 2, requiresAuthentication: true });
  return sendJson({ ok: false, code: 'UNAUTHORIZED', error: 'Sign in is required.' });
}

function readSecurityConfiguration() {
  const props = PropertiesService.getScriptProperties();
  const url = String(props.getProperty('SUPABASE_URL') || '').trim().replace(/\/$/, '');
  const key = String(props.getProperty('SUPABASE_PUBLISHABLE_KEY') || '').trim();
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) || !key)
    throw securityError('CONFIGURATION', 'Save SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY in Apps Script Script Properties.');
  let roles;
  try { roles = JSON.parse(props.getProperty('AUTHORIZED_USERS') || '{}'); }
  catch { throw securityError('CONFIGURATION', 'AUTHORIZED_USERS is not valid JSON. Use {"user-uuid":"admin"} and save Script Properties.'); }
  if (!roles || typeof roles !== 'object' || Array.isArray(roles))
    throw securityError('CONFIGURATION', 'AUTHORIZED_USERS must be a JSON object mapping user UUIDs to roles.');
  return { url, key, roles };
}

function fetchAuthServer(url, key, path, accessToken) {
  const headers = { apikey: key };
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  try { return UrlFetchApp.fetch(`${url}/auth/v1/${path}`, { headers, muteHttpExceptions: true }); }
  catch (error) {
    const permissionError = /permission|authoriz|scope|external_request/i.test(String(error.message || ''));
    throw securityError(permissionError ? 'SCRIPT_AUTHORIZATION' : 'AUTH_CONNECTION', permissionError
      ? 'Apps Script needs authorization for external requests. Run checkSecuritySetup in the script editor, approve permissions, then deploy a new version.'
      : 'Apps Script could not reach Supabase. Check the project URL and run checkSecuritySetup in the script editor.');
  }
}

// Run manually from the Apps Script editor; never exposed as a web-app action.
// This performs read-only checks and logs no keys, tokens, user IDs or farm records.
function checkSecuritySetup() {
  try {
    const config = readSecurityConfiguration();
    const response = fetchAuthServer(config.url, config.key, 'settings');
    if (response.getResponseCode() !== 200)
      throw securityError('AUTH_CONFIGURATION', 'Supabase rejected the setup check. Copy the full public/anon key from the same project as SUPABASE_URL.');
    const count = Object.values(config.roles).filter((role) => role === 'admin' || role === 'user').length;
    if (!count) throw securityError('CONFIGURATION', 'AUTHORIZED_USERS has no approved accounts. Save the owner UUID with role admin.');
    SpreadsheetApp.openById(SPREADSHEET_ID).getName();
    console.log('Security setup OK: Supabase connection, approved-user map and spreadsheet access verified. Deploy a new version, then retry login.');
    return { ok: true, approvedAccountCount: count };
  } catch (error) {
    const message = error.code ? error.message : 'Spreadsheet access failed. Check SPREADSHEET_ID and grant the script owner access and script permissions.';
    console.error(message);
    throw new Error(message);
  }
}

function authenticateRequest(body) {
  const { url, key, roles } = readSecurityConfiguration();
  if (typeof body.accessToken !== 'string' || body.accessToken.length > 8192 || !body.accessToken)
    throw securityError('UNAUTHORIZED', 'Please sign in again.');
  // This is an online verification, not a decode of attacker-controlled JWT claims.
  const response = fetchAuthServer(url, key, 'user', body.accessToken);
  if (response.getResponseCode() >= 500)
    throw securityError('UNAVAILABLE', 'Sign in verification is temporarily unavailable.');
  if (response.getResponseCode() !== 200)
    throw securityError('UNAUTHORIZED', 'Please sign in again.');
  let user;
  try { user = JSON.parse(response.getContentText()); }
  catch { throw securityError('AUTH_CONNECTION', 'Supabase returned an unexpected response. Run checkSecuritySetup in the script editor.'); }
  const role = Object.prototype.hasOwnProperty.call(roles, user.id) ? roles[user.id] : null;
  if (!user.id || user.is_anonymous || !['admin', 'user'].includes(role))
    throw securityError('FORBIDDEN', 'Your account has not been granted farm access. Contact the farm owner.');
  return { id: user.id, role };
}

function authorizeAction(body, actor) {
  if (body.action === 'session') return;
  if (body.action === 'list') {
    if (!allowedSheet(body.sheet) || (actor.role !== 'admin' && !USER_READ_SHEETS.includes(body.sheet)))
      throw securityError('FORBIDDEN', 'You do not have access to these records.');
    if ((body.limit !== undefined && (!Number.isInteger(Number(body.limit)) || Number(body.limit) < 1)) ||
        (body.offset !== undefined && (!Number.isSafeInteger(Number(body.offset)) || Number(body.offset) < 0)))
      throw securityError('INVALID_REQUEST', 'Invalid page size or offset.');
    return;
  }
  if (!Object.prototype.hasOwnProperty.call(ACTION_SHEETS, body.action) && body.action !== 'uploadAttachment')
    throw securityError('INVALID_REQUEST', 'This action is not supported.');
  if (actor.role !== 'admin' && !['addFeedCycle', 'addExpense', 'uploadAttachment'].includes(body.action))
    throw securityError('FORBIDDEN', 'You do not have permission to perform this action.');
  if (ACTION_SHEETS[body.action]) body.sheet = ACTION_SHEETS[body.action];
}

function finiteNumber(value, minimum, label, required) {
  if (!required && (value === undefined || value === null || value === '')) return;
  if (value === undefined || value === null || value === '' || !['number', 'string'].includes(typeof value) ||
      !Number.isFinite(Number(value)) || Number(value) < minimum || Number(value) > 1e12)
    throw securityError('INVALID_REQUEST', `Enter a valid ${label}.`);
}

function validateAndEscape(body) {
  const item = body.item || {};
  if (typeof item !== 'object' || Array.isArray(item)) throw securityError('INVALID_REQUEST', 'Invalid record.');
  const positives = { addFeedCycle: ['quantityKg'], addExpense: ['amount'], addPurchaseOrder: ['quantity'], addHarvest: ['weightKg'] };
  (positives[body.action] || []).forEach((field) => finiteNumber(item[field], 0.000001, field, true));
  ['stockQty', 'purchaseQty', 'minThreshold', 'costPerUnit', 'unitPrice', 'shippingFee', 'taxRate',
    'fishCount', 'fishWeight', 'pricePerKg', 'harvestCost', 'nurseryWeight', 'nurseryFishCount',
    'pondAWeight', 'pondAQty', 'pondBWeight', 'pondBQty'].forEach((field) => finiteNumber(item[field], 0, field, false));
  if (body.action === 'updateStock') {
    finiteNumber(body.currentStock, 0, 'stock quantity', true);
    finiteNumber(body.expectedStock, 0, 'previous stock quantity', true);
  }
  if (body.action === 'addPurchaseOrder') {
    finiteNumber(item.unitPrice, 0, 'unit price', true);
    item.totalAmount = Number((Number(item.quantity) * Number(item.unitPrice) * (1 + Number(item.taxRate || 0) / 100) + Number(item.shippingFee || 0)).toFixed(2));
  }
  // Prevent Sheets from interpreting user-supplied text as formulas.
  const escape = (value, depth) => {
    if (depth > 5) throw securityError('INVALID_REQUEST', 'Record is too complex.');
    if (typeof value === 'string') {
      if (value.length > 10000) throw securityError('INVALID_REQUEST', 'Text is too long.');
      return /^[\s\u0000-\u001f]*[=+@-]/.test(value) ? `'${value}` : value;
    }
    if (Array.isArray(value)) return value.map((entry) => escape(entry, depth + 1));
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, escape(entry, depth + 1)]));
    return value;
  };
  body.item = escape(item, 0);
}

function validateUpload(body) {
  const allowed = ['application/pdf', 'image/jpeg', 'image/png', 'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];
  if (!allowed.includes(body.mimeType) || typeof body.data !== 'string' || !body.data || body.data.length > Math.ceil(MAX_ATTACHMENT_BYTES * 4 / 3) + 4)
    throw securityError('INVALID_REQUEST', 'Use a supported file of 10 MB or smaller.');
  const bytes = Utilities.base64Decode(body.data).map((byte) => byte & 255);
  const signatures = {
    'application/pdf': [37, 80, 68, 70, 45], 'image/jpeg': [255, 216, 255],
    'image/png': [137, 80, 78, 71, 13, 10, 26, 10],
    'application/vnd.ms-excel': [208, 207, 17, 224, 161, 177, 26, 225],
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': [80, 75, 3, 4],
  };
  if (bytes.length > MAX_ATTACHMENT_BYTES || !signatures[body.mimeType].every((byte, index) => bytes[index] === byte))
    throw securityError('INVALID_REQUEST', 'The file content does not match its type.');
}

function inventoryChange(body) {
  let sku;
  let name;
  let delta;
  if (body.action === 'addFeedCycle') {
    sku = body.item.feedSku;
    name = body.item.feedItem;
    delta = -Number(body.item.quantityKg);
  } else if (body.action === 'addPurchaseOrder' && body.item.status === 'Received' && !['Fish Species', 'Fish Buy'].includes(body.item.purchaseType)) {
    sku = body.item.itemSku;
    name = body.item.itemName;
    delta = Number(body.item.quantity);
  } else if (body.action === 'updateStock') {
    sku = body.sku;
    name = body.itemName;
  } else return null;
  const sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName('Inventory');
  const rows = sheet.getDataRange().getDisplayValues();
  const headers = rows[0] || [];
  const skuColumn = headers.indexOf('SKU Code');
  const nameColumn = headers.indexOf('Item Name');
  const stockColumn = headers.indexOf('Current Stock');
  const index = rows.findIndex((row, i) => i > 0 && (sku ? row[skuColumn] === sku : row[nameColumn] === name));
  if (index < 0 || stockColumn < 0) {
    // New catalog purchases are handled by the existing inventory flow.
    if (body.action === 'addPurchaseOrder') return { newItem: true };
    throw securityError('INVALID_REQUEST', 'Inventory item not found. Refresh and select a feed item.');
  }
  const previous = Number(String(rows[index][stockColumn]).replace(/,/g, ''));
  if (!Number.isFinite(previous)) throw securityError('INVALID_REQUEST', 'Inventory stock needs correction.');
  if (body.action === 'updateStock' && previous !== Number(body.expectedStock))
    throw securityError('CONFLICT', 'Stock changed on another device. Refresh before saving.');
  const next = delta === undefined ? Number(body.currentStock) : previous + delta;
  if (next < 0) throw securityError('CONFLICT', 'Not enough feed stock. Refresh and check the quantity.');
  return { range: sheet.getRange(index + 1, stockColumn + 1), previous, next };
}

function requestLedger(actor, body) {
  if (typeof body.requestId !== 'string' || !/^[a-zA-Z0-9-]{16,80}$/.test(body.requestId))
    throw securityError('INVALID_REQUEST', 'A unique submission reference is required.');
  const spreadsheet = SpreadsheetApp.openById(SPREADSHEET_ID);
  let sheet = spreadsheet.getSheetByName('_Security Requests');
  if (!sheet) {
    sheet = spreadsheet.insertSheet('_Security Requests');
    sheet.appendRow(['Key', 'Digest', 'Status', 'Result', 'Timestamp', 'Actor', 'Action']);
    sheet.hideSheet();
  }
  const key = `${actor.id}:${body.requestId}`;
  const copy = { ...body };
  delete copy.accessToken;
  const digest = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, JSON.stringify(copy)));
  const rows = sheet.getDataRange().getValues();
  const index = rows.findIndex((row) => row[0] === key);
  if (index >= 0) {
    if (rows[index][1] !== digest) throw securityError('CONFLICT', 'Submission reference was already used for different data.');
    if (rows[index][2] !== 'DONE') throw securityError('CONFLICT', 'This submission needs review. Refresh and contact the farm owner before retrying.');
    return { cached: JSON.parse(rows[index][3]) };
  }
  sheet.appendRow([key, digest, 'PENDING', '', new Date(), actor.id, body.action]);
  return { sheet, row: sheet.getLastRow() };
}

function assertUniqueRecord(body) {
  const definitions = {
    addExpense: ['Farm Expenses & Maintenance', 'Expense No', body.item.expenseNo || body.item.id],
    addPurchaseOrder: ['Purchase Order', 'Unique No', body.item.uniqueNo || body.item.id],
    addHarvest: ['Harvesting', 'Sale No', body.item.saleNo || body.item.id],
    addFishLifecycleCycle: ['Fish Lifecycle', 'Cycle', body.item.id],
    add: ['Inventory', 'SKU Code', body.item.sku],
  };
  const definition = definitions[body.action];
  if (!definition || !definition[2]) return;
  const sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(definition[0]);
  if (!sheet) return;
  const rows = sheet.getDataRange().getDisplayValues();
  const headerIndex = rows.findIndex((row) => row.includes(definition[1]));
  if (headerIndex < 0) return;
  const column = rows[headerIndex].indexOf(definition[1]);
  if (rows.slice(headerIndex + 1).some((row) => row[column] === String(definition[2])))
    throw securityError('CONFLICT', 'This record reference already exists. Refresh and check the saved records before creating another.');
}

function purchaseFishCycle(body) {
  if (body.action !== 'addPurchaseOrder' || body.item.purchaseType !== 'Fish Species') return null;
  const sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName('Fish Lifecycle');
  if (!sheet) throw securityError('SAVE_FAILED', 'Purchase saved, but Fish Lifecycle sheet is missing. Contact the farm owner before retrying.');
  const highest = sheet.getDataRange().getDisplayValues().reduce((max, row) => {
    const match = String(row[1] || '').match(/^Cycle\s*-\s*(\d+)$/i);
    return Math.max(max, match ? Number(match[1]) : 0);
  }, 0);
  const cycle = {
    id: `Cycle - ${String(highest + 1).padStart(3, '0')}`,
    fishName: body.item.fishName, status: 'nursery-pending', stage: 'Fry (Nursery)',
    nurseryDate: body.item.date || new Date().toISOString().slice(0, 10),
    nurseryWeight: Number(body.item.fishWeight || body.item.quantity),
    nurseryFishCount: Number(body.item.fishCount || 0),
    pondADate: '', pondAWeight: 0, pondBDate: '', pondBWeight: 0,
  };
  const saved = processWrite({ postData: { contents: JSON.stringify({ action: 'addFishLifecycleCycle', item: cycle }) } });
  if (!saved.ok) throw securityError('SAVE_FAILED', 'Purchase saved, but the fish cycle needs review. Contact the farm owner before retrying.');
  return cycle;
}

function doPost(e) {
  let lock;
  let ledger;
  try {
    if (!e || !e.postData || typeof e.postData.contents !== 'string' || e.postData.contents.length > 14500000)
      throw securityError('INVALID_REQUEST', 'Invalid or oversized request.');
    const body = JSON.parse(e.postData.contents);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw securityError('INVALID_REQUEST', 'Invalid request.');
    const actor = authenticateRequest(body);
    authorizeAction(body, actor);
    // Login has no stock/ledger changes and does not need the spreadsheet write lock.
    if (body.action === 'session') return sendJson({ ok: true, userId: actor.id, role: actor.role });
    lock = LockService.getScriptLock();
    if (!lock.tryLock(10000)) throw securityError('BUSY', 'Another update is in progress. Please try again shortly.');
    const cache = CacheService.getScriptCache();
    const rateKey = `rate:${actor.id}:${Math.floor(Date.now() / 60000)}`;
    const count = Number(cache.get(rateKey) || 0);
    if (count >= 180) throw securityError('RATE_LIMIT', 'Too many requests. Please wait a minute.');
    cache.put(rateKey, String(count + 1), 120);
    if (body.action === 'list') {
      lock.releaseLock(); lock = null;
      return sendJson(listRows({ parameter: body }));
    }
    validateAndEscape(body);
    if (body.action === 'uploadAttachment') validateUpload(body);
    ledger = requestLedger(actor, body);
    if (ledger.cached) return sendJson(ledger.cached);
    assertUniqueRecord(body);
    const stock = inventoryChange(body);
    if (stock && stock.range && body.action !== 'updateStock') stock.range.setValue(stock.next);
    let result;
    try {
      result = processWrite({ postData: { contents: JSON.stringify(body) } });
      if (!result.ok) throw securityError('SAVE_FAILED', result.error);
    } catch (error) {
      if (stock && stock.range && body.action !== 'updateStock') stock.range.setValue(stock.previous);
      throw error;
    }
    if (stock && stock.newItem) {
      const inventoryResult = processWrite({ postData: { contents: JSON.stringify({
        action: 'add', sheet: 'Inventory', item: {
          name: body.item.itemName, category: body.item.category || body.item.purchaseType,
          sku: body.item.itemSku || `AUTO-${body.requestId}`, stockQty: Number(body.item.quantity),
          purchaseQty: Number(body.item.quantity), unit: body.item.unit,
          costPerUnit: Number(body.item.unitPrice), supplier: body.item.supplier,
          supplierPhone: body.item.supplierMobile, minThreshold: 0,
        },
      }) } });
      if (!inventoryResult.ok) throw securityError('SAVE_FAILED', 'Purchase saved but inventory needs review. Contact the farm owner before retrying.');
      result.currentStock = Number(body.item.quantity);
    } else if (stock) result.currentStock = stock.next;
    const lifecycleCycle = purchaseFishCycle(body);
    if (lifecycleCycle) result.lifecycleCycle = lifecycleCycle;
    ledger.sheet.getRange(ledger.row, 3, 1, 2).setValues([['DONE', JSON.stringify(result)]]);
    SpreadsheetApp.flush();
    return sendJson(result);
  } catch (error) {
    if (ledger && ledger.sheet) ledger.sheet.getRange(ledger.row, 3).setValue('REVIEW');
    const known = Boolean(error.code);
    return sendJson({ ok: false, code: known ? error.code : 'UNAVAILABLE',
      error: known ? error.message : 'The request could not be completed. Please refresh and check before retrying.' });
  } finally { if (lock) lock.releaseLock(); }
}
