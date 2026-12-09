/**
 * RBAC 权限树组件 — 支持全选 / 半选 / 父子联动 / 展开收起
 */
window.AdminPermissionTree = (function () {
  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  function escAttr(s) {
    return String(s ?? '').replace(/"/g, '&quot;');
  }

  function flattenActions(nodes, acc = []) {
    for (const n of nodes || []) {
      if (n.type === 'action') acc.push(n.code);
      if (n.children?.length) flattenActions(n.children, acc);
    }
    return acc;
  }

  function collectDescendantActions(node) {
    const codes = [];
    const walk = (n) => {
      if (n.type === 'action') codes.push(n.code);
      (n.children || []).forEach(walk);
    };
    walk(node);
    return codes;
  }

  function computeNodeState(node, selectedSet) {
    const codes = collectDescendantActions(node);
    if (!codes.length) return { checked: false, indeterminate: false };
    const hit = codes.filter((c) => selectedSet.has(c));
    if (hit.length === 0) return { checked: false, indeterminate: false };
    if (hit.length === codes.length) return { checked: true, indeterminate: false };
    return { checked: false, indeterminate: true };
  }

  function renderNode(node, selectedSet, depth, opts) {
    const { readonly } = opts;
    const hasChildren = node.children?.length > 0;
    const isAction = node.type === 'action';
    const nodeType = node.type || (hasChildren ? 'menu' : 'action');
    const state = isAction
      ? { checked: selectedSet.has(node.code), indeterminate: false }
      : computeNodeState(node, selectedSet);
    const typeClass = `is-${nodeType}`;
    const toggleBtn = hasChildren
      ? `<button type="button" class="mq-rbac-tree-toggle" data-toggle="${escAttr(node.code)}" aria-label="展开/收起">▾</button>`
      : '<span class="mq-rbac-tree-spacer"></span>';

    const checkbox = readonly
      ? `<span class="mq-rbac-tree-check ${state.checked ? 'on' : 'off'}" aria-hidden="true">${state.checked ? '☑' : '☐'}</span>`
      : `<input type="checkbox" class="mq-rbac-tree-cb" data-code="${escAttr(node.code)}" data-type="${esc(nodeType)}"${state.checked ? ' checked' : ''}>`;

    const childrenHtml = hasChildren
      ? `<div class="mq-rbac-tree-children">${node.children.map((c) => renderNode(c, selectedSet, depth + 1, opts)).join('')}</div>`
      : '';

    return `
      <div class="mq-rbac-tree-node ${typeClass}" data-depth="${depth}" data-code="${escAttr(node.code)}">
        <div class="mq-rbac-tree-row">
          ${toggleBtn}
          ${checkbox}
          <span class="mq-rbac-tree-label">${esc(node.name)}</span>
          ${isAction ? `<code class="mq-rbac-tree-code">${esc(node.code)}</code>` : ''}
        </div>
        ${childrenHtml}
      </div>`;
  }

  function render(tree, selectedCodes = [], options = {}) {
    const selectedSet = new Set(selectedCodes || []);
    const opts = { readonly: !!options.readonly };
    const body = (tree || []).map((n) => renderNode(n, selectedSet, 0, opts)).join('');
    const toolbar = options.readonly ? '' : `
      <div class="mq-rbac-tree-toolbar">
        <button type="button" class="btn-secondary mq-btn-sm" data-rbac-action="expand-all">全部展开</button>
        <button type="button" class="btn-secondary mq-btn-sm" data-rbac-action="collapse-all">全部收起</button>
        <button type="button" class="btn-secondary mq-btn-sm" data-rbac-action="select-all">全选</button>
        <button type="button" class="btn-secondary mq-btn-sm" data-rbac-action="clear-all">清空</button>
      </div>`;
    return `<div class="mq-rbac-tree" data-rbac-tree>${toolbar}<div class="mq-rbac-tree-body">${body}</div></div>`;
  }

  function findNodeByCode(tree, code) {
    for (const n of tree || []) {
      if (n.code === code) return n;
      const hit = findNodeByCode(n.children, code);
      if (hit) return hit;
    }
    return null;
  }

  function findNodeEl(root, code) {
    return root.querySelector(`.mq-rbac-tree-node[data-code="${CSS.escape(code)}"]`);
  }

  function bind(container, tree, callbacks = {}) {
    if (!container) return null;
    const root = container.querySelector('[data-rbac-tree]') || container;
    const getSelected = () => {
      const set = new Set();
      root.querySelectorAll('.mq-rbac-tree-cb[data-type="action"]:checked').forEach((cb) => {
        set.add(cb.dataset.code);
      });
      return [...set];
    };

    const refreshIndeterminate = () => {
      root.querySelectorAll('.mq-rbac-tree-cb[data-type="module"], .mq-rbac-tree-cb[data-type="menu"]').forEach((cb) => {
        const node = findNodeByCode(tree, cb.dataset.code);
        if (!node) return;
        const set = new Set(getSelected());
        const st = computeNodeState(node, set);
        cb.checked = st.checked;
        cb.indeterminate = st.indeterminate;
      });
    };

    root.addEventListener('change', (e) => {
      const cb = e.target.closest('.mq-rbac-tree-cb');
      if (!cb) return;
      const node = findNodeByCode(tree, cb.dataset.code);
      if (!node) return;
      const codes = collectDescendantActions(node);
      if (node.type !== 'action') {
        root.querySelectorAll('.mq-rbac-tree-cb[data-type="action"]').forEach((actionCb) => {
          if (codes.includes(actionCb.dataset.code)) {
            actionCb.checked = cb.checked;
          }
        });
      }
      refreshIndeterminate();
      callbacks.onChange?.(getSelected());
    });

    root.addEventListener('click', (e) => {
      const toggle = e.target.closest('[data-toggle]');
      if (toggle) {
        e.preventDefault();
        const code = toggle.dataset.toggle;
        const nodeEl = findNodeEl(root, code);
        const children = nodeEl?.querySelector(':scope > .mq-rbac-tree-children');
        if (children) {
          const hidden = children.classList.toggle('hidden');
          toggle.textContent = hidden ? '▸' : '▾';
        }
        return;
      }
      const action = e.target.closest('[data-rbac-action]')?.dataset.rbacAction;
      if (!action) return;
      if (action === 'select-all') {
        root.querySelectorAll('.mq-rbac-tree-cb[data-type="action"]').forEach((cb) => { cb.checked = true; });
      } else if (action === 'clear-all') {
        root.querySelectorAll('.mq-rbac-tree-cb').forEach((cb) => { cb.checked = false; cb.indeterminate = false; });
      } else if (action === 'expand-all') {
        root.querySelectorAll('.mq-rbac-tree-children').forEach((el) => el.classList.remove('hidden'));
        root.querySelectorAll('.mq-rbac-tree-toggle').forEach((btn) => { btn.textContent = '▾'; });
      } else if (action === 'collapse-all') {
        root.querySelectorAll('.mq-rbac-tree-children').forEach((el) => el.classList.add('hidden'));
        root.querySelectorAll('.mq-rbac-tree-toggle').forEach((btn) => { btn.textContent = '▸'; });
      }
      refreshIndeterminate();
      callbacks.onChange?.(getSelected());
    });

    refreshIndeterminate();
    return { getSelected, refreshIndeterminate };
  }

  return { render, bind, flattenActions, findNodeByCode };
})();
