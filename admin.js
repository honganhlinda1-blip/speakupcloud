"use strict";
const $ = (id) => document.getElementById(id);
let TOKEN = sessionStorage.getItem("speakup_admin") || "";

function el(tag, text, cls) { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; }
async function api(path, body) {
  const opt = { headers: { Authorization: "Bearer " + TOKEN } };
  if (body) { opt.method = "POST"; opt.headers["Content-Type"] = "application/json"; opt.body = JSON.stringify(body); }
  const res = await fetch(path, opt);
  if (res.headers.get("Content-Type") && res.headers.get("Content-Type").includes("text/csv")) return res;
  let data = {};
  try { data = await res.json(); } catch (e) { /* bỏ qua */ }
  if (!res.ok) throw new Error(data.error || "Lỗi " + res.status);
  return data;
}
function table(headers, rows) {
  const t = el("table", undefined, "t");
  const h = el("tr"); headers.forEach((x) => h.appendChild(el("th", x))); t.appendChild(h);
  rows.forEach((r) => { const tr = el("tr"); r.forEach((c) => { if (c instanceof Node) { const td = el("td"); td.appendChild(c); tr.appendChild(td); } else tr.appendChild(el("td", c === null || c === undefined ? "" : String(c))); }); t.appendChild(tr); });
  return t;
}

async function login() {
  TOKEN = $("token").value.trim() || TOKEN;
  try {
    await api("/api/admin/summary");
    sessionStorage.setItem("speakup_admin", TOKEN);
    $("app").hidden = false; $("msg").textContent = "Đã đăng nhập.";
    loadSummary();
  } catch (e) { $("msg").textContent = e.message; $("app").hidden = true; }
}

async function loadSummary() {
  const d = await api("/api/admin/summary");
  const box = $("tab-summary"); box.innerHTML = "";
  box.appendChild(el("h3", "Ngân hàng bài"));
  box.appendChild(table(["Trạng thái", "Nguồn", "Đã duyệt", "Số bài"], d.items.map((r) => [r.status, r.source, r.reviewed ? "có" : "chưa", r.n])));
  box.appendChild(el("h3", "Theo lớp"));
  box.appendChild(d.classes.length ? table(["Mã lớp", "Số lần chấm", "Số học sinh", "Điểm TB"], d.classes.map((r) => [r.class_code || "(trống)", r.attempts, r.students, r.avg_overall])) : el("p", "Chưa có học sinh nào được chấm.", "hint"));
  box.appendChild(el("h3", "Nhật ký tự bổ sung bài (10 lần gần nhất)"));
  box.appendChild(d.gen_log.length ? table(["Thời gian (UTC)", "Tổ hợp", "Thêm", "Kết quả"], d.gen_log.map((r) => [r.created_at, [r.grade, r.cefr, r.theme, r.module].join(" · "), r.added, r.ok ? "OK " + (r.message || "") : "Lỗi: " + r.message])) : el("p", "Chưa có lần chạy nào.", "hint"));
}

async function loadReview() {
  const st = $("reviewStatus").value;
  const d = await api("/api/admin/items?source=ai&status=" + st);
  const box = $("reviewList"); box.innerHTML = "";
  if (!d.items.length) { box.appendChild(el("p", "Không có bài nào.", "hint")); return; }
  d.items.forEach((it) => {
    const b = el("div", undefined, "item-box");
    b.appendChild(el("p", it.id + " · " + it.cefr + " · " + it.theme + " · " + it.module + (it.reviewed ? " · ĐÃ DUYỆT" : " · chưa duyệt"), "small"));
    b.appendChild(el("p", it.motion || it.question));
    b.appendChild(el("p", it.question_vi, "small"));
    b.appendChild(el("p", "Bài mẫu: " + (it.sample_answer || ""), "small"));
    b.appendChild(el("p", "Từ vựng: " + (it.key_vocabulary || []).map((v) => v.word + " " + v.ipa + " = " + v.meaning_vi).join("; "), "small"));
    const row = el("div", undefined, "row");
    [["✅ Duyệt", "approved"], ["🚫 Ẩn", "rejected"], ["⏳ Chờ duyệt", "pending"]].forEach(([label, s]) => {
      const btn = el("button", label); btn.onclick = async () => { await api("/api/admin/item_status", { id: it.id, status: s }); loadReview(); };
      row.appendChild(btn);
    });
    b.appendChild(row); box.appendChild(b);
  });
}

