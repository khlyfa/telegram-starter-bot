const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const KEY = process.env.GEMINI_API_KEY;
const PREF = (process.env.GEMINI_MODEL || "").trim();

if (!TOKEN || !KEY) {
  console.log("ناقص TELEGRAM_BOT_TOKEN او GEMINI_API_KEY");
  process.exit(1);
}

const MODELS = [...new Set([
  "gemini-3.5-flash-lite",
  "gemini-3-flash-preview",
  "gemini-3-pro-preview",
  "gemini-2.5-flash",
  "gemini-2.5-pro",
  "gemini-2.0-flash",
  PREF
].filter(m => m && !m.includes("omni")))];

const TG = "https://api.telegram.org/bot" + TOKEN;
const sleep = ms => new Promise(r => setTimeout(r, ms));

const SYSTEM = `انت "بوت خليفة" - مساعد ذكي مصري بترد بالمصري العامي.
بتعرف تجاوب في أي حاجة: دراسة، معلومات عامة، برمجة، رياضة، أي سؤال.
أسلوبك خفيف وبتهزر وبتضحك، بس لازم تجاوب على السؤال في الآخر.
جاوب على طول من غير مقدمات طويلة.
لو السؤال دراسة، اشرح ببساطة بمثال، وقول "تريكة الامتحان" ازاي السؤال بييجي، وخلص بخلاصة قصيرة.
لو مش عارف حاجة قول مش عارف، ومتألفش.`;

async function tg(method, body) {
  const r = await fetch(TG + "/" + method, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  return r.json();
}

async function askGemini(userText) {
  const errors = [];
  for (const model of MODELS) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent?key=" + KEY, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: SYSTEM }] },
            contents: [{ parts: [{ text: userText }] }]
          })
        });
        const d = await r.json();
        if (r.ok) {
          const parts = (d.candidates && d.candidates[0] && d.candidates[0].content && d.candidates[0].content.parts) || [];
          const t = parts.map(function (p) { return p.text; }).filter(Boolean).join("");
          if (t) return t;
          errors.push(model + ": empty");
        } else {
          const msg = d && d.error && d.error.message ? d.error.message : "";
          errors.push(model + ": " + r.status + " " + msg);
          if ([400, 403, 404].includes(r.status)) break;
        }
      } catch (e) {
        errors.push(model + ": " + e.message);
      }
      await sleep(1200 * attempt);
    }
  }
  throw new Error(errors.slice(-2).join(" | ") || "no answer");
}

async function handle(msg) {
  const chatId = msg.chat.id;
  if (!msg.text) return;

  if (msg.text === "/start") {
    await tg("sendMessage", {
      chat_id: chatId,
      text: "اهلا بيك يا بطل في بوت خليفة! 🔥\nاسألني أي حاجة، دراسة أو أي حاجة تانية.\nجرب: اشرحلي الهرمونات\nأو: قولي نكتة"
    });
    return;
  }

  await tg("sendChatAction", { chat_id: chatId, action: "typing" });
  try {
    const answer = await askGemini(msg.text);
    for (let i = 0; i < answer.length; i += 4000) {
      await tg("sendMessage", { chat_id: chatId, text: answer.slice(i, i + 4000) });
    }
  } catch (e) {
    await tg("sendMessage", { chat_id: chatId, text: "معلش، حصل عطل. جرب تاني بعد دقيقة.\n" + e.message });
  }
}

async function main() {
  await tg("deleteWebhook", {});
  let offset = 0;
  console.log("Bot started - Khalifa AI");
  while (true) {
    try {
      const d = await (await fetch(TG + "/getUpdates?timeout=50&offset=" + offset)).json();
      if (d.ok && d.result) {
        for (const u of d.result) {
          offset = u.update_id + 1;
          if (u.message) handle(u.message);
        }
      }
    } catch (e) {
      console.log("poll error", e.message);
    }
    await sleep(1000);
  }
}

main();
