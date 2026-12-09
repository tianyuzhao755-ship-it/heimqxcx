'use strict';

const os = require('os');

const PRODUCTION_DOMAIN = String(process.env.PRODUCTION_DOMAIN || 'heimq.cn').trim().toLowerCase();
const FRONTEND_PORT = String(process.env.FRONTEND_PORT || 8080).replace(/\D/g, '') || '8080';
const BACKEND_PORT = String(process.env.BACKEND_PORT || process.env.PORT || 3457).replace(/\D/g, '') || '3457';
const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || `http://localhost:${FRONTEND_PORT}`).replace(/\/$/, '');
const DEFAULT_ADMIN_BASE_PATH = '/mq-staff';

function normalizeAdminBasePath(raw) {
  let p = String(raw || DEFAULT_ADMIN_BASE_PATH).trim();
  if (!p.startsWith('/')) p = `/${p}`;
  p = p.replace(/\/+$/, '');
  if (!p || p === '/') return DEFAULT_ADMIN_BASE_PATH;
  return p;
}

const ADMIN_BASE_PATH = normalizeAdminBasePath(process.env.ADMIN_BASE_PATH);

function getAdminShellUrl(hash = 'member-manage') {
  const h = String(hash || 'member-manage').replace(/^#/, '');
  return `${PUBLIC_BASE_URL}${ADMIN_BASE_PATH}/admin-shell.html#${h}`;
}

function isIpv4Host(host) {
  return /^(\d{1,3}\.){3}\d{1,3}$/.test(String(host || ''));
}

function isLocalHostName(host) {
  const h = String(host || '').toLowerCase();
  return !h || h === 'localhost' || h === '127.0.0.1' || h === '[::1]';
}

function isProductionDomainHost(host) {
  if (!PRODUCTION_DOMAIN) return false;
  const h = String(host || '').toLowerCase();
  return h === PRODUCTION_DOMAIN || h === `www.${PRODUCTION_DOMAIN}`;
}

function getRequestHostName(req) {
  if (!req?.headers) return '';
  const raw = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  return raw.split(':')[0].toLowerCase();
}

function requestProto(req) {
  if (req?.secure) return 'https';
  const xf = String(req?.headers?.['x-forwarded-proto'] || '').split(',')[0].trim();
  return xf === 'https' ? 'https' : 'http';
}

function getRequestBaseUrl(req) {
  if (req?.headers) {
    const forwardedHost = req.headers['x-forwarded-host'];
    if (forwardedHost) {
      const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
      return `${proto}://${String(forwardedHost).split(',')[0].trim()}`.replace(/\/$/, '');
    }
    const host = req.headers.host;
    if (host) {
      const proto = req.secure ? 'https' : 'http';
      return `${proto}://${host}`.replace(/\/$/, '');
    }
  }
  return PUBLIC_BASE_URL;
}

function getLanIp() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) return net.address;
    }
  }
  return '';
}

function canonicalProductionBase() {
  return PRODUCTION_DOMAIN ? `https://${PRODUCTION_DOMAIN}` : '';
}

/** 浏览器链接应走前端端口（8080），勿暴露 backend 内部端口（3457） */
function normalizeBrowserBaseUrl(base) {
  const raw = String(base || '').trim().replace(/\/$/, '');
  if (!raw) return raw;
  try {
    const u = new URL(raw);
    if (u.port === BACKEND_PORT) {
      u.port = FRONTEND_PORT;
      return u.origin;
    }
    if (!u.port && u.protocol === 'http:' && BACKEND_PORT === '80') {
      return u.origin;
    }
  } catch (_) {
    return raw.replace(new RegExp(`:${BACKEND_PORT}(?=/|$)`), `:${FRONTEND_PORT}`);
  }
  return raw;
}

/**
 * Browser-facing base URL for register/edit links, QR codes, and absolute asset URLs.
 * Dev/local requests follow the current Host; production domain requests use HTTPS canonical URL.
 */
function resolvePublicBaseUrl(req) {
  const reqHost = getRequestHostName(req);

  if (isProductionDomainHost(reqHost)) {
    return canonicalProductionBase();
  }

  if (reqHost && !isProductionDomainHost(reqHost)) {
    const proto = requestProto(req);
    const hostHeader = String(req?.headers?.host || '').trim();
    const forwardedHost = String(req?.headers?.['x-forwarded-host'] || '').split(',')[0].trim();
    const browserHost = forwardedHost || hostHeader;
    if (browserHost && /:\d+$/.test(browserHost)) {
      return normalizeBrowserBaseUrl(`${proto}://${browserHost}`);
    }
    if (isLocalHostName(reqHost)) {
      const hostHeader = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || '')
        .split(',')[0]
        .trim();
      if (hostHeader) {
        const proto = requestProto(req);
        return normalizeBrowserBaseUrl(`${proto}://${hostHeader}`);
      }
      return `http://localhost:${FRONTEND_PORT}`;
    }
    if (isIpv4Host(reqHost) || reqHost.includes('.')) {
      return normalizeBrowserBaseUrl(`${proto}://${reqHost}:${FRONTEND_PORT}`);
    }
    if (browserHost) {
      return normalizeBrowserBaseUrl(`${proto}://${browserHost}`);
    }
  }

  const lan = getLanIp();
  if (lan) {
    return `http://${lan}:${FRONTEND_PORT}`;
  }

  const env = String(process.env.PUBLIC_BASE_URL || '').trim().replace(/\/$/, '');
  if (env && !/localhost|127\.0\.0\.1|\[::1\]/i.test(env)) {
    return normalizeBrowserBaseUrl(env);
  }

  return normalizeBrowserBaseUrl(getRequestBaseUrl(req) || PUBLIC_BASE_URL);
}

module.exports = {
  PRODUCTION_DOMAIN,
  PUBLIC_BASE_URL,
  ADMIN_BASE_PATH,
  FRONTEND_PORT,
  normalizeAdminBasePath,
  getAdminShellUrl,
  resolvePublicBaseUrl,
  getRequestBaseUrl,
  getLanIp,
  canonicalProductionBase,
  isProductionDomainHost,
};
