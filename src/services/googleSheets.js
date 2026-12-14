import { getAccessToken } from './auth';
import { currentSessionGeneration } from './sessionData';

const SHEETS_ENDPOINT = import.meta.env.VITE_GOOGLE_SHEETS_WEB_APP_URL;
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

export const isSheetsConfigured = Boolean(SHEETS_ENDPOINT);

let protocolCheck;
async function requireSecureBackend() {
  if (!protocolCheck)
    protocolCheck = (async () => {
      const url = new URL(SHEETS_ENDPOINT);
      url.searchParams.set('action', 'securityStatus');
      const response = await fetch(url, {
        cache: 'no-store',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const data = await response.json();
      if (!response.ok || data.securityVersion !== 2)
        throw new Error('The farm data service needs its security update. Contact the farm owner.');
    })().catch((error) => {
      protocolCheck = null;
      throw error;
    });
  return protocolCheck;
}

async function request(params, options = {}) {
  if (!SHEETS_ENDPOINT) return null;
  const generation = currentSessionGeneration();
  const accessToken = await getAccessToken();
  await requireSecureBackend();
  const payload = { ...params, accessToken };
  const attempts = params.action === 'list' ? 2 : 1;
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(SHEETS_ENDPOINT, {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
        signal: controller.signal,
        cache: 'no-store',
      });
      if (!response.ok) throw new Error('Data service is temporarily unavailable');
      const data = await response.json();
      if (generation !== currentSessionGeneration()) {
        const error = new Error(
          'Your session changed. Sign in and check the record before retrying.',
        );
        error.code = 'SESSION_CHANGED';
        throw error;
      }
      if (!data.ok) {
        if (data.code === 'UNAUTHORIZED') window.dispatchEvent(new Event('aquaflow-auth-expired'));
        const error = new Error(data.error || 'Data request failed');
        error.code = data.code;
        throw error;
      }
      return data;
    } catch (error) {
      lastError = error;
      if (error.code || attempt + 1 >= attempts) break;
      await new Promise((resolve) => window.setTimeout(resolve, 250));
    } finally {
      window.clearTimeout(timeoutId);
    }
  }
  throw lastError || new Error('Data request failed');
}

export async function fetchSheetFromSheet(sheetName, limit) {
  // Keep the existing All option without bypassing the server's per-request cap.
  if (!limit || limit >= 999999) {
    let offset = 0;
    let result;
    const rows = [];
    do {
      result = await request({
        action: 'list',
        sheet: sheetName,
        mode: 'page',
        limit: 500,
        offset,
      });
      if (!result) return null;
      rows.push(...result.rows);
      offset += result.rows.length;
    } while (offset < result.totalRows && result.rows.length);
    return { ...result, rows };
  }
  return request({ action: 'list', sheet: sheetName, limit: Math.min(limit, 500) });
}

export function fetchInventoryFromSheet(limit) {
  return fetchSheetFromSheet('Inventory', limit);
}
export function fetchPurchaseOrdersFromSheet(limit) {
  return fetchSheetFromSheet('Purchase Order', limit);
}
export function fetchMasterFromSheet() {
  return fetchSheetFromSheet('Master');
}

function postSheet(action, sheet, item) {
  return request({ action, sheet, item, requestId: item.submissionId || crypto.randomUUID() });
}

export async function fetchFarmAccess() {
  if (!SHEETS_ENDPOINT) return null;
  return request({ action: 'session' });
}

export function addInventoryToSheet(item) {
  return postSheet('add', 'Inventory', item);
}
export function addFeedCycleToSheet(item) {
  return postSheet('addFeedCycle', 'Feed Cycle', item);
}
export function addFishLifecycleCycleToSheet(item) {
  return postSheet('addFishLifecycleCycle', 'Fish Lifecycle', item);
}
export function addPurchaseOrderToSheet(item) {
  return postSheet('addPurchaseOrder', 'Purchase Order', item);
}
export function addExpenseToSheet(item) {
  return postSheet('addExpense', 'Farm Expenses & Maintenance', item);
}
export function addHarvestToSheet(item) {
  return postSheet('addHarvest', 'Harvesting', item);
}
export function updateFishLifecycleCycleOnSheet(cycle) {
  return postSheet('updateFishLifecycleCycle', 'Fish Lifecycle', cycle);
}

export function updateInventoryStock(item, currentStock) {
  return request({
    action: 'updateStock',
    sheet: 'Inventory',
    sku: item.sku,
    itemName: item.name,
    currentStock,
    expectedStock: Number(item.stockQty),
    requestId: crypto.randomUUID(),
  });
}

export async function uploadInvoiceAttachment(file) {
  if (!SHEETS_ENDPOINT || !file) return null;
  if (file.size > MAX_ATTACHMENT_BYTES) throw new Error('Attachment must be 10 MB or smaller');
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Attachment could not be read'));
    reader.readAsDataURL(file);
  });
  return request({
    action: 'uploadAttachment',
    requestId: crypto.randomUUID(),
    fileName: file.name,
    mimeType: file.type,
    data: String(dataUrl).split(',')[1],
  });
}
