(function () {
  function $(id) { return document.getElementById(id); }

  async function init() {
    if (!AdminAuthSession.isLoggedIn()) {
      location.href = 'admin-shell.html#admin-permissions-manage';
      return;
    }
    if (!AdminPermissions.can('system:permission:view')) {
      $('permTreeWrap').innerHTML = '<p class="error">无权访问权限管理</p>';
      return;
    }
    try {
      const data = await ManageAPI.getRbacPermissionTree();
      const tree = data.tree || [];
      $('permTreeWrap').innerHTML = AdminPermissionTree.render(tree, AdminPermissionTree.flattenActions(tree), {
        readonly: true,
      });
      AdminPermissionTree.bind($('permTreeWrap'), tree);
    } catch (e) {
      $('permTreeWrap').innerHTML = `<p class="error">${e.message || '加载失败'}</p>`;
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
