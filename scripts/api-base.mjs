/** 唯一本地入口 8080；脚本直连 127.0.0.1 避免 Windows localhost→Docker/WSL */
export const API_BASE = "http://127.0.0.1:8080";

/** @deprecated 使用 API_BASE */
export const DEV_API_BASE = API_BASE;
/** @deprecated 使用 API_BASE */
export const PROD_API_BASE = API_BASE;
export const PROD_API_DOMAIN = API_BASE;

export function getApiBase() {
  const raw = process.env.API_BASE || process.env.PROFILE_API_BASE || API_BASE;
  return raw.replace(/\/$/, "");
}

export async function apiRequest(method, path, body, headers = {}, opts = {}) {
  const base = (opts.base || getApiBase()).replace(/\/$/, "");
  const url = `${base}${path.startsWith("/") ? path : `/${path}`}`;
  const retries = opts.retries ?? 2;
  const timeoutMs = opts.timeoutMs ?? 120000;
  const payload = body != null ? JSON.stringify(body) : undefined;

  for (let left = retries; left >= 0; left--) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const res = await fetch(url, {
        method,
        headers: {
          ...(payload ? { "Content-Type": "application/json" } : {}),
          ...headers,
        },
        body: payload,
        signal: controller.signal,
      });
      clearTimeout(timer);
      const text = await res.text();
      let json = {};
      try {
        json = JSON.parse(text || "{}");
      } catch {
        json = { raw: text?.slice(0, 300) };
      }
      return { status: res.status, json };
    } catch (err) {
      if (left === 0) throw err;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
  throw new Error("apiRequest failed");
}