async function loadAttempts() {
  const q = new URLSearchParams();
  if ($("fClass").value.trim()) q.set("class_code", $("fClass").value.trim());
  if ($("fStudent").value.trim()) q.set("student", $("fStudent").value.trim());
  const d = await api("/api/admin/attempts?" + q);
  const box = $("attemptList"); box.innerHTML = ""; $("attemptDetail").innerHTML = "";
  if (!d.attempts.length) { box.appendChild(el("p", "Chưa có dữ liệu.", "hint")); return; }
  box.appendChild(table(["Thời gian", "Lớp", "Học sinh", "Bài", "Điểm", "Mức", "Chế độ", ""],
    d.attempts.map((r) => {
      const btn = el("button", "Xem"); btn.onclick = () => showAttempt(r.id);
      return [r.created_at, r.class_code, r.student, r.theme + " · " + r.module, r.overall, r.band, r.mode, btn];
    })));
}
async function showAttempt(id) {
  const r = await api("/api/admin/attempt?id=" + id);
  const box = $("attemptDetail"); box.innerHTML = "";
  const d = el("div", undefined, "item-box");
  d.appendChild(el("p", r.student + " (" + r.class_code + ") · " + r.item_id + " · " + r.created_at, "small"));
  d.appendChild(el("p", "Lời nói: " + r.transcript));
  if (r.result) {
    const s = r.result.scores;
    d.appendChild(el("p", "Điểm: trôi chảy " + s.fluency + " · từ vựng " + s.vocabulary + " · ngữ pháp " + (s.grammar ?? "—") + " · nội dung " + s.content + " · phát âm " + (s.pronunciation ?? "—") + " → " + r.result.overall + " (" + r.result.band + ")"));
    if (r.result.comment_vi) d.appendChild(el("p", r.result.comment_vi, "small"));
    (r.result.corrections || []).forEach((c) => d.appendChild(el("p", c.wrong + " → " + c.right + " (" + c.reason_vi + ")", "small")));
  }
  box.appendChild(d);
}

async function exportCsv() {
  const res = await api("/api/admin/export");
  const blob = await res.blob();
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "speakup-attempts.csv"; a.click();
}

async function generate() {
  const out = $("genOut"); out.textContent = "AI đang viết bài… (có thể mất 20-60 giây)";
  $("btnGen").disabled = true;
  try {
    const r = await api("/api/admin/generate", { grade: $("gGrade").value, cefr: $("gCefr").value, theme: $("gTheme").value, module: $("gModule").value, count: $("gCount").value });
    out.textContent = r.ok ? "Đã thêm " + r.added + " bài cho " + [r.combo.grade, r.combo.cefr, r.combo.theme, r.combo.module].join(" · ") + (r.dropped && r.dropped.length ? "\nĐã loại " + r.dropped.length + " bài không đạt kiểm tra: " + r.dropped.join(" | ") : "") + "\nVào tab “Duyệt bài AI” để kiểm tra."
      : "Chưa thêm được bài: " + (r.error || r.reason || (r.dropped || []).join(" | ") || "không rõ nguyên nhân");
  } catch (e) { out.textContent = e.message; }
  $("btnGen").disabled = false;
}

document.addEventListener("DOMContentLoaded", () => {
  $("btnLogin").onclick = login;
  $("token").addEventListener("keydown", (e) => { if (e.key === "Enter") login(); });
  document.querySelectorAll("#tabs button").forEach((b) => b.onclick = () => {
    document.querySelectorAll("#tabs button").forEach((x) => x.classList.toggle("active", x === b));
    ["summary", "review", "attempts", "generate"].forEach((t) => { $("tab-" + t).hidden = t !== b.dataset.tab; });
    if (b.dataset.tab === "summary") loadSummary(); if (b.dataset.tab === "review") loadReview(); if (b.dataset.tab === "attempts") loadAttempts();
  });
  $("btnReviewLoad").onclick = loadReview; $("btnAttempts").onclick = loadAttempts; $("btnExport").onclick = exportCsv; $("btnGen").onclick = generate;
  if (TOKEN) { $("token").value = TOKEN; login(); }
});
