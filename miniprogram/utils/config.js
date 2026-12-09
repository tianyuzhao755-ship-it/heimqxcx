// 小程序 API：本地联调走 127.0.0.1:8080（开发者工具）/ 局域网 IP:8080（真机 develop）
// 上线前把 DEVTOOLS_USE_LOCAL_API 改回 false，API_ENV 改回 "production"
const API_ENV = "development";
/** true=模拟器 127.0.0.1:8080，手机 develop/trial 预览走局域网 8080；上线前改 false */
const DEVTOOLS_USE_LOCAL_API = true;

/** 线上 API 根地址（勿加末尾 /，勿用 IP:端口） */
const PROD_API_BASE = "https://heimq.cn";

/** 服务器公网 IP（Web 管理后台等，不可用于小程序 wx.request） */
const PROD_SERVER_IP = "106.54.239.208";

/**
 * 云开发环境 ID（CloudBase，煤球 AI 聊天 wx.cloud.extend.AI）
 * 控制台环境 ID 形如 cloud1-xxx；也可 Storage 键 cloud_env_id 覆盖
 */
const CLOUD_ENV_ID = "zty-d4gcnq7pb507f8e35";
/** 本地联调端口（与 http://localhost:8080 一致） */
const DEV_PORT = 8080;
const DEV_HOST_DEVTOOLS = "127.0.0.1";
const DEV_LAN_HOST = "192.168.1.59";
const DEV_LAN_HOST_KEY = "coal_dev_lan_host";
/** 可选：腾讯位置服务 Key（正式环境建议走后端 TENCENT_MAP_KEY） */
const TENCENT_MAP_KEY = "4XIBZ-D3ICH-IZODJ-WB3AP-N32GE-SGBFS";
const PLACE_SEARCH_REGION = "太原";

const { getDeviceInfo } = require("./device");

function readStoredLanHost() {
  if (typeof wx === "undefined") return "";
  try {
    const stored = wx.getStorageSync(DEV_LAN_HOST_KEY);
    return stored && typeof stored === "string" ? stored.trim() : "";
  } catch (e) {
    return "";
  }
}

function isDevtools() {
  if (typeof wx === "undefined") return true;
  try {
    return getDeviceInfo().platform === "devtools";
  } catch (e) {
    return true;
  }
}

function isLocalDevEnv() {
  if (typeof wx === "undefined") return true;
  try {
    const env = wx.getAccountInfoSync().miniProgram.envVersion;
    return env === "develop" || env === "trial";
  } catch (e) {
    return true;
  }
}

/** 手机端 develop 真机调试（非体验版/正式版） */
function isPhoneLocalDebug() {
  if (typeof wx === "undefined") return false;
  if (isDevtools()) return false;
  try {
    return wx.getAccountInfoSync().miniProgram.envVersion === "develop";
  } catch (e) {
    return false;
  }
}

function isProductionApi() {
  if (API_ENV === "production") return true;
  if (API_ENV === "development") return false;
  if (typeof wx === "undefined") return false;
  try {
    const env = wx.getAccountInfoSync().miniProgram.envVersion;
    return env === "release";
  } catch (e) {
    return false;
  }
}

function getDevLanHost() {
  return readStoredLanHost() || DEV_LAN_HOST;
}

function getDevHost() {
  if (isDevtools()) return DEV_HOST_DEVTOOLS;
  if (isLocalDevEnv()) return getDevLanHost();
  return DEV_HOST_DEVTOOLS;
}

function buildBase(host) {
  return `http://${host}:${DEV_PORT}`;
}

function normalizeApiBase(base) {
  return String(base || "")
    .trim()
    .replace(/\/+$/, "");
}

function getCloudEnvId() {
  try {
    const stored = wx.getStorageSync("cloud_env_id");
    if (stored && String(stored).trim()) return String(stored).trim();
  } catch (e) {}
  return CLOUD_ENV_ID && String(CLOUD_ENV_ID).trim() ? String(CLOUD_ENV_ID).trim() : "";
}

