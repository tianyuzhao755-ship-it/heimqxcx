const DEFAULT_REGISTRATION_GROUPS = [
  { id: 'default', name: '全员', maxParticipants: 0, feeYuan: 0, description: '' },
];

const LEGACY_GROUPS_RE = /\[报名分组:([^\]]+)\]/;

function stripLegacyRegistrationGroupsMarker(description) {
  return String(description || '')
    .replace(LEGACY_GROUPS_RE, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseLegacyRegistrationGroups(description) {
  const match = String(description || '').match(LEGACY_GROUPS_RE);
  if (!match) return [];
  return match[1]
    .split(/[,，]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function nextGroupId(seed, index) {
  const base = String(seed || 'g')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 12);
  return base || `g${index + 1}`;
}

function normalizeRegistrationGroupsInput(raw) {
  if (raw == null || raw === '') return DEFAULT_REGISTRATION_GROUPS;
  let list = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      list = Array.isArray(parsed) ? parsed : [];
    } catch {
      return { error: '报名分组格式无效' };
    }
  } else {
    return { error: '报名分组格式无效' };
  }

  const groups = [];
  const seenIds = new Set();
  for (let i = 0; i < list.length && groups.length < 8; i += 1) {
    const item = list[i];
    if (typeof item === 'string') {
      const name = item.trim();
      if (!name) continue;
      let id = nextGroupId(name, i);
      while (seenIds.has(id)) id = `${id}_${i}`;
      seenIds.add(id);
      groups.push({ id, name, maxParticipants: 0, feeYuan: 0, description: '' });
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const name = String(item.name ?? item.label ?? '').trim();
    if (!name) continue;
    let id = String(item.id ?? item.groupId ?? item.group_id ?? name).trim() || nextGroupId(name, i);
    while (seenIds.has(id)) id = `${id}_${i}`;
    seenIds.add(id);
    const maxRaw = parseInt(item.maxParticipants ?? item.max_participants ?? item.quota ?? 0, 10);
    const maxParticipants = Number.isFinite(maxRaw) && maxRaw >= 0 ? Math.min(88, maxRaw) : 0;
    const feeRaw = parseFloat(item.feeYuan ?? item.fee_yuan ?? item.price ?? item.fee ?? 0);
    // 活动报名已取消收费：落库费用一律为 0
    const feeYuan = 0;
    void feeRaw;
    groups.push({
      id,
      name,
      maxParticipants,
      feeYuan,
      description: String(item.description ?? '').trim(),
    });
  }

  if (!groups.length) return { error: '请至少配置一个报名分组' };
  return groups;
}

function parseStoredRegistrationGroups(stored, description) {
  if (stored != null && stored !== '') {
    let parsed = stored;
    if (typeof stored === 'string') {
      try {
        parsed = JSON.parse(stored);
      } catch {
        parsed = null;
      }
    }
    const normalized = normalizeRegistrationGroupsInput(parsed);
    if (!normalized.error) return normalized;
  }

  const legacyLabels = parseLegacyRegistrationGroups(description);
  if (legacyLabels.length) {
    return legacyLabels.map((name, index) => ({
      id: `legacy_${index + 1}`,
      name,
      maxParticipants: 0,
      feeYuan: 0,
      description: '',
    }));
  }

  return DEFAULT_REGISTRATION_GROUPS.slice();
}

function enrichRegistrationGroups(groups, countsByGroupId, activityMax, totalCount, membersByGroupId = {}) {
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

function resolveRegistrationGroup(groups, groupId) {
  const id = String(groupId || '').trim();
  if (id) {
    const found = groups.find((g) => g.id === id);
    if (found) return found;
  }
  if (groups.length === 1) return groups[0];
  return null;
}

module.exports = {
  DEFAULT_REGISTRATION_GROUPS,
  stripLegacyRegistrationGroupsMarker,
  parseLegacyRegistrationGroups,
  normalizeRegistrationGroupsInput,
  parseStoredRegistrationGroups,
  enrichRegistrationGroups,
  resolveRegistrationGroup,
};
