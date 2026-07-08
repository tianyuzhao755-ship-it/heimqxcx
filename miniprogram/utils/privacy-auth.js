let privacyResolve = null;
const waiters = [];

const NATIVE_PRIVACY_ROUTES = new Set(["pages/events/events"]);

function isNativePrivacyPage() {
  const pages = getCurrentPages();
  const page = pages[pages.length - 1];
  return !!(page && page.route && NATIVE_PRIVACY_ROUTES.has(page.route));
}

function openPopupOnCurrentPage() {
  if (isNativePrivacyPage()) return;
  const pages = getCurrentPages();
  const page = pages[pages.length - 1];
  if (page && typeof page.setData === "function") {
    page.setData({ showPrivacyPopup: true });
  }
}

function closePopupOnCurrentPage() {
  const pages = getCurrentPages();
  const page = pages[pages.length - 1];
  if (page && typeof page.setData === "function") {
    page.setData({ showPrivacyPopup: false });
  }
}

function flushWaiters(ok) {
  const list = waiters.splice(0, waiters.length);
  list.forEach((item) => {
    if (ok) item.resolve();
    else item.reject(new Error("未同意隐私协议"));
  });
}

function install() {
  if (typeof wx.onNeedPrivacyAuthorization !== "function") return;
  wx.onNeedPrivacyAuthorization((resolve) => {
    if (isNativePrivacyPage()) {
      return;
    }
    privacyResolve = resolve;
    openPopupOnCurrentPage();
  });
}

function attachPage(page) {
  if (!page || typeof page.setData !== "function") return;
  if (page.data && page.data.showPrivacyPopup === undefined) {
    page.setData({ showPrivacyPopup: false });
  }
}

function requestAuthorization() {
  if (isNativePrivacyPage()) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    waiters.push({ resolve, reject });
    openPopupOnCurrentPage();
  });
}

function onAgreePrivacy() {
  if (privacyResolve) {
    privacyResolve({ event: "agree", buttonId: "agree-btn" });
    privacyResolve = null;
  }
  flushWaiters(true);
  closePopupOnCurrentPage();
}

function onDisagreePrivacy() {
  if (privacyResolve) {
    privacyResolve({ event: "disagree", buttonId: "disagree-btn" });
    privacyResolve = null;
  }
  flushWaiters(false);
  closePopupOnCurrentPage();
}

module.exports = {
  install,
  attachPage,
  requestAuthorization,
  onAgreePrivacy,
  onDisagreePrivacy
};
