const base = process.env.PROFILE_API_BASE || process.env.API_BASE || "http://localhost:8080";

async function json(url, options) {
  const res = await fetch(`${base}${url}`, options);
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function main() {
  console.log("Base:", base);

  const cat = await json("/api/social-activities/categories");
  if (cat.status !== 200 || !cat.data.categories?.length) {
    throw new Error(`categories failed: ${cat.status} ${JSON.stringify(cat.data)}`);
  }
  console.log("✓ categories", cat.data.categories.length);

  const phone = "13900005678";
  let memberId = "";
  const reg = await json("/api/members/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "社交活动E2E",
      phone,
      gender: "女",
      city: "成都市",
      hometown: "四川省成都市",
      source: "test-social-activities"
    })
  });
  if (reg.data.member?.memberId) {
    memberId = reg.data.member.memberId;
  } else {
    const lookup = await json("/api/members/lookup-by-phone", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone })
    });
    memberId = lookup.data.memberId;
  }
  if (!memberId) throw new Error("no memberId");
  console.log("✓ memberId", memberId);

  const startAt = new Date(Date.now() + 3 * 86400000).toISOString();
  const endAt = new Date(Date.now() + 3 * 86400000 + 2 * 3600000).toISOString();
  const created = await json("/api/social-activities", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      memberId,
      title: "小程序社交活动E2E",
      category: "饭搭子",
      location: "成都测试点",
      startAt,
      endAt,
      maxParticipants: 10,
      description: "自动化测试活动",
      contactInfo: "微信test",
      status: "published"
    })
  });
  if (created.status !== 201 || !created.data.activity?.activityId) {
    throw new Error(`create failed: ${created.status} ${JSON.stringify(created.data)}`);
  }
  const activityId = created.data.activity.activityId;
  console.log("✓ create", activityId);

  const approve = await json(
    `/api/admin/social-activities/${encodeURIComponent(activityId)}/approve`,
    {
      method: "POST",
      headers: { Authorization: "Bearer heimeiqiu_admin" },
    }
  );
  if (approve.status !== 200) {
    throw new Error(`approve failed: ${approve.status} ${JSON.stringify(approve.data)}`);
  }
  console.log("✓ approve", activityId);

  const seedId = "SA20260629-102";
  const register = await json(`/api/social-activities/${encodeURIComponent(seedId)}/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ memberId, note: "小程序报名" })
  });
  if (register.status !== 200 || !register.data.registration?.memberId) {
    throw new Error(`register failed: ${register.status} ${JSON.stringify(register.data)}`);
  }
  console.log("✓ register seed", seedId);

  const list = await json(
    `/api/social-activities?memberId=${encodeURIComponent(memberId)}&pageSize=50`
  );
  const item = (list.data.activities || []).find((a) => a.activityId === seedId);
  if (!item?.myRegistration) {
    throw new Error("list missing myRegistration");
  }
  console.log("✓ list myRegistration");

  const mine = await json(`/api/social-activities/mine?memberId=${encodeURIComponent(memberId)}`);
  if (!Array.isArray(mine.data.published) || !Array.isArray(mine.data.joined)) {
    throw new Error(`mine failed: ${JSON.stringify(mine.data)}`);
  }
  const publishedItem = (mine.data.published || []).find((a) => a.activityId === activityId);
  if (!publishedItem) throw new Error("mine missing created activity in published");
  if (!mine.data.stats || mine.data.stats.eventsJoined < 1) {
    throw new Error(`mine stats failed: ${JSON.stringify(mine.data.stats)}`);
  }
  const joinedItem = (mine.data.joined || []).find((j) => j.activityId === seedId);
  if (!joinedItem?.registrationCount || joinedItem.canCancel !== true) {
    throw new Error(`joined enrichment failed: ${JSON.stringify(joinedItem)}`);
  }
  console.log("✓ mine", `published=${mine.data.published.length}`, `joined=${mine.data.joined.length}`);

  const participants = await json(
    `/api/social-activities/${encodeURIComponent(seedId)}/participants?memberId=${encodeURIComponent(memberId)}`
  );
  if (participants.status !== 200 || !Array.isArray(participants.data.participants)) {
    throw new Error(
      `participants failed: ${participants.status} ${JSON.stringify(participants.data)}`
    );
  }
  console.log("✓ participants", participants.data.participants.length);

  const detail = await json(
    `/api/social-activities/${encodeURIComponent(seedId)}?memberId=${encodeURIComponent(memberId)}`
  );
  if (detail.status !== 200 || !detail.data.activity?.activityId) {
    throw new Error(
      `activity detail failed: ${detail.status} ${JSON.stringify(detail.data)}`
    );
  }
  console.log("✓ activity detail", detail.data.activity.title);

  const cancel = await json(`/api/social-activities/${encodeURIComponent(seedId)}/cancel`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ memberId })
  });
  if (cancel.status !== 200) {
    throw new Error(`cancel failed: ${cancel.status} ${JSON.stringify(cancel.data)}`);
  }
  console.log("✓ cancel");

  console.log("\n=== social activities E2E passed ===");
}

main().catch((err) => {
  console.error("FAILED:", err.message);
  process.exit(1);
});
