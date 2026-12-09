/**
 * RBAC 权限树配置 — 模块 → 菜单 → 功能
 * 新增菜单/功能只需在此追加，init 会自动同步到 rbac_permissions 表
 */
const PERMISSION_TREE = Object.freeze([
  {
    code: 'member',
    name: '会员中心',
    type: 'module',
    sort: 100,
    children: [
      {
        code: 'member:manage',
        name: '会员管理',
        type: 'menu',
        sort: 10,
        children: [
          { code: 'member:view', name: '查看', type: 'action', sort: 1 },
          { code: 'member:create', name: '新增', type: 'action', sort: 2 },
          { code: 'member:update', name: '编辑', type: 'action', sort: 3 },
          { code: 'member:delete', name: '删除', type: 'action', sort: 4 },
          { code: 'member:export', name: '导出', type: 'action', sort: 5 },
          { code: 'member:import', name: '导入', type: 'action', sort: 6 },
          { code: 'member:detail', name: '查看详情', type: 'action', sort: 7 },
          { code: 'member:contact', name: '查看联系方式', type: 'action', sort: 8 },
          { code: 'member:status', name: '修改状态', type: 'action', sort: 9 },
          { code: 'member:follow', name: '跟进记录', type: 'action', sort: 10 },
          { code: 'member:review', name: '资料审核', type: 'action', sort: 11 },
          { code: 'member:tier', name: '会员等级', type: 'action', sort: 12 },
          { code: 'member:dates', name: '派对管理', type: 'action', sort: 13 },
          { code: 'member:match', name: '匹配推荐', type: 'action', sort: 14 },
          { code: 'member:photos', name: '照片管理', type: 'action', sort: 15 },
          { code: 'member:register_link', name: '登记链接', type: 'action', sort: 16 },
          { code: 'member:purge', name: '永久删除', type: 'action', sort: 17 },
        ],
      },
      {
        code: 'member:verify',
        name: '现场验码',
        type: 'menu',
        sort: 20,
        children: [
          { code: 'member:verify:view', name: '查看', type: 'action', sort: 1 },
          { code: 'member:verify:edit', name: '验码操作', type: 'action', sort: 2 },
        ],
      },
      {
        code: 'member:assessment',
        name: '测评意向',
        type: 'menu',
        sort: 30,
        children: [
          { code: 'member:assessment:view', name: '查看', type: 'action', sort: 1 },
          { code: 'member:assessment:edit', name: '处理意向', type: 'action', sort: 2 },
        ],
      },
    ],
  },
  {
    code: 'match',
    name: '周五专场',
    type: 'module',
    sort: 200,
    children: [
      {
        code: 'match:tuesday',
        name: '周五专场',
        type: 'menu',
        sort: 10,
        children: [
          { code: 'match:view', name: '查看匹配', type: 'action', sort: 1 },
          { code: 'match:manual', name: '手动匹配', type: 'action', sort: 2 },
          { code: 'match:ai', name: 'AI推荐', type: 'action', sort: 3 },
          { code: 'match:edit', name: '修改结果', type: 'action', sort: 4 },
          { code: 'match:lock', name: '锁定结果', type: 'action', sort: 5 },
          { code: 'match:export', name: '导出结果', type: 'action', sort: 6 },
        ],
      },
    ],
  },
  {
    code: 'heartpick',
    name: '心动互选',
    type: 'module',
    sort: 210,
    children: [
      {
        code: 'heartpick:live',
        name: '现场后台',
        type: 'menu',
        sort: 10,
        children: [
          { code: 'heartpick:view', name: '查看', type: 'action', sort: 1 },
          { code: 'heartpick:edit', name: '编辑操作', type: 'action', sort: 2 },
        ],
      },
      {
        code: 'heartpick:history',
        name: '历史记录',
        type: 'menu',
        sort: 20,
        children: [
          { code: 'heartpick:history:view', name: '查看', type: 'action', sort: 1 },
        ],
      },
    ],
  },
  {
    code: 'matchmaker',
    name: '红娘工作台',
    type: 'module',
    sort: 220,
    children: [
      {
        code: 'matchmaker:desk',
        name: '红娘工作台',
        type: 'menu',
        sort: 10,
        children: [
          { code: 'matchmaker:member:view', name: '查看会员', type: 'action', sort: 1 },
          { code: 'matchmaker:ai:view', name: '查看AI建议', type: 'action', sort: 2 },
          { code: 'matchmaker:invite:create', name: '创建邀约', type: 'action', sort: 3 },
          { code: 'matchmaker:invite:update', name: '修改邀约', type: 'action', sort: 4 },
          { code: 'matchmaker:invite:cancel', name: '取消邀约', type: 'action', sort: 5 },
          { code: 'matchmaker:feedback:write', name: '填写反馈', type: 'action', sort: 6 },
          { code: 'matchmaker:feedback:view', name: '查看反馈', type: 'action', sort: 7 },
        ],
      },
    ],
  },
  {
    code: 'ai',
    name: 'AI中心',
    type: 'module',
    sort: 300,
    children: [
      {
        code: 'ai:center',
        name: 'AI中心',
        type: 'menu',
        sort: 10,
        children: [
          { code: 'ai:view', name: '查看分析', type: 'action', sort: 1 },
          { code: 'ai:generate', name: '重新生成', type: 'action', sort: 2 },
          { code: 'ai:learn', name: 'AI学习', type: 'action', sort: 3 },
          { code: 'ai:prompt', name: 'Prompt管理', type: 'action', sort: 4 },
          { code: 'ai:model', name: '模型配置', type: 'action', sort: 5 },
        ],
      },
    ],
  },
  {
    code: 'ops',
    name: '运营中心',
    type: 'module',
    sort: 400,
    children: [
      {
        code: 'ops:social',
        name: '活动管理',
        type: 'menu',
        sort: 10,
        children: [
          { code: 'ops:activity:view', name: '查看活动', type: 'action', sort: 1 },
          { code: 'ops:activity:edit', name: '编辑活动', type: 'action', sort: 2 },
        ],
      },
      {
        code: 'ops:banner',
        name: 'Banner',
        type: 'menu',
        sort: 20,
        children: [
          { code: 'ops:banner:view', name: '查看', type: 'action', sort: 1 },
          { code: 'ops:banner:edit', name: '编辑', type: 'action', sort: 2 },
        ],
      },
      {
        code: 'ops:announce',
        name: '公告',
        type: 'menu',
        sort: 30,
        children: [
          { code: 'ops:announce:view', name: '查看', type: 'action', sort: 1 },
          { code: 'ops:announce:edit', name: '编辑', type: 'action', sort: 2 },
        ],
      },
      {
        code: 'ops:content',
        name: '内容管理',
        type: 'menu',
        sort: 40,
        children: [
          { code: 'ops:content:view', name: '查看', type: 'action', sort: 1 },
          { code: 'ops:content:edit', name: '编辑', type: 'action', sort: 2 },
        ],
      },
    ],
  },
  {
    code: 'finance',
    name: '财务中心',
    type: 'module',
    sort: 450,
    children: [
      {
        code: 'finance:desk',
        name: '财务管理',
        type: 'menu',
        sort: 10,
        children: [
          { code: 'finance:order:view', name: '订单', type: 'action', sort: 1 },
          { code: 'finance:payment:view', name: '支付', type: 'action', sort: 2 },
          { code: 'finance:refund:edit', name: '退款', type: 'action', sort: 3 },
          { code: 'finance:stats:view', name: '统计', type: 'action', sort: 4 },
        ],
      },
    ],
  },
  {
    code: 'service',
    name: '客服中心',
    type: 'module',
    sort: 460,
    children: [
      {
        code: 'service:desk',
        name: '客服工作台',
        type: 'menu',
        sort: 10,
        children: [
          { code: 'service:member:view', name: '查看会员', type: 'action', sort: 1 },
          { code: 'service:order:view', name: '查看订单', type: 'action', sort: 2 },
          { code: 'service:feedback:view', name: '查看反馈', type: 'action', sort: 3 },
        ],
      },
    ],
  },
  {
    code: 'system',
    name: '系统管理',
    type: 'module',
    sort: 900,
    children: [
      {
        code: 'system:user',
        name: '用户管理',
        type: 'menu',
        sort: 10,
        children: [
          { code: 'system:user:view', name: '查看', type: 'action', sort: 1 },
          { code: 'system:user:create', name: '新增', type: 'action', sort: 2 },
          { code: 'system:user:update', name: '编辑', type: 'action', sort: 3 },
          { code: 'system:user:delete', name: '删除', type: 'action', sort: 4 },
        ],
      },
      {
        code: 'system:role',
        name: '角色管理',
        type: 'menu',
        sort: 20,
        children: [
          { code: 'system:role:view', name: '查看', type: 'action', sort: 1 },
          { code: 'system:role:create', name: '新增', type: 'action', sort: 2 },
          { code: 'system:role:update', name: '编辑', type: 'action', sort: 3 },
          { code: 'system:role:delete', name: '删除', type: 'action', sort: 4 },
        ],
      },
      {
        code: 'system:permission',
        name: '权限管理',
        type: 'menu',
        sort: 30,
        children: [
          { code: 'system:permission:view', name: '查看', type: 'action', sort: 1 },
          { code: 'system:permission:update', name: '编辑', type: 'action', sort: 2 },
        ],
      },
      {
        code: 'system:settings',
        name: '系统设置',
        type: 'menu',
        sort: 40,
        children: [
          { code: 'system:params:view', name: '参数', type: 'action', sort: 1 },
          { code: 'system:dict:view', name: '字典', type: 'action', sort: 2 },
          { code: 'system:log:view', name: '日志', type: 'action', sort: 3 },
          { code: 'system:audit:view', name: '操作日志', type: 'action', sort: 4 },
          { code: 'system:loginlog:view', name: '登录日志', type: 'action', sort: 5 },
          { code: 'system:security:edit', name: '安全设置', type: 'action', sort: 6 },
        ],
      },
    ],
  },
  {
    code: 'nav',
    name: '导航入口',
    type: 'module',
    sort: 50,
    children: [
      {
        code: 'nav:entries',
        name: '菜单入口',
        type: 'menu',
        sort: 10,
        children: [
          { code: 'nav:social', name: '活动管理', type: 'action', sort: 1 },
          { code: 'nav:heartpick_live', name: '心动互选 · 现场后台', type: 'action', sort: 2 },
          { code: 'nav:heartpick_history', name: '心动互选 · 历史记录', type: 'action', sort: 3 },
          { code: 'nav:member:dashboard', name: '管理平台 · 概览', type: 'action', sort: 10 },
          { code: 'nav:member:members', name: '管理平台 · 会员库', type: 'action', sort: 11 },
          { code: 'nav:member:live', name: '管理平台 · 现场录入', type: 'action', sort: 12 },
          { code: 'nav:member:benefits', name: '管理平台 · 会员权益', type: 'action', sort: 13 },
          { code: 'nav:member:dates', name: '管理平台 · 派对管理', type: 'action', sort: 14 },
          { code: 'nav:member:match', name: '管理平台 · 匹配', type: 'action', sort: 15 },
          { code: 'nav:member', name: '管理平台（兼容）', type: 'action', sort: 16 },
          { code: 'nav:verify', name: '会员 · 现场验码', type: 'action', sort: 5 },
          { code: 'nav:assessment', name: '会员 · 测评意向', type: 'action', sort: 6 },
          { code: 'nav:tuesday', name: '会员 · 周五专场', type: 'action', sort: 7 },
          { code: 'nav:admin_users', name: '系统 · 账号管理', type: 'action', sort: 8 },
          { code: 'nav:roles', name: '系统 · 角色管理', type: 'action', sort: 9 },
          { code: 'nav:heartpick', name: '心动互选（兼容）', type: 'action', sort: 99 },
        ],
      },
    ],
  },
]);

