# LearnexaQ

প্রশ্নের মাধ্যমে শেখা। বাংলা/English অ্যাপ, বহু ভাষায় কুইজ।

## ফাইল
- `index.html` : পুরো অ্যাপের পর্দা (ডিজাইন + কুইজের যুক্তি)
- `api/quiz.js` : সার্ভার-কোড (API চাবি এখানে লুকানো থাকে)

## চালু করার ধাপ (খরচ ছাড়া শুরু করা যায়)
1. console.anthropic.com এ অ্যাকাউন্ট খুলুন, ক্রেডিট কিনুন, Billing থেকে মাসিক খরচের সীমা বসান, তারপর API key বানান।
2. github.com এ নতুন repository খুলুন (নাম: learnexaq) এবং এই দুটো ফাইল ঠিক এই ফোল্ডার-কাঠামোতে আপলোড করুন।
3. vercel.com এ GitHub দিয়ে লগইন করুন, "Add New > Project" থেকে repository টা Import করুন।
4. Deploy-এর আগে Environment Variables-এ যোগ করুন:
   - `ANTHROPIC_KEY` = আপনার API key
   - (ঐচ্ছিক) `MODEL` = claude-haiku-5-5
   - (ঐচ্ছিক) `HOURLY_LIMIT` = 30
5. Deploy চাপুন। কয়েক মিনিট পরে লিংক পাবেন।
6. নিজের ডোমেইন: Vercel > Settings > Domains এ ডোমেইন যোগ করুন, তারপর Vercel যে DNS রেকর্ড দেখায় সেটা ডোমেইন কোম্পানির পাতায় বসান।

## পরের ধাপ
লগইন, ক্রেডিট, অ্যাডমিন প্যানেল, পেমেন্ট।