function getApiBase() {
  if (DEVTOOLS_USE_LOCAL_API) {
    // 开发版联调：开发者工具 → 127.0.0.1:8080；真机 develop/trial → 局域网 IP:8080
    const host = isDevtools() ? DEV_HOST_DEVTOOLS : getDevLanHost();
    return normalizeApiBase(buildBase(host));
  }
  return normalizeApiBase(PROD_API_BASE);
}

function getProfileApiBase() {
  return getApiBase();
}

const USE_MOCK_LOCATION = false;
const MOCK_LOCATION = {
  latitude: 30.572269,
  longitude: 104.066541,
  label: "成都·天府广场（开发假定位）",
  name: "天府广场",
  address: "四川省成都市青羊区天府广场"
};

const ENABLE_COAL_APP = false;
const ENABLE_WECHAT_AUTH = true;

/**
 * 煤球小屋（长按底部中间煤球进入）开关。
 * false=隐藏：不显示长按提示气泡、长按不再跳转小屋，小屋页直接返回上一页。
 */
const ENABLE_CABIN = false;

/**
 * 本地联调：放宽报名/结果时段限制；测完务必改回 false。
 *
 * true 时：
 *   - 后台需同时设置 TUESDAY_MATCH_TEST_MODE=1（否则报名/确认/反馈的时段门禁仍会拦截）
 *   - 见面倒计时缩短为 10 秒（getMeetingDurationMs），让「反馈」表单立刻可达
 */
const TUESDAY_MATCH_TEST_MODE = false;

/* ============================================================================
 * ⚠️ 临时开关（临时功能，正式上线前必须全部改回 false）
 * ----------------------------------------------------------------------------
 * 1) TEMP_RELAX_MATCH_TIME —— 煤球派对「关闭时间限制」
 *    后台只要匹配成功，小程序就能：
 *      看到匹配成功 → 点「确认」→ 进入线下现场（落座页）→ 填写派对反馈
 *      → 提交反馈后立刻回到「报名」界面
 *    后台需同时设置 TUESDAY_MATCH_RELAX_TIME=1（否则后端时段门禁仍会拦截）。
 *
 * 2) TEMP_PHONE_ONLY_LOGIN —— 登录页改为「只要有手机号就可以登录账号」
 *    绕过微信 getPhoneNumber 授权：直接手填手机号 → 登录 / 快速登记。
 *
 * 恢复方式：把这两个常量改回 false 即可（一键恢复见 scripts/temp-feature.ps1）。
 * ========================================================================== */
const TEMP_RELAX_MATCH_TIME = true;
const TEMP_PHONE_ONLY_LOGIN = true;

/** 是否处于「煤球派对关闭时间限制」临时模式 */
function isMatchTimeRelaxed() {
  return TEMP_RELAX_MATCH_TIME || TUESDAY_MATCH_TEST_MODE;
}

/** 是否处于「只要手机号即可登录」临时模式 */
function isPhoneOnlyLoginEnabled() {
  return TEMP_PHONE_ONLY_LOGIN;
}

/** 本地联调：关闭「每日取消 3 次」限制；测完务必改回 false */
const FRIDAY_MATCH_CANCEL_LIMIT_DISABLED = false;

/**
 * 本地预览「落选 / 本期未留座成功」页。
 * true=打开煤球派对直接看落选页；看完改回 false。
 * 也可页面参数：/packageFriday/pages/matching/matching?preview=unmatched
 */
const FRIDAY_MATCH_PREVIEW_UNMATCHED = false;

