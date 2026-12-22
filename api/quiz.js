// LearnexaQ: সার্ভার-কোড (Vercel Serverless Function), Google Gemini ব্যবহার করে
// GEMINI_API_KEY Vercel-এর Environment Variables থেকে আসে, ব্রাউজারে কখনো যায় না।

const LANGS = {
  bn: "Bengali (keep technical terms like HTML in English)",
  en: "English",
  hi: "Hindi",
  ar: "Arabic",
  ur: "Urdu",
};

const MODEL = process.env.GEMINI_MODEL || "gemini-2.0-flash";

// সহজ রেট-লিমিট: প্রতি IP থেকে ঘণ্টায় সর্বোচ্চ LIMIT টি অনুরোধ
const LIMIT = Number(process.env.HOURLY_LIMIT || 30);
const hits = new Map();

function allowed(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < 3600000);
  if (list.length >= LIMIT) return false;
  list.push(now);
  hits.set(ip, list);
  return true;
}

// Gemini-কে একই JSON কাঠামো দিতে বাধ্য করার স্কিমা
const SCHEMA = {
  type: "OBJECT",
  properties: {
    question: { type: "STRING" },
    options: { type: "ARRAY", items: { type: "STRING" } },
    answer: { type: "INTEGER" },
    explanation: { type: "STRING" },
  },
  required: ["question", "options", "answer", "explanation"],
};

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "method" });

  const ip = (req.headers["x-forwarded-for"] || "").split(",")[0] || "unknown";
  if (!allowed(ip)) return res.status(429).json({ error: "limit" });

  const b = req.body || {};
  const topic = String(b.topic || "General knowledge").slice(0, 60);
  const level = ["easy", "medium", "hard"].includes(b.level) ? b.level : "easy";
  const lang = LANGS[b.lang] || LANGS.en;
  const asked = Array.isArray(b.asked)
    ? b.asked.slice(-20).map((x) => String(x).slice(0, 200))
    : [];

  const prompt =
    `Write one multiple-choice quiz question about: ${topic}. ` +
    `Difficulty: ${level}. Write all text in ${lang}. ` +
    `Give exactly four options and exactly one correct answer. ` +
    `"answer" is the index (0-3) of the correct option. ` +
    `"explanation" is 1-3 short sentences explaining why the correct answer is right. ` +
    `Do not repeat any of these earlier questions: ${asked.join(" | ") || "none"}.`;

  try {
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-goog-api-key": process.env.GEMINI_API_KEY,
        },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.9,
            maxOutputTokens: 800,
            responseMimeType: "application/json",
            responseSchema: SCHEMA,
          },
        }),
      }
    );

    if (!r.ok) {
      console.error("Gemini error", r.status, await r.text());
      return res.status(502).json({ error: "upstream" });
    }

    const d = await r.json();
    const text = d.candidates?.[0]?.content?.parts?.[0]?.text || "";
    if (!text) {
      console.error("Gemini empty response", JSON.stringify(d).slice(0, 500));
      return res.status(502).json({ error: "empty" });
    }
    // আগের মতোই { text: "<JSON string>" } ফেরত যায়, তাই index.html বদলাতে হয় না
    return res.status(200).json({ text });
  } catch (e) {
    console.error("Server error", e);
    return res.status(500).json({ error: "server" });
  }
}