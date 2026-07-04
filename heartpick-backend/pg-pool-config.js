'use strict';

/** Normalize postgres:// to postgresql:// for URL parsing. */
function normalizeDatabaseUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  return s.replace(/^postgres:\/\//i, 'postgresql://');
}

/**
 * Build pg Pool/Client options from DATABASE_URL with password always a string.
 * Avoids SCRAM errors when connection-string parsing yields a non-string password.
 */
function getPgPoolOptions(extra = {}) {
  const connectionString = normalizeDatabaseUrl(process.env.DATABASE_URL);
  if (!connectionString) {
    return { ...extra };
  }

  try {
    const url = new URL(connectionString);
    const password =
      url.password === '' ? '' : String(decodeURIComponent(url.password));
    const user = url.username ? decodeURIComponent(url.username) : '';
    const dbPath = url.pathname ? url.pathname.replace(/^\//, '') : '';
    const database = dbPath ? decodeURIComponent(dbPath) : '';

    return {
      host: url.hostname || 'localhost',
      port: url.port ? parseInt(url.port, 10) : 5432,
      user,
      password,
      database,
      ...extra,
    };
  } catch {
    return { connectionString, ...extra };
  }
}

module.exports = { getPgPoolOptions, normalizeDatabaseUrl };
