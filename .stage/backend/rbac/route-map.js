/**
 * 后台路由 → 权限码映射（配置化，避免散落 if/else）
 * 匹配顺序：精确路径 > 前缀规则 > 方法默认
 */
const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** @type {Array<{ methods?: string[], pattern: RegExp, permission: string, writePermission?: string }>} */
const ROUTE_RULES = [
  // 系统 / RBAC
  { pattern: /^\/api\/manage\/rbac\/roles(?:\/|$)/, permission: 'system:role:view', writePermission: 'system:role:update' },
  { pattern: /^\/api\/manage\/rbac\/permissions(?:\/|$)/, permission: 'system:permission:view', writePermission: 'system:permission:update' },
  { pattern: /^\/api\/manage\/admin-users\/picker$/, permission: 'system:user:view' },
  { pattern: /^\/api\/manage\/admin-users(?:\/|$)/, permission: 'system:user:view', writePermission: 'system:user:update' },
  { pattern: /^\/api\/manage\/admin-permissions\/catalog$/, permission: 'system:permission:view' },
  { pattern: /^\/api\/manage\/security\/audit-log$/, permission: 'system:audit:view' },
  { pattern: /^\/api\/manage\/security\/overview$/, permission: 'system:security:edit' },
  { pattern: /^\/api\/manage\/security\/change-pin$/, methods: ['POST'], permission: 'system:security:edit' },
  { pattern: /^\/api\/manage\/security\/status$/, permission: 'system:params:view' },

  // 周五专场（API 路径仍为 tuesday-match）
  { pattern: /^\/api\/manage\/tuesday-match\//, permission: 'match:view', writePermission: 'match:edit' },
  { pattern: /^\/api\/manage\/tuesday-match$/, permission: 'match:view', writePermission: 'match:edit' },

  // 会员管理
  { pattern: /^\/api\/manage\/members\/export$/, permission: 'member:export' },
  { pattern: /^\/api\/manage\/members\/import$/, methods: ['POST'], permission: 'member:import' },
  { pattern: /^\/api\/manage\/members\/quick$/, methods: ['POST'], permission: 'member:create' },
  { pattern: /^\/api\/manage\/members\/[^/]+\/purge$/, methods: ['POST'], permission: 'member:purge' },
  { pattern: /^\/api\/manage\/members\/[^/]+\/profile-review$/, methods: ['PATCH'], permission: 'member:review' },
  { pattern: /^\/api\/manage\/members\/[^/]+\/profile-edit-link$/, methods: ['POST'], permission: 'member:update' },
  { pattern: /^\/api\/manage\/members\/register\/gate$/, permission: 'member:register_link', writePermission: 'member:register_link' },
  { pattern: /^\/api\/manage\/members\/verify-by-phone$/, methods: ['POST'], permission: 'member:verify:edit' },
  { pattern: /^\/api\/manage\/members(?:\/|$)/, permission: 'member:view', writePermission: 'member:update' },
  { pattern: /^\/api\/manage\/verifications(?:\/|$)/, permission: 'member:verify:view', writePermission: 'member:verify:edit' },
  { pattern: /^\/api\/manage\/assessment-interests(?:\/|$)/, permission: 'member:assessment:view', writePermission: 'member:assessment:edit' },
  { pattern: /^\/api\/members(?:\/|$)/, permission: 'member:view', writePermission: 'member:update' },

  // 活动 / 运营
  { pattern: /^\/api\/manage\/social-activities(?:\/|$)/, permission: 'ops:activity:view', writePermission: 'ops:activity:edit' },
  { pattern: /^\/api\/manage\/social-activity-hosts(?:\/|$)/, permission: 'ops:activity:view', writePermission: 'ops:activity:edit' },
  { pattern: /^\/api\/manage\/social(?:\/|$)/, permission: 'ops:activity:view', writePermission: 'ops:activity:edit' },

  // 心动互选
  { pattern: /^\/api\/events\/config$/, methods: ['PUT'], permission: 'heartpick:edit' },
  { pattern: /^\/api\/events\/status$/, methods: ['PUT', 'POST'], permission: 'heartpick:edit' },
  { pattern: /^\/api\/events\/number-presets$/, methods: ['PUT'], permission: 'heartpick:edit' },
  { pattern: /^\/api\/submissions(?:\/|$)/, permission: 'heartpick:view', writePermission: 'heartpick:edit' },
  { pattern: /^\/api\/manage\/heartpick(?:\/|$)/, permission: 'heartpick:history:view' },

  // AI / Copilot
  { pattern: /^\/api\/manage\/copilot(?:\/|$)/, permission: 'ai:view', writePermission: 'ai:generate' },
  { pattern: /^\/api\/manage\/match-cases(?:\/|$)/, permission: 'ai:view', writePermission: 'ai:learn' },
  { pattern: /^\/api\/manage\/app-suggestions(?:\/|$)/, permission: 'ai:view', writePermission: 'ai:generate' },

  // 统计 / 导航
  { pattern: /^\/api\/manage\/stats$/, permission: 'member:view' },
  { pattern: /^\/api\/manage\/nav-badges$/, permission: 'nav:member' },
  { pattern: /^\/api\/manage\/member-system$/, permission: 'member:tier', writePermission: 'member:tier' },
  { pattern: /^\/api\/manage\/member-tiers$/, permission: 'member:tier', writePermission: 'member:tier' },

  // Coal app users (后台)
  { pattern: /^\/api\/admin\/users(?:\/|$)/, permission: 'system:user:view', writePermission: 'system:user:update' },

  // 认证会话 — 仅需登录
  { pattern: /^\/api\/auth\/admin\/(session|change-password)$/, permission: null },
];

function normalizePath(path) {
  const p = String(path || '').split('?')[0];
  if (p.length > 1 && p.endsWith('/')) return p.slice(0, -1);
  return p;
}

function matchRoutePermission(method, path) {
  const m = String(method || 'GET').toUpperCase();
  const p = normalizePath(path);
  for (const rule of ROUTE_RULES) {
    if (rule.methods && !rule.methods.includes(m)) continue;
    if (!rule.pattern.test(p)) continue;
    if (rule.permission === null) return null;
    if (WRITE_METHODS.has(m) && rule.writePermission) return rule.writePermission;
    return rule.permission;
  }
  return undefined;
}

module.exports = {
  ROUTE_RULES,
  matchRoutePermission,
};
