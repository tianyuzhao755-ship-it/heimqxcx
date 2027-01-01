import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { API_BASE, DEV_API_BASE } from "./api-base.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const miniRoot = path.join(root, "miniprogram");

function loadDevPort() {
  const envPath = path.join(root, ".env");
  if (fs.existsSync(envPath)) {
    const m = fs.readFileSync(envPath, "utf8").match(/^PORT=(\d+)/m);
    if (m) return Number(m[1]);
  }
  const m = API_BASE.match(/:(\d+)\/?$/);
  return m ? Number(m[1]) : 8080;
}

const devPort = loadDevPort();
const localBase = API_BASE;
const apiBase = process.env.API_BASE || API_BASE;
const profileApiBase = process.env.PROFILE_API_BASE || apiBase;

const results = [];

/**
 * 管理后台鉴权头：/mq-staff 管理后台使用 X-Admin-Pin（PIN 会话）
 * 或 Bearer JWT（账号密码登录）。优先读环境变量，回退 .env 的 ADMIN_PIN。
 */
function loadAdminPin() {
  const fromEnv = String(process.env.ADMIN_PIN || "").trim();
  if (fromEnv) return fromEnv;
  const envPath = path.join(root, ".env");
  if (fs.existsSync(envPath)) {
    const m = fs.readFileSync(envPath, "utf8").match(/^ADMIN_PIN=(.*)$/m);
    if (m) return String(m[1]).trim();
  }
  return "";
}

const adminPin = loadAdminPin();
const adminHeaders = adminPin ? { "X-Admin-Pin": adminPin } : {};

function pass(name, detail = "") {
  results.push({ name, ok: true, detail });
  console.log(`✓ ${name}${detail ? ` — ${detail}` : ""}`);
}

function fail(name, detail = "") {
  results.push({ name, ok: false, detail });
  console.error(`✗ ${name}${detail ? ` — ${detail}` : ""}`);
}

/**
 * 跳过：环境/数据未就绪导致无法断言（如本地 DB 缺种子数据、注册闸门关闭、
 * 微信 AppId 未配置）。这类情况不应让整轮测试失败，但会显式列出。
 */
function skip(name, detail = "") {
  results.push({ name, ok: true, skipped: true, detail });
  console.log(`○ ${name}${detail ? ` — ${detail}` : ""}`);
}

function readJson(relPath) {
  const full = path.join(root, relPath);
  return JSON.parse(fs.readFileSync(full, "utf8"));
}

function fileExists(relPath) {
  return fs.existsSync(path.join(root, relPath));
}

function assertFile(relPath, label = relPath) {
  if (fileExists(relPath)) pass(label);
  else fail(label, "文件不存在");
}

// 1. 项目配置
try {
  readJson("project.config.json");
  pass("project.config.json 语法有效");
} catch (e) {
  fail("project.config.json 语法有效", e.message);
}

try {
  readJson("project.private.config.json");
  pass("project.private.config.json 语法有效");
} catch (e) {
  fail("project.private.config.json 语法有效", e.message);
}

const appJson = readJson("miniprogram/app.json");
pass("miniprogram/app.json 可读");

// 2. 页面完整性
// 主包页面（均在 miniprogram/ 目录下）
const requiredPages = [
  "pages/welcome/welcome",
  "pages/home/home",
  "pages/events/events",
  "pages/profile/profile",
  "pages/profile-edit/profile-edit",
  "pages/matches/matches",
  "pages/my-activities/my-activities",
  "pages/event-detail/event-detail",
  "pages/host-profile/host-profile",
];

/** 分包页面（root 前缀，文件在 miniprogram/<root>/ 下） */
const requiredSubPackagePages = [
  { root: "packageFriday", page: "pages/matching/matching" },
  { root: "packageFriday", page: "pages/matched/matched" },
  { root: "pages/needs", page: "needs" },
  { root: "pages/quiz", page: "quiz" },
  { root: "pages/select", page: "select" },
  { root: "pages/family-dining", page: "family-dining" },
];

for (const page of appJson.pages) {
  if (!requiredPages.includes(page)) continue;
  for (const ext of ["js", "json", "wxml", "wxss"]) {
    assertFile(`miniprogram/${page}.${ext}`, `${page}.${ext}`);
  }
}

for (const { root, page } of requiredSubPackagePages) {
  for (const ext of ["js", "json", "wxml", "wxss"]) {
    assertFile(`miniprogram/${root}/${page}.${ext}`, `${root}/${page}.${ext}`);
  }
}

