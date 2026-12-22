// LearnexaQ: সার্ভার-কোড (Vercel Serverless Function)
// API চাবি এখানে থাকে, ব্রাউজারে কখনো যায় না।

const LANGS = {
  bn: "Bengali (keep technical terms like HTML in English)",
  en: "English",
  hi: "Hindi",
  ar: "Arabic",
  ur: "Urdu",
};

// সহজ রেট-লিমিট: প্রতি IP থেকে ঘণ্টায় সর্বোচ্চ LIMIT টি অনুরোধ।
// (সার্ভারলেস-এ এটা সম্পূর্ণ নির্ভরযোগ্য নয়, পরে ডেটাবেস দিয়ে পাকা করা হবে)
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
    `Do not repeat any of these earlier questions: ${asked.join(" | ") || "none"}. ` +
    `Reply with only JSON in this shape: {"question":string,"options":[string,string,string,string],` +
    `"answer":index 0-3 of the correct option,"explanation":string of 1-3 short sentences explaining why the correct answer is right}`;

  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": process.env.ANTHROPIC_KEY,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: process.env.MODEL || "claude-haiku-5-5",
        max_tokens: 600,
        messages: [{ role: "user", content: prompt }],
      }),
    });
    if (!r.ok) return res.status(502).json({ error: "upstream" });
    const d = await r.json();
    return res.status(200).json({ text: d.content?.[0]?.text || "" });
  } catch (e) {
    return res.status(500).json({ error: "server" });
  }
}