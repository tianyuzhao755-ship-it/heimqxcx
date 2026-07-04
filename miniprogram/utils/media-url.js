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
  return typeof url === "string" && url.startsWith("/assets/");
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

function toAbsoluteUrl(url) {
  const trimmed = normalizeAssetUrl(url);
  if (!trimmed) return "";
  if (isMiniProgramAsset(trimmed)) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const base = getProfileApiBase().replace(/\/$/, "");
  return `${base}${trimmed.startsWith("/") ? trimmed : `/${trimmed}`}`;
}

function isLocalPath(url) {
  const normalized = normalizeAssetUrl(url);
  return (
    !normalized ||
    isMiniProgramAsset(normalized) ||
    normalized.startsWith("wxfile://") ||
    normalized.startsWith("http://tmp/") ||
    normalized.startsWith("https://tmp/") ||
    (!/^https?:\/\//i.test(normalized) && normalized.startsWith("/"))
  );
}

function needsDownload(url) {
  if (!url || !/^https?:\/\//i.test(url)) return false;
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

function downloadToTemp(url) {
  const absolute = toAbsoluteUrl(url);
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
      timeout: 60000,
      success(res) {
        if (res.statusCode === 200 && res.tempFilePath) {
          tempCache[absolute] = res.tempFilePath;
          resolve(res.tempFilePath);
          return;
        }
        resolve("");
      },
      fail() {
        resolve("");
      }
    });
  });
}

function resolveRemoteImageSrc(url) {
  const absolute = toAbsoluteUrl(url);
  if (!absolute) return Promise.resolve("");
  if (isLocalPath(absolute) && !/^https?:\/\//i.test(absolute)) {
    return Promise.resolve(absolute);
  }
  return downloadToTemp(absolute).then((local) => {
    if (local && (isTempLocalPath(local) || !/^https?:\/\//i.test(local))) {
      return local;
    }
    return absolute;
  });
}

function resolvePhotoList(photos, onItemResolved) {
  const list = Array.isArray(photos) ? photos : [];
  if (!list.length) return Promise.resolve([]);

  const tasks = list.map((photo, index) => {
    if (!photo || !photo.url) return Promise.resolve(photo);
    const absolute = toAbsoluteUrl(photo.url);
    if (isLocalPath(photo.url) && !/^https?:\/\//i.test(photo.url)) {
      return Promise.resolve(photo);
    }
    if (!needsDownload(absolute)) {
      return Promise.resolve(photo);
    }
    if (tempCache[absolute]) {
      return Promise.resolve({ ...photo, url: tempCache[absolute] });
    }
    return downloadToTemp(photo.url).then((localUrl) => {
      const updated =
        localUrl && localUrl !== photo.url ? { ...photo, url: localUrl } : photo;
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
