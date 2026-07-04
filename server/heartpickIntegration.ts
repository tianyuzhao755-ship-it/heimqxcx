import type { Express } from "express";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const heartpickRoot = path.join(__dirname, "..", "heartpick-backend");

let heartpickApp: Express | null = null;
let initReady: Promise<void> | null = null;

/** 初始化心动互选数据库与任务（不挂载路由） */
export async function initHeartpickBackend(): Promise<void> {
  if (!initReady) {
    initReady = (async () => {
      process.env.HEARTPICK_MOUNTED = "1";
      if (!process.env.PUBLIC_BASE_URL) {
        const port = process.env.PORT || "8080";
        process.env.PUBLIC_BASE_URL =
          process.env.APP_URL || `http://localhost:${port}`;
      }
      if (!process.env.ADMIN_PIN && process.env.ADMIN_TOKEN) {
        process.env.ADMIN_PIN = process.env.ADMIN_TOKEN;
      }
      const mod = require(path.join(heartpickRoot, "index.js")) as {
        app: Express;
        start: () => Promise<void>;
      };
      heartpickApp = mod.app;
      try {
        await mod.start();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn("[Heartpick] 初始化警告:", msg);
      }
      console.log("[Heartpick] 心动互选后台已初始化（/api/manage、会员库）");
    })();
  }
  await initReady;
}

/** 在小程序扩展 API 之后挂载，避免覆盖 /social-activities/categories 等路由 */
export function attachHeartpickRoutes(mainApp: Express): void {
  if (!heartpickApp) {
    console.warn("[Heartpick] 路由未挂载：初始化未完成");
    return;
  }
  mainApp.use(heartpickApp);
  console.log("[Heartpick] 心动互选 API 已挂载（/api/manage/*）");
}

/** @deprecated 使用 initHeartpickBackend + attachHeartpickRoutes */
export async function mountHeartpickBackend(mainApp: Express): Promise<void> {
  await initHeartpickBackend();
  attachHeartpickRoutes(mainApp);
}
