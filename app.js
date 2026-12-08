"use strict";
const $ = (id) => document.getElementById(id);
const LEVELS = { 10: ["A2", "B1"], 11: ["B1"], 12: ["B1", "B2"] };
const state = { current: null, history: [], rec: null, timer: null, busy: false, micStart: 0, speakSec: 0, pron: [] };

/* ---------- tiện ích ---------- */
async function api(path, body) {
  const opt = body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {};
  const res = await fetch(path, opt);
  let data = {};
  try { data = await res.json(); } catch (e) { /* bỏ qua */ }
  if (!res.ok) throw new Error(data.error || "Lỗi " + res.status);
  return data;
}
function el(tag, text, cls) {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}
function speak(text, rate) {
  if (!("speechSynthesis" in window) || !text) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "en-US"; u.rate = rate || 0.92;
  const v = window.speechSynthesis.getVoices().find((x) => /^en[-_](US|GB)/i.test(x.lang));
  if (v) u.voice = v;
  window.speechSynthesis.speak(u);
}
function showNotice(msg) { const n = $("notice"); n.hidden = !msg; n.textContent = msg || ""; }
function identity() {
  const student = $("student").value.trim(), class_code = $("classCode").value.trim().toUpperCase();
  localStorage.setItem("speakup_id", JSON.stringify({ student, class_code }));
  return { student, class_code };
}
function needName() {
  if (!identity().student) { showNotice("Hãy nhập tên hoặc biệt danh ở góc trên bên phải trước khi dùng Coach hoặc chấm điểm."); $("student").focus(); return true; }
  return false;
}

/* ---------- trạng thái ---------- */
async function checkStatus() {
  const b = $("status");
  try {
    const s = await api("/api/health");
    b.textContent = s.ai ? "AI sẵn sàng" : "AI chưa bật"; b.className = "badge " + (s.ai ? "ok" : "warn");
    if (s.class_code_required && !$("classCode").value) $("classCode").placeholder = "Mã lớp (bắt buộc)";
  } catch (e) { b.textContent = "Không kết nối server"; b.className = "badge bad"; }
}

/* ---------- ngân hàng câu hỏi ---------- */
function fillCefr() {
  const g = $("grade").value, sel = $("cefr");
  sel.innerHTML = "";
  LEVELS[g].forEach((c) => sel.appendChild(el("option", c)));
}
async function loadQuestion() {
  const q = new URLSearchParams({ grade: $("grade").value, cefr: $("cefr").value, theme: $("theme").value, module: $("module").value });
  let data = await api("/api/bank?" + q);
  let relaxed = false;
  for (const k of ["cefr", "grade", "theme", "module"]) {
    if (data.items.length) break;
    q.delete(k); relaxed = true;
    data = await api("/api/bank?" + q);
  }
  if (!data.items.length) { showNotice("Chưa có bài nào. Hãy nhờ giáo viên mở trang giáo viên để tạo bài."); return; }
  const others = data.items.filter((i) => !state.current || i.id !== state.current.id);
  const pick = (others.length ? others : data.items)[0];
  showNotice(relaxed ? "Chưa có đúng lựa chọn này, đang hiển thị bài gần nhất. Hệ thống sẽ tự bổ sung bài mới theo giờ." : "");
  renderTask(pick);
}
function addBlock(parent, title, lines) {
  if (!lines || !lines.length) return;
  const d = el("div", undefined, "extra");
  d.appendChild(el("b", title));
  lines.forEach((l) => d.appendChild(el("div", l)));
  parent.appendChild(d);
}
function renderTask(it) {
  state.current = it; state.history = []; state.pron = []; state.speakSec = 0;
  $("messages").innerHTML = ""; $("transcript").value = "";
  $("resultCard").hidden = true;
  stopTimer(true);
  $("taskMeta").textContent = "Lớp " + it.grade + " · " + it.cefr + " · " + it.theme + " · " + it.module +
    (it.reviewed ? "" : " · ⚠ do AI tạo, chưa được giáo viên duyệt");
  $("taskQuestion").textContent = (it.title ? it.title + ": " : "") + it.question;
  $("taskVi").textContent = it.question_vi || "";
  const ex = $("taskExtra"); ex.innerHTML = "";
  if (it.main_idea) addBlock(ex, "Ý chính", [it.main_idea]);
  if (it.outline) addBlock(ex, "Dàn ý gợi ý", it.outline.map((o) => (typeof o === "string" ? o : o.part + ": " + o.text)));
  if (it.motion) addBlock(ex, "Kiến nghị tranh biện", [it.motion]);
  if (it.proposition_args) addBlock(ex, "Luận điểm ủng hộ", it.proposition_args);
  if (it.opposition_args) addBlock(ex, "Luận điểm phản đối", it.opposition_args);
  if (it.scenario) addBlock(ex, "Tình huống", [it.scenario]);
  if (it.situation) addBlock(ex, "Tình huống", [it.situation]);
  if (it.academic_phrases) addBlock(ex, "Cụm từ học thuật", it.academic_phrases);
  if (it.useful_chunks) addBlock(ex, "Cụm từ hữu ích", it.useful_chunks);
  if (it.corrections) addBlock(ex, "Lỗi thường gặp ở bài gốc", it.corrections.map((c) => c.wrong + " → " + c.right + " (" + c.reason_vi + ")"));
  if (it.can_do) addBlock(ex, "Mục tiêu", [it.can_do]);
  const st = $("starters"); st.innerHTML = "";
  (it.sentence_starters || []).forEach((s) => st.appendChild(el("li", s)));
  const vo = $("vocab"); vo.innerHTML = "";
  (it.key_vocabulary || []).forEach((v) => {
    const li = el("li");
    const b = el("button", "🔊"); b.type = "button"; b.onclick = () => speak(v.word, 0.8);
    li.append(b, el("strong", v.word), el("span", v.ipa, "ipa"), el("span", "– " + v.meaning_vi));
    vo.appendChild(li);
  });
  $("sample").textContent = it.sample_answer || "";
  const fu = $("followups"); fu.innerHTML = "";
  (it.follow_ups || []).forEach((s) => fu.appendChild(el("li", s)));
  const pf = it.pronunciation_focus;
  $("pronFocus").textContent = pf ? "Trọng tâm: " + pf.target + ". " + pf.tip_vi + " Từ luyện: " + (pf.practice_words || []).join(", ") : "";
  renderShadow(it.shadowing_sentences || []);
}

