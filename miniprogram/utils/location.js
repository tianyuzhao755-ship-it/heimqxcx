const GEO_SUFFIX = /\s*\[geo:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)\]\s*$/;
const { isMockLocationEnabled, getMockLocation } = require("./config");

const USER_LOC_KEY = "coal_user_location";
const ACTIVITY_LOC_DRAFT_KEY = "coal_activity_location_draft";
const MAP_MARKER_ICON = "/assets/match-trio-heart.png";
const MAP_MARKER_SIZE = 36;

function markerNumericId(id) {
  if (typeof id === "number" && Number.isFinite(id)) {
    return Math.abs(Math.floor(id)) % 1000000 || 1;
  }
  const text = String(id || "0");
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) % 1000000;
  }
  return hash || 1;
}

function buildMapMarkers(latitude, longitude, id, options) {
  const opts = options && typeof options === "object" ? options : {};
  const lat = normalizeCoord(latitude);
  const lng = normalizeCoord(longitude);
  if (lat == null || lng == null) return [];
  const marker = {
    id: markerNumericId(id),
    latitude: lat,
    longitude: lng
  };
  if (!opts.defaultIcon) {
    marker.iconPath = MAP_MARKER_ICON;
    marker.width = MAP_MARKER_SIZE;
    marker.height = MAP_MARKER_SIZE;
    marker.anchor = { x: 0.5, y: 1 };
    marker.callout = {
      content: "活动地点",
      display: "ALWAYS",
      padding: 8,
      borderRadius: 6,
      fontSize: 12,
      color: "#ffffff",
      bgColor: "#1c1c1e",
      borderWidth: 1,
      borderColor: "#333333"
    };
  }
  return [marker];
}

function normalizeCoord(value) {
  const n = typeof value === "number" ? value : parseFloat(String(value || ""));
  return Number.isFinite(n) ? n : null;
}

function formatLocationWithGeo(name, latitude, longitude) {
  const label = String(name || "").trim();
  const lat = normalizeCoord(latitude);
  const lng = normalizeCoord(longitude);
  if (!label) return "";
  if (lat == null || lng == null) return label;
  return `${label} [geo:${lat},${lng}]`;
}

