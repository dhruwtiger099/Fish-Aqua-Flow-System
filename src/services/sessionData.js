// Only app data is cleared; unrelated browser settings and auth-provider keys remain intact.
export const FARM_DATA_KEYS = [
  'ponds',
  'inventory',
  'purchases',
  'feeding_logs',
  'sales',
  'expenses',
  'fish_cycles',
  'sale_payments',
].map((name) => `aquaflow_${name}`);

let sessionGeneration = 0;
export const currentSessionGeneration = () => sessionGeneration;

export function clearFarmData(storage = localStorage) {
  sessionGeneration += 1;
  FARM_DATA_KEYS.forEach((key) => storage.removeItem(key));
  storage.removeItem('aquaflow_cache_owner');
}

export function bindFarmCache(userId, storage = localStorage, allowLegacy = false) {
  if (!userId) throw new Error('Verified account required');
  const previous = storage.getItem('aquaflow_cache_owner');
  if ((previous && previous !== userId) || (!previous && !allowLegacy)) clearFarmData(storage);
  // Only a backend-approved admin may retain this installation's old unowned cache.
  storage.setItem('aquaflow_cache_owner', userId);
}
