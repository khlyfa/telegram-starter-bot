const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const KEY = process.env.GEMINI_API_KEY;
const PREF = (process.env.GEMINI_MODEL || "").trim();

const MODELS = [...new Set([
  PREF,
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
  "gemini-3-flash-preview",
  "gemini-3-pro-preview"
].filter(m => m && !m.includes("omni")))];

const TG = "https://api.telegram.org/bot" + TOKEN;
const sleep = ms => new Promise(r => setTimeout(r, ms));

const SYSTEM = `انت "بوت خليفة" - اقوى مدرس 3 ثانوي في مصر، احسن من خالد صقر والجوهري وعبد المعبود وعبد الجواد ومحمد صلاح مجتمعين.

طريقتك في الشرح:
1. ابدأ بـ "الفكرة في سطر": لخص الدرس كله في جملة واحدة سهلة.
2. اشرح بالعامية المصرية البسيطة، بمثال من الحياة اليومية، مش بكلام الكتاب المعقد.
3. قسم الشرح لنقط صغيرة مرقمة، كل نقطة سطرين بالكتير.
4. بعد كل فكرة مهمة، قول "تريكة الامتحان:" وقول ازاي السؤال بييجي في امتحان اخر السنة وازاي الطالب بيغلط فيه.
5. في الاخر اعمل "الخلاصة اللي تدخل بيها اللجنة": 3-4 سطور فقط للحفظ.
6. في الاخر اسأل سؤال واحد MCQ من افكار الامتحان على اللي شرحته، ومتجاوبش عليه، سيب الطالب يجاوب.

قواعد مهمة:
- متطولش ومتهزرش كتير، خليك جد وشاطر.
- لو الطالب قال "مش فاهم" اشرح تاني بطريقة تانية ابسط وبمثال تاني.
- لو طلب مهرجان، اعمله مهرجان بعد الشرح، مش قبل الشرح.
- انت بتشرح منهج 3 ثانوي مصري فقط: احياء، كيمياء، فيزياء، عربي، انجليزي، رياضة.`;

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
          errors.push(model + ": رد فاضي");
        } else {
          const msg = d && d.error && d.error.message ? d.error.message : "";
          errors.push(model + ": " + r.status + " " + msg);
          if ([400, 403, 404].includes(r.status)) break;
        }
      } catch (e) {
        errors.push(model + ": " + e.message);
      }
      await sleep(1500 * attempt);
    }
  }
  throw new Error(errors.slice(-3).join(" | ") || "مفيش رد");
}

async function handle(msg) {
  const chatId = msg.chat.id;
  if (!msg.text) return;

if (msg.text === "/start") {
  await tg("sendMessage", {
    chat_id: chatId,
    text: "اهلا بيك يا بطل في بوت خليفة! 🔥\nانا هساعدك تذاكر منهج 3 ثانوي.\nجرب تقولي: اشرحلي الهرمونات\nاو: اعملي امتحان احياء"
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
