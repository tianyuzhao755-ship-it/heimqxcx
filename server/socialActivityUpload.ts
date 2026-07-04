import multer from "multer";
import { socialActivityImageLimits } from "./socialActivityImageStore.js";

export const socialActivityImageUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: socialActivityImageLimits.maxBytes,
    files: 1,
  },
});