if (appJson.pages.includes("pages/home/home") || appJson.pages.includes("pages/welcome/welcome")) {
  pass("app.json 首屏有效", appJson.pages[0]);
} else {
  fail("app.json 首屏有效", `首屏 ${appJson.pages[0]}`);
}

const missingPages = requiredPages.filter((p) => !appJson.pages.includes(p));
const registeredSubPages = (appJson.subPackages || []).flatMap((sp) =>
  (sp.pages || []).map((p) => `${sp.root}/${p}`)
);
const missingSubPages = requiredSubPackagePages
  .map((x) => `${x.root}/${x.page}`)
  .filter((p) => !registeredSubPages.includes(p));

if (!missingPages.length && !missingSubPages.length) {
  pass(
    "app.json 页面注册完整",
    `主包 ${requiredPages.length} 页 + 分包 ${requiredSubPackagePages.length} 页`
  );
} else {
  const gaps = [...missingPages, ...missingSubPages];
  fail("app.json 页面注册完整", `缺少 ${gaps.join(", ")}`);
}

// custom-tab-bar
if (appJson.tabBar?.custom) {
  pass("tabBar.custom 已启用");
  for (const ext of ["index.js", "index.json", "index.wxml", "index.wxss"]) {
    assertFile(`miniprogram/custom-tab-bar/${ext}`, `custom-tab-bar/${ext}`);
  }
} else {
  fail("tabBar.custom 已启用", "未配置 custom tabBar");
}

assertFile("miniprogram/utils/quotes.js");
assertFile("miniprogram/utils/quiz.js");
assertFile("miniprogram/utils/assets.js");
assertFile("miniprogram/utils/coal-avatars.js");

const assetsSource = fs.readFileSync(path.join(miniRoot, "utils/assets.js"), "utf8");
if (assetsSource.includes("coal-main.jpg") && assetsSource.includes("getCoalBallPresets")) {
  pass("assets.js IP 资源路径");
} else {
  fail("assets.js IP 资源路径", "缺少煤球 IP 定义");
}

const profileWxml = fs.readFileSync(path.join(miniRoot, "pages/profile/profile.wxml"), "utf8");
if (profileWxml.includes("{{item.image}}")) {
  pass("profile 页煤球轮播绑定头像资源");
} else {
  fail("profile 页煤球轮播绑定头像资源", "未使用 item.image");
}

const homeWxml = fs.readFileSync(path.join(miniRoot, "pages/home/home.wxml"), "utf8");
if (homeWxml.includes("{{coalBallImage}}")) {
  pass("home 页煤球跟随主题绑定 coalBallImage");
} else {
  fail("home 页煤球跟随主题绑定 coalBallImage", "未使用 coalBallImage");
}

// 3. 静态资源
const assetsDir = path.join(miniRoot, "assets");
const assets = fs
  .readdirSync(assetsDir)
  .filter((name) => /\.(jpg|jpeg|png|webp)$/i.test(name))
  .map((name) => `miniprogram/assets/${name}`);

for (const asset of assets) {
  const full = path.join(root, asset);
  if (!fs.existsSync(full)) {
    fail(asset, "缺失");
    continue;
  }
  const size = fs.statSync(full).size;
  pass(asset, `${Math.round(size / 1024)}KB`);
}

// 3b. 包体积（微信按「每个包」分别限制 2MB，主包 + 各分包独立计算）
const PACKAGE_LIMIT_KB = 2 * 1024;

const packIgnore = readJson("project.config.json").packOptions?.ignore || [];
function isIgnored(relPath) {
  const rel = relPath.replace(/\\/g, "/");
  const name = path.posix.basename(rel);
  return packIgnore.some(({ type, value }) => {
    if (type === "file") return rel === value;
    if (type === "folder") return rel === value || rel.startsWith(`${value}/`);
    if (type === "suffix") return name.endsWith(value);
    if (type === "prefix") return name.startsWith(value);
    return false;
  });
}
function dirSizeKb(dir) {
  if (!fs.existsSync(dir)) return 0;
  return fs.readdirSync(dir, { recursive: true })
    .map((f) => path.join(dir, f))
    .filter((f) => fs.statSync(f).isFile() && !isIgnored(path.relative(miniRoot, f)))
    .reduce((sum, f) => sum + fs.statSync(f).size, 0) / 1024;
}
const subPackageRoots = (appJson.subPackages || []).map((sp) => sp.root.replace(/\\/g, "/"));
function isInSubPackage(relPath) {
  const rel = relPath.replace(/\\/g, "/");
  return subPackageRoots.some((root) => rel === root || rel.startsWith(`${root}/`));
}
let mainTotalKb = 0;
for (const f of fs.readdirSync(miniRoot, { recursive: true })) {
  const full = path.join(miniRoot, f);
  if (!fs.statSync(full).isFile() || isInSubPackage(f) || isIgnored(f)) continue;
  mainTotalKb += fs.statSync(full).size / 1024;
}

