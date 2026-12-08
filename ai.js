import { HttpError } from "./util.js";

const DEFAULT_MODEL = "@cf/meta/llama-3.1-8b-instruct";

async function run(env, model, payload) {
  if (!env.AI) throw new HttpError(503, "Chưa bật Workers AI. Kiểm tra mục \"ai\" trong wrangler.jsonc.");
  try {
    return await env.AI.run(model, payload);
  } catch (e) {
    const msg = String((e && e.message) || e);
    if (/limit|quota|neuron|capacity|429/i.test(msg)) {
      throw new HttpError(429, "AI đã hết hạn mức miễn phí hôm nay. Hãy thử lại vào ngày mai.");
    }
    throw new HttpError(502, "AI gặp lỗi: " + msg.slice(0, 200));
  }
}

export function textOf(res) {
  if (!res) return "";
  if (typeof res === "string") return res;
  if (typeof res.response === "string") return res.response;
  if (res.response && typeof res.response === "object") return JSON.stringify(res.response);
  const c = res.choices && res.choices[0] && res.choices[0].message && res.choices[0].message.content;
  return typeof c === "string" ? c : "";
}

export function jsonOf(res) {
  if (res && res.response && typeof res.response === "object") return res.response;
  const t = textOf(res).trim();
  try {
    return JSON.parse(t);
  } catch {
    const m = t.match(/\{[\s\S]*\}/);
    if (m) {
      try {
        return JSON.parse(m[0]);
      } catch {
        /* rơi xuống lỗi bên dưới */
      }
    }
    throw new HttpError(502, "AI không trả về JSON hợp lệ");
  }
}

export async function aiChat(env, system, messages, opts = {}) {
  const res = await run(env, env.MODEL_CHAT || DEFAULT_MODEL, {
    messages: [{ role: "system", content: system }, ...messages],
    max_tokens: opts.max_tokens || 400,
    temperature: opts.temperature ?? 0.6,
  });
  return textOf(res).trim();
}

export async function aiJson(env, system, user, schema, opts = {}) {
  const res = await run(env, env.MODEL_JSON || DEFAULT_MODEL, {
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    max_tokens: opts.max_tokens || 1800,
    temperature: opts.temperature ?? 0.4,
    response_format: { type: "json_schema", json_schema: schema },
  });
  return jsonOf(res);
}
