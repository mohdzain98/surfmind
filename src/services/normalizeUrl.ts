// Keep saved stars and local badges aligned with the backend's utility/url.py.
const tracking = new Set([
  "fbclid",
  "gclid",
  "dclid",
  "msclkid",
  "mc_cid",
  "mc_eid",
  "igshid",
  "yclid",
  "_ga",
  "ref_src",
]);

export const webUrl = (value: unknown) => {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") &&
      !url.username &&
      !url.password
      ? url
      : null;
  } catch {
    return null;
  }
};

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export const normalizeUrl = (value: unknown): string => {
  if (typeof value !== "string" || value.trim().length > 2048) return "";
  const url = webUrl(value);
  if (!url) return "";
  const params = Array.from(url.searchParams).filter(([name]) => {
    const key = name.toLowerCase();
    return !key.startsWith("utm_") && !tracking.has(key);
  });
  params.sort(([a, x], [b, y]) => compare(a, b) || compare(x, y));
  const query = new URLSearchParams(params)
    .toString()
    .replace(/\*/g, "%2A")
    .replace(/%7E/g, "~");
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const host =
    url.port === "80" || url.port === "443" ? url.hostname : url.host;
  return `${url.protocol}//${host}${path}${query ? "?" + query : ""}`;
};