/** 旧版权限键 → 新版 RBAC 码（兼容现有业务代码） */
const LEGACY_KEY_MAP = Object.freeze({
  'nav.members': 'nav:member',
  'nav.verify': 'nav:verify',
  'nav.social': 'nav:social',
  'nav.heartpick': 'nav:heartpick',
  'nav.tuesday': 'nav:tuesday',
  'nav.assessment': 'nav:assessment',
  'nav.admin_users': 'nav:admin_users',
  'nav.roles': 'nav:roles',
  'members.view': 'member:view',
  'members.create': 'member:create',
  'members.edit': 'member:update',
  'members.delete': 'member:delete',
  'members.purge': 'member:purge',
  'members.export': 'member:export',
  'members.import': 'member:import',
  'members.follow': 'member:follow',
  'members.review': 'member:review',
  'members.tier': 'member:tier',
  'members.dates': 'member:dates',
  'members.match': 'member:match',
  'members.photos': 'member:photos',
  'members.register_link': 'member:register_link',
  'social.view': 'ops:activity:view',
  'social.edit': 'ops:activity:edit',
  'heartpick.view': 'heartpick:view',
  'heartpick.edit': 'heartpick:edit',
  'tuesday.view': 'match:view',
  'tuesday.edit': 'match:edit',
  'assessment.view': 'member:assessment:view',
  'assessment.edit': 'member:assessment:edit',
  'system.users': 'system:user:view',
  'system.audit': 'system:audit:view',
  'system.security': 'system:security:edit',
});

