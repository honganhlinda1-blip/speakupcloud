import { aiJson } from "./ai.js";
import { GRADER_SYSTEM } from "./prompts.js";
import { clamp, countWords } from "./util.js";

const TARGET_WORDS = { A2: 35, B1: 60, B2: 90 };

const GRADE_SCHEMA = {
  type: "object",
  properties: {
    scores: { type: "object", properties: {
      fluency: { type: "integer" }, vocabulary: { type: "integer" }, grammar: { type: "integer" }, content: { type: "integer" } },
      required: ["fluency", "vocabulary", "grammar", "content"] },
    strengths: { type: "array", items: { type: "string" } },
    corrections: { type: "array", items: { type: "object", properties: {
      wrong: { type: "string" }, right: { type: "string" }, reason_vi: { type: "string" } }, required: ["wrong", "right", "reason_vi"] } },
    better_version: { type: "string" },
    pronunciation_tips_vi: { type: "array", items: { type: "string" } },
    comment_vi: { type: "string" },
  },
  required: ["scores", "strengths", "corrections", "better_version", "pronunciation_tips_vi", "comment_vi"],
};

export function metrics(transcript, durationSec, item) {
  const words = (String(transcript).toLowerCase().match(/[a-z']+/g) || []);
  const wc = words.length;
  const uniq = new Set(words).size;
  const fillers = (String(transcript).match(/\b(um+|uh+|er+|erm|ah+|hmm+)\b/gi) || []).length;
  const sentences = Math.max(1, (String(transcript).match(/[.!?]+/g) || []).length);
  const dur = Number(durationSec) || 0;
  const wpm = dur >= 8 ? Math.round((wc / dur) * 60) : null;
  const vocab = ((item && item.key_vocabulary) || []).map((v) => String(v.word || "").toLowerCase()).filter(Boolean);
  const text = " " + words.join(" ") + " ";
  const used = vocab.filter((w) => text.includes(" " + w.split(" ")[0].replace(/(ing|ed|es|s)$/, "")));
  return { words: wc, unique_ratio: wc ? Math.round((uniq / wc) * 100) / 100 : 0, fillers, sentences,
    avg_sentence_len: Math.round((wc / sentences) * 10) / 10, wpm, vocab_total: vocab.length, vocab_used: used };
}

export function bandOf(overall) {
  if (overall < 4) return "Dưới A2";
  if (overall < 6) return "A2";
  if (overall < 8) return "B1";
  return "B2";
}

function basicScores(m, cefr) {
  const target = TARGET_WORDS[cefr] || 50;
  const len = clamp(m.words / target, 0, 1);
  const vr = m.vocab_total ? m.vocab_used.length / m.vocab_total : 0;
  let fluency = 3 + len * 3 + (m.sentences >= 3 ? 1 : 0) - Math.min(2, m.fillers * 0.5);
  if (m.wpm !== null) fluency += m.wpm >= 70 && m.wpm <= 170 ? 1 : -1;
  // Chấm cơ bản (không có AI) tối đa 7/10 để không đánh giá quá cao
  return {
    fluency: clamp(Math.round(fluency), 0, 7),
    vocabulary: clamp(Math.round(2 + m.unique_ratio * 4 + vr * 4), 0, 7),
    grammar: null,
    content: clamp(Math.round(len * 7 + vr * 2), 0, 7),
  };
}

export async function gradeAnswer(env, item, transcript, durationSec, pronPct) {
  const cefr = (item && item.cefr) || "B1";
  const m = metrics(transcript, durationSec, item);
  const target = TARGET_WORDS[cefr] || 50;
  let mode = "ai";
  let notes = null;
  let scores;
  let ai = null;

  if (m.words < 8) {
    mode = "basic";
    notes = "Bài nói quá ngắn (dưới 8 từ) nên chưa thể chấm bằng AI. Hãy nói thêm vài câu.";
  } else {
    try {
      const user = `Task: ${item ? item.question : "(free speaking)"}
Level: ${cefr} (grade ${item ? item.grade : "?"}), module: ${item ? item.module : "?"}
Expected length: about ${target} words or more.
Topic vocabulary: ${item && item.key_vocabulary ? item.key_vocabulary.map((v) => v.word).join(", ") : ""}
Student transcript: "${String(transcript).slice(0, 1800)}"
Grade this answer now.`;
      ai = await aiJson(env, GRADER_SYSTEM, user, GRADE_SCHEMA, { max_tokens: 1200, temperature: 0.2 });
      const s = ai.scores || {};
      scores = {
        fluency: clamp(Math.round(Number(s.fluency)), 0, 10),
        vocabulary: clamp(Math.round(Number(s.vocabulary)), 0, 10),
        grammar: clamp(Math.round(Number(s.grammar)), 0, 10),
        content: clamp(Math.round(Number(s.content)), 0, 10),
      };
      if (Object.values(scores).some((v) => Number.isNaN(v))) throw new Error("điểm AI không hợp lệ");
    } catch (e) {
      mode = "basic";
      ai = null;
      notes = "AI chưa chấm được lần này nên hệ thống dùng cách chấm cơ bản dựa trên độ dài, từ vựng và tốc độ nói.";
    }
  }
  if (mode === "basic") scores = basicScores(m, cefr);

  // Rào chắn: AI nhỏ hay chấm quá cao, nên giới hạn theo dữ liệu đo được
  const lengthScore = 10 * clamp(m.words / target, 0, 1);
  scores.content = Math.min(scores.content, Math.round(lengthScore + 3));
  if (m.wpm !== null && m.wpm < 50) scores.fluency = Math.min(scores.fluency, 6);
  if (m.words && m.fillers / m.words > 0.1) scores.fluency = Math.max(0, scores.fluency - 1);

  const pron = pronPct === null || pronPct === undefined || Number.isNaN(Number(pronPct))
    ? null : clamp(Math.round(Number(pronPct) / 10), 0, 10);
  const parts = [scores.fluency, scores.vocabulary, scores.grammar, scores.content, pron].filter((v) => v !== null);
  const overall = parts.length ? Math.round((parts.reduce((a, b) => a + b, 0) / parts.length) * 10) / 10 : 0;

  return {
    mode, notes,
    scores: { ...scores, pronunciation: pron },
    overall, band: bandOf(overall),
    strengths: ai ? (ai.strengths || []).slice(0, 2) : [],
    corrections: ai ? (ai.corrections || []).slice(0, 4) : [],
    better_version: ai ? ai.better_version || "" : "",
    pronunciation_tips_vi: ai ? (ai.pronunciation_tips_vi || []).slice(0, 3) : [],
    comment_vi: ai ? ai.comment_vi || "" : "",
    metrics: m,
  };
}

export { countWords };