/**
 * 本地联调：煤球派对「测试面板」（开发者工具专用）。
 *
 * 开启后在煤球派对页面右上角出现一个测试面板，可以：
 *   - 一键把当前期次时间切到「报名/匹配/结果/见面」任一阶段（不用等真实时间）
 *   - 一键备份 / 还原当前期次排期（测完必须还原）
 *   - 快速切换测试账号（多账号联调）
 *
 * 安全边界见 miniprogram/utils/friday-match-devkit.js：
 *   - 必须是 开发者工具 或 develop/trial 体验版
 *   - API 必须指向本地（不是 heimq.cn）
 *   三者缺一 → 面板不出现，功能等同关闭。
 *
 * ⚠️ 测完请改回 false。
 */
const FRIDAY_MATCH_DEV_PANEL = false;

const JOURNEY_PATH_DEV_MODE = false;

function isJourneyPathDevMode() {
  if (!JOURNEY_PATH_DEV_MODE) return false;
  return isDevtools() || isLocalDevEnv();
}

function getMeetingDurationMs() {
  return isMatchTimeRelaxed() ? 10000 : 15 * 60 * 1000;
}

function getTencentMapKey() {
  return String(TENCENT_MAP_KEY || "").trim();
}

function getPlaceSearchRegion() {
  return String(PLACE_SEARCH_REGION || "成都").trim() || "成都";
}

function isCoalAppEnabled() {
  return ENABLE_COAL_APP;
}

function isCabinEnabled() {
  return ENABLE_CABIN;
}

function isWechatAuthEnabled() {
  return ENABLE_WECHAT_AUTH;
}

function isMockLocationEnabled() {
  if (!USE_MOCK_LOCATION) return false;
  return isDevtools();
}

function getMockLocation() {
  return {
    latitude: MOCK_LOCATION.latitude,
    longitude: MOCK_LOCATION.longitude,
    label: MOCK_LOCATION.label,
    name: MOCK_LOCATION.name,
    address: MOCK_LOCATION.address
  };
}

function saveDevLanHost(host) {
  const trimmed = String(host || "").trim();
  if (!trimmed || typeof wx === "undefined") return trimmed;
  try {
    wx.setStorageSync(DEV_LAN_HOST_KEY, trimmed);
  } catch (e) {}
  return trimmed;
}

module.exports = {
  API_ENV,
  PROD_API_BASE,
  PROD_SERVER_IP,
  DEVTOOLS_USE_LOCAL_API,
  CLOUD_ENV_ID,
  getCloudEnvId,
  isProductionApi,
  isDevtools,
  isLocalDevEnv,
  isPhoneLocalDebug,
  getApiBase,
  getProfileApiBase,
  getDevHost,
  getDevLanHost,
  saveDevLanHost,
  DEV_LAN_HOST_KEY,
  isCoalAppEnabled,
  isCabinEnabled,
  ENABLE_CABIN,
  isWechatAuthEnabled,
  isMockLocationEnabled,
  getMockLocation,
  USE_MOCK_LOCATION,
  MOCK_LOCATION,
  DEV_HOST: DEV_HOST_DEVTOOLS,
  DEV_LAN_HOST,
  DEV_PORT,
  ENABLE_COAL_APP,
  ENABLE_WECHAT_AUTH,
  TUESDAY_MATCH_TEST_MODE,
  TEMP_RELAX_MATCH_TIME,
  TEMP_PHONE_ONLY_LOGIN,
  isMatchTimeRelaxed,
  isPhoneOnlyLoginEnabled,
  FRIDAY_MATCH_CANCEL_LIMIT_DISABLED,
  FRIDAY_MATCH_PREVIEW_UNMATCHED,
  FRIDAY_MATCH_DEV_PANEL,
  JOURNEY_PATH_DEV_MODE,
  isJourneyPathDevMode,
  getMeetingDurationMs,
  getTencentMapKey,
  getPlaceSearchRegion,
  TENCENT_MAP_KEY,
  PLACE_SEARCH_REGION,
  DEV_BASE: buildBase(DEV_HOST_DEVTOOLS),
  PROFILE_DEV_BASE: buildBase(DEV_HOST_DEVTOOLS),
  PROD_BASE: PROD_API_BASE,
  PROFILE_PROD_BASE: PROD_API_BASE
};
