/**
 * 存活页面注册表。
 *
 * getCurrentPages() 只返回当前 tab 的页面栈，被缓存的 tab 页拿不到；
 * 这里在 app.js 的 Page 包装里登记所有 onLoad 过的页面实例，
 * 让主题切换能立刻推送到缓存页面，避免切 tab 时闪旧主题。
 */

const pages = [];

function register(page) {
  if (!page || pages.indexOf(page) >= 0) return;
  pages.push(page);
}

function unregister(page) {
  const idx = pages.indexOf(page);
  if (idx >= 0) pages.splice(idx, 1);
}

function list() {
  return pages.slice();
}

module.exports = {
  register,
  unregister,
  list
};