function parseLocationGeo(raw) {
  const text = String(raw || "").trim();
  if (!text) {
    return { locationDisplay: "", latitude: null, longitude: null, hasMap: false };
  }
  const match = text.match(GEO_SUFFIX);
  if (!match) {
    return { locationDisplay: text, latitude: null, longitude: null, hasMap: false };
  }
  const latitude = parseFloat(match[1]);
  const longitude = parseFloat(match[2]);
  const locationDisplay = text.replace(GEO_SUFFIX, "").trim();
  const hasMap = Number.isFinite(latitude) && Number.isFinite(longitude);
  return { locationDisplay, latitude, longitude, hasMap };
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatDistance(km) {
  if (km == null || !Number.isFinite(km)) return "";
  if (km < 0.1) return "<100m";
  if (km < 1) return `${Math.round(km * 1000)}m`;
  if (km < 10) return `${km.toFixed(1)}km`;
  return `${Math.round(km)}km`;
}

function buildMockUserLocation() {
  const mock = getMockLocation();
  return {
    latitude: normalizeCoord(mock.latitude),
    longitude: normalizeCoord(mock.longitude),
    label: mock.label || "开发假定位"
  };
}

function buildMockChooseLocationResult() {
  const mock = getMockLocation();
  return {
    name: mock.name || mock.label || "开发假定位",
    address: mock.address || mock.label || "",
    latitude: normalizeCoord(mock.latitude),
    longitude: normalizeCoord(mock.longitude)
  };
}

function resolveMockUserLocation() {
  const loc = buildMockUserLocation();
  if (loc.latitude == null || loc.longitude == null) {
    return Promise.reject(new Error("假定位坐标无效"));
  }
  saveUserLocation(loc);
  return Promise.resolve(loc);
}

function saveUserLocation(loc) {
  if (!loc || !Number.isFinite(loc.latitude) || !Number.isFinite(loc.longitude)) return;
  try {
    wx.setStorageSync(USER_LOC_KEY, {
      latitude: loc.latitude,
      longitude: loc.longitude,
      label: loc.label || "我的位置",
      updatedAt: Date.now()
    });
  } catch (e) {}
}

function getCachedUserLocation() {
  try {
    const raw = wx.getStorageSync(USER_LOC_KEY);
    if (!raw || !Number.isFinite(raw.latitude) || !Number.isFinite(raw.longitude)) return null;
    return raw;
  } catch (e) {
    return null;
  }
}

function formatLocationError(err) {
  const msg = String((err && err.errMsg) || (err && err.message) || "");
  if (!msg || /cancel/i.test(msg)) return "";
  if (/privacy|errno:\s*112|api scope is not declared/i.test(msg)) {
    return "需同意隐私协议，并在后台声明位置权限";
  }
  if (/auth deny|auth denied|authorize|permission|未授权/i.test(msg)) {
    return "请授权位置信息";
  }
  if (/requiredPrivateInfos/i.test(msg)) {
    return "位置接口未在 app.json 声明";
  }
  if (/system permission denied|gps/i.test(msg)) {
    return "请开启手机定位服务";
  }
  return "定位失败，请重试";
}

function openLocationSettings(onGranted, onDenied, scope) {
  wx.showModal({
    title: "需要位置权限",
    content: "到场打卡、地图选点与附近推荐需要开启位置信息权限",
    confirmText: "去设置",
    success(res) {
      if (!res.confirm) {
        if (onDenied) onDenied(new Error("未授权位置权限"));
        return;
      }
      wx.openSetting({
        success(settingRes) {
          const auth = (settingRes && settingRes.authSetting) || {};
          if (auth[scope]) {
            if (onGranted) onGranted();
          } else if (onDenied) {
            onDenied(new Error("未授权位置权限"));
          }
        },
        fail: () => {
          if (onDenied) onDenied(new Error("无法打开设置"));
        }
      });
    }
  });
}

function ensurePrivacyAuthorize() {
  return new Promise((resolve, reject) => {
    if (typeof wx.getPrivacySetting !== "function") {
      resolve();
      return;
    }
    wx.getPrivacySetting({
      success(res) {
        if (!res.needAuthorization) {
          resolve();
          return;
        }
        require("./privacy-auth").requestAuthorization().then(resolve).catch(reject);
      },
      fail: (err) => reject(err || new Error("无法读取隐私设置"))
    });
  });
}

function ensureLocationPermission(scope = "scope.userFuzzyLocation") {
  return ensurePrivacyAuthorize().then(
    () =>
      new Promise((resolve, reject) => {
        wx.getSetting({
          success(setting) {
            const auth = (setting && setting.authSetting) || {};
            const locAuth = auth[scope];
            if (locAuth === true) {
              resolve();
              return;
            }
            if (locAuth === false) {
              openLocationSettings(resolve, reject, scope);
              return;
            }
            wx.authorize({
              scope,
              success: () => resolve(),
              fail: () => openLocationSettings(resolve, reject, scope)
            });
          },
          fail: (err) => reject(err || new Error("无法读取权限设置"))
        });
      })
  );
}

// 静默读取已有授权，不在页面展示时重复弹出授权窗口。
function hasLocationPermission(scope = "scope.userLocation") {
  return new Promise((resolve) => {
    if (typeof wx.getSetting !== "function") return resolve(false);
    wx.getSetting({ success: setting => resolve(!!(setting && setting.authSetting && setting.authSetting[scope] === true)), fail: () => resolve(false) });
  });
}

function getLocationApi(options) {
  const opts = options && typeof options === "object" ? options : {};
  return new Promise((resolve, reject) => {
    if (typeof wx.getLocation !== "function") {
      reject(new Error("当前基础库不支持定位，请升级微信"));
      return;
    }
    wx.getLocation({
      type: opts.type || "gcj02",
      success: resolve,
      fail: reject
    });
  });
}

function getCurrentCoords() {
  if (isMockLocationEnabled()) {
    const mock = buildMockUserLocation();
    return Promise.resolve({
      latitude: mock.latitude,
      longitude: mock.longitude
    });
  }
  return getLocationApi().then((res) => ({
    latitude: normalizeCoord(res.latitude),
    longitude: normalizeCoord(res.longitude)
  }));
}

function chooseMapLocation(preferred) {
  if (isMockLocationEnabled()) {
    return Promise.resolve(buildMockChooseLocationResult());
  }

  const openPicker = (coords) =>
    new Promise((resolve, reject) => {
      const opts = {
        success: resolve,
        fail: reject
      };
      if (coords && coords.latitude != null && coords.longitude != null) {
        opts.latitude = coords.latitude;
        opts.longitude = coords.longitude;
      }
      wx.chooseLocation(opts);
    });

  const prefLat = normalizeCoord(preferred && preferred.latitude);
  const prefLng = normalizeCoord(preferred && preferred.longitude);
  const preferredCoords =
    prefLat != null && prefLng != null ? { latitude: prefLat, longitude: prefLng } : null;

  return ensureLocationPermission("scope.userLocation")
    .then(() => openPicker(preferredCoords));
}

function fetchUserLocationCoords() {
  return getLocationApi()
    .then((res) => {
      const loc = {
        latitude: normalizeCoord(res.latitude),
        longitude: normalizeCoord(res.longitude),
        label: "我的位置"
      };
      if (loc.latitude == null || loc.longitude == null) {
        throw new Error("定位坐标无效");
      }
      saveUserLocation(loc);
      return loc;
    })
    .catch((err) => {
      const cached = getCachedUserLocation();
      if (cached) return cached;
      throw err || new Error("无法获取定位");
    });
}

function requestUserLocation(options) {
  options = options || {};
  if (isMockLocationEnabled()) {
    return resolveMockUserLocation();
  }

  if (options.nativeAuth) {
    return fetchUserLocationCoords();
  }

  return ensureLocationPermission().then(() => fetchUserLocationCoords());
}

/**
 * 全局共享定位：整个小程序生命周期内只向系统申请一次位置授权。
 * - 已有缓存坐标：直接复用（不再触发任何权限弹窗）
 * - 首次调用：申请一次授权并缓存坐标
 * - 后续调用：复用同一个 in-flight Promise / 已授权结果，不再重复申请
 */
let _locationPromise = null;
let _locationResolved = null;

function ensureUserLocation(options) {
  options = options || {};
  const cached = getCachedUserLocation();
  if (cached) {
    _locationResolved = cached;
    return Promise.resolve(cached);
  }
  if (_locationPromise) return _locationPromise;

  _locationPromise = requestUserLocation(options)
    .then((loc) => {
      _locationResolved = loc;
      return loc;
    })
    .catch((err) => {
      // 授权失败后允许下次重试（用户可能在设置里重新开启）
      _locationPromise = null;
      throw err;
    });
  return _locationPromise;
}

/** 是否已经拿到过坐标（页面据此避免重复请求） */
function hasUserLocation() {
  if (_locationResolved) return true;
  return !!getCachedUserLocation();
}

/** 主动重新定位（用户手动点击「点击定位」时用），会强制刷新一次 */
function refreshUserLocation(options) {
  options = options || {};
  _locationPromise = null;
  _locationResolved = null;
  return ensureUserLocation(options);
}

function extractPlaceName(locationDisplay) {
  const text = String(locationDisplay || "").trim();
  if (!text) return "待定";
  const sep = text.indexOf(" · ");
  return sep >= 0 ? text.slice(0, sep).trim() || "待定" : text;
}

function buildLocationLine(locationDisplay, distanceText) {
  const name = extractPlaceName(locationDisplay);
  const dist = String(distanceText || "").trim();
  return dist ? `${name} · ${dist}` : name;
}

function attachDistanceFields(item, userLat, userLng) {
  if (!item) return item;
  const next = { ...item };
  if (next.hasMap && Number.isFinite(userLat) && Number.isFinite(userLng)) {
    const km = haversineKm(userLat, userLng, next.latitude, next.longitude);
    next.distanceKm = km;
    next.distanceText = formatDistance(km);
  } else {
    next.distanceKm = null;
    next.distanceText = "";
  }
  next.locationPlaceName = extractPlaceName(next.locationDisplay);
  next.locationLine = buildLocationLine(next.locationDisplay, next.distanceText);
  if (next.hasMap) {
    next.mapMarkers = buildMapMarkers(next.latitude, next.longitude, next.activityId || 1);
  }
  return next;
}

function sortByDistance(list) {
  const rows = (list || []).slice();
  rows.sort((a, b) => {
    const da = a.distanceKm;
    const db = b.distanceKm;
    if (da == null && db == null) return 0;
    if (da == null) return 1;
    if (db == null) return -1;
    return da - db;
  });
  return rows;
}

function saveActivityLocationDraft(payload) {
  if (!payload) return;
  const lat = normalizeCoord(payload.latitude);
  const lng = normalizeCoord(payload.longitude);
  if (lat == null || lng == null) return;
  try {
    wx.setStorageSync(ACTIVITY_LOC_DRAFT_KEY, {
      locationName: String(payload.locationName || "").trim(),
      locationAddress: String(payload.locationAddress || "").trim(),
      latitude: lat,
      longitude: lng,
      updatedAt: Date.now()
    });
  } catch (e) {}
}

function loadActivityLocationDraft() {
  try {
    const raw = wx.getStorageSync(ACTIVITY_LOC_DRAFT_KEY);
    if (!raw) return null;
    const lat = normalizeCoord(raw.latitude);
    const lng = normalizeCoord(raw.longitude);
    if (lat == null || lng == null) return null;
    return {
      locationName: String(raw.locationName || "").trim(),
      locationAddress: String(raw.locationAddress || "").trim(),
      latitude: lat,
      longitude: lng
    };
  } catch (e) {
    return null;
  }
}

function clearActivityLocationDraft() {
  try {
    wx.removeStorageSync(ACTIVITY_LOC_DRAFT_KEY);
  } catch (e) {}
}

function buildLocationDisplay(name, address) {
  const n = String(name || "").trim();
  const a = String(address || "").trim();
  if (n && a && a !== n) return `${n} · ${a}`;
  return n || a || "";
}

function buildLocationPagePatch(draft, options) {
  if (!draft) return { hasLocation: false, locationMarkers: [] };
  const lat = normalizeCoord(draft.latitude);
  const lng = normalizeCoord(draft.longitude);
  if (lat == null || lng == null) {
    return { hasLocation: false, locationMarkers: [] };
  }
  return {
    locationName: draft.locationName || "",
    locationAddress: draft.locationAddress || "",
    locationDisplay: buildLocationDisplay(draft.locationName, draft.locationAddress),
    latitude: lat,
    longitude: lng,
    hasLocation: true,
    locationMarkers: buildMapMarkers(lat, lng, 1, options)
  };
}

function parseChooseLocationResult(res) {
  if (!res) return null;
  const latitude = normalizeCoord(res.latitude);
  const longitude = normalizeCoord(res.longitude);
  if (latitude == null || longitude == null) return null;
  const locationName = String(res.name || res.address || "已选位置").trim();
  const locationAddress = String(res.address || res.name || "").trim();
  return { locationName, locationAddress, latitude, longitude };
}

module.exports = {
  MAP_MARKER_ICON,
  formatLocationWithGeo,
  parseLocationGeo,
  parseChooseLocationResult,
  formatLocationError,
  haversineKm,
  formatDistance,
  buildMapMarkers,
  saveUserLocation,
  getCachedUserLocation,
  ensurePrivacyAuthorize,
  ensureLocationPermission,
  hasLocationPermission,
  chooseMapLocation,
  getCurrentCoords,
  requestUserLocation,
  ensureUserLocation,
  hasUserLocation,
  refreshUserLocation,
  attachDistanceFields,
  sortByDistance,
  normalizeCoord,
  saveActivityLocationDraft,
  loadActivityLocationDraft,
  clearActivityLocationDraft,
  buildLocationDisplay,
  buildLocationPagePatch,
  isMockLocationEnabled,
  getMockLocation
};