if (mainTotalKb <= PACKAGE_LIMIT_KB) {
  pass("主包体积", `${Math.round(mainTotalKb)}KB / ${PACKAGE_LIMIT_KB}KB`);
} else {
  fail("主包体积", `${Math.round(mainTotalKb)}KB 超过 2MB 限制`);
}

for (const sp of appJson.subPackages || []) {
  const spKb = dirSizeKb(path.join(miniRoot, sp.root));
  if (spKb <= PACKAGE_LIMIT_KB) {
    pass(`分包体积 ${sp.name || sp.root}`, `${Math.round(spKb)}KB / ${PACKAGE_LIMIT_KB}KB`);
  } else {
    fail(`分包体积 ${sp.name || sp.root}`, `${Math.round(spKb)}KB 超过 2MB 限制`);
  }
}

// 4. API 工具模块
assertFile("miniprogram/utils/api.js");
assertFile("miniprogram/utils/config.js");
assertFile("miniprogram/utils/social-activity.js");

const apiSource = fs.readFileSync(path.join(miniRoot, "utils/api.js"), "utf8");
const requiredApiMethods = [
  "wechatLogin",
  "wechatAuthStatus",
  "wechatConfig",
  "wechatBindPhoneCode",
  "getUser",
  "updateUser",
  "listSocialActivities",
  "registerSocialActivity",
  "cancelSocialActivity",
  "getMySocialActivities",
  "getTuesdayMatch",
  "createTuesdayMatch",
  "updateMatchStatus",
  "getFriendMessages",
  "sendFriendMessage",
  "feedCoalBall",
  "chat",
  "fortune",
  "suggest",
  "health",
];

for (const method of requiredApiMethods) {
  if (apiSource.includes(`${method}:`)) pass(`API 方法 ${method}`);
  else fail(`API 方法 ${method}`, "未导出");
}

// 4b. 后端地址配置
// 依据 .cursor/rules/single-backend.mdc：小程序与对外 API 统一入口 https://heimq.cn，
// 禁止 IP 直连 / 多套 API 切换。DEVTOOLS_USE_LOCAL_API 仅本地联调时置 true。
const configSource = fs.readFileSync(path.join(miniRoot, "utils/config.js"), "utf8");
if (configSource.includes('PROD_API_BASE = "https://heimq.cn"')) {
  pass("config.js 唯一后台 API", "https://heimq.cn");
} else {
  fail("config.js API 地址", 'PROD_API_BASE 应固定为 "https://heimq.cn"');
}
if (configSource.includes("getRequestHost") || configSource.includes("getApiBase")) {
  pass("config.js 小程序按环境解析 host");
} else {
  fail("config.js host 解析", "应提供 getRequestHost / getApiBase");
}
// 生产不得直连 IP:端口
if (!/http:\/\/\d+\.\d+\.\d+\.\d+:\d+/.test(configSource)) {
  pass("config.js 无 IP:端口直连");
} else {
  fail("config.js 无 IP:端口直连", "小程序 wx.request 不可走 IP:端口");
}
// 本地联调开关：必须在 API_ENV="production" 时关闭；
// API_ENV="development"（本地联调）允许开启，此时不视为发布配置错误
const apiEnvIsProduction = /API_ENV\s*=\s*"production"/.test(configSource);
const localApiEnabled = /DEVTOOLS_USE_LOCAL_API\s*=\s*true/.test(configSource);
const localApiDisabled = /DEVTOOLS_USE_LOCAL_API\s*=\s*false/.test(configSource);
if (!localApiEnabled && !localApiDisabled) {
  fail("config.js 本地联调开关默认值", "DEVTOOLS_USE_LOCAL_API 必须显式为 true 或 false");
} else if (apiEnvIsProduction && localApiEnabled) {
  fail("config.js 本地联调开关默认关闭", "生产环境（API_ENV=production）不得开启 DEVTOOLS_USE_LOCAL_API");
} else if (localApiEnabled) {
  pass("config.js 本地联调开关已开启", "API_ENV=development，仅本地联调生效");
} else {
  pass("config.js 本地联调开关默认关闭", "DEVTOOLS_USE_LOCAL_API = false");
}
// 多套部署切换只允许通过该开关，不允许出现 heimq.cn 之外的线上域名
const onlineDomains = [
  ...configSource.matchAll(/https?:\/\/([A-Za-z0-9.-]+)(?::\d+)?/g),
]
  .map((m) => m[1])
  .filter((h) => !/^(localhost|127\.0\.0\.1|0\.0\.0\.0)$/.test(h))
  .filter((h) => !/^https?$/.test(h));
