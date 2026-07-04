/** 煤球 IP 形象资源 */
const coalAvatars = require("./coal-avatars");

module.exports = {
  COAL_MAIN: "/assets/coal-main.jpg",
  COAL_MATCHED: "/assets/coal-main.jpg",
  COAL_COMPANION: "/assets/coal-main.jpg",
  MATCH_TRIO_LEFT: "/assets/match-trio-left.png",
  MATCH_TRIO_HEART: "/assets/match-trio-heart.png",
  MATCH_TRIO_RIGHT: "/assets/match-trio-right.png",
  MATCH_JOURNEY: "/assets/match-journey.png",
  COAL_AVATARS: coalAvatars.AVATAR_IMAGES,
  getCoalBallPresets: coalAvatars.getCoalBallPresets
};
