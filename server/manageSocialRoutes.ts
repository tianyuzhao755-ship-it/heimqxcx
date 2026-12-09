import { Router, Request, Response, NextFunction } from "express";
import { query } from "./db.js";
import * as socialActivities from "./socialActivitiesService.js";
import * as socialCommunity from "./socialActivityCommunityService.js";
import * as socialActivityHosts from "./socialActivityHostsService.js";
import { socialActivityImageUpload } from "./socialActivityUpload.js";

const router = Router();

async function checkAdminPin(pin: unknown): Promise<boolean> {
  const value = String(pin || "").trim();
  if (!value) return false;
  try {
    const { rows } = await query<{ admin_pin: string }>(
      `SELECT admin_pin FROM member_config WHERE id = 1`
    );
    const expected = rows[0]?.admin_pin || process.env.ADMIN_PIN || "8888";
    return value === expected;
  } catch {
    return value === (process.env.ADMIN_PIN || "8888");
  }
}

async function requireAdminPin(req: Request, res: Response, next: NextFunction) {
  const pin = req.headers["x-admin-pin"] || req.query.pin;
  if (!(await checkAdminPin(pin))) {
    return res.status(401).json({ error: "管理 PIN 不正确" });
  }
  next();
}

router.use(requireAdminPin);

router.get("/social-activity-hosts", async (req, res) => {
  try {
    res.json(await socialActivityHosts.listHosts(req.query as Record<string, unknown>));
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : "加载主理人失败" });
  }
});

router.post("/social-activity-hosts", async (req, res) => {
  try {
    const result = await socialActivityHosts.addHost(req.body || {});
    if ("error" in result && result.error) {
      const status = "notFound" in result && result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : "添加主理人失败" });
  }
});

router.put("/social-activity-hosts/:id", async (req, res) => {
  try {
    const result = await socialActivityHosts.updateHost(req.params.id, req.body || {});
    if ("error" in result && result.error) {
      const status = "notFound" in result && result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : "更新主理人失败" });
  }
});

router.delete("/social-activity-hosts/:id", async (req, res) => {
  try {
    const result = await socialActivityHosts.removeHost(req.params.id);
    if ("error" in result && result.error) {
      const status = "notFound" in result && result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : "移除主理人失败" });
  }
});

router.get("/social-activities/stats", async (_req, res) => {
  try {
    res.json(await socialActivities.getAdminActivityStats());
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : "加载统计失败" });
  }
});

router.get("/social-activities/pending", async (req, res) => {
  try {
    res.json(await socialActivities.listPendingReviewActivities());
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : "加载待审核失败" });
  }
});

router.get("/social-activities", async (req, res) => {
  try {
    res.json(await socialActivities.listAdminActivities(req.query, req));
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : "加载活动失败" });
  }
});

router.post("/social-activities", async (req, res) => {
  try {
    const result = await socialActivities.createAdminActivity(req.body || {}, req);
    if ("error" in result) return res.status(400).json(result);
    res.status(201).json(result);
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : "创建失败" });
  }
});

router.get("/social-activities/:activityId", async (req, res) => {
  try {
    const result = await socialActivities.getAdminActivity(req.params.activityId, req);
    if ("error" in result) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : "加载详情失败" });
  }
});

router.put("/social-activities/:activityId", async (req, res) => {
  try {
    const result = await socialActivities.updateAdminActivity(
      req.params.activityId,
      req.body || {},
      req
    );
    if ("error" in result) {
      const status = "notFound" in result && result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : "更新失败" });
  }
});

router.delete("/social-activities/:activityId", async (req, res) => {
  try {
    const result = await socialActivities.deleteAdminActivity(req.params.activityId);
    if ("error" in result) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : "删除失败" });
  }
});

router.post("/social-activities/:activityId/approve", async (req, res) => {
  try {
    const result = await socialActivities.approveActivityReview(req.params.activityId, req);
    if ("error" in result) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : "审核失败" });
  }
});

router.post("/social-activities/:activityId/reject", async (req, res) => {
  try {
    const result = await socialActivities.rejectActivityReview(req.params.activityId, req);
    if ("error" in result) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : "拒绝失败" });
  }
});

router.post(
  "/social-activities/:activityId/cover",
  socialActivityImageUpload.single("cover"),
  async (req, res) => {
    try {
      const result = await socialActivities.uploadCoverAdmin(
        req.params.activityId,
        req.file,
        req
      );
      if ("error" in result) {
        const status = "notFound" in result && result.notFound ? 404 : 400;
        return res.status(status).json(result);
      }
      res.json(result);
    } catch (e) {
      res.status(500).json({ error: e instanceof Error ? e.message : "封面上传失败" });
    }
  }
);

router.get("/social-activities/:activityId/feed", async (req, res) => {
  try {
    const result = await socialCommunity.listActivityFeedAdmin(req.params.activityId);
    if ("error" in result) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : "加载动态失败" });
  }
});

router.delete("/social-activities/:activityId/feed/:feedId", async (req, res) => {
  try {
    const result = await socialCommunity.deleteActivityFeedAdmin(
      req.params.activityId,
      req.params.feedId
    );
    if ("error" in result) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : "删除动态失败" });
  }
});

router.get("/social-activities/:activityId/album", async (req, res) => {
  try {
    const result = await socialCommunity.listActivityAlbumAdmin(req.params.activityId);
    if ("error" in result) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : "加载影集失败" });
  }
});

router.delete("/social-activities/:activityId/album/:albumId", async (req, res) => {
  try {
    const result = await socialCommunity.deleteActivityAlbumAdmin(
      req.params.activityId,
      req.params.albumId
    );
    if ("error" in result) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : "删除照片失败" });
  }
});

router.get("/social-activities/:activityId/host", async (req, res) => {
  try {
    const detail = await socialActivities.getAdminActivity(req.params.activityId, req);
    if ("error" in detail) {
      const status = detail.notFound ? 404 : 400;
      return res.status(status).json(detail);
    }
    const hostId = String(detail.activity?.creatorMemberId || "").trim();
    const hostPhone = String(detail.activity?.creatorPhone || "").trim();
    if (!hostId && !hostPhone) {
      return res.json({ host: null, activities: [] });
    }
    const result = await socialCommunity.getHostProfileAdmin(hostId, hostPhone);
    if ("error" in result) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : "加载主理人失败" });
  }
});

router.post("/social-activities/:activityId/check-in", async (req, res) => {
  try {
    const result = await socialActivities.adminConfirmCheckIn(
      req.params.activityId,
      req.body?.memberPhone || req.body?.phone,
      req.body?.memberId
    );
    if ("error" in result) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : "签到失败" });
  }
});

export default router;