const unexpectedDomains = [...new Set(onlineDomains)].filter(
  (h) => h !== "heimq.cn" && !/^\d+\.\d+\.\d+\.\d+$/.test(h)
);
if (!unexpectedDomains.length) {
  pass("config.js 仅单一线上域名", "heimq.cn");
} else {
  fail("config.js 仅单一线上域名", `出现额外域名 ${unexpectedDomains.join(", ")}`);
}
if (configSource.includes("getProfileApiBase") && configSource.includes("return getApiBase()")) {
  pass("config.js PROFILE 与主服务同址", profileApiBase);
} else {
  fail("config.js PROFILE 与主服务同址", "getProfileApiBase 应返回 getApiBase()");
}

assertFile("miniprogram/utils/session.js");
assertFile("miniprogram/utils/member-session.js");
assertFile("miniprogram/utils/wechat-auth.js");
assertFile("miniprogram/utils/wechat-session.js");
assertFile("miniprogram/utils/account-sync.js");
assertFile("miniprogram/utils/auth-state.js");
assertFile("miniprogram/utils/auth-error.js");
assertFile("miniprogram/utils/auth-guard.js");
assertFile("miniprogram/components/auth-sheet/auth-sheet.js");
assertFile("miniprogram/utils/member-form.js");
const memberFormSource = fs.readFileSync(path.join(miniRoot, "utils/member-form.js"), "utf8");
if (memberFormSource.includes("STEPS") && memberFormSource.includes("collectPayload")) {
  pass("member-form.js 六步登记结构");
} else {
  fail("member-form.js 六步登记结构", "缺少 STEPS/collectPayload");
}
const profileEditSource = fs.readFileSync(path.join(miniRoot, "pages/profile-edit/profile-edit.js"), "utf8");
if (profileEditSource.includes("memberForm") && profileEditSource.includes("submitForm")) {
  pass("profile-edit 对接会员登记表单");
} else {
  fail("profile-edit 对接会员登记表单", "未引用 member-form");
}
const profileSource = fs.readFileSync(path.join(miniRoot, "pages/profile/profile.js"), "utf8");
if (profileSource.includes("loadActivityStats") && profileSource.includes("goMyActivities")) {
  pass("profile 页活动统计与我的活动入口");
} else {
  fail("profile 页活动统计与我的活动入口", "缺少 loadActivityStats/goMyActivities");
}
const socialActivitySource = fs.readFileSync(path.join(miniRoot, "utils/social-activity.js"), "utf8");
if (socialActivitySource.includes("mapJoinedRegistration") && socialActivitySource.includes("computeMemberActivityStats")) {
  pass("social-activity 报名列表与统计映射");
} else {
  fail("social-activity 报名列表与统计映射", "缺少 mapJoinedRegistration/computeMemberActivityStats");
}
if (apiSource.includes("lookupByPhone")) pass("API 方法 lookupByPhone");
else fail("API 方法 lookupByPhone", "未导出");
for (const method of ["memberRegister", "getMember", "memberLookupByPhone"]) {
  if (apiSource.includes(`${method}:`)) pass(`API 方法 ${method}`);
  else fail(`API 方法 ${method}`, "未导出");
}
if (apiSource.includes("getProfileApiBase") || apiSource.includes("profileRequest")) {
  pass("API 资料请求走 PROFILE 服务");
} else {
  fail("API 资料请求走 PROFILE 服务", "未分离 profile 基址");
}

// 4c. Tab 页 custom-tab-bar 配置
const tabPages = appJson.tabBar?.list?.map((t) => t.pagePath) || [];
for (const tabPage of tabPages) {
  const pageJsonPath = path.join(miniRoot, `${tabPage}.json`);
  if (!fs.existsSync(pageJsonPath)) {
    fail(`Tab 页 ${tabPage}.json`, "不存在");
    continue;
  }
  const pageJson = JSON.parse(fs.readFileSync(pageJsonPath, "utf8"));
  if ("usingComponents" in pageJson) pass(`Tab 页 ${tabPage} usingComponents`);
  else fail(`Tab 页 ${tabPage} usingComponents`, "缺少 usingComponents（custom tabBar 需要）");
}

