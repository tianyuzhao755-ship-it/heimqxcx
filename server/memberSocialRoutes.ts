import { Router, type Request } from "express";
import * as socialActivities from "./socialActivitiesService.js";
import * as socialCommunity from "./socialActivityCommunityService.js";
import * as socialActivityHosts from "./socialActivityHostsService.js";
import * as members from "./membersService.js";
import { socialActivityImageUpload } from "./socialActivityUpload.js";
import { searchPlaces } from "./placeSearch.js";

const router = Router();

function readAuthToken(req: Request): string {
  const headerToken = req.headers["x-auth-token"];
  if (typeof headerToken === "string" && headerToken) return headerToken;
  const auth = req.headers.authorization;
  if (typeof auth === "string" && auth.startsWith("Bearer ")) {
    return auth.slice(7);
  }
  return "";
}

router.get("/meta", (_req, res) => {
  const port = parseInt(process.env.PORT || "8080", 10);
  res.json({
    ok: true,
    name: "嘿煤球统一后台",
    version: 2,
    port,
    features: {
      tuesdayMatch: true,
      members: true,
      socialActivities: true,
      community: true,
      activityFeed: true,
      activityAlbum: true,
      hostProfile: true,
    },
  });
});

router.get("/social-activities/categories", (_req, res) => {
  res.json(socialActivities.listCategories());
});

