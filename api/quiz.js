// LearnexaQ: সার্ভার-কোড (Vercel Serverless Function), Google Gemini ব্যবহার করে
// GEMINI_API_KEY Vercel-এর Environment Variables থেকে আসে, ব্রাউজারে কখনো যায় না।

const LANGS = {
  bn: "Bengali (keep technical terms like HTML in English)",
  en: "English",
  hi: "Hindi",
  ar: "Arabic",
  ur: "Urdu",
};

// মডেলের তালিকা: প্রথমটা ব্যস্ত বা অচল হলে পরেরটা চেষ্টা করবে
const MODELS = ["gemini-3.5-flash", "gemini-3.1-flash-lite"];

// প্রতি IP থেকে ঘণ্টায় সর্বোচ্চ LIMIT টি অনুরোধ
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

// Gemini-কে একই JSON কাঠামো দিতে বাধ্য করার স্কিমা
// correctAnswer: সঠিক উত্তরের লেখা, অপশনের একটার সঙ্গে হুবহু মিলতে হবে (যাচাইয়ের জন্য)
const SCHEMA = {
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

// &lt; &gt; &amp; ইত্যাদি সাধারণ লেখায় ফিরিয়ে আনে
function dec(s) {
  return String(s)
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .trim();
}

// প্রশ্ন যাচাই: ভুল বা অসম্পূর্ণ হলে null ফেরত দেয়
function clean(q) {
  if (!q || typeof q.question !== "string" || !Array.isArray(q.options) || q.options.length !== 4) return null;
  const opts = q.options.map(dec);
  if (opts.some((o) => !o)) return null;
  if (new Set(opts.map((o) => o.toLowerCase())).size !== 4) return null; // অপশন আলাদা হতে হবে

  let ans = Number(q.answer);
  const ca = dec(q.correctAnswer || "").toLowerCase();
  if (ca) {
    const i = opts.findIndex((o) => o.toLowerCase() === ca);
    if (i === -1) return null; // সঠিক উত্তর অপশনের মধ্যেই নেই
    ans = i;
  }
  if (!(ans >= 0 && ans <= 3)) return null;

  return {
    question: dec(q.question),
    options: opts,
    answer: ans,
    explanation: dec(q.explanation || ""),
  };
}

function callGemini(model, prompt) {
  return fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": process.env.GEMINI_API_KEY,
      },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.4, // কম হলে উত্তর বেশি নির্ভুল ও কম এলোমেলো হয়
          maxOutputTokens: 2048,
          responseMimeType: "application/json",
          responseSchema: SCHEMA,
        },
      }),
    }
  );
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "method" });

  if (!process.env.GEMINI_API_KEY) {
    console.error("GEMINI_API_KEY is missing");
    return res.status(500).json({ error: "no_key" });
  }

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
    `Write one factually correct multiple-choice quiz question about: ${topic}. ` +
    `Difficulty: ${level}. Write all text in ${lang}. ` +
    `Give exactly four different, plausible options. Exactly one is correct. ` +
    `"correctAnswer" must be the correct option copied exactly as written in "options". ` +
    `"answer" is the index (0-3) of that option. ` +
    `"explanation" is 1-3 short sentences explaining why the correct answer is right. ` +
    `Use plain text only: no markdown and no HTML entities (write < and > as normal characters). ` +
    `Do not repeat any of these earlier questions: ${asked.join(" | ") || "none"}.`;

  const list = process.env.GEMINI_MODEL
    ? [process.env.GEMINI_MODEL, ...MODELS]
    : MODELS;

  let lastStatus = 0;
  try {
    for (const model of list) {
      // ভুল প্রশ্ন এলে একই মডেলে আরও একবার চেষ্টা
      for (let attempt = 0; attempt < 2; attempt++) {
        const r = await callGemini(model, prompt);
        lastStatus = r.status;

        // ভুল নাম, ব্যস্ত বা সীমা শেষ হলে পরের মডেলে যান
        if ([400, 404, 429, 500, 503].includes(r.status)) {
          console.error("Gemini problem", model, r.status, await r.text());
          break;
        }
        if (!r.ok) {
          console.error("Gemini error", model, r.status, await r.text());
          return res.status(502).json({ error: "upstream", status: r.status });
        }

        const d = await r.json();
        const text = d.candidates?.[0]?.content?.parts?.[0]?.text || "";
        let parsed = null;
        try {
          parsed = JSON.parse(text);
        } catch (e) {}

        const q = clean(parsed);
        if (q) return res.status(200).json({ text: JSON.stringify(q) });

        console.error("Invalid question, retrying", model, text.slice(0, 300));
      }
    }
    const busy = lastStatus === 429 || lastStatus === 503;
    return res.status(busy ? 429 : 502).json({ error: "no_model", status: lastStatus });
  } catch (e) {
    console.error("Server error", e);
    return res.status(500).json({ error: "server" });
  }
}