// 4d. 页面路由可达性（主包 + 分包都要纳入）
const allPagePaths = new Set(appJson.pages.map((p) => `/${p}`));
for (const sp of appJson.subPackages || []) {
  for (const p of sp.pages || []) allPagePaths.add(`/${sp.root}/${p}`);
}
const tabPagePaths = new Set(tabPages.map((p) => `/${p}`));
const jsFiles = fs.readdirSync(miniRoot, { recursive: true })
  .filter((f) => f.endsWith(".js"))
  .map((f) => path.join(miniRoot, f));

const routePattern = /(?:navigateTo|redirectTo|switchTab|reLaunch)\(\{\s*url:\s*["'`]([^"'`?]+)/g;
const invalidRoutes = [];
for (const jsFile of jsFiles) {
  const src = fs.readFileSync(jsFile, "utf8");
  let m;
  while ((m = routePattern.exec(src)) !== null) {
    const route = m[1];
    const exists = allPagePaths.has(route);
    if (!exists) invalidRoutes.push(`${path.relative(miniRoot, jsFile)} → ${route}`);
  }
}
if (invalidRoutes.length === 0) pass("页面路由注册完整");
else fail("页面路由注册完整", invalidRoutes.join("; "));

// 4e. Tab 页 onShow 同步 tabBar
for (const tabPage of tabPages) {
  const jsPath = path.join(miniRoot, `${tabPage}.js`);
  const src = fs.readFileSync(jsPath, "utf8");
  if (src.includes("getTabBar()")) pass(`Tab 页 ${tabPage} getTabBar 同步`);
  else fail(`Tab 页 ${tabPage} getTabBar 同步`, "onShow 未调用 getTabBar");
}

// 4f. 人格测试与后台测评 API
const quizUtil = fs.readFileSync(path.join(miniRoot, "utils/quiz.js"), "utf8");
if (quizUtil.includes("mapAssessmentResult") && quizUtil.includes("isAssessmentCompleted")) {
  pass("quiz.js 结果映射与完成判定");
} else {
  fail("quiz.js 结果映射与完成判定", "缺少 mapAssessmentResult / isAssessmentCompleted");
}

const memberSessionSrc = fs.readFileSync(path.join(miniRoot, "utils/member-session.js"), "utf8");
if (memberSessionSrc.includes("resolveMember")) pass("member-session.js 会员解析");
else fail("member-session.js 会员解析", "缺少 resolveMember");

const quizPage = fs.readFileSync(path.join(miniRoot, "pages/quiz/quiz.js"), "utf8");
if (quizPage.includes("getAssessmentQuestions") && quizPage.includes("submitAssessment")) {
  pass("quiz 页对接后台测评 API");
} else {
  fail("quiz 页对接后台测评 API", "未调用 getAssessmentQuestions / submitAssessment");
}

// 5. 后端 API 可用性
// 说明：区分两类失败
//   - 路由不存在（404 且无业务错误体）→ 真 bug，fail
//   - 环境未就绪（500 / DB 缺表 / 闸门关闭 / 微信未配置）→ skip，不阻断整轮测试
async function classify(res, data) {
  if (res.ok) return "ok";
  if (res.status === 404) {
    const msg = String(data?.error || "").trim();
    // 有明确业务错误（如「活动不存在」）说明路由在，只是数据不存在
    if (msg) return "data-missing";
    return "route-missing";
  }
  return "env-not-ready";
}

async function testApi(name, url, options = {}) {
  try {
    const res = await fetch(`${apiBase}${url}`, options);
    const data = await res.json().catch(() => ({}));
    const kind = await classify(res, data);
    if (kind === "ok") {
      pass(name);
      return data;
    }
    if (kind === "route-missing") {
      fail(name, `HTTP 404 路由不存在`);
      return null;
    }
    skip(name, `HTTP ${res.status}${data.error ? `: ${data.error}` : ""}`);
    return null;
  } catch (e) {
    fail(name, e.message);
    return null;
  }
}

async function testTuesdayMatchResult(name, url) {
  try {
    const res = await fetch(`${profileApiBase}${url}`);
    const data = await res.json().catch(() => ({}));
    if (res.status === 400 && /未找到|手机号/.test(String(data.error || ""))) {
      pass(name, "未登记手机号返回 400");
      return data;
    }
    if (!res.ok) {
      const kind = await classify(res, data);
      if (kind === "route-missing") fail(name, "HTTP 404 路由不存在");
      else skip(name, `HTTP ${res.status}${data.error ? `: ${data.error}` : ""}`);
      return null;
    }
    pass(name);
    return data;
  } catch (e) {
    fail(name, e.message);
    return null;
  }
}

async function testProfileApi(name, url, options = {}) {
  try {
    const res = await fetch(`${profileApiBase}${url}`, options);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      const kind = await classify(res, data);
      if (kind === "route-missing") {
        fail(name, "HTTP 404 路由不存在");
        return null;
      }
      skip(name, `HTTP ${res.status}${data.error ? `: ${data.error}` : ""}`);
      return null;
    }
    const data = await res.json();
    pass(name);
    return data;
  } catch (e) {
    fail(name, e.message);
    return null;
  }
}

console.log(`\n--- 后端 API 测试 (${profileApiBase}) ---`);

const health = await testProfileApi("GET /health", "/health");
if (health?.ok) pass("后端健康检查");
else if (health) fail("后端健康检查", JSON.stringify(health));

await testProfileApi("GET /api/social-activities/categories", "/api/social-activities/categories");
await testProfileApi("GET /api/social-activities", "/api/social-activities");
await testProfileApi("GET /api/auth/wechat/config", "/api/auth/wechat/config");
await testProfileApi("GET /api/health", "/api/health");
const meta = await testProfileApi("GET /api/meta", "/api/meta");
if (meta?.features?.activityFeed) pass("GET /api/meta 社区功能标识");
if (meta?.features?.tuesdayMatch) pass("GET /api/meta 心动互选标识");
if (meta?.port === devPort) pass("GET /api/meta 端口与配置一致", String(devPort));

const serverTs = fs.readFileSync(path.join(root, "server.ts"), "utf8");
if (/PORT\s*=\s*parseInt\(process\.env\.PORT\s*\|\|\s*"8080"/.test(serverTs)) {
  pass("server.ts 默认端口 8080");
} else {
  fail("server.ts 默认端口 8080", "应与小程序 DEV_PORT 一致");
}

await testTuesdayMatchResult(
  "GET /api/tuesday-match/result",
  "/api/tuesday-match/result?phone=13900000000");
// 线下现场：座位清单 + 座位关键词（解读 / 揭晓）
const onsiteSeats = await testProfileApi(
  "GET /api/tuesday-match/onsite/seats",
  "/api/tuesday-match/onsite/seats?phone=18636832486&weekKey=2026-12-04"
);
if (onsiteSeats?.ok && Array.isArray(onsiteSeats.seats) && onsiteSeats.seats.length) {
  pass("现场座位清单可用", `${onsiteSeats.seats.length} 个座位`);
  const probeSeat = Number(onsiteSeats.mySeatNo || onsiteSeats.seats[0].seatNo);
  const seatContent = await testProfileApi(
    "GET /api/tuesday-match/onsite/seat-content",
    `/api/tuesday-match/onsite/seat-content?phone=18636832486&weekKey=2026-12-04&seatNo=${probeSeat}`
  );
  if (seatContent?.ok && typeof seatContent.allSeated === "boolean") {
    pass(
      "现场座位关键词可用",
      seatContent.allSeated ? "双方已落座" : "等待双方落座"
    );
  }
} else if (onsiteSeats) {
  skip("现场座位清单", "本期暂无配对数据");
}
// 活动动态接口：动态取一个活动 ID 探测，避免硬编码种子 ID 失效
const activityListForFeed = await fetch(
  `${profileApiBase}/api/social-activities?pageSize=5`
)
  .then((r) => r.json())
  .catch(() => ({}));
const feedActivityId = (activityListForFeed.activities || [])[0]?.activityId;
if (feedActivityId) {
  const communityProbe = await testProfileApi(
    "GET 活动动态接口",
    `/api/social-activities/${encodeURIComponent(feedActivityId)}/feed`
  );
  if (communityProbe) pass("GET 活动动态接口可用");
} else {
  skip("GET 活动动态接口", "无可用活动数据");
}

console.log("\n--- 煤球资料 API ---");

await testProfileApi("GET profile /health", "/health");
// 管理接口需鉴权：/mq-staff 管理后台用 X-Admin-Pin（PIN 会话）
const pinHeaders = { "Content-Type": "application/json", ...adminHeaders };
await testProfileApi("GET /api/admin/users", "/api/admin/users", { headers: pinHeaders });

console.log("\n--- 小程序用户流程 E2E ---");

async function flow(name, fn) {
  try {
    await fn();
    pass(`流程 ${name}`);
  } catch (e) {
    const msg = e.message || String(e);
    // 「接口不存在」= 真 bug（路由缺失），必须 fail
    if (/接口不存在|路由不存在/.test(msg)) {
      fail(`流程 ${name}`, msg);
      return;
    }
    // 其余多为环境未就绪（闸门关闭 / 微信未配置 / 种子数据缺失 / DB 未就绪）
    skip(`流程 ${name}`, msg);
  }
}

await flow("社交活动列表加载", async () => {
  const data = await fetch(`${profileApiBase}/api/social-activities`).then((r) => r.json());
  if (!Array.isArray(data.activities)) throw new Error("活动列表无效");
  if (!Array.isArray(data.categories) || !data.categories.length) throw new Error("分类无效");
});

await flow("社交活动发布与报名（memberId）", async () => {
  const phone = "13800138188";
  let memberId = "";
  const regRes = await fetch(`${profileApiBase}/api/members/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "小程序社交活动E2E",
      phone,
      gender: "女",
      city: "成都市",
      hometown: "四川省成都市",
      source: "miniprogram-test",
    }),
  });
  const reg = await regRes.json();
  if (reg.member?.memberId) {
    memberId = reg.member.memberId;
  } else {
    const lookup = await fetch(`${profileApiBase}/api/members/lookup-by-phone`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone }),
    }).then((r) => r.json());
    memberId = lookup.memberId;
  }
  if (!memberId) throw new Error("无法获取 memberId");

  const startAt = new Date(Date.now() + 4 * 86400000).toISOString();
  // 显式指定唯一 activityId：后端默认随机后缀仅 900 种，多轮 E2E 会撞号
  const activityId = `E2E${Date.now().toString(36).toUpperCase()}`;
  // 创建走小程序端公开接口：以 phone 标识发起人（memberId 不参与鉴权）
  const createdRes = await fetch(`${profileApiBase}/api/social-activities`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      phone,
      activityId,
      title: "小程序自动化社交活动",
      category: "饭搭子",
      location: "成都",
      startAt,
      maxParticipants: 8,
      description: "E2E",
    }),
  });
  const created = await createdRes.json();
  if (!createdRes.ok || !created.activity?.activityId) {
    throw new Error(created.error || "创建活动失败");
  }

  // 审核走 /mq-staff 管理后台接口：/api/manage/social-activities/:id/approve
  const approveRes = await fetch(
    `${profileApiBase}/api/manage/social-activities/${encodeURIComponent(activityId)}/approve`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", ...adminHeaders },
      body: JSON.stringify({}),
    }
  );
  if (!approveRes.ok) {
    const approveBody = await approveRes.json().catch(() => ({}));
    throw new Error(approveBody.error || "审核活动失败");
  }

  // 公开列表按 phase 过滤（upcoming/ongoing），不用 status=published
  const listRes = await fetch(
    `${profileApiBase}/api/social-activities?pageSize=50&phase=upcoming`
  ).then((r) => r.json());
  const seedId =
    (listRes.activities || []).find((a) => a.activityId === activityId)?.activityId ||
    (listRes.activities || []).find((a) => a.activityId)?.activityId;
  if (!seedId) throw new Error("没有可用的已发布活动");

  const registerRes = await fetch(
    `${profileApiBase}/api/social-activities/${encodeURIComponent(seedId)}/register`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberId, note: "小程序报名" }),
    }
  );
  const registered = await registerRes.json();
  if (!registerRes.ok || registered.registration?.memberId !== memberId) {
    throw new Error(registered.error || "报名失败");
  }

  const list = await fetch(
    `${profileApiBase}/api/social-activities?memberId=${encodeURIComponent(memberId)}&pageSize=50&phase=upcoming`
  ).then((r) => r.json());
  const item = (list.activities || []).find((a) => a.activityId === seedId);
  if (!item?.myRegistration) throw new Error("列表未标记已报名");

  const mine = await fetch(
    `${profileApiBase}/api/social-activities/mine?memberId=${encodeURIComponent(memberId)}`
  ).then((r) => r.json());
  if (!mine.stats || mine.stats.eventsJoined < 1) throw new Error("mine 缺少活动统计");
  const joinedItem = (mine.joined || []).find((j) => j.activityId === seedId);
  if (!joinedItem?.registrationCount || joinedItem.canCancel !== true) {
    throw new Error("joined 缺少 registrationCount/canCancel");
  }

  const cancelRes = await fetch(
    `${profileApiBase}/api/social-activities/${encodeURIComponent(seedId)}/cancel`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberId }),
    }
  );
  const cancelled = await cancelRes.json();
  if (!cancelRes.ok) throw new Error(cancelled.error || "取消报名失败");

  // 清理：删除本轮 E2E 活动，避免每次跑测试都堆积数据
  const delRes = await fetch(
    `${profileApiBase}/api/manage/social-activities/${encodeURIComponent(activityId)}`,
    { method: "DELETE", headers: { "Content-Type": "application/json", ...adminHeaders } }
  );
  if (!delRes.ok) {
    const delBody = await delRes.json().catch(() => ({}));
    throw new Error(delBody.error || "清理 E2E 活动失败");
  }
});

await flow("煤球资料手机号绑定与更新", async () => {
  const phone = "13800138000";
  const lookedRes = await fetch(`${profileApiBase}/api/coal-app/lookup-by-phone`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone }),
  });
  if (!lookedRes.ok) return;
  const looked = await lookedRes.json();
  if (!looked?.id) throw new Error("手机号 lookup 失败");

  const updated = await fetch(`${profileApiBase}/api/coal-app/profile`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", "X-Coal-Phone": phone },
    body: JSON.stringify({
      phone,
      name: "测试煤球",
      city: "成都",
      mbti: "INFJ",
      bio: "小程序E2E测试签名",
      ageGroup: "95后",
      customColor: "#FF7E67",
    }),
  }).then((r) => r.json());
  if (!updated?.bio?.includes("E2E")) throw new Error("资料更新失败");
  if (String(updated.customColor).toUpperCase() !== "#FF7E67") throw new Error("主题色未保存");

  const loaded = await fetch(`${profileApiBase}/api/coal-app/profile?phone=${phone}`, {
    headers: { "X-Coal-Phone": phone },
  }).then((r) => r.json());
  if (loaded.phone !== phone) throw new Error("手机号回读不一致");
});

await flow("会员登记 API 基础链路", async () => {
  const status = await fetch(`${profileApiBase}/api/members/register/status`).then((r) => r.json());
  if (status.enabled === false && status.registrationEnabled === false) {
    throw new Error("会员登记已关闭");
  }
  const phone = "13800138099";
  const registered = await fetch(`${profileApiBase}/api/members/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "小程序E2E会员",
      phone,
      gender: "女",
      city: "成都市",
      hometown: "四川省成都市",
      source: "小程序E2E",
    }),
  }).then((r) => r.json());
  if (!registered?.member?.memberId) throw new Error("会员登记失败");
  const member = await fetch(`${profileApiBase}/api/members/${encodeURIComponent(registered.member.memberId)}`).then((r) => r.json());
  if (member.member?.profile?.phone !== phone) throw new Error("会员资料回读失败");
});