/** 须在 /social-activities/:activityId 之前，避免被当成活动 ID */
router.get("/social-activities/host-capability", async (req, res) => {
  try {
    const result = await socialActivityHosts.canCreateActivity({
      memberId: req.query.memberId || req.query.member_id,
      phone: req.query.phone,
    });
    res.json({
      ...result,
      isHost: !!result.canCreate,
      hostStatus: result.canCreate ? "active" : "none",
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "查询发起权限失败";
    res.status(500).json({ error: msg });
  }
});

router.get("/social-activities/create-access", async (req, res) => {
  try {
    const result = await socialActivityHosts.canCreateActivity({
      memberId: req.query.memberId || req.query.member_id,
      phone: req.query.phone,
    });
    res.json({
      ...result,
      isHost: !!result.canCreate,
      hostStatus: result.canCreate ? "active" : "none",
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "查询发起权限失败";
    res.status(500).json({ error: msg });
  }
});

router.get("/places/search", async (req, res) => {
  try {
    res.json(await searchPlaces(req.query as Record<string, string>));
  } catch (e) {
    const msg = e instanceof Error ? e.message : "地点搜索失败";
    res.status(500).json({ error: msg, places: [] });
  }
});

router.get("/social-activities", async (req, res) => {
  try {
    res.json(await socialActivities.listPublicActivities(req.query, req));
  } catch (e) {
    const msg = e instanceof Error ? e.message : "加载活动失败";
    res.status(500).json({ error: msg });
  }
});

router.get("/social-activities/mine", async (req, res) => {
  try {
    const result = await socialActivities.getMemberOverview(
      req.query.phone,
      req,
      req.query.memberId || req.query.member_id
    );
    if ("error" in result) {
      const status = "notFound" in result && result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "加载失败";
    res.status(500).json({ error: msg });
  }
});

router.get("/social-activities/hosts/by-phone/:phone", async (req, res) => {
  try {
    const viewerContext = {
      activityId: req.query.activityId || req.query.activity_id,
      viewerPhone: req.query.viewerPhone || req.query.phone,
      viewerMemberId: req.query.memberId || req.query.member_id,
    };
    const result = await socialCommunity.getHostProfile("", req.params.phone, req, viewerContext);
    if ("error" in result) {
      const status = "notFound" in result && result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "加载主理人失败";
    res.status(500).json({ error: msg });
  }
});

router.get("/social-activities/hosts/:hostMemberId", async (req, res) => {
  try {
    const viewerContext = {
      activityId: req.query.activityId || req.query.activity_id,
      viewerPhone: req.query.viewerPhone || req.query.phone,
      viewerMemberId: req.query.memberId || req.query.member_id,
    };
    const result = await socialCommunity.getHostProfile(
      req.params.hostMemberId,
      req.query.hostPhone,
      req,
      viewerContext
    );
    if ("error" in result) {
      const status = "notFound" in result && result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "加载主理人失败";
    res.status(500).json({ error: msg });
  }
});

router.get("/social-activities/:activityId/participants", async (req, res) => {
  try {
    const result = await socialActivities.listActivityParticipants(
      req.params.activityId,
      req.query.phone,
      req.query.memberId || req.query.member_id
    );
    if ("error" in result) {
      const status = "notFound" in result && result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "加载报名人员失败";
    res.status(500).json({ error: msg });
  }
});

router.get("/social-activities/:activityId/feed", async (req, res) => {
  try {
    const result = await socialCommunity.listActivityFeed(
      req.params.activityId,
      req.query.phone,
      req.query.memberId || req.query.member_id
    );
    if ("error" in result) {
      const status = "notFound" in result && result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "加载动态失败";
    res.status(500).json({ error: msg });
  }
});

router.post("/social-activities/:activityId/feed", async (req, res) => {
  try {
    const result = await socialCommunity.postActivityFeed(
      req.params.activityId,
      req.body?.phone,
      req.body || {},
      req.body?.memberId || req.body?.member_id
    );
    if ("error" in result) {
      const status = "notFound" in result && result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.status(201).json(result);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "发布动态失败";
    res.status(500).json({ error: msg });
  }
});

router.delete("/social-activities/:activityId/feed/:feedId", async (req, res) => {
  try {
    const result = await socialCommunity.deleteActivityFeed(
      req.params.activityId,
      req.params.feedId,
      req.query.phone,
      req.query.memberId || req.query.member_id
    );
    if ("error" in result) {
      const status = "notFound" in result && result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "删除动态失败";
    res.status(500).json({ error: msg });
  }
});

router.get("/social-activities/:activityId/album", async (req, res) => {
  try {
    const result = await socialCommunity.listActivityAlbum(
      req.params.activityId,
      req.query.phone,
      req.query.memberId || req.query.member_id
    );
    if ("error" in result) {
      const status = "notFound" in result && result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "加载影集失败";
    res.status(500).json({ error: msg });
  }
});

router.post(
  "/social-activities/:activityId/album",
  socialActivityImageUpload.single("image"),
  async (req, res) => {
    try {
      const body = req.body || {};
      const result = await socialCommunity.uploadActivityAlbumPhoto(
        req.params.activityId,
        body.phone,
        req.file,
        body,
        body.memberId || body.member_id
      );
      if ("error" in result) {
        const status = "notFound" in result && result.notFound ? 404 : 400;
        return res.status(status).json(result);
      }
      res.status(201).json(result);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "上传影集失败";
      res.status(500).json({ error: msg });
    }
  }
);

router.delete("/social-activities/:activityId/album/:albumId", async (req, res) => {
  try {
    const result = await socialCommunity.deleteActivityAlbumPhoto(
      req.params.activityId,
      req.params.albumId,
      req.query.phone,
      req.query.memberId || req.query.member_id
    );
    if ("error" in result) {
      const status = "notFound" in result && result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "删除影集失败";
    res.status(500).json({ error: msg });
  }
});

router.get("/social-activities/:activityId", async (req, res) => {
  try {
    const result = await socialActivities.getPublicActivity(
      req.params.activityId,
      req.query.phone,
      req,
      req.query.memberId || req.query.member_id
    );
    if ("error" in result) {
      const status = "notFound" in result && result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "加载失败";
    res.status(500).json({ error: msg });
  }
});

router.post("/social-activities", async (req, res) => {
  try {
    const result = await socialActivities.createActivityByPhone(
      req.body?.phone,
      req.body || {},
      req,
      req.body?.memberId || req.body?.member_id
    );
    if ("error" in result) {
      const status = "notFound" in result && result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.status(201).json(result);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "创建失败";
    res.status(500).json({ error: msg });
  }
});

router.put("/social-activities/:activityId", async (req, res) => {
  try {
    const result = await socialActivities.updateActivityByPhone(
      req.params.activityId,
      req.body?.phone,
      req.body || {},
      req,
      req.body?.memberId || req.body?.member_id
    );
    if ("error" in result) {
      const status = "notFound" in result && result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "更新失败";
    res.status(500).json({ error: msg });
  }
});

router.post(
  "/social-activities/:activityId/images",
  socialActivityImageUpload.single("image"),
  async (req, res) => {
    try {
      const body = req.body || {};
      const result = await socialActivities.uploadActivityImageByPhone(
        req.params.activityId,
        body.phone,
        body.memberId || body.member_id,
        req.file,
        "image"
      );
      if ("error" in result) {
        const status = "notFound" in result && result.notFound ? 404 : 400;
        return res.status(status).json(result);
      }
      res.status(201).json(result);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "图片上传失败";
      res.status(500).json({ error: msg });
    }
  }
);

router.post(
  "/social-activities/:activityId/cover",
  socialActivityImageUpload.single("cover"),
  async (req, res) => {
    try {
      const body = req.body || {};
      const result = await socialActivities.uploadActivityImageByPhone(
        req.params.activityId,
        body.phone,
        body.memberId || body.member_id,
        req.file,
        "cover"
      );
      if ("error" in result) {
        const status = "notFound" in result && result.notFound ? 404 : 400;
        return res.status(status).json(result);
      }
      res.status(201).json(result);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "封面上传失败";
      res.status(500).json({ error: msg });
    }
  }
);

router.delete("/social-activities/:activityId/images/:imageIndex", async (req, res) => {
  try {
    const result = await socialActivities.deleteActivityImageByPhone(
      req.params.activityId,
      req.params.imageIndex,
      req.query.phone,
      req.query.memberId || req.query.member_id,
      req
    );
    if ("error" in result) {
      const status = "notFound" in result && result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "删除图片失败";
    res.status(500).json({ error: msg });
  }
});

router.put("/social-activities/:activityId/images/reorder", async (req, res) => {
  try {
    const body = req.body || {};
    const result = await socialActivities.reorderActivityImagesByPhone(
      req.params.activityId,
      body.phone || req.query.phone,
      body.memberId || body.member_id || req.query.memberId || req.query.member_id,
      body.indices,
      req
    );
    if ("error" in result) {
      const status = "notFound" in result && result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "保存图片顺序失败";
    res.status(500).json({ error: msg });
  }
});

router.post("/social-activities/:activityId/revoke", async (req, res) => {
  try {
    const result = await socialActivities.revokeActivityByPhone(
      req.params.activityId,
      req.body?.phone,
      req,
      req.body?.memberId || req.body?.member_id
    );
    if ("error" in result) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "取消失败";
    res.status(500).json({ error: msg });
  }
});

router.post("/social-activities/:activityId/register", async (req, res) => {
  try {
    const result = await socialActivities.registerByPhone(
      req.params.activityId,
      req.body?.phone,
      req.body || {},
      req,
      req.body?.memberId || req.body?.member_id
    );
    if ("error" in result) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "报名失败";
    res.status(500).json({ error: msg });
  }
});

router.post("/social-activities/:activityId/cancel", async (req, res) => {
  try {
    const result = await socialActivities.cancelRegistrationByPhone(
      req.params.activityId,
      req.body?.phone,
      req,
      req.body?.memberId || req.body?.member_id
    );
    if ("error" in result) {
      const status = "notFound" in result && result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "取消失败";
    res.status(500).json({ error: msg });
  }
});

router.post("/social-activities/:activityId/check-in", async (req, res) => {
  try {
    const result = await socialActivities.confirmActivityCheckInByPhone(
      req.params.activityId,
      req.body?.phone,
      req.body?.memberId || req.body?.member_id,
      req
    );
    if ("error" in result) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "确认到场失败";
    res.status(500).json({ error: msg });
  }
});

router.get("/members/register/status", async (_req, res) => {
  try {
    res.json(await members.getRegistrationStatus());
  } catch (e) {
    const msg = e instanceof Error ? e.message : "加载失败";
    res.status(500).json({ error: msg });
  }
});

router.post("/members/register", async (req, res) => {
  try {
    const result = await members.registerMember(req.body || {}, {
      authToken: readAuthToken(req),
    });
    if ("error" in result) {
      if (result.code === "REGISTRATION_CLOSED") {
        return res.status(403).json(result);
      }
      return res.status(400).json(result);
    }
    res.json(result);
  } catch (e) {
    console.error("[register] failed:", e);
    res.status(500).json({ error: "资料保存失败，请稍后重试或联系主理人" });
  }
});

router.post("/members/lookup-by-phone", async (req, res) => {
  try {
    const result = await members.lookupMemberByPhoneForSelf(req.body?.phone);
    if ("error" in result) {
      const status = result.error.includes("未找到") ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "查询失败";
    res.status(500).json({ error: msg });
  }
});

router.get("/members/:memberId", async (req, res) => {
  try {
    const member = await members.findMember(req.params.memberId);
    if (!member) return res.status(404).json({ error: "会员不存在" });
    res.json({ member: members.publicMember(member) });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "加载失败";
    res.status(500).json({ error: msg });
  }
});

// /api/tuesday-match/* 由 heartpick-backend 挂载处理（勿在此抢注，避免与 8080 真源不一致）

export default router;
