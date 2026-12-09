/**
 * Smoke: miniprogram registration skips staff link requirement.
 * Run: node backend/scripts/test-miniprogram-register-gate.js
 */
const members = require('../members');

function assert(cond, msg) {
  if (!cond) throw new Error(msg || 'assert failed');
}

assert(members.isMiniprogramRegistration({ channel: 'miniprogram' }), 'channel=miniprogram');
assert(members.isMiniprogramRegistration({ source: '小程序登记' }), 'source 小程序');
assert(members.isMiniprogramRegistration({ source: '小程序快速登记' }), 'source 小程序快速登记');
assert(!members.isMiniprogramRegistration({}), 'empty body not mini');
assert(!members.isMiniprogramRegistration({ source: '线上登记' }), '线上登记 not mini');

assert(members.skipsStaffRegistrationLink({ channel: 'miniprogram' }), 'skip by channel');
assert(members.skipsStaffRegistrationLink({ source: '小程序快速登记' }), 'skip by quick source');
assert(members.skipsStaffRegistrationLink({ skipRegistrationLinkCheck: true }), 'skip by flag');
assert(!members.skipsStaffRegistrationLink({ name: '测试' }), 'plain body still requires link');

console.log('miniprogram register gate helpers ok');