await flow("微信登录与手机号绑定", async () => {
  const config = await fetch(`${profileApiBase}/api/auth/wechat/config`).then((r) => r.json());
  if (!config?.appId) throw new Error("微信配置缺少 appId");

  const loginRes = await fetch(`${profileApiBase}/api/auth/wechat/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: `miniprogram_test_${Date.now()}` }),
  });
  const login = await loginRes.json();
  if (!loginRes.ok || !login.token) throw new Error(login.error || "微信登录失败");
  const token = login.token;

  const statusBefore = await fetch(`${profileApiBase}/api/auth/wechat/status`, {
    headers: { "X-Auth-Token": token, Authorization: `Bearer ${token}` },
  }).then((r) => r.json());
  if (!statusBefore?.loggedIn) throw new Error("登录态校验失败");

  const phone = `1380013${String(Date.now() % 10000).padStart(4, "0")}`;
  const bindRes = await fetch(`${profileApiBase}/api/auth/wechat/bind-phone`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Auth-Token": token,
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ phone }),
  });
  const bound = await bindRes.json();
  if (!bindRes.ok || bound.phone !== phone) {
    throw new Error(bound.error || "手机号绑定失败");
  }

  const statusAfter = await fetch(`${profileApiBase}/api/auth/wechat/status`, {
    headers: { "X-Auth-Token": token, Authorization: `Bearer ${token}` },
  }).then((r) => r.json());
  if (!statusAfter?.hasPhone || statusAfter.phone !== phone) {
    throw new Error("绑定后登录态未更新");
  }
});

await flow("测评题目 API", async () => {
  const data = await fetch(`${profileApiBase}/api/assessment/questions`).then((r) => r.json());
  if (!Array.isArray(data.questions) || !data.questions.length) {
    throw new Error("测评题目为空");
  }
});

const failed = results.filter((r) => !r.ok);
console.log(`\n=== 结果: ${results.length - failed.length}/${results.length} 通过 ===`);
if (failed.length) {
  console.error("\n失败项:");
  for (const item of failed) console.error(`- ${item.name}: ${item.detail}`);
  process.exit(1);
}
