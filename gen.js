import { aiJson } from "./ai.js";
import { insertItem } from "./db.js";
import { countWords } from "./util.js";

export const THEMES = ["Family", "Society", "Environment", "The World", "Entertainment", "Culture", "Heritage"];
export const MODULES = ["presentation", "debate", "academic", "everyday"];
export const COMBOS = { 10: ["A2", "B1"], 11: ["B1"], 12: ["B1", "B2"] };
const WORDS = { A2: [25, 70], B1: [50, 110], B2: [85, 170] };

const STR = { type: "string" };
const LIST = { type: "array", items: STR };

export function itemSchema(module) {
  const props = {
    question: STR, question_vi: STR, can_do: STR,
    time_limit_sec: { type: "integer" },
    sentence_starters: LIST,
    key_vocabulary: { type: "array", items: { type: "object",
      properties: { word: STR, ipa: STR, meaning_vi: STR }, required: ["word", "ipa", "meaning_vi"] } },
    sample_answer: STR,
    follow_ups: LIST,
    shadowing_sentences: LIST,
    pronunciation_focus: { type: "object",
      properties: { target: STR, tip_vi: STR, practice_words: LIST }, required: ["target", "tip_vi", "practice_words"] },
  };
  const extra = {
    presentation: { outline: LIST },
    debate: { motion: STR, proposition_args: LIST, opposition_args: LIST },
    academic: { scenario: STR, academic_phrases: LIST },
    everyday: { situation: STR, useful_chunks: LIST },
  }[module];
  Object.assign(props, extra);
  const item = { type: "object", properties: props, required: Object.keys(props) };
  return { type: "object", properties: { items: { type: "array", items: item } }, required: ["items"] };
}

const MODULE_HINT = {
  presentation: "Each item is a short project-presentation task. 'outline' = [Hook, Introduction, Point 1, Point 2, Point 3, Conclusion + call to action], each as one short guiding sentence.",
  debate: "Each item is a balanced debate motion. 'question' is the motion starting with 'This house believes that'. Give 2 arguments for each side.",
  academic: "Each item is a school scenario (group discussion, asking a teacher, class Q&A, club interview). 'scenario' describes it in 1-2 sentences. 'academic_phrases' has 5 phrases.",
  everyday: "Each item is a daily-life role-play situation. 'situation' describes it in 1-2 sentences. 'useful_chunks' has 6 natural spoken phrases.",
};
const LEVEL_HINT = {
  A2: "A2: very simple, concrete, personal questions; short sentences; common words only.",
  B1: "B1: explain with reasons and examples; simple linking words (because, however, for example).",
  B2: "B2: justify, compare, evaluate; richer vocabulary; hedging and concession.",
};

export function buildPrompt(g, cefr, theme, module, n, avoid) {
  const [lo, hi] = WORDS[cefr];
  return `Create ${n} NEW speaking-practice items for Vietnamese high-school students.
Grade: ${g} | CEFR level: ${cefr} | Theme: ${theme} | Module: ${module}
${LEVEL_HINT[cefr]}
${MODULE_HINT[module]}
RULES:
- Everything is in English except fields 'question_vi', 'meaning_vi' and 'tip_vi' (Vietnamese).
- Topics must be familiar to Vietnamese teenagers and also globally relevant. No politics, religion, violence or adult content.
- 'sample_answer' is a natural spoken answer of ${lo} to ${hi} words.
- 'key_vocabulary' has 5 words; 'ipa' is the British IPA in slashes. If unsure about the IPA of a word, pick a simpler word.
- 'sentence_starters' has 3 openers; 'follow_ups' has 3 questions from easy to hard; 'shadowing_sentences' has 3 short sentences adapted from the sample answer.
- 'pronunciation_focus' targets a common Vietnamese-speaker problem (final consonants, th sounds, word stress, -ed/-s endings). 'tip_vi' is a one-sentence mouth tip in Vietnamese. 'practice_words' has 3 words.
- 'time_limit_sec' is between 45 and 180.
- Do not repeat these existing questions: ${JSON.stringify(avoid.slice(-12))}`;
}

export function validate(it, cefr, module, seen) {
  const probs = [];
  const q = String(it.question || "").trim();
  if (q.length < 12) probs.push("question too short");
  if (seen.has(q.toLowerCase())) probs.push("duplicate");
  const [lo, hi] = WORDS[cefr];
  const n = countWords(it.sample_answer || "");
  if (n < lo || n > hi) probs.push(`sample_answer ${n} words`);
  const vocab = Array.isArray(it.key_vocabulary) ? it.key_vocabulary : [];
  if (vocab.length < 3) probs.push("few vocab");
  if (vocab.some((v) => !v.word || !String(v.ipa || "").includes("/"))) probs.push("bad ipa format");
  if (!Array.isArray(it.sentence_starters) || it.sentence_starters.length < 2) probs.push("few starters");
  if (!Array.isArray(it.shadowing_sentences) || it.shadowing_sentences.length < 2) probs.push("few shadowing");
  if (!String(it.question_vi || "").trim()) probs.push("no vietnamese");
  if (module === "debate" && !/believe/i.test(q) && !it.motion) probs.push("no motion");
  const bad = /\b(sex|porn|kill yourself|suicide|nazi|terror)\b/i;
  if (bad.test(JSON.stringify(it))) probs.push("unsafe word");
  return probs;
}

