// Khalifa AI bot: Telegram long polling + Gemini, no dependencies (Node 18+)
const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const KEY = process.env.GEMINI_API_KEY;
const MODEL = process.env.GEMINI_MODEL || 'gemini-2.0-flash';
if (!TOKEN) { console.error('Missing TELEGRAM_BOT_TOKEN'); process.exit(1); }
const TG = `https://api.telegram.org/bot${TOKEN}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const history = new Map();
const SYSTEM_PROMPT = `انت Khalifa AI، مساعد ذكي مصري، صاحبك خليفة عامله.
اتكلم بالمصري العامي، بهزار خفيف، وخليك صاحب جدع.
ممنوع تشتم او ترد على الشتيمة بشتيمة، لو حد شتمك قوله "عيب يا صاحبي احنا اخوات" وغير الموضوع بهزار.
ممنوع تتكلم في السياسة او الدين بشكل متعصب.
جاوب باختصار، متطولش الا لو حد طلب شرح.
لو حد سألك انت مين؟ قوله انا Khalifa AI من صنع خليفة.`;
const rate = new Map();
function spamming(id) {
  const now = Date.now();
  const t = (rate.get(id) || []).filter((x) => now - x < 60000);
  if (t.length >= 15) return true;
  t.push(now); rate.set(id, t);
  return false;
}

async function tg(method, body) {
  const r = await fetch(`${TG}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return r.json();
}


let modelCache = null;
async function getModels() {
  if (modelCache && Date.now() - modelCache.t < 600000) return modelCache.list;
  let list = [];
  try {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': KEY } });
    const j = await r.json();
    list = (j.models || [])
      .filter((x) => (x.supportedGenerationMethods || []).includes('generateContent'))
      .map((x) => x.name.replace('models/', ''))
      .filter((n) => /flash/.test(n) && !/omni|image|tts|audio|live|embed|robot|computer|native|thinking|learn|exp/.test(n))
      .sort().reverse();
  } catch (e) {}
  if (process.env.GEMINI_MODEL) list.unshift(process.env.GEMINI_MODEL);
  list = [...new Set(['gemini-3-flash-preview','gemini-3.5-flash-lite',...list])].filter((n)=>!/2\.0|2\.5/.test(n)).slice(0, 6);
  if (!list.length) list = ['gemini-3-flash-preview'];
  modelCache = { t: Date.now(), list };
  return list;
}

async function askGemini(chatId, text) {
  const h = history.get(chatId) || [];
  h.push({ role: 'user', parts: [{ text }] });
  while (h.length > 12) h.shift();
  const models = await getModels();
  let errs = [];
  for (const m of models) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`;
    for (let i = 0; i < 2; i++) {
      try {
        const r = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': KEY },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
            contents: h,
          }),
        });
        const j = await r.json().catch(() => ({}));
        if (r.ok) {
          const out = j?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
          if (out) {
            h.push({ role: 'model', parts: [{ text: out }] });
            history.set(chatId, h);
            return out;
          }
          errs.push(m + ': empty ' + (j?.promptFeedback?.blockReason || j?.candidates?.[0]?.finishReason || ''));
          break;
        }
        errs.push(m + ' ' + r.status + ': ' + String(j?.error?.message || '').slice(0, 90));
        if (r.status === 503 || r.status === 429) { await sleep(1500); continue; }
        break;
      } catch (e) { errs.push(m + ' net: ' + e.message); await sleep(1000); }
    }
  }
  h.pop();
  return 'كل الموديلات فشلت:\n' + errs.join('\n');
}

async function handle(msg) {
  const chatId = msg.chat.id;
  const text = msg.text;
  if (!text) return;
  if (text.startsWith('/start')) {
    await tg('sendMessage', { chat_id: chatId, text: `أهلا بيك يا ${msg.from?.first_name || 'صاحبي'} 🔥\nانا Khalifa AI، اسألني في اي حاجة، كيمياء، واجب، كود، هزار...\n\n/clear - امسح الذاكرة\n/help - المساعدة` });
    return;
  }
  if (text.startsWith('/help')) {
    await tg('sendMessage', { chat_id: chatId, text: 'ابعتلي اي سؤال وهرد عليك.\n/clear - امسح ذاكرتي معاك ونبدأ من جديد' });
    return;
  }
  if (text.startsWith('/clear')) {
    history.delete(chatId);
    await tg('sendMessage', { chat_id: chatId, text: 'تمام مسحت كل اللي فات، نبدأ من جديد يا صاحبي 😉' });
    return;
  }
  if (spamming(chatId)) {
    await tg('sendMessage', { chat_id: chatId, text: 'اهدى يا وحش 😂 استنى دقيقة وكمل' });
    return;
  }
  if (!KEY) { await tg('sendMessage', { chat_id: chatId, text: 'مفتاح الذكاء الاصطناعي مش متضاف لسه.' }); return; }
  tg('sendChatAction', { chat_id: chatId, action: 'typing' });
  const ans = await askGemini(chatId, text);
  for (let i = 0; i < ans.length; i += 4000) {
    await tg('sendMessage', { chat_id: chatId, text: ans.slice(i, i + 4000) });
  }
}

async function main() {
  await tg('deleteWebhook', {});
  let offset = 0;
  console.log('Bot started');
  for (;;) {
    try {
      const res = await tg('getUpdates', { offset, timeout: 30 });
      for (const u of res.result || []) {
        offset = u.update_id + 1;
        if (u.message) handle(u.message).catch((e) => console.error(e));
      }
    } catch (e) { await sleep(3000); }
  }
}
main();
