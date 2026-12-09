/**
 * Smoke test: social activity host roster APIs (unit-level, no DB required for load).
 * Run: node backend/scripts/test-social-activity-hosts.js
 */
const host = require('../social-activity-host');

function assert(cond, msg) {
  if (!cond) throw new Error(msg || 'assert failed');
}

assert(typeof host.getHostCapability === 'function', 'getHostCapability');
assert(typeof host.assertCanCreateActivity === 'function', 'assertCanCreateActivity');
assert(typeof host.listAdminHosts === 'function', 'listAdminHosts');
assert(typeof host.addAdminHost === 'function', 'addAdminHost');
assert(typeof host.updateAdminHost === 'function', 'updateAdminHost');
assert(typeof host.removeAdminHost === 'function', 'removeAdminHost');

console.log('social-activity-host exports ok');
