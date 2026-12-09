/**
 * Express 通用中间件：CORS 白名单 + 404 + 全局错误处理
 * 未设置 CORS_ALLOWED_ORIGINS 时保持与原先 cors() 全开一致（向后兼容）
 */
function parseCorsOrigins() {
  const raw = String(process.env.CORS_ALLOWED_ORIGINS || '').trim();
  if (!raw) return null;
  return raw.split(',').map((s) => s.trim()).filter(Boolean);
}

function createCorsMiddleware() {
  const cors = require('cors');
  const allowed = parseCorsOrigins();
  if (!allowed) {
    return cors();
  }
  const set = new Set(allowed);
  if (set.has('*')) {
    return cors();
  }
  return cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      if (set.has(origin)) return callback(null, true);
      return callback(null, false);
    },
    credentials: true,
  });
}

function notFoundHandler(req, res, next) {
  if (!String(req.path || '').startsWith('/api')) {
    return next();
  }
  res.status(404).json({ error: '接口不存在', code: 'NOT_FOUND' });
}

function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }
  const status = Number(err.status || err.statusCode) || 500;
  const code = err.code || (status >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR');
  let message = err.message || '请求失败';
  if (status >= 500) {
    console.error('[api-error]', req.method, req.path, err);
    message = '服务器内部错误';
  }
  res.status(status).json({ error: message, code });
}

function registerFallbacks(app) {
  app.use(notFoundHandler);
  app.use(errorHandler);
}

module.exports = {
  createCorsMiddleware,
  notFoundHandler,
  errorHandler,
  registerFallbacks,
};
