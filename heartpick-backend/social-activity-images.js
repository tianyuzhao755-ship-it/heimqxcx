const path = require('path');
const db = require('./db');

function publicImageUrl(activityId, fileName) {
  const id = encodeURIComponent(String(activityId || '').trim());
  const file = encodeURIComponent(String(fileName || '').trim());
  return `/uploads/social-activities/${id}/${file}`;
}

async function attachActivityImages(activity) {
  if (!activity || !activity.activityId) return activity;
  const images = await db.listSocialActivityImages(activity.activityId);
  const imageItems = images.map((img) => ({
    index: img.imageIndex,
    url: publicImageUrl(activity.activityId, img.fileName),
  }));
  let coverUrl = imageItems[0]?.url || null;
  if (!coverUrl) {
    const legacy = String(activity.coverImage || '').trim();
    if (legacy.startsWith('/')) coverUrl = legacy;
  }
  return {
    ...activity,
    coverUrl,
    imageItems,
    imageUrls: imageItems.map((item) => item.url),
  };
}

async function syncActivityCoverFromImages(activityId) {
  const images = await db.listSocialActivityImages(activityId);
  if (!images.length) {
    await db.updateSocialActivity(activityId, { cover_image: '', cover_mime: '' });
    return;
  }
  const first = images[0];
  await db.updateSocialActivity(activityId, {
    cover_image: publicImageUrl(activityId, first.fileName),
    cover_mime: first.mimeType,
  });
}

module.exports = {
  publicImageUrl,
  attachActivityImages,
  syncActivityCoverFromImages,
};
