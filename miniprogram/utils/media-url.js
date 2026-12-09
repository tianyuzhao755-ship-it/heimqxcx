const { getProfileApiBase } = require("./config");
const { getDeviceInfo } = require("./device");

const tempCache = Object.create(null);

function isDevtoolsRuntime() {
  try {
    return getDeviceInfo().platform === "devtools";
  } catch (e) {
    return false;
  }
}

function isMiniProgramAsset(url) {
  return (
    typeof url === "string" &&
    (url.startsWith("/assets/") || url.startsWith("/packageFriday/assets/"))
  );
}

function normalizeAssetUrl(url) {
  if (!url || typeof url !== "string") return "";
  const trimmed = url.trim();
  if (!trimmed) return "";
  if (isMiniProgramAsset(trimmed)) return trimmed;
  const assetMatch = trimmed.match(/^https?:\/\/[^/]+\/(assets\/[^?#]+)/i);
  if (assetMatch) return `/${assetMatch[1]}`;
  return trimmed;
}

/**
 * 将后台返回的媒体地址统一改写为当前小程序 API 基址（https://heimq.cn）。
 * 避免 PUBLIC_BASE_URL / 反代协议错误导致 http://localhost 等无法在小程序展示。
 */
function canonicalizeApiMediaUrl(url) {
  const trimmed = normalizeAssetUrl(url);
  if (!trimmed) return "";
  if (isMiniProgramAsset(trimmed)) return trimmed;
  if (
    trimmed.startsWith("wxfile://") ||
    trimmed.startsWith("http://tmp/") ||
    trimmed.startsWith("https://tmp/")
  ) {
    return trimmed;
  }

  const base = getProfileApiBase().replace(/\/$/, "");
  const apiPathMatch = trimmed.match(/(\/api\/[^?#]*)/i);
  if (apiPathMatch) {
    return `${base}${apiPathMatch[1]}`;
  }
  if (trimmed.startsWith("/")) {
    return `${base}${trimmed}`;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    // 非 /api 的绝对地址：heimq 域名强制 https
    return trimmed.replace(/^http:\/\/(heimq\.cn)/i, "https://$1");
  }
  return trimmed;
}

function toAbsoluteUrl(url) {
  return canonicalizeApiMediaUrl(url);
}

function isLocalPath(url) {
  const normalized = normalizeAssetUrl(url);
  return (
    !normalized ||
    isMiniProgramAsset(normalized) ||
    normalized.startsWith("wxfile://") ||
    normalized.startsWith("http://tmp/") ||
    normalized.startsWith("https://tmp/")
  );
}

function needsDownload(url) {
  const absolute = canonicalizeApiMediaUrl(url);
  if (!absolute || !/^https?:\/\//i.test(absolute)) return false;
  // 开发者工具可直接用 https 图；真机用 downloadFile 更稳
  return !isDevtoolsRuntime();
}

function isTempLocalPath(url) {
  return (
    !!url &&
    (url.startsWith("wxfile://") ||
      url.startsWith("http://tmp/") ||
      url.startsWith("https://tmp/"))
  );
}

function authDownloadHeader() {
  try {
    const session = require("./session");
    const jwt = session.getJwt && session.getJwt();
    if (jwt) return { Authorization: `Bearer ${jwt}` };
  } catch (e) {}
  return {};
}

function downloadToTemp(url) {
  const absolute = canonicalizeApiMediaUrl(url);
  if (!absolute) return Promise.resolve("");
  if (isLocalPath(absolute) && !/^https?:\/\//i.test(absolute)) {
    return Promise.resolve(absolute);
  }
  if (!needsDownload(absolute)) {
    return Promise.resolve(absolute);
  }
  if (tempCache[absolute]) return Promise.resolve(tempCache[absolute]);

  return new Promise((resolve) => {
    wx.downloadFile({
      url: absolute,
      header: authDownloadHeader(),
      timeout: 60000,
      success(res) {
        if (res.statusCode === 200 && res.tempFilePath) {
          tempCache[absolute] = res.tempFilePath;
          resolve(res.tempFilePath);
          return;
        }
        console.warn("[media-url] downloadFile status", res.statusCode, absolute);
        resolve("");
      },
      fail(err) {
        console.warn("[media-url] downloadFile fail", absolute, err);
        resolve("");
      }
    });
  });
}

function resolveRemoteImageSrc(url) {
  const absolute = canonicalizeApiMediaUrl(url);
  if (!absolute) return Promise.resolve("");
  if (isLocalPath(absolute) && !/^https?:\/\//i.test(absolute)) {
    return Promise.resolve(absolute);
  }
  return downloadToTemp(absolute).then((local) => {
    if (local && (isTempLocalPath(local) || !/^https?:\/\//i.test(local))) {
      return local;
    }
    // 下载失败时仍回退到规范化 https 地址，便于开发者工具直连
    return absolute;
  });
}

function resolvePhotoList(photos, onItemResolved) {
  const list = Array.isArray(photos) ? photos : [];
  if (!list.length) return Promise.resolve([]);

  const tasks = list.map((photo, index) => {
    if (!photo) return Promise.resolve(photo);
    const rawUrl = photo.url || photo.src || "";
    if (!rawUrl) return Promise.resolve(photo);

    const absolute = canonicalizeApiMediaUrl(rawUrl);
    const basePhoto = { ...photo, url: absolute };

    if (isLocalPath(absolute) && !/^https?:\/\//i.test(absolute)) {
      if (typeof onItemResolved === "function") onItemResolved(basePhoto, index);
      return Promise.resolve(basePhoto);
    }

    if (!needsDownload(absolute)) {
      if (typeof onItemResolved === "function") onItemResolved(basePhoto, index);
      return Promise.resolve(basePhoto);
    }

    if (tempCache[absolute]) {
      const cached = { ...basePhoto, url: tempCache[absolute] };
      if (typeof onItemResolved === "function") onItemResolved(cached, index);
      return Promise.resolve(cached);
    }

    return downloadToTemp(absolute).then((localUrl) => {
      const updated =
        localUrl && isTempLocalPath(localUrl)
          ? { ...basePhoto, url: localUrl }
          : basePhoto;
      if (typeof onItemResolved === "function") {
        onItemResolved(updated, index);
      }
      return updated;
    });
  });

  return Promise.all(tasks);
}

function resolveImageUrl(url) {
  return resolveRemoteImageSrc(url);
}

function resolveAlbumPhotos(photos) {
  return resolvePhotoList(photos);
}

function resolveActivityForDisplay(activity) {
  if (!activity) return Promise.resolve(activity);
  const image = activity.image || "";
  const imageUrls = Array.isArray(activity.imageUrls) ? activity.imageUrls : [];
  const allUrls = [...new Set([image, ...imageUrls].filter(Boolean))];

  return Promise.all(allUrls.map((url) => resolveImageUrl(url))).then((resolved) => {
    const map = Object.create(null);
    allUrls.forEach((url, idx) => {
      map[url] = resolved[idx] || url;
    });
    return {
      ...activity,
      image: map[image] || image,
      imageUrls: imageUrls.map((url) => map[url] || url)
    };
  });
}

function resolveActivitiesForDisplay(list) {
  return Promise.all((list || []).map(resolveActivityForDisplay));
}

function resolveActivityImagesForEdit(images) {
  const list = images || [];
  if (!list.length) return Promise.resolve(list);
  return Promise.all(
    list.map((item) => {
      if (!item || item.local) return Promise.resolve(item);
      return resolveRemoteImageSrc(item.src).then((src) => ({
        ...item,
        src: src || item.src,
        displaySrc: src || item.src
      }));
    })
  );
}

module.exports = {
  normalizeAssetUrl,
  canonicalizeApiMediaUrl,
  toAbsoluteUrl,
  isLocalPath,
  needsDownload,
  downloadToTemp,
  resolveRemoteImageSrc,
  resolvePhotoList,
  resolveImageUrl,
  resolveAlbumPhotos,
  resolveActivityForDisplay,
  resolveActivitiesForDisplay,
  resolveActivityImagesForEdit
};
