const authState = require("./auth-state");

/**
 * 登录绑定为可选能力，不再拦截页面访问
 */
function requireFullAuth() {
  return true;
}

function isLoggedIn() {
  return authState.isLoggedIn();
}

module.exports = {
  requireFullAuth,
  isLoggedIn
};
