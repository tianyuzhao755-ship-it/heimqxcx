/**
 * 登录绑定为可选能力，不再拦截页面访问
 */
function requireFullAuth() {
  return true;
}

module.exports = {
  requireFullAuth
};