const RBAC_TO_LEGACY = Object.freeze(
  Object.fromEntries(Object.entries(LEGACY_KEY_MAP).map(([k, v]) => [v, k]))
);

function flattenTree(nodes, parentCode = null, acc = []) {
  for (const node of nodes || []) {
    acc.push({
      code: node.code,
      name: node.name,
      type: node.type,
      parentCode,
      sort: node.sort ?? 0,
      module: node.type === 'module' ? node.code : (parentCode?.split(':')[0] || node.code.split(':')[0]),
    });
    if (node.children?.length) {
      flattenTree(node.children, node.code, acc);
    }
  }
  return acc;
}

function allActionCodes() {
  return flattenTree(PERMISSION_TREE)
    .filter((n) => n.type === 'action')
    .map((n) => n.code);
}

function normalizePermissionKey(key) {
  const k = String(key || '').trim();
  if (!k) return '';
  return LEGACY_KEY_MAP[k] || k;
}

function resolvePermissionKeys(key) {
  const k = String(key || '').trim();
  if (!k) return [];
  const normalized = normalizePermissionKey(k);
  const keys = new Set([k, normalized]);
  if (RBAC_TO_LEGACY[normalized]) keys.add(RBAC_TO_LEGACY[normalized]);
  return [...keys];
}

