/**
 * RBAC 模块入口
 */
const init = require('./init');
const repository = require('./repository');
const service = require('./service');
const cache = require('./cache');
const middleware = require('./middleware');
const routeMap = require('./route-map');
const permConfig = require('./permissions.config');

module.exports = {
  init,
  repository,
  service,
  cache,
  middleware,
  routeMap,
  permConfig,
  initRbac: init.initRbac,
};
