export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}

export async function readJson(request, maxBytes = 60000) {
  const text = await request.text();
  if (text.length > maxBytes) throw new HttpError(413, "Dữ liệu quá lớn");
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    throw new HttpError(400, "JSON không hợp lệ");
  }
}

export const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
export const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);

export function vnDay() {
  return new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

export function csvEscape(v) {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

export function countWords(t) {
  return (String(t).match(/[A-Za-z']+/g) || []).length;
}