/** 会员管理平台内 Tab（三级菜单） */
const MEMBER_MANAGE_TAB_CODES = Object.freeze([
  'nav:member:dashboard',
  'nav:member:members',
  'nav:member:live',
  'nav:member:benefits',
  'nav:member:dates',
  'nav:member:match',
]);

/** 角色配置用：一级分组 + 二级页面 + 三级 Tab */
const NAV_MENU_GROUPS = Object.freeze([
  {
    label: '社交',
    items: [{ code: 'nav:social', name: '活动管理' }],
  },
  {
    label: '心动互选',
    items: [
      { code: 'nav:heartpick_live', name: '现场后台' },
      { code: 'nav:heartpick_history', name: '历史记录' },
    ],
  },
  {
    label: '会员',
    items: [
      {
        name: '管理平台',
        children: [
          { code: 'nav:member:dashboard', name: '概览' },
          { code: 'nav:member:members', name: '会员库' },
          { code: 'nav:member:live', name: '现场录入' },
          { code: 'nav:member:benefits', name: '会员权益' },
          { code: 'nav:member:dates', name: '派对管理' },
          { code: 'nav:member:match', name: '匹配' },
        ],
      },
      { code: 'nav:verify', name: '现场验码' },
      { code: 'nav:assessment', name: '测评意向' },
      { code: 'nav:tuesday', name: '周五专场' },
    ],
  },
  {
    label: '系统管理',
    items: [
      { code: 'nav:admin_users', name: '账号管理' },
      { code: 'nav:roles', name: '角色管理' },
    ],
  },
]);

function flatNavMenuLeaves() {
  const leaves = [];
  for (const group of NAV_MENU_GROUPS) {
    for (const item of group.items) {
      if (item.children?.length) {
        for (const child of item.children) {
          leaves.push({
            ...child,
            group: group.label,
            page: item.name,
          });
        }
      } else if (item.code) {
        leaves.push({ ...item, group: group.label });
      }
    }
  }
  return leaves;
}

function getNavLeafCodeSet() {
  return new Set(flatNavMenuLeaves().map((i) => i.code));
}

/** @deprecated 使用 NAV_MENU_GROUPS */
const NAV_MENU_ITEMS = Object.freeze(flatNavMenuLeaves());

