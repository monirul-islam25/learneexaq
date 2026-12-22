// LearnexaQ: সার্ভার-কোড - ৩টা চাবি + ১ বারে ১০টা প্রশ্ন
const LANGS = {
  bn: "Bengali (keep technical terms like HTML in English)",
  en: "English",
  hi: "Hindi",
  ar: "Arabic",
  ur: "Urdu",
};

const MODELS = ["gemini-3.5-flash", "gemini-3.1-flash-lite"];

// ৩টা চাবি
const KEYS = [
  process.env.GEMINI_API_KEY,
  process.env.GEMINI_API_KEY_2,
  process.env.GEMINI_API_KEY_3,
].filter(Boolean);

const LIMIT = Number(process.env.HOURLY_LIMIT || 200);
const hits = new Map();
function allowed(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < 3600000);
  if (list.length >= LIMIT) return false;
  list.push(now);
  hits.set(ip, list);
  return true;
}

// ১টা প্রশ্নের স্কিমা
const Q_SCHEMA = {
  type: "OBJECT",
  properties: {
    question: { type: "STRING" },
    options: { type: "ARRAY", items: { type: "STRING" } },
    correctAnswer: { type: "STRING" },
    answer: { type: "INTEGER" },
    explanation: { type: "STRING" },
  },
  required: ["question", "options", "correctAnswer", "answer", "explanation"],
};
// ১০টা প্রশ্নের স্কিমা
const SCHEMA = {
  type: "ARRAY",
  items: Q_SCHEMA,
};

function dec(s) {
  return String(s)
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&").trim();
}

function clean(q) {
  if (!q || typeof q.question !== "string" || !Array.isArray(q.options) || q.options.length !== 4) return null;
  const opts = q.options.map(dec);
  if (opts.some((o) => !o)) return null;
  if (new Set(opts.map((o) => o.toLowerCase())).size !== 4) return null;
  let ans = Number(q.answer);
  const ca = dec(q.correctAnswer || "").toLowerCase();
  if (ca) {
    const i = opts.findIndex((o) => o.toLowerCase() === ca);
    if (i === -1) return null;
    ans = i;
  }
  if (!(ans >= 0 && ans <= 3)) return null;
  return { question: dec(q.question), options: opts, answer: ans, explanation: dec(q.explanation || "") };
}

function callGemini(model, prompt, key) {
  return fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.4,
          maxOutputTokens: 8192,
          responseMimeType: "application/json",
          responseSchema: SCHEMA,
        },
      }),
    }
  );
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "method" });
  if (!KEYS.length) return res.status(500).json({ error: "no_key" });

  const ip = (req.headers["x-forwarded-for"] || "").split(",")[0] || "unknown";
  if (!allowed(ip)) return res.status(429).json({ error: "limit" });

  const b = req.body || {};
  const topic = String(b.topic || "General knowledge").slice(0, 60);
  const level = ["easy", "medium", "hard"].includes(b.level) ? b.level : "easy";
  const lang = LANGS[b.lang] || LANGS.en;
  const asked = Array.isArray(b.asked) ? b.asked.slice(-20).map((x) => String(x).slice(0, 200)) : [];

  const prompt =
    `Write exactly 10 factually correct multiple-choice quiz questions about: ${topic}. ` +
    `Difficulty: ${level}. Write all text in ${lang}. ` +
    `Each question: exactly four different, plausible options. Exactly one is correct. ` +
    `"correctAnswer" must be the correct option copied exactly as written in "options". ` +
    `"answer" is the index (0-3) of that option. ` +
    `"explanation" is 1-3 short sentences explaining why the correct answer is right. ` +
    `Make all 10 questions different from each other. ` +
    `Use plain text only: no markdown and no HTML entities. ` +
    `Do not repeat any of these earlier questions: ${asked.join(" | ") || "none"}.`;

  const list = process.env.GEMINI_MODEL ? [process.env.GEMINI_MODEL, ...MODELS] : MODELS;

  let lastStatus = 0;
  try {
    // চাবি -> মডেল -> চেষ্টা
    for (const key of KEYS) {
      for (const model of list) {
        for (let attempt = 0; attempt < 2; attempt++) {
          const r = await callGemini(model, prompt, key);
          lastStatus = r.status;
          if ([400, 404, 429, 500, 503].includes(r.status)) {
            console.error("Gemini problem", model, r.status, (await r.text()).slice(0, 200));
            break; // এই চাবি/মডেল বাদ, পরেরটায় যাও
          }
          if (!r.ok) return res.status(502).json({ error: "upstream", status: r.status });
          const d = await r.json();
          const text = d.candidates?.[0]?.content?.parts?.[0]?.text || "";
          let parsed = null;
          try { parsed = JSON.parse(text); } catch (e) {}
          const arr = Array.isArray(parsed) ? parsed.map(clean).filter(Boolean) : [];
          if (arr.length > 0) {
            // আগের মতো ১টা চাইলে প্রথমটা, আর ১০টা চাইলে পুরা লিস্ট
            return res.status(200).json({ questions: arr, text: JSON.stringify(arr[0]) });
          }
        }
      }
    }
    const busy = lastStatus === 429 || lastStatus === 503;
    return res.status(busy ? 429 : 502).json({ error: "no_model", status: lastStatus });
  } catch (e) {
    console.error("Server error", e);
    return res.status(500).json({ error: "server" });
  }
}