/* ---------- nhận giọng nói ---------- */
function getSR() { return window.SpeechRecognition || window.webkitSpeechRecognition; }
function listen(opts) {
  const SR = getSR();
  if (!SR) { $("micHint").textContent = "Trình duyệt không hỗ trợ nhận giọng nói. Hãy dùng Chrome/Edge hoặc gõ vào ô văn bản."; return null; }
  const r = new SR();
  r.lang = "en-US"; r.interimResults = true; r.continuous = !!opts.continuous;
  let finalText = "", err = null;
  r.onresult = (e) => {
    let interim = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const t = e.results[i][0].transcript;
      if (e.results[i].isFinal) finalText += t + " "; else interim += t;
    }
    opts.onText((finalText + interim).trim());
  };
  r.onerror = (e) => { err = e.error; };
  r.onend = () => opts.onEnd(finalText.trim(), err);
  try { r.start(); } catch (e) { return null; }
  return r;
}
function micError(err) {
  if (!err || err === "no-speech" || err === "aborted") return "";
  if (err === "not-allowed" || err === "service-not-allowed") return "Chưa được phép dùng micro. Bấm biểu tượng ổ khóa cạnh thanh địa chỉ và cho phép micro.";
  if (err === "network") return "Chrome cần Internet để nhận giọng nói. Hãy kiểm tra mạng.";
  return "Lỗi nhận giọng nói: " + err;
}
function fmt(sec) { const m = Math.floor(sec / 60), s = sec % 60; return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0"); }
function startTimer() {
  stopTimer(true);
  let left = (state.current && state.current.time_limit_sec) || 90;
  $("timer").textContent = "⏱ " + fmt(left);
  state.timer = setInterval(() => {
    left--; $("timer").textContent = "⏱ " + fmt(Math.max(left, 0));
    if (left <= 0) stopMic();
  }, 1000);
}
function stopTimer(reset) {
  if (state.timer) { clearInterval(state.timer); state.timer = null; }
  if (reset) $("timer").textContent = "⏱ --:--";
}
function stopMic() { if (state.rec) { try { state.rec.stop(); } catch (e) { /* bỏ qua */ } } }
function toggleMic() {
  const btn = $("btnMic");
  if (state.rec) { stopMic(); return; }
  const base = $("transcript").value.trim();
  $("micHint").textContent = "";
  window.speechSynthesis && window.speechSynthesis.cancel();
  const r = listen({
    continuous: true,
    onText: (t) => { $("transcript").value = (base + " " + t).trim(); },
    onEnd: (final, err) => {
      state.rec = null; btn.classList.remove("on"); btn.textContent = "🎤 Bắt đầu nói"; stopTimer(false);
      state.speakSec += Math.round((Date.now() - state.micStart) / 1000);
      if (final) $("transcript").value = (base + " " + final).trim();
      $("micHint").textContent = micError(err);
    },
  });
  if (r) { state.rec = r; state.micStart = Date.now(); btn.classList.add("on"); btn.textContent = "⏹ Dừng"; startTimer(); }
}

/* ---------- luyện phát âm (shadowing) ---------- */
function norm(s) { return s.toLowerCase().replace(/[^a-z0-9'\s]/g, " ").split(/\s+/).filter(Boolean); }
function align(target, said) {
  const n = target.length, m = said.length;
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++)
    dp[i][j] = target[i - 1] === said[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
  const ok = new Array(n).fill(false);
  let i = n, j = m;
  while (i > 0 && j > 0) {
    if (target[i - 1] === said[j - 1]) { ok[i - 1] = true; i--; j--; }
    else if (dp[i - 1][j] >= dp[i][j - 1]) i--; else j--;
  }
  return ok;
}
function renderShadow(sentences) {
  const box = $("shadow"); box.innerHTML = "";
  if (!sentences.length) { box.appendChild(el("p", "Bài này chưa có câu luyện đọc.", "hint")); return; }
  sentences.forEach((s) => {
    const row = el("div", undefined, "shadow-row");
    const txt = el("div", undefined, "shadow-text");
    const words = s.split(/\s+/);
    const spans = words.map((w) => { const sp = el("span", w + " ", "w"); txt.appendChild(sp); return sp; });
    const play = el("button", "🔊 Nghe"); play.type = "button"; play.onclick = () => speak(s, 0.85);
    const slow = el("button", "🐢 Chậm"); slow.type = "button"; slow.onclick = () => speak(s, 0.6);
    const mic = el("button", "🎤 Đọc"); mic.type = "button";
    const score = el("span", "", "score");
    mic.onclick = () => {
      if (mic.dataset.on) return;
      mic.dataset.on = "1"; mic.textContent = "… nghe";
      window.speechSynthesis && window.speechSynthesis.cancel();
      const r = listen({
        continuous: false, onText: () => {},
        onEnd: (final, err) => {
          delete mic.dataset.on; mic.textContent = "🎤 Đọc";
          const msg = micError(err); if (msg) $("micHint").textContent = msg;
          if (!final) { score.textContent = msg ? "" : "Chưa nghe thấy gì"; return; }
          const t = norm(s), ok = align(t, norm(final));
          const tokens = words.map((w) => norm(w));
          let idx = 0;
          spans.forEach((sp, k) => {
            const cnt = tokens[k].length;
            let good = cnt > 0;
            for (let c = 0; c < cnt; c++) if (!ok[idx + c]) good = false;
            idx += cnt;
            sp.className = "w " + (good ? "good" : "miss");
          });
          const pct = Math.round((ok.filter(Boolean).length / Math.max(t.length, 1)) * 100);
          score.textContent = pct + "%";
          state.pron.push(pct);
          const d = JSON.parse(localStorage.getItem("speakup_progress") || '{"scores":[],"sessions":0}');
          d.scores.push(pct); d.scores = d.scores.slice(-50);
          localStorage.setItem("speakup_progress", JSON.stringify(d)); showStats();
        },
      });
      if (!r) { delete mic.dataset.on; mic.textContent = "🎤 Đọc"; }
    };
    row.append(txt, play, slow, mic, score);
    box.appendChild(row);
  });
}
function showStats() {
  const d = JSON.parse(localStorage.getItem("speakup_progress") || '{"scores":[],"sessions":0}');
  const s = d.scores, avg = s.length ? Math.round(s.reduce((a, b) => a + b, 0) / s.length) : null;
  $("stats").textContent = avg !== null ? "Điểm đọc TB: " + avg + "%" : "";
}

/* ---------- Coach AI ---------- */
function addMsg(role, text, cls) {
  const m = el("div", text, "msg " + role + (cls ? " " + cls : ""));
  $("messages").appendChild(m);
  $("messages").scrollTop = $("messages").scrollHeight;
  return m;
}
function setBusy(b) {
  state.busy = b;
  ["btnSend", "btnGrade", "btnStart"].forEach((id) => { $(id).disabled = b; });
}
async function askCoach() {
  setBusy(true);
  const wait = addMsg("assistant", "Coach đang suy nghĩ…", "pending");
  try {
    const id = identity();
    const data = await api("/api/chat", { ...id, item_id: state.current.id, messages: state.history });
    wait.remove();
    addMsg("assistant", data.reply);
    state.history.push({ role: "assistant", content: data.reply });
    if ($("ttsOn").checked) speak(data.reply.replace(/(Good|Fix|Upgrade|Next)[^:\n]*:/g, " "), 0.95);
    setBusy(false); return true;
  } catch (e) {
    wait.remove(); state.history.pop();
    addMsg("assistant", e.message, "error");
    setBusy(false); return false;
  }
}
function startSession() {
  if (!state.current) { showNotice("Hãy bấm “Câu hỏi mới” trước."); return; }
  if (needName()) return;
  state.history = [{ role: "user", content: "Please start the session for this task now." }];
  $("messages").innerHTML = "";
  askCoach();
}
function sendToCoach() {
  if (!state.current) { showNotice("Hãy bấm “Câu hỏi mới” trước."); return; }
  const text = $("transcript").value.trim();
  if (!text) { $("micHint").textContent = "Hãy nói hoặc gõ nội dung trước."; return; }
  if (needName()) return;
  if (state.rec) stopMic();
  addMsg("user", text);
  state.history.push({ role: "user", content: text });
  $("transcript").value = "";
  askCoach().then((ok) => { if (!ok) $("transcript").value = text; });
}

/* ---------- chấm điểm ---------- */
function bar(label, v) {
  const row = el("div", undefined, "bar-row");
  row.appendChild(el("span", label));
  const b = el("div", undefined, "bar"); const i = document.createElement("i");
  i.style.width = (v === null ? 0 : v * 10) + "%"; b.appendChild(i); row.appendChild(b);
  row.appendChild(el("b", v === null ? "—" : String(v)));
  return row;
}
function renderResult(r) {
  const c = $("resultCard"); c.innerHTML = ""; c.hidden = false;
  const h = el("h3"); h.appendChild(el("span", "📝 Kết quả chấm điểm"));
  const right = el("span"); right.append(el("span", String(r.overall), "big"), document.createTextNode(" /10  "), el("span", r.band, "band"));
  h.appendChild(right); c.appendChild(h);
  if (r.notes) c.appendChild(el("p", r.notes, "notice"));
  const s = r.scores;
  [["Trôi chảy", s.fluency], ["Từ vựng", s.vocabulary], ["Ngữ pháp", s.grammar], ["Nội dung", s.content], ["Phát âm", s.pronunciation]]
    .forEach(([l, v]) => c.appendChild(bar(l, v)));
  if (s.pronunciation === null) c.appendChild(el("p", "Chưa có điểm phát âm: hãy luyện phần “nghe rồi nhắc lại” ở dưới, điểm sẽ được tính vào lần chấm sau.", "small"));
  const m = r.metrics;
  c.appendChild(el("p", "Số từ: " + m.words + (m.wpm ? " · Tốc độ: " + m.wpm + " từ/phút" : "") + " · Từ vựng chủ đề đã dùng: " +
    m.vocab_used.length + "/" + m.vocab_total + (m.fillers ? " · Từ đệm (um, uh): " + m.fillers : ""), "small"));
  if (r.comment_vi) c.appendChild(el("p", r.comment_vi));
  if (r.strengths && r.strengths.length) { const d = el("div", undefined, "extra"); d.appendChild(el("b", "Điểm tốt")); r.strengths.forEach((x) => d.appendChild(el("div", x))); c.appendChild(d); }
  if (r.corrections && r.corrections.length) {
    const d = el("div", undefined, "extra"); d.appendChild(el("b", "Cần sửa"));
    r.corrections.forEach((x) => {
      const row = el("div", undefined, "corr");
      row.append(el("span", x.wrong, "wrong"), document.createTextNode(" → "), el("span", x.right, "right"), el("div", x.reason_vi, "small"));
      d.appendChild(row);
    });
    c.appendChild(d);
  }
  if (r.better_version) { const d = el("div", undefined, "extra"); d.appendChild(el("b", "Phiên bản tốt hơn")); d.appendChild(el("div", r.better_version)); c.appendChild(d); }
  if (r.pronunciation_tips_vi && r.pronunciation_tips_vi.length) { const d = el("div", undefined, "extra"); d.appendChild(el("b", "Mẹo phát âm")); r.pronunciation_tips_vi.forEach((x) => d.appendChild(el("div", x))); c.appendChild(d); }
  c.scrollIntoView({ behavior: "smooth", block: "nearest" });
}
async function gradeNow() {
  if (!state.current) { showNotice("Hãy bấm “Câu hỏi mới” trước."); return; }
  const text = $("transcript").value.trim();
  if (!text) { $("micHint").textContent = "Hãy nói hoặc gõ nội dung trước."; return; }
  if (needName()) return;
  if (state.rec) stopMic();
  setBusy(true);
  const old = $("btnGrade").textContent; $("btnGrade").textContent = "Đang chấm…";
  try {
    const pron = state.pron.length ? Math.round(state.pron.reduce((a, b) => a + b, 0) / state.pron.length) : null;
    const r = await api("/api/grade", { ...identity(), item_id: state.current.id, transcript: text, duration_sec: state.speakSec, pron_pct: pron });
    renderResult(r);
    state.speakSec = 0;
    loadProgress();
  } catch (e) { showNotice(e.message); }
  $("btnGrade").textContent = old; setBusy(false);
}

/* ---------- tiến bộ ---------- */
async function loadProgress() {
  const box = $("progress"); const id = identity();
  if (!id.student) { box.textContent = "Nhập tên để xem tiến bộ."; return; }
  try {
    const d = await api("/api/progress?" + new URLSearchParams(id));
    box.innerHTML = "";
    if (!d.count) { box.textContent = "Chưa có lần chấm nào. Hãy luyện nói và bấm “Chấm điểm”."; return; }
    const a = d.averages;
    box.appendChild(el("p", "Trung bình " + d.count + " lần gần nhất: tổng " + a.overall + " · trôi chảy " + a.fluency + " · từ vựng " + a.vocabulary +
      " · ngữ pháp " + (a.grammar ?? "—") + " · nội dung " + a.content + " · phát âm " + (a.pronunciation ?? "—")));
    const t = el("table", undefined, "t");
    const head = el("tr"); ["Ngày", "Chủ đề", "Dạng", "Điểm", "Mức"].forEach((h) => head.appendChild(el("th", h))); t.appendChild(head);
    d.attempts.slice(0, 8).forEach((r) => {
      const tr = el("tr");
      [r.created_at.slice(5, 16), r.theme, r.module, r.overall, r.band].forEach((v) => tr.appendChild(el("td", String(v))));
      t.appendChild(tr);
    });
    box.appendChild(t);
  } catch (e) { box.textContent = e.message; }
}

/* ---------- khởi động ---------- */
function init() {
  const sid = JSON.parse(localStorage.getItem("speakup_id") || "{}");
  $("student").value = sid.student || ""; $("classCode").value = sid.class_code || "";
  ["student", "classCode"].forEach((k) => $(k).addEventListener("change", identity));
  fillCefr();
  const saved = JSON.parse(localStorage.getItem("speakup_settings") || "{}");
  ["grade", "theme", "module"].forEach((k) => { if (saved[k]) $(k).value = saved[k]; });
  fillCefr();
  if (saved.cefr && [...$("cefr").options].some((o) => o.value === saved.cefr)) $("cefr").value = saved.cefr;
  const persist = () => localStorage.setItem("speakup_settings", JSON.stringify({
    grade: $("grade").value, cefr: $("cefr").value, theme: $("theme").value, module: $("module").value }));
  $("grade").onchange = () => { fillCefr(); persist(); };
  ["cefr", "theme", "module"].forEach((k) => { $(k).onchange = persist; });
  $("btnNew").onclick = () => loadQuestion().catch((e) => showNotice(e.message));
  $("btnMic").onclick = toggleMic;
  $("btnSend").onclick = sendToCoach;
  $("btnGrade").onclick = gradeNow;
  $("btnClear").onclick = () => { $("transcript").value = ""; };
  $("btnStart").onclick = startSession;
  $("btnReset").onclick = () => { state.history = []; $("messages").innerHTML = ""; };
  $("btnProgress").onclick = loadProgress;
  $("btnSampleSpeak").onclick = () => state.current && speak(state.current.sample_answer, 0.9);
  $("transcript").addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) gradeNow(); });
  if (!getSR()) $("micHint").textContent = "Trình duyệt này không hỗ trợ nhận giọng nói. Hãy dùng Chrome hoặc Edge.";
  showStats(); checkStatus(); loadProgress();
  loadQuestion().catch((e) => showNotice(e.message));
}
document.addEventListener("DOMContentLoaded", init);
