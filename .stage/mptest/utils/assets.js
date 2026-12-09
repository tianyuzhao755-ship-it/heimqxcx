/** 煤球 IP 形象资源 */
const coalAvatars = require("./coal-avatars");

module.exports = {
  COAL_MAIN: "/assets/coal-main.jpg",
  COAL_MATCHED: "/assets/coal-main.jpg",
  COAL_COMPANION: "/assets/coal-main.jpg",
  // 大图放在煤球派对分包，避免主包超过 2MB（像素与分辨率未改）
  MATCH_TRIO_LEFT: "/packageFriday/assets/match-trio-left.png",
  MATCH_TRIO_HEART: "/assets/match-trio-heart.png",
  MATCH_TRIO_RIGHT: "/packageFriday/assets/match-trio-right.png",
  MATCH_JOURNEY: "/packageFriday/assets/match-journey.png",
  MATCH_JOURNEY_YELLOW: "/packageFriday/assets/match-journey-yellow.jpg",
  /** 结果页举杯庆祝（透明底） */
  MATCH_CUP_LEFT: "/packageFriday/assets/cup-left.png",
  MATCH_CUP_RIGHT: "/packageFriday/assets/cup-right.png",
  COAL_AVATARS: coalAvatars.AVATAR_IMAGES,
  getCoalBallPresets: coalAvatars.getCoalBallPresets
};
