const TENCENT_SUGGEST_URL = "https://apis.map.qq.com/ws/place/v1/suggestion";
const DEFAULT_REGION = process.env.PLACE_SEARCH_REGION || "成都";

export interface PlaceResult {
  id: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  source?: string;
}

function getMapKey() {
  return (
    process.env.TENCENT_MAP_KEY ||
    process.env.QQ_MAP_KEY ||
    process.env.TENCENT_LBS_KEY ||
    ""
  ).trim();
}

function parseCoord(value: unknown) {
  const n = typeof value === "number" ? value : parseFloat(String(value ?? ""));
  return Number.isFinite(n) ? n : null;
}

async function fetchJson(url: string) {
  const res = await fetch(url, {
    headers: { "User-Agent": "heimeiqiu-server/1.0" }
  });
  if (!res.ok) {
    throw new Error(`地图服务响应异常 (${res.status})`);
  }
  return res.json();
}

async function searchTencent(
  keyword: string,
  opts: { lat?: number; lng?: number; region?: string }
) {
  const key = getMapKey();
  if (!key) {
    return { places: [] as PlaceResult[], configured: false };
  }

  const params = new URLSearchParams({
    keyword,
    key,
    region: opts.region || DEFAULT_REGION,
    page_size: "15"
  });
  if (opts.lat != null && opts.lng != null) {
    params.set("location", `${opts.lat},${opts.lng}`);
    params.set("policy", "1");
  }

  const data = await fetchJson(`${TENCENT_SUGGEST_URL}?${params.toString()}`);
  if (data.status !== 0) {
    const msg = String(data.message || "地点搜索失败");
    if (/key|鉴权|配额|权限|格式|授权|域名/i.test(msg)) {
      return {
        places: [] as PlaceResult[],
        configured: true,
        hint:
          "地图 Key 未授权当前调用来源。小程序请在腾讯位置服务控制台绑定 AppID；服务器请在 Key 设置中勾选 WebServiceAPI 并配置 IP 白名单（或关闭域名校验）"
      };
    }
    return { places: [] as PlaceResult[], configured: true };
  }

  return { places: mapTencentPlaces(data.data, keyword), configured: true };
}

export function mapTencentPlaces(
  rows: unknown,
  keyword = ""
): PlaceResult[] {
  if (!Array.isArray(rows)) return [];
  return rows
    .map((item: Record<string, unknown>, index: number) => {
      const loc = item.location as { lat?: unknown; lng?: unknown } | undefined;
      const latitude = parseCoord(loc?.lat);
      const longitude = parseCoord(loc?.lng);
      if (latitude == null || longitude == null) return null;
      return {
        id: String(item.id || index),
        name: String(item.title || item.name || keyword).trim(),
        address: String(item.address || "").trim(),
        latitude,
        longitude,
        source: "tencent"
      };
    })
    .filter(Boolean) as PlaceResult[];
}

export async function searchPlaces(query: {
  keyword?: string;
  q?: string;
  lat?: string | number;
  lng?: string | number;
  region?: string;
}) {
  const keyword = String(query.keyword || query.q || "").trim();
  if (!keyword) {
    return { places: [] as PlaceResult[], configured: !!getMapKey() };
  }

  if (!getMapKey()) {
    return {
      places: [] as PlaceResult[],
      configured: false,
      hint: "服务器未配置 TENCENT_MAP_KEY，请在小程序 config.js 填写 Key 或使用地图选点"
    };
  }

  const lat = parseCoord(query.lat);
  const lng = parseCoord(query.lng);
  const region = String(query.region || DEFAULT_REGION).trim();

  return searchTencent(keyword, {
    lat: lat ?? undefined,
    lng: lng ?? undefined,
    region
  });
}
