/**
 * 山西省地级市 / 县级市列表（登记页现居城市、籍贯校验与归一化）
 */
const SHANXI_CITIES = [
  '太原市', '大同市', '阳泉市', '长治市', '晋城市', '朔州市', '晋中市', '运城市', '忻州市', '临汾市', '吕梁市',
  '古交市', '高平市', '介休市', '永济市', '河津市', '原平市', '侯马市', '霍州市', '孝义市', '汾阳市', '怀仁市',
];

const CITY_SHORT = SHANXI_CITIES.map((c) => c.replace(/市$/, ''));
const HOMETOWN_CANONICAL = SHANXI_CITIES.map((c) => `山西省${c}`);

function stripProvincePrefix(raw) {
  return String(raw || '')
    .trim()
    .replace(/^山西省/, '')
    .replace(/^山西/, '')
    .trim();
}

function cityCoreName(raw) {
  return stripProvincePrefix(raw).replace(/市$/, '').trim();
}

function findCityByCore(core) {
  if (!core) return null;
  const exactIdx = CITY_SHORT.findIndex((s) => s === core);
  if (exactIdx >= 0) return SHANXI_CITIES[exactIdx];

  const starts = SHANXI_CITIES.filter((c) => c.startsWith(core));
  if (starts.length === 1) return starts[0];

  const contains = SHANXI_CITIES.filter((c) => c.includes(core));
  if (contains.length === 1) return contains[0];

  return null;
}

/**
 * 将用户输入归一化为标准城市名（如 太原 → 太原市）
 * @returns {{ ok: true, value: string } | { ok: false, error: string }}
 */
function normalizeShanxiCity(raw) {
  const input = String(raw || '').trim();
  if (!input) {
    return { ok: false, error: '请填写现居城市（山西省内，如太原市）' };
  }

  if (SHANXI_CITIES.includes(input)) {
    return { ok: true, value: input };
  }

  const stripped = stripProvincePrefix(input);
  if (SHANXI_CITIES.includes(stripped)) {
    return { ok: true, value: stripped };
  }

  if (!stripped.endsWith('市')) {
    const withShi = `${stripped}市`;
    if (SHANXI_CITIES.includes(withShi)) {
      return { ok: true, value: withShi };
    }
  }

  const core = cityCoreName(input);
  const matched = findCityByCore(core);
  if (matched) {
    return { ok: true, value: matched };
  }

  return {
    ok: false,
    error: `现居城市「${input}」无法识别，请填写山西省内城市（如太原市、大同市）`,
  };
}

/**
 * 将用户输入归一化为标准籍贯（如 运城 → 山西省运城市）
 */
function normalizeShanxiHometown(raw) {
  const input = String(raw || '').trim();
  if (!input) {
    return { ok: false, error: '请填写籍贯（山西省内，如山西省太原市）' };
  }

  if (HOMETOWN_CANONICAL.includes(input)) {
    return { ok: true, value: input };
  }

  const cityResult = normalizeShanxiCity(input);
  if (cityResult.ok) {
    const canonical = `山西省${cityResult.value}`;
    return { ok: true, value: canonical };
  }

  const stripped = stripProvincePrefix(input);
  if (stripped.endsWith('市') && SHANXI_CITIES.includes(stripped)) {
    return { ok: true, value: `山西省${stripped}` };
  }

  return {
    ok: false,
    error: `籍贯「${input}」无法识别，请填写山西省内城市（如山西省太原市、山西省运城市）`,
  };
}

function validateProfileCities(body, opts = {}) {
  const required = opts.required !== false;
  const cityRaw = body.city != null ? String(body.city).trim() : '';
  const hometownRaw = body.hometown != null ? String(body.hometown).trim() : '';

  let city = '';
  if (!cityRaw) {
    if (required) {
      return { ok: false, error: '请填写现居城市（山西省内，如太原市）' };
    }
  } else {
    const cityNorm = normalizeShanxiCity(cityRaw);
    if (!cityNorm.ok) return cityNorm;
    city = cityNorm.value;
  }

  let hometown = '';
  if (!hometownRaw) {
    if (required) {
      return { ok: false, error: '请填写籍贯（山西省内，如山西省太原市）' };
    }
  } else {
    const hometownNorm = normalizeShanxiHometown(hometownRaw);
    if (!hometownNorm.ok) return hometownNorm;
    hometown = hometownNorm.value;
  }

  return { ok: true, city, hometown };
}

module.exports = {
  SHANXI_CITIES,
  HOMETOWN_CANONICAL,
  normalizeShanxiCity,
  normalizeShanxiHometown,
  validateProfileCities,
};
