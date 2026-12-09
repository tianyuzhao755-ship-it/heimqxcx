/**
 * 管理后台权限（legacy + RBAC 双键兼容）
 */
window.AdminPermissions = (function () {
  const LEGACY_KEY_MAP = {
    'nav.members': 'nav:member',
    'nav.verify': 'nav:verify',
    'nav.social': 'nav:social',
    'nav.heartpick': 'nav:heartpick',
    'nav.tuesday': 'nav:tuesday',
    'nav.assessment': 'nav:assessment',
    'nav.admin_users': 'nav:admin_users',
    'nav.roles': 'nav:roles',
    'nav.permissions': 'nav:permissions',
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
  };

  const RBAC_TO_LEGACY = Object.fromEntries(
    Object.entries(LEGACY_KEY_MAP).map(([k, v]) => [v, k]),
  );

  const NAV_BY_PAGE = {
    'member-manage': 'nav:member',
    'member-verify': 'nav:verify',
    'member-admin': 'nav:verify',
    'social-activity-admin': 'nav:social',
    'heartpick-live': 'nav:heartpick_live',
    'heartpick-history': 'nav:heartpick_history',
    'tuesday-match-admin': 'nav:tuesday',
    'assessment-interests': 'nav:assessment',
    'admin-users': 'nav:admin_users',
    'admin-roles': 'nav:roles',
  };

  let catalogCache = null;

  function resolvePermissionKeys(key) {
    const k = String(key || '').trim();
    if (!k) return [];
    const normalized = LEGACY_KEY_MAP[k] || k;
    const keys = new Set([k, normalized]);
    if (RBAC_TO_LEGACY[normalized]) keys.add(RBAC_TO_LEGACY[normalized]);
    return [...keys];
  }

  function getUser() {
    try {
      return window.AdminAuthSession?.getUser?.() || null;
    } catch {
      return null;
    }
  }

  function isFullAccess(user) {
    const role = String(user?.role || '').toLowerCase();
    return role === 'super_admin' || role === 'legacy_pin' || !!user?.isFullAccess;
  }

  function has(user, key) {
    if (!user) return false;
    if (isFullAccess(user)) return true;
    const keys = resolvePermissionKeys(key);
    return keys.some((k) => !!user.permissions?.[k]);
  }

  function can(key) {
    return has(getUser(), key);
  }

  function memberScope(user) {
    user = user || getUser();
    if (!user) return 'all';
    if (isFullAccess(user)) return 'all';
    return user.memberScope === 'own' ? 'own' : 'all';
  }

  function memberScopeLabel(user) {
    return memberScope(user) === 'own' ? '仅自己录入' : '全部会员';
  }

  const MEMBER_MANAGE_TABS = Object.freeze({
    dashboard: 'nav:member:dashboard',
    members: 'nav:member:members',
    live: 'nav:member:live',
    benefits: 'nav:member:benefits',
    dates: 'nav:member:dates',
    match: 'nav:member:match',
  });

  function hasAnyMemberTabPerm(user) {
    user = user || getUser();
    return Object.values(MEMBER_MANAGE_TABS).some((p) => has(user, p));
  }

  /** 已配置管理平台子页（或 RBAC 角色）时，仅按 granular tab 码校验，nav:member 不再放行全部子页 */
  function usesStrictMemberTabs(user) {
    user = user || getUser();
    return usesRbacRoles(user) || hasAnyMemberTabPerm(user);
  }

  function usesRbacRoles(user) {
    user = user || getUser();
    return (user?.rbacRoleIds?.length > 0) || (user?.rbacRoles?.length > 0);
  }

  function canMemberManageTab(tabId, user) {
    user = user || getUser();
    if (isFullAccess(user)) return true;
    const perm = MEMBER_MANAGE_TABS[tabId];
    if (!perm) return false;
    if (usesStrictMemberTabs(user)) {
      return has(user, perm);
    }
    if (has(user, 'nav:member') || has(user, 'nav.members')) return true;
    return has(user, perm);
  }

  function canNav(pageId) {
    const user = getUser();
    if (!user) return false;
    if (isFullAccess(user)) return true;
    if (pageId === 'member-manage') {
      return hasAnyMemberTabPerm(user)
        || has(user, 'nav:member')
        || has(user, 'nav.members');
    }
    const key = NAV_BY_PAGE[pageId];
    if (!key) return false;
    return can(key);
  }

  function firstMemberManageTab(user) {
    user = user || getUser();
    return Object.keys(MEMBER_MANAGE_TABS).find((tab) => canMemberManageTab(tab, user)) || '';
  }

  async function loadCatalog() {
    if (catalogCache) return catalogCache;
    if (!window.ManageAPI?.getAdminPermissionCatalog) return null;
    try {
      const data = await ManageAPI.getAdminPermissionCatalog();
      catalogCache = data.catalog || data;
      return catalogCache;
    } catch {
      return null;
    }
  }

  function roleDefaults(catalog, role) {
    return catalog?.roleDefaults?.[role] || null;
  }

  function applyMemberManageTabs() {
    const tabs = Object.keys(MEMBER_MANAGE_TABS);
    tabs.forEach((tab) => {
      const visible = canMemberManageTab(tab);
      document.querySelectorAll(`.mq-tab[data-tab="${tab}"]`).forEach((el) => {
        el.hidden = !visible;
        el.style.display = visible ? '' : 'none';
      });
      const panel = document.getElementById(`panel-${tab}`);
      if (panel) {
        panel.hidden = !visible;
        if (!visible) panel.classList.remove('on');
      }
    });
    const dashLinks = document.querySelectorAll('[data-goto]');
    dashLinks.forEach((el) => {
      const target = el.dataset.goto;
      if (target && MEMBER_MANAGE_TABS[target]) {
        el.hidden = !canMemberManageTab(target);
        el.style.display = canMemberManageTab(target) ? '' : 'none';
      }
    });
    return tabs.find((t) => canMemberManageTab(t)) || '';
  }

  function applyMemberManagePage() {
    const firstTab = applyMemberManageTabs();
    const current = document.querySelector('.mq-tab.on')?.dataset?.tab;
    if (current && !canMemberManageTab(current) && firstTab && window.__mqSwitchMemberTab) {
      window.__mqSwitchMemberTab(firstTab);
    }
    const map = [
      ['.mq-register-gate-card', 'member:register_link'],
      ['#importModal', 'member:import'],
      ['[data-action="import-members"]', 'member:import'],
      ['#drawerPurgeMember', 'member:purge'],
      ['[data-pool-export]', 'member:export'],
    ];
    map.forEach(([sel, perm]) => {
      document.querySelectorAll(sel).forEach((el) => {
        el.hidden = !can(perm);
        el.style.display = can(perm) ? '' : 'none';
      });
    });
    const canQuickEntry = can('member:create') || can('nav:member:live');
    document.querySelectorAll('#quickForm, .mq-quick-form').forEach((el) => {
      el.hidden = !canQuickEntry;
      el.style.display = canQuickEntry ? '' : 'none';
    });
    if (!can('member:tier')) {
      document.querySelectorAll('#drawerSaveMemberBenefits').forEach((el) => {
        el.hidden = true;
      });
    }
    if (!can('member:follow')) {
      document.querySelectorAll('#drawerSaveFollow').forEach((el) => {
        el.hidden = true;
      });
    }
    if (memberScope() === 'own') {
      const hint = document.getElementById('poolScopeHint');
      if (hint) {
        hint.textContent = '当前账号仅可查看您录入的会员';
        hint.hidden = false;
      }
    }
  }

  function filterNavGroups(groups) {
    return groups.map((g) => ({
      ...g,
      items: g.items.filter((item) => {
        if (window.AdminPermissions?.canNav) {
          return window.AdminPermissions.canNav(item.id);
        }
        const key = NAV_BY_PAGE[item.id];
        if (!key) return false;
        return has(getUser(), key);
      }),
    })).filter((g) => g.items.length > 0);
  }

  return {
    NAV_BY_PAGE,
    LEGACY_KEY_MAP,
    resolvePermissionKeys,
    getUser,
    has,
    can,
    memberScope,
    memberScopeLabel,
    canNav,
    canMemberManageTab,
    firstMemberManageTab,
    usesRbacRoles,
    usesStrictMemberTabs,
    MEMBER_MANAGE_TABS,
    loadCatalog,
    roleDefaults,
    applyMemberManagePage,
    applyMemberManageTabs,
    filterNavGroups,
  };
})();
