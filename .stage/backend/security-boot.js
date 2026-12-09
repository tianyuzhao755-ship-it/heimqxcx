/**
 * 生产环境启动前安全检查（不改变业务逻辑，仅阻止不安全配置启动）
 */
function isProduction() {
  return String(process.env.NODE_ENV || '').toLowerCase() === 'production';
}

function assertProductionSecrets() {
  if (!isProduction()) return;

  const missing = [];
  const jwt = String(process.env.JWT_SECRET || process.env.MEMBER_JWT_SECRET || '').trim();
  const adminJwt = String(
    process.env.ADMIN_JWT_SECRET || process.env.JWT_SECRET || process.env.MEMBER_JWT_SECRET || ''
  ).trim();

  if (!jwt) missing.push('JWT_SECRET（或 MEMBER_JWT_SECRET）');
  if (!adminJwt) missing.push('ADMIN_JWT_SECRET（或 JWT_SECRET）');

  if (missing.length) {
    console.error('[security] 生产环境禁止启动：未配置以下密钥');
    missing.forEach((m) => console.error(`  - ${m}`));
    process.exit(1);
  }

  const disableDefaultPin = process.env.DISABLE_DEFAULT_ADMIN_PIN === '1'
    || process.env.DISABLE_DEFAULT_ADMIN_PIN === 'true';
  if (!disableDefaultPin) {
    console.warn('[security] 建议生产环境设置 DISABLE_DEFAULT_ADMIN_PIN=1 并配置 ADMIN_PASSWORD');
  }

  const devJwtFallback = 'meiqiu-dev-jwt-secret-change-me';
  const devAdminFallback = 'meiqiu-dev-admin-jwt-change-me';
  if (jwt === devJwtFallback || adminJwt === devAdminFallback) {
    console.error('[security] 生产环境禁止使用开发默认 JWT 密钥');
    process.exit(1);
  }
}

module.exports = { assertProductionSecrets, isProduction };