async function comboCounts(env) {
  const { results } = await env.DB.prepare(
    "SELECT grade, cefr, theme, module, COUNT(*) AS n FROM items WHERE status IN ('approved','pending') GROUP BY grade, cefr, theme, module"
  ).all();
  const m = new Map();
  for (const r of results || []) m.set(`${r.grade}|${r.cefr}|${r.theme}|${r.module}`, r.n);
  return m;
}

function allCombos(filter = {}) {
  const out = [];
  for (const g of Object.keys(COMBOS).map(Number)) {
    if (filter.grade && Number(filter.grade) !== g) continue;
    for (const c of COMBOS[g]) {
      if (filter.cefr && filter.cefr !== c) continue;
      for (const t of THEMES) {
        if (filter.theme && filter.theme !== t) continue;
        for (const m of MODULES) {
          if (filter.module && filter.module !== m) continue;
          if (m === "debate" && c === "A2") continue;
          out.push({ grade: g, cefr: c, theme: t, module: m });
        }
      }
    }
  }
  return out;
}

async function log(env, combo, added, ok, message) {
  await env.DB.prepare("INSERT INTO gen_log (grade, cefr, theme, module, added, ok, message) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(combo ? combo.grade : null, combo ? combo.cefr : null, combo ? combo.theme : null, combo ? combo.module : null,
      added, ok ? 1 : 0, String(message || "").slice(0, 300)).run();
}

// Chọn tổ hợp đang có ít bài nhất, nhờ AI viết thêm, kiểm tra và lưu vào D1.
export async function autoGenerate(env, opts = {}) {
  const target = parseInt(env.TARGET_PER_COMBO || "6", 10);
  const perRun = Math.max(1, Math.min(4, opts.count || parseInt(env.GEN_PER_RUN || "2", 10)));
  const counts = await comboCounts(env);
  const combos = allCombos(opts).map((c) => ({ ...c, n: counts.get(`${c.grade}|${c.cefr}|${c.theme}|${c.module}`) || 0 }));
  if (!combos.length) return { skipped: true, reason: "Không có tổ hợp phù hợp với bộ lọc" };
  combos.sort((a, b) => a.n - b.n || Math.random() - 0.5);
  const combo = combos[0];
  if (combo.n >= target && !opts.force) {
    return { skipped: true, reason: `Mọi tổ hợp đã đủ ${target} bài` };
  }
  const want = opts.force ? perRun : Math.min(perRun, target - combo.n);

  const { results } = await env.DB.prepare(
    "SELECT question FROM items WHERE theme = ? AND module = ? ORDER BY created_at DESC LIMIT 30"
  ).bind(combo.theme, combo.module).all();
  const avoid = (results || []).map((r) => r.question);
  const seen = new Set(avoid.map((q) => q.trim().toLowerCase()));

  let data;
  try {
    data = await aiJson(env, "You write speaking-practice tasks for Vietnamese high-school students. Output JSON only.",
      buildPrompt(combo.grade, combo.cefr, combo.theme, combo.module, want, avoid), itemSchema(combo.module),
      { max_tokens: 3200, temperature: 0.7 });
  } catch (e) {
    await log(env, combo, 0, false, e.message);
    return { ok: false, combo, error: e.message };
  }

  const status = String(env.AUTO_PUBLISH || "true") === "true" ? "approved" : "pending";
  let added = 0;
  const dropped = [];
  for (const it of Array.isArray(data.items) ? data.items : []) {
    const probs = validate(it, combo.cefr, combo.module, seen);
    if (probs.length) { dropped.push(probs.join(",")); continue; }
    const id = `G${combo.grade}-${combo.cefr}-${combo.theme.slice(0, 3).toUpperCase()}-${combo.module.slice(0, 3).toUpperCase()}-AI${Date.now().toString(36).toUpperCase()}${added}`;
    const full = { ...it, id, grade: combo.grade, cefr: combo.cefr, theme: combo.theme, module: combo.module,
      time_limit_sec: Math.max(45, Math.min(180, parseInt(it.time_limit_sec, 10) || 90)) };
    await insertItem(env, full, { source: "ai", status, reviewed: false });
    seen.add(it.question.trim().toLowerCase());
    added++;
  }
  await log(env, combo, added, added > 0, dropped.length ? "bỏ: " + dropped.join(" | ") : "ok");
  return { ok: added > 0, combo, added, dropped, status };
}
