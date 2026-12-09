const { ensurePrivacyAuthorize } = require("./location");

function formatMediaPickerError(err) {
  const msg = String((err && err.errMsg) || (err && err.message) || "");
  if (!msg || /cancel/i.test(msg)) return "";
  if (/privacy|errno:\s*112|api scope is not declared/i.test(msg)) {
    return "需同意隐私协议后再选择图片";
  }
  if (/auth deny|auth denied|authorize|permission|未授权/i.test(msg)) {
    return "请授权相册/相机权限";
  }
  return "无法选择图片，请重试";
}

function pickImages(count) {
  const limit = Math.max(1, Math.min(9, Number(count) || 1));
  return ensurePrivacyAuthorize().then(
    () =>
      new Promise((resolve, reject) => {
        const onSuccess = (res) => {
          const tempFiles = res.tempFiles || [];
          if (tempFiles.length) {
            resolve(tempFiles);
            return;
          }
          const paths = res.tempFilePaths || [];
          resolve(paths.map((tempFilePath) => ({ tempFilePath })));
        };
        const onFail = (err) => reject(err || new Error("选择图片失败"));

        if (typeof wx.chooseMedia === "function") {
          wx.chooseMedia({
            count: limit,
            mediaType: ["image"],
            sourceType: ["album", "camera"],
            sizeType: ["compressed", "original"],
            success: onSuccess,
            fail: onFail
          });
          return;
        }

        wx.chooseImage({
          count: limit,
          sizeType: ["compressed", "original"],
          sourceType: ["album", "camera"],
          success: onSuccess,
          fail: onFail
        });
      })
  );
}

module.exports = {
  pickImages,
  formatMediaPickerError
};
