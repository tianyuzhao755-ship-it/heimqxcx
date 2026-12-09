const base = process.env.PROFILE_API_BASE || process.env.API_BASE || "http://localhost:8080";
const adminToken = process.env.ADMIN_TOKEN || "heimeiqiu_admin";

async function json(url, options) {
  const res = await fetch(`${base}${url}`, options);
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function approveActivity(activityId) {
  const result = await json(
    `/api/admin/social-activities/${encodeURIComponent(activityId)}/approve`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
    }
  );
  if (result.status !== 200) {
    throw new Error(`approve failed: ${result.status} ${JSON.stringify(result.data)}`);
  }
}

async function main() {
  console.log("Base:", base);

  const feedProbe = await json("/api/social-activities/SA20260629-101/feed");
  if (feedProbe.status === 404) {
    throw new Error(
      "后台未包含活动动态/影集接口，请确认 http://localhost:8080 服务已启动"
    );
  }
  console.log("✓ community routes available");

  const phone = "13900006666";
  let memberId = "";
  const reg = await json("/api/members/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "社区功能E2E",
      phone,
      gender: "女",
      city: "成都市",
      hometown: "四川省成都市",
      source: "test-social-community",
    }),
  });
  if (reg.data.member?.memberId) {
    memberId = reg.data.member.memberId;
  } else {
    const lookup = await json("/api/members/lookup-by-phone", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone }),
    });
    memberId = lookup.data.memberId;
  }
  if (!memberId) throw new Error("no memberId");
  console.log("✓ memberId", memberId);

  const seedId = "SA20260629-101";
  const register = await json(`/api/social-activities/${encodeURIComponent(seedId)}/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ memberId, note: "社区E2E" }),
  });
  if (register.status !== 200) {
    throw new Error(`register seed failed: ${register.status} ${JSON.stringify(register.data)}`);
  }
  console.log("✓ register seed", seedId);

  const feedBefore = await json(
    `/api/social-activities/${encodeURIComponent(seedId)}/feed?memberId=${encodeURIComponent(memberId)}`
  );
  if (feedBefore.status !== 200 || !Array.isArray(feedBefore.data.feed)) {
    throw new Error(`feed list failed: ${feedBefore.status}`);
  }
  console.log("✓ feed list", feedBefore.data.feed.length);

  const postFeed = await json(`/api/social-activities/${encodeURIComponent(seedId)}/feed`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ memberId, content: "期待这场局，E2E 动态测试" }),
  });
  if (postFeed.status !== 201 || !postFeed.data.item?.id) {
    throw new Error(`post feed failed: ${postFeed.status} ${JSON.stringify(postFeed.data)}`);
  }
  console.log("✓ post feed", postFeed.data.item.id);

  const album = await json(
    `/api/social-activities/${encodeURIComponent(seedId)}/album?memberId=${encodeURIComponent(memberId)}`
  );
  if (album.status !== 200 || !Array.isArray(album.data.photos)) {
    throw new Error(`album list failed: ${album.status}`);
  }
  console.log("✓ album list", album.data.photos.length, "phase", album.data.phase);

  const host = await json("/api/social-activities/hosts/by-phone/13800001001");
  if (host.status !== 200 || !host.data.host?.name) {
    throw new Error(`host profile failed: ${host.status} ${JSON.stringify(host.data)}`);
  }
  if (!Array.isArray(host.data.activities) || !host.data.activities.length) {
    throw new Error("host activities empty");
  }
  console.log("✓ host profile", host.data.host.name, "activities", host.data.activities.length);

  const detail = await json(
    `/api/social-activities/${encodeURIComponent(seedId)}?memberId=${encodeURIComponent(memberId)}`
  );
  if (detail.status !== 200 || !detail.data.activity?.activityId) {
    throw new Error(`detail failed: ${detail.status}`);
  }
  console.log("✓ activity detail", detail.data.activity.title);

  const startAt = new Date(Date.now() + 5 * 86400000).toISOString();
  const created = await json("/api/social-activities", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      memberId,
      title: "社区审核流E2E",
      category: "饭搭子",
      location: "成都",
      startAt,
      maxParticipants: 6,
      description: "审核后报名测试",
    }),
  });
  if (created.status !== 201 || !created.data.activity?.activityId) {
    throw new Error(`create failed: ${created.status}`);
  }
  const newId = created.data.activity.activityId;
  await approveActivity(newId);
  console.log("✓ approve", newId);

  const publicItem = await json(`/api/social-activities/${encodeURIComponent(newId)}?memberId=${encodeURIComponent(memberId)}`);
  if (publicItem.status !== 200 || publicItem.data.activity?.phase !== "upcoming") {
    throw new Error(`approved activity not public: ${JSON.stringify(publicItem.data)}`);
  }
  console.log("✓ approved activity visible");

  const wechatMemberId = "MQ20260611MP0101A4";
  const wechatPhone = "13900000519";
  const wechatActivityId = "SA20260630-360";

  const wechatFeed = await json(
    `/api/social-activities/${encodeURIComponent(wechatActivityId)}/feed?memberId=${encodeURIComponent(wechatMemberId)}&phone=${wechatPhone}`
  );
  if (wechatFeed.status !== 200 || !Array.isArray(wechatFeed.data.feed)) {
    throw new Error(`wechat feed failed: ${wechatFeed.status} ${JSON.stringify(wechatFeed.data)}`);
  }
  if (!wechatFeed.data.feed.length) {
    throw new Error("wechat feed empty");
  }
  console.log("✓ wechat test feed", wechatFeed.data.feed.length);

  const wechatHost = await json(
    `/api/social-activities/hosts/${encodeURIComponent(wechatMemberId)}?memberId=${encodeURIComponent(wechatMemberId)}&phone=${wechatPhone}`
  );
  if (wechatHost.status !== 200 || !wechatHost.data.host?.name) {
    throw new Error(`wechat host failed: ${wechatHost.status} ${JSON.stringify(wechatHost.data)}`);
  }
  console.log("✓ wechat test host", wechatHost.data.host.name);

  const coalRes = await fetch(`${base}/assets/coal-main.jpg`);
  if (coalRes.status !== 200) {
    throw new Error(`coal-main.jpg missing: ${coalRes.status}`);
  }
  console.log("✓ coal-main.jpg static asset");

  console.log("\n=== social community E2E passed ===");
}

main().catch((err) => {
  console.error("FAILED:", err.message);
  process.exit(1);
});
