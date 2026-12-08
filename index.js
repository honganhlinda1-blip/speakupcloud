import { aiChat } from "./ai.js";
import { ensureReady, getItem, rowToItem, useQuota } from "./db.js";
import { autoGenerate, MODULES, THEMES } from "./gen.js";
import { gradeAnswer } from "./grade.js";
import { COACH_BASE, MODES } from "./prompts.js";
import { csvEscape, HttpError, json, readJson } from "./util.js";

/* ---------- định danh học sinh (không cần mật khẩu) ---------- */
function parseStudent(env, body) {
  const student = String(body.student || "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 30);
  const class_code = String(body.class_code || "").toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 12);
  if (!student) throw new HttpError(400, "Hãy nhập tên hoặc biệt danh ở góc trên bên phải.");
  const allowed = String(env.CLASS_CODES || "").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);
  if (allowed.length && !allowed.includes(class_code)) throw new HttpError(403, "Mã lớp không đúng. Hãy hỏi giáo viên.");
  return { student, class_code };
}

function cleanMessages(msgs) {
  if (!Array.isArray(msgs)) return [];
  return msgs.slice(-14)
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }));
}

function coachSystem(item) {
  const mod = item && MODES[item.module] ? item.module : "everyday";
  const ctx = item
    ? `SESSION CONTEXT:\nGrade: ${item.grade} | Level: ${item.cefr} | Theme: ${item.theme} | Module: ${item.module}\nCurrent task: ${item.title ? item.title + ". " : ""}${item.motion || item.scenario || item.situation || ""} ${item.question}`
    : "SESSION CONTEXT: free practice.";
  return [COACH_BASE, MODES[mod], ctx].join("\n\n");
}

/* ---------- API công khai ---------- */
async function health(env) {
  const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM items WHERE status = 'approved'").first();
  return json({ ok: true, ai: !!env.AI, bank_count: r ? r.n : 0,
    class_code_required: String(env.CLASS_CODES || "").trim() !== "", model: env.MODEL_CHAT || "default" });
}

async function bank(env, url) {
  const q = url.searchParams;
  const where = ["status = 'approved'"];
  const args = [];
  for (const [k, col] of [["grade", "grade"], ["cefr", "cefr"], ["theme", "theme"], ["module", "module"]]) {
    const v = (q.get(k) || "").trim();
    if (v) { where.push(`${col} = ?`); args.push(k === "grade" ? Number(v) : v); }
  }
  const { results } = await env.DB.prepare(`SELECT * FROM items WHERE ${where.join(" AND ")} ORDER BY RANDOM() LIMIT 30`)
    .bind(...args).all();
  const items = (results || []).map(rowToItem);
  return json({ items, total: items.length });
}

async function chat(request, env) {
  const body = await readJson(request);
  const st = parseStudent(env, body);
  const msgs = cleanMessages(body.messages);
  if (!msgs.length) throw new HttpError(400, "Chưa có nội dung");
  const item = await getItem(env, body.item_id);
  await useQuota(env, st);
  const reply = await aiChat(env, coachSystem(item), msgs);
  if (!reply) throw new HttpError(502, "AI chưa trả lời, hãy thử lại.");
  return json({ reply });
}

