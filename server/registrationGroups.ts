export interface RegistrationGroup {
  id: string;
  name: string;
  maxParticipants: number;
  description?: string;
  feeYuan?: number;
}

export interface GroupPreviewMember {
  memberId: string;
  memberName: string;
  avatarColor?: string;
  avatarUrl?: string;
  checkedIn?: boolean;
}

export interface EnrichedRegistrationGroup extends RegistrationGroup {
  registrationCount: number;
  remaining: number | null;
  isFull: boolean;
  canSelect: boolean;
  previewMembers?: GroupPreviewMember[];
}

export const DEFAULT_REGISTRATION_GROUPS: RegistrationGroup[] = [
  { id: "default", name: "全员", maxParticipants: 0, description: "", feeYuan: 0 },
];

const LEGACY_GROUPS_RE = /\[报名分组:([^\]]+)\]/;

export function stripLegacyRegistrationGroupsMarker(description: unknown): string {
  return String(description || "")
    .replace(LEGACY_GROUPS_RE, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function parseLegacyRegistrationGroups(description: unknown): string[] {
  const match = String(description || "").match(LEGACY_GROUPS_RE);
  if (!match) return [];
  return match[1]
    .split(/[,，]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function nextGroupId(seed: string, index: number): string {
  const base = String(seed || "g")
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 12);
  return base || `g${index + 1}`;
}

export function normalizeRegistrationGroupsInput(raw: unknown): RegistrationGroup[] | { error: string } {
  if (raw == null || raw === "") return DEFAULT_REGISTRATION_GROUPS;
  let list: unknown[] = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      list = Array.isArray(parsed) ? parsed : [];
    } catch {
      return { error: "报名分组格式无效" };
    }
  } else {
    return { error: "报名分组格式无效" };
  }

  const groups: RegistrationGroup[] = [];
  const seenIds = new Set<string>();
  for (let i = 0; i < list.length && groups.length < 8; i += 1) {
    const item = list[i];
    if (typeof item === "string") {
      const name = item.trim();
      if (!name) continue;
      let id = nextGroupId(name, i);
      while (seenIds.has(id)) id = `${id}_${i}`;
      seenIds.add(id);
      groups.push({ id, name, maxParticipants: 0, description: "", feeYuan: 0 });
      continue;
    }
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const name = String(row.name ?? row.label ?? "").trim();
    if (!name) continue;
    let id = String(row.id ?? row.groupId ?? row.group_id ?? name).trim() || nextGroupId(name, i);
    while (seenIds.has(id)) id = `${id}_${i}`;
    seenIds.add(id);
    const maxRaw = parseInt(String(row.maxParticipants ?? row.max_participants ?? row.quota ?? 0), 10);
    const maxParticipants = Number.isFinite(maxRaw) && maxRaw >= 0 ? Math.min(88, maxRaw) : 0;
    // 活动报名已取消收费
    const feeYuan = 0;
    groups.push({
      id,
      name,
      maxParticipants,
      description: String(row.description ?? "").trim(),
      feeYuan,
    });
  }

  if (!groups.length) return { error: "请至少配置一个报名分组" };
  return groups;
}

export function parseStoredRegistrationGroups(
  stored: unknown,
  description?: unknown
): RegistrationGroup[] {
  if (stored != null && stored !== "") {
    let parsed: unknown = stored;
    if (typeof stored === "string") {
      try {
        parsed = JSON.parse(stored);
      } catch {
        parsed = null;
      }
    }
    const normalized = normalizeRegistrationGroupsInput(parsed);
    if (!("error" in normalized)) return normalized;
  }

  const legacyLabels = parseLegacyRegistrationGroups(description);
  if (legacyLabels.length) {
    return legacyLabels.map((name, index) => ({
      id: `legacy_${index + 1}`,
      name,
      maxParticipants: 0,
      description: "",
    }));
  }

  return DEFAULT_REGISTRATION_GROUPS.slice();
}

export function enrichRegistrationGroups(
  groups: RegistrationGroup[],
  countsByGroupId: Record<string, number>,
  activityMax: number,
  totalCount: number,
  membersByGroupId: Record<string, GroupPreviewMember[]> = {}
): EnrichedRegistrationGroup[] {
  const activityFull = activityMax > 0 && totalCount >= activityMax;
  return groups.map((group) => {
    const registrationCount = countsByGroupId[group.id] || 0;
    const max = group.maxParticipants;
    const groupFull = max > 0 && registrationCount >= max;
    const remaining = max > 0 ? Math.max(0, max - registrationCount) : null;
    return {
      ...group,
      registrationCount,
      remaining,
      isFull: groupFull || activityFull,
      canSelect: !groupFull && !activityFull,
      previewMembers: membersByGroupId[group.id] || [],
    };
  });
}

export function resolveRegistrationGroup(
  groups: RegistrationGroup[],
  groupId: unknown
): RegistrationGroup | null {
  const id = String(groupId || "").trim();
  if (id) {
    const found = groups.find((g) => g.id === id);
    if (found) return found;
  }
  if (groups.length === 1) return groups[0];
  return null;
}
