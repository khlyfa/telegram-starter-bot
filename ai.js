// Khalifa AI bot: Telegram long polling + Gemini, no dependencies (Node 18+)
const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const KEY = process.env.GEMINI_API_KEY;
const MODEL = process.env.GEMINI_MODEL || 'gemini-2.0-flash';
if (!TOKEN) { console.error('Missing TELEGRAM_BOT_TOKEN'); process.exit(1); }
const TG = `https://api.telegram.org/bot${TOKEN}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const history = new Map();

async function tg(method, body) {
  const r = await fetch(`${TG}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return r.json();
}

async function askGemini(chatId, text) {
  const h = history.get(chatId) || [];
  h.push({ role: 'user', parts: [{ text }] });
  while (h.length > 12) h.shift();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': KEY },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: 'You are a helpful assistant. Answer in the same language the user writes in (Egyptian Arabic if they write Egyptian Arabic). Keep answers clear and short.' }] },
          contents: h,
        }),
      });
      if (r.status === 503 || r.status === 429) { await sleep(1500 * (i + 1)); continue; }
      const j = await r.json();
      if (!r.ok) { h.pop(); return 'خطأ ' + r.status + ': ' + String(j?.error?.message || '').slice(0, 200); }
      const out = j?.candidates?.[0]?.content?.parts?.map((p) => p.text).join('') || '';
      if (!out) { h.pop(); return 'مفيش رد من جوجل: ' + (j?.promptFeedback?.blockReason || j?.candidates?.[0]?.finishReason || 'unknown'); }
      h.push({ role: 'model', parts: [{ text: out }] });
      history.set(chatId, h);
      return out;
    } catch (e) { await sleep(1500); }
  }
  h.pop();
  return 'جوجل مشغول دلوقتي، جرب تاني كمان شوية.';
}

async function handle(msg) {
  const chatId = msg.chat.id;
  const text = msg.text;
  if (!text) return;
  if (text === '/start') {
    await tg('sendMessage', { chat_id: chatId, text: 'أهلا! أنا Khalifa Ai. اسألني أي سؤال.' });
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