async function grade(request, env) {
  const body = await readJson(request);
  const st = parseStudent(env, body);
  const transcript = String(body.transcript || "").trim().slice(0, 2500);
  if (!transcript) throw new HttpError(400, "Chưa có nội dung để chấm");
  const item = await getItem(env, body.item_id);
  if (!item) throw new HttpError(404, "Không tìm thấy bài tập này");
  await useQuota(env, st);
  const duration = Math.max(0, Math.min(600, parseInt(body.duration_sec, 10) || 0));
  const pron = body.pron_pct === null || body.pron_pct === undefined || body.pron_pct === "" ? null : Number(body.pron_pct);
  const r = await gradeAnswer(env, item, transcript, duration, pron);
  const s = r.scores;
  await env.DB.prepare(
    `INSERT INTO attempts (student, class_code, item_id, grade, cefr, theme, module, transcript, duration_sec, mode,
      fluency, vocabulary, grammar, content, pronunciation, overall, band, result)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(st.student, st.class_code, item.id, item.grade, item.cefr, item.theme, item.module, transcript, duration, r.mode,
    s.fluency, s.vocabulary, s.grammar, s.content, s.pronunciation, r.overall, r.band, JSON.stringify(r)).run();
  return json(r);
}

async function progress(env, url) {
  const st = parseStudent(env, { student: url.searchParams.get("student"), class_code: url.searchParams.get("class_code") });
  const { results } = await env.DB.prepare(
    `SELECT id, item_id, theme, module, cefr, overall, band, fluency, vocabulary, grammar, content, pronunciation, created_at
     FROM attempts WHERE student = ? AND class_code = ? ORDER BY id DESC LIMIT 20`
  ).bind(st.student, st.class_code).all();
  const rows = results || [];
  const avg = (k) => {
    const v = rows.map((r) => r[k]).filter((x) => x !== null && x !== undefined);
    return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null;
  };
  return json({ attempts: rows, count: rows.length,
    averages: { overall: avg("overall"), fluency: avg("fluency"), vocabulary: avg("vocabulary"),
      grammar: avg("grammar"), content: avg("content"), pronunciation: avg("pronunciation") } });
}

/* ---------- API giáo viên ---------- */
function requireAdmin(request, env) {
  if (!env.ADMIN_TOKEN) throw new HttpError(503, "Chưa đặt ADMIN_TOKEN. Chạy: npx wrangler secret put ADMIN_TOKEN");
  const auth = request.headers.get("Authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  const a = String(env.ADMIN_TOKEN), b = token;
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.min(a.length, b.length); i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  if (diff !== 0) throw new HttpError(401, "Sai mã giáo viên");
}

async function admin(request, env, url) {
  requireAdmin(request, env);
  const p = url.pathname.replace("/api/admin/", "");
  const q = url.searchParams;

  if (p === "summary" && request.method === "GET") {
    const items = await env.DB.prepare("SELECT status, source, reviewed, COUNT(*) AS n FROM items GROUP BY status, source, reviewed").all();
    const classes = await env.DB.prepare(
      `SELECT class_code, COUNT(*) AS attempts, COUNT(DISTINCT student) AS students, ROUND(AVG(overall), 1) AS avg_overall
       FROM attempts GROUP BY class_code ORDER BY attempts DESC`).all();
    const gen = await env.DB.prepare("SELECT * FROM gen_log ORDER BY id DESC LIMIT 10").all();
    return json({ items: items.results || [], classes: classes.results || [], gen_log: gen.results || [] });
  }

  if (p === "items" && request.method === "GET") {
    const status = ["approved", "pending", "rejected"].includes(q.get("status")) ? q.get("status") : "pending";
    const src = q.get("source") === "ai" ? " AND source = 'ai'" : "";
    const { results } = await env.DB.prepare(
      `SELECT * FROM items WHERE status = ?${src} ORDER BY created_at DESC LIMIT 60`).bind(status).all();
    return json({ items: (results || []).map(rowToItem) });
  }

  if (p === "item_status" && request.method === "POST") {
    const b = await readJson(request);
    if (!["approved", "rejected", "pending"].includes(b.status)) throw new HttpError(400, "Trạng thái không hợp lệ");
    const reviewed = b.status === "approved" ? 1 : 0;
    await env.DB.prepare("UPDATE items SET status = ?, reviewed = ? WHERE id = ?").bind(b.status, reviewed, String(b.id)).run();
    return json({ ok: true });
  }

  if (p === "attempts" && request.method === "GET") {
    const where = [], args = [];
    if (q.get("class_code")) { where.push("class_code = ?"); args.push(q.get("class_code").toUpperCase()); }
    if (q.get("student")) { where.push("student = ?"); args.push(q.get("student")); }
    const sql = `SELECT id, student, class_code, item_id, grade, cefr, theme, module, mode, overall, band, fluency, vocabulary,
      grammar, content, pronunciation, duration_sec, substr(transcript, 1, 300) AS transcript, created_at FROM attempts
      ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY id DESC LIMIT 100`;
    const { results } = await env.DB.prepare(sql).bind(...args).all();
    return json({ attempts: results || [] });
  }

  if (p === "attempt" && request.method === "GET") {
    const r = await env.DB.prepare("SELECT * FROM attempts WHERE id = ?").bind(Number(q.get("id"))).first();
    if (!r) throw new HttpError(404, "Không tìm thấy");
    return json({ ...r, result: r.result ? JSON.parse(r.result) : null });
  }

  if (p === "export" && request.method === "GET") {
    const { results } = await env.DB.prepare(
      `SELECT created_at, class_code, student, grade, cefr, theme, module, item_id, mode, overall, band, fluency, vocabulary,
       grammar, content, pronunciation, duration_sec, transcript FROM attempts ORDER BY id DESC LIMIT 5000`).all();
    const cols = ["created_at", "class_code", "student", "grade", "cefr", "theme", "module", "item_id", "mode", "overall", "band",
      "fluency", "vocabulary", "grammar", "content", "pronunciation", "duration_sec", "transcript"];
    const lines = [cols.join(",")].concat((results || []).map((r) => cols.map((c) => csvEscape(r[c])).join(",")));
    return new Response("\ufeff" + lines.join("\r\n"), { headers: {
      "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="speakup-attempts.csv"' } });
  }

  if (p === "generate" && request.method === "POST") {
    const b = await readJson(request);
    const opts = { force: true, count: parseInt(b.count, 10) || undefined };
    if (THEMES.includes(b.theme)) opts.theme = b.theme;
    if (MODULES.includes(b.module)) opts.module = b.module;
    if ([10, 11, 12].includes(Number(b.grade))) opts.grade = Number(b.grade);
    if (["A2", "B1", "B2"].includes(b.cefr)) opts.cefr = b.cefr;
    return json(await autoGenerate(env, opts));
  }

  if (p === "delete_student" && request.method === "POST") {
    const b = await readJson(request);
    const r = await env.DB.prepare("DELETE FROM attempts WHERE student = ? AND class_code = ?")
      .bind(String(b.student || ""), String(b.class_code || "").toUpperCase()).run();
    return json({ ok: true, deleted: r.meta ? r.meta.changes : null });
  }

  throw new HttpError(404, "Không tìm thấy API giáo viên");
}

/* ---------- điểm vào của Worker ---------- */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) {
      return env.ASSETS ? env.ASSETS.fetch(request) : new Response("Not found", { status: 404 });
    }
    try {
      await ensureReady(env);
      const p = url.pathname, m = request.method;
      if (p === "/api/health" && m === "GET") return await health(env);
      if (p === "/api/bank" && m === "GET") return await bank(env, url);
      if (p === "/api/chat" && m === "POST") return await chat(request, env);
      if (p === "/api/grade" && m === "POST") return await grade(request, env);
      if (p === "/api/progress" && m === "GET") return await progress(env, url);
      if (p.startsWith("/api/admin/")) return await admin(request, env, url);
      throw new HttpError(404, "Không tìm thấy API");
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: "Lỗi máy chủ: " + String((e && e.message) || e).slice(0, 200) }, 500);
    }
  },

  // Cron Trigger: tự bổ sung bài mới vào tổ hợp đang thiếu
  async scheduled(event, env, ctx) {
    ctx.waitUntil((async () => {
      try {
        await ensureReady(env);
        const r = await autoGenerate(env, {});
        console.log("auto-generate:", JSON.stringify(r));
      } catch (e) {
        console.error("auto-generate lỗi:", e);
      }
    })());
  },
};
