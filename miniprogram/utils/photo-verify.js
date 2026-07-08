const localVerify = require("./photo-verify-local");

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const SAMPLE_MAX_SIDE = 160;

function friendlyPhotoError(message) {
  const raw = String(message || "").trim();
  if (!raw) return "照片上传失败，请检查照片格式和大小后再试。";
  const map = [
    [/完整人物主体|背影|远景|多人合照|遮挡/, "全身照可以上传，但请尽量用本人清晰完整、无遮挡的生活照，不要用背影、远景或多人合照。"],
    [/分辨率|像素|图片过小|照片太小|尺寸偏小/, "这张照片尺寸偏小，建议换一张更清晰、尺寸更大的照片。"],
    [/竖版|方形|风景|截图|构图/, "这张照片的构图不太适合做资料照，请上传本人清晰的正面、半身或全身生活照。"],
    [/光线|单调|偏暗|偏糊|模糊|细节太少|过于单调/, "这张照片光线或清晰度不太够，建议换一张光线自然、人物轮廓和脸部更清楚的照片。"],
    [/格式|JPG|PNG|WebP/, "请上传 JPG、PNG 或 WebP 格式的照片。"],
    [/5MB|大小/, "单张照片请控制在 5MB 以内。"],
    [/空|无法读取/, "这张照片没有读到内容，请重新选择或拍摄一张。"],
    [/插画|海报|Logo|设计图|卡通|证件|文档|扫描/, raw]
  ];
  for (let i = 0; i < map.length; i += 1) {
    if (map[i][0].test(raw)) return map[i][1];
  }
  return raw;
}

function getFileInfo(filePath) {
  return new Promise((resolve, reject) => {
    wx.getFileInfo({
      filePath,
      success: resolve,
      fail: reject
    });
  });
}

function compressImage(filePath, quality) {
  return new Promise((resolve, reject) => {
    wx.compressImage({
      src: filePath,
      quality,
      success: (res) => resolve(res.tempFilePath || filePath),
      fail: reject
    });
  });
}

function preparePhotoForVerify(filePath, knownSize) {
  let path = filePath;
  return Promise.resolve()
    .then(() => {
      if (knownSize && knownSize > 0) return knownSize;
      return getFileInfo(path).then((info) => info.size || 0);
    })
    .then((size) => {
      if (size > 0 && size <= MAX_FILE_BYTES) return path;
      const qualities = [85, 70, 55, 40];
      let chain = Promise.resolve(path);
      qualities.forEach((quality) => {
        chain = chain.then((src) =>
          compressImage(src, quality).then((compressed) =>
            getFileInfo(compressed).then((info) => {
              if ((info.size || 0) <= MAX_FILE_BYTES) {
                throw { done: compressed };
              }
              return compressed;
            })
          )
        );
      });
      return chain
        .catch((err) => {
          if (err && err.done) return err.done;
          throw err;
        })
        .then((compressedPath) =>
          getFileInfo(compressedPath).then((info) => {
            if ((info.size || 0) > MAX_FILE_BYTES) {
              throw new Error("照片转换后仍超过 5MB，请换一张稍小一点或更清晰压缩后的照片。");
            }
            return compressedPath;
          })
        );
    });
}

function readImagePixels(filePath) {
  return new Promise((resolve, reject) => {
    wx.getImageInfo({
      src: filePath,
      success: (info) => {
        const originalWidth = info.width;
        const originalHeight = info.height;
        if (!originalWidth || !originalHeight) {
          reject(new Error("照片暂时无法读取，请换一张 JPG 或 PNG 照片。"));
          return;
        }

        const maxSide = Math.max(originalWidth, originalHeight);
        const scale = Math.min(1, SAMPLE_MAX_SIDE / maxSide);
        const sampleWidth = Math.max(8, Math.round(originalWidth * scale));
        const sampleHeight = Math.max(8, Math.round(originalHeight * scale));

        if (typeof wx.createOffscreenCanvas !== "function") {
          reject(new Error("当前微信版本不支持本地照片检测，请升级微信后重试。"));
          return;
        }

        const canvas = wx.createOffscreenCanvas({
          type: "2d",
          width: sampleWidth,
          height: sampleHeight
        });
        const ctx = canvas.getContext("2d");
        const img = canvas.createImage();
        img.onload = () => {
          try {
            ctx.drawImage(img, 0, 0, sampleWidth, sampleHeight);
            const imageData = ctx.getImageData(0, 0, sampleWidth, sampleHeight);
            resolve({
              originalWidth,
              originalHeight,
              data: imageData.data,
              sampleWidth,
              sampleHeight
            });
          } catch (e) {
            reject(new Error("照片暂时无法读取，请换一张 JPG 或 PNG 照片。"));
          }
        };
        img.onerror = () => reject(new Error("照片暂时无法读取，请换一张 JPG 或 PNG 照片。"));
        img.src = filePath;
      },
      fail: () => reject(new Error("照片暂时无法读取，请换一张 JPG 或 PNG 照片。"))
    });
  });
}

function verifyPhotoLocal(filePath) {
  return readImagePixels(filePath).then((sample) => {
    const result = localVerify.verifyPortraitPixels(
      sample.originalWidth,
      sample.originalHeight,
      sample.data,
      sample.sampleWidth,
      sample.sampleHeight
    );
    return Object.assign({}, result, { path: filePath });
  });
}

function verifyPhoto(filePath, knownSize) {
  return preparePhotoForVerify(filePath, knownSize).then((preparedPath) =>
    verifyPhotoLocal(preparedPath)
  );
}

module.exports = {
  MAX_FILE_BYTES,
  friendlyPhotoError,
  getFileInfo,
  compressImage,
  preparePhotoForVerify,
  verifyPhotoLocal,
  verifyPhoto
};
