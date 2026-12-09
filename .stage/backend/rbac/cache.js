/**
 * RBAC 权限缓存 — 减少 DB 查询
 */
const TTL_MS = Math.max(30_000, parseInt(process.env.RBAC_CACHE_TTL_MS, 10) || 120_000);

/** @type {Map<string, { expires: number, codes: string[], roles: object[] }>} */
const adminCache = new Map();
/** @type {{ expires: number, tree: object[]|null, flat: object[]|null } | null} */
let catalogCache = null;

function now() {
  return Date.now();
}

function getAdminCache(adminId) {
  const key = String(adminId || '').trim();
  if (!key) return null;
  const hit = adminCache.get(key);
  if (!hit || hit.expires < now()) {
    adminCache.delete(key);
    return null;
  }
  return hit;
}

function setAdminCache(adminId, data) {
  const key = String(adminId || '').trim();
  if (!key) return;
  adminCache.set(key, { ...data, expires: now() + TTL_MS });
}

function invalidateAdmin(adminId) {
  adminCache.delete(String(adminId || '').trim());
}

function invalidateAllAdmins() {
  adminCache.clear();
}

function getCatalogCache() {
  if (!catalogCache || catalogCache.expires < now()) {
    catalogCache = null;
    return null;
  }
  return catalogCache;
}

function setCatalogCache(data) {
  catalogCache = { ...data, expires: now() + TTL_MS * 2 };
}

function invalidateCatalog() {
  catalogCache = null;
}

function invalidateAll() {
  invalidateAllAdmins();
  invalidateCatalog();
}

module.exports = {
  TTL_MS,
  getAdminCache,
  setAdminCache,
  invalidateAdmin,
  invalidateAllAdmins,
  getCatalogCache,
  setCatalogCache,
  invalidateCatalog,
  invalidateAll,
};
