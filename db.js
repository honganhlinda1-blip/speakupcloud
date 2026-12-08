import { SCHEMA } from "./schema.js";
import SEED from "./seed.js";
import { HttpError, vnDay } from "./util.js";

let ready = false;

export async function ensureReady(env) {
  if (ready) return;
  if (!env.DB) throw new HttpError(503, "Chưa gắn cơ sở dữ liệu D1 (binding DB). Xem README phần 3.");
  await env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s)));
  // Nạp (hoặc cập nhật) bài mẫu khi nội dung seed.js thay đổi. Không đụng tới trạng thái duyệt/ẩn của giáo viên.
  const version = SEED.length + ":" + JSON.stringify(SEED).length;
  const cur = await env.DB.prepare("SELECT value FROM meta WHERE key = 'seed_version'").first();
  if (!cur || cur.value !== version) {
    const stmts = SEED.map((it) =>
      env.DB.prepare(
        `INSERT INTO items (id, grade, cefr, theme, module, question, data, status, source, reviewed)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'approved', 'seed', 1)
         ON CONFLICT(id) DO UPDATE SET grade = excluded.grade, cefr = excluded.cefr, theme = excluded.theme,
           module = excluded.module, question = excluded.question, data = excluded.data
         WHERE items.source = 'seed'`
      ).bind(it.id, it.grade, it.cefr, it.theme, it.module, it.question, JSON.stringify(it))
    );
    for (let i = 0; i < stmts.length; i += 40) await env.DB.batch(stmts.slice(i, i + 40));
    await env.DB.prepare("INSERT INTO meta (key, value) VALUES ('seed_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .bind(version).run();
  }
  ready = true;
}

export function rowToItem(r) {
  let data = {};
  try {
    data = JSON.parse(r.data);
  } catch {
    /* bỏ qua */
  }
  return { ...data, id: r.id, grade: r.grade, cefr: r.cefr, theme: r.theme, module: r.module,
    status: r.status, source: r.source, reviewed: !!r.reviewed };
}

export async function getItem(env, id) {
  if (!id) return null;
  const r = await env.DB.prepare("SELECT * FROM items WHERE id = ?").bind(String(id).slice(0, 80)).first();
  return r ? rowToItem(r) : null;
}

export async function insertItem(env, it, { source, status, reviewed }) {
  await env.DB.prepare(
    "INSERT INTO items (id, grade, cefr, theme, module, question, data, status, source, reviewed) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(it.id, it.grade, it.cefr, it.theme, it.module, it.question, JSON.stringify(it), status, source, reviewed ? 1 : 0).run();
}

export async function useQuota(env, st) {
  const limit = parseInt(env.DAILY_STUDENT_LIMIT || "40", 10);
  if (!limit) return;
  const key = (st.class_code + ":" + st.student).toLowerCase();
  const day = vnDay();
  await env.DB.prepare(
    "INSERT INTO usage (student_key, day, n) VALUES (?, ?, 1) ON CONFLICT(student_key, day) DO UPDATE SET n = n + 1"
  ).bind(key, day).run();
  const row = await env.DB.prepare("SELECT n FROM usage WHERE student_key = ? AND day = ?").bind(key, day).first();
  if (row && row.n > limit) {
    throw new HttpError(429, "Bạn đã dùng hết " + limit + " lượt hỏi AI hôm nay. Hãy quay lại vào ngày mai nhé.");
  }
}