/** 选中菜单后自动附带的功能权限（用户不可单独配置） */
const NAV_BUNDLES = Object.freeze({
  'nav:member:dashboard': ['nav:member:dashboard', 'nav:member', 'member:view'],
  'nav:member:members': [
    'nav:member:members', 'nav:member', 'member:view', 'member:detail', 'member:contact',
    'member:update', 'member:delete', 'member:export', 'member:import', 'member:status',
    'member:follow', 'member:review', 'member:photos', 'member:purge',
  ],
  'nav:member:live': [
    'nav:member:live', 'nav:member', 'member:view', 'member:create', 'member:register_link',
  ],
  'nav:member:benefits': ['nav:member:benefits', 'nav:member', 'member:view', 'member:tier'],
  'nav:member:dates': ['nav:member:dates', 'nav:member', 'member:view', 'member:dates'],
  'nav:member:match': ['nav:member:match', 'nav:member', 'member:view', 'member:match'],
  'nav:member': ['nav:member', 'member:view'],
  'nav:verify': ['nav:verify', 'member:verify:view', 'member:verify:edit'],
  'nav:social': ['nav:social', 'ops:activity:view', 'ops:activity:edit'],
  'nav:heartpick_live': ['nav:heartpick_live', 'heartpick:view', 'heartpick:edit'],
  'nav:heartpick_history': ['nav:heartpick_history', 'heartpick:history:view'],
  'nav:heartpick': [
    'nav:heartpick', 'nav:heartpick_live', 'nav:heartpick_history',
    'heartpick:view', 'heartpick:edit', 'heartpick:history:view',
  ],
  'nav:tuesday': ['nav:tuesday', 'match:view', 'match:manual', 'match:ai', 'match:edit', 'match:lock', 'match:export'],
  'nav:assessment': ['nav:assessment', 'member:assessment:view', 'member:assessment:edit'],
  'nav:admin_users': ['nav:admin_users', 'system:user:view', 'system:user:create', 'system:user:update', 'system:user:delete', 'system:audit:view'],
  'nav:roles': ['nav:roles', 'system:role:view', 'system:role:create', 'system:role:update', 'system:role:delete'],
});

const NAV_LEAF_CODES = getNavLeafCodeSet();

function splitLegacyNavCodes(navCodes) {
  const set = new Set(navCodes || []);
  if (set.has('nav:heartpick')) {
    set.delete('nav:heartpick');
    set.add('nav:heartpick_live');
    set.add('nav:heartpick_history');
  }
  if (set.has('nav:member') && !MEMBER_MANAGE_TAB_CODES.some((c) => set.has(c))) {
    set.delete('nav:member');
    MEMBER_MANAGE_TAB_CODES.forEach((c) => set.add(c));
  }
  return [...set].filter((c) => NAV_LEAF_CODES.has(c));
}

function expandNavPermissionCodes(codes) {
  const input = new Set(codes || []);
  const hasGranularMemberTabs = MEMBER_MANAGE_TAB_CODES.some((c) => input.has(c));
  const out = new Set();
  for (const code of input) {
    const bundle = NAV_BUNDLES[code];
    if (bundle) {
      if (code === 'nav:member' && hasGranularMemberTabs) {
        out.add('nav:member');
        out.add('member:view');
      } else {
        bundle.forEach((c) => out.add(c));
      }
    } else {
      out.add(code);
    }
  }
  return [...out];
}

function collapseToNavCodes(codes) {
  const list = codes || [];
  const navOnly = list.filter((c) => c.startsWith('nav:'));
  if (navOnly.length) return splitLegacyNavCodes(navOnly);
  const picked = [];
  for (const item of flatNavMenuLeaves()) {
    const bundle = NAV_BUNDLES[item.code] || [item.code];
    if (bundle.some((b) => list.includes(b))) picked.push(item.code);
  }
  if (picked.length) return picked;
  if (list.includes('heartpick:view') || list.includes('heartpick:edit')) {
    picked.push('nav:heartpick_live');
  }
  if (list.includes('heartpick:history:view')) {
    picked.push('nav:heartpick_history');
  }
  return [...new Set(picked)];
}

function normalizeRoleNavPermissions(codes) {
  return splitLegacyNavCodes(collapseToNavCodes(codes));
}

module.exports = {
  PERMISSION_TREE,
  LEGACY_KEY_MAP,
  RBAC_TO_LEGACY,
  NAV_MENU_GROUPS,
  MEMBER_MANAGE_TAB_CODES,
  NAV_MENU_ITEMS,
  NAV_BUNDLES,
  flatNavMenuLeaves,
  getNavLeafCodeSet,
  flattenTree,
  allActionCodes,
  normalizePermissionKey,
  resolvePermissionKeys,
  expandNavPermissionCodes,
  collapseToNavCodes,
  normalizeRoleNavPermissions,
};
