/** 煤球 IP 形象资源 */
const coalAvatars = require("./coal-avatars");

module.exports = {
  COAL_MAIN: "/assets/coal-main.jpg",
  COAL_MATCHED: "/assets/coal-main.jpg",
  COAL_COMPANION: "/assets/coal-main.jpg",
  // 大图放在煤球派对分包，避免主包超过 2MB（像素与分辨率未改）
  MATCH_JOURNEY: "/packageFriday/assets/match-journey-dark.png",
  MATCH_JOURNEY_YELLOW: "/packageFriday/assets/match-journey-light.png",
  /** 结果页碰杯画面（透明底墨线插画，整幅一张） */
  MATCH_CHEERS_TOAST: "/packageFriday/assets/cheers-toast.gif",
  COAL_AVATARS: coalAvatars.AVATAR_IMAGES,
  getCoalBallPresets: coalAvatars.getCoalBallPresets
};
