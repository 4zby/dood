// api/index.js — DoodStream resolver (Vercel Serverless Function)
// الاستخدام: /api?url=https://dood.to/d/xxxxxxxx
//            &subs=1       لإرجاع الترجمات (إن وجدت)
//            &redirect=1   تحويل مباشر للرابط بدل JSON

const crypto = require('crypto');

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

const PATTERN = new RegExp(
  '(?://|\\.)((?:do*0*o*0*ds?(?:tream|ter|cdn)?|ds[2v](?:play|video)|(?:my)?v*id(?:pla?y|e0)|all3do|' +
    'd-s|do(?:7go|ply)|playmogo)\\.' +
    '(?:[cit]om?|watch|s[ho]|cx|l[ai]|w[sf]|pm|re|yt|stream|pro|work|net))/(?:d|e)/([0-9a-zA-Z]+)'
);

class HttpError extends Error {
  constructor(msg, status = 400) {
    super(msg);
    this.status = status;
  }
}

// ---- جرة كوكيز بسيطة (بديل CURLOPT_COOKIEFILE) ----
class Session {
  constructor() {
    this.cookies = new Map();
  }

  store(res) {
    const list = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const c of list) {
      const [pair] = c.split(';');
      const i = pair.indexOf('=');
      if (i > 0) this.cookies.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
    }
  }

  header() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  // GET مع تتبّع التحويلات يدويًا للحفاظ على الكوكيز
  async get(url, headers) {
    let current = url;
    for (let i = 0; i <= 5; i++) {
      const h = new Headers(headers);
      const ck = this.header();
      if (ck) h.set('Cookie', ck);

      const res = await fetch(current, {
        headers: h,
        redirect: 'manual',
        signal: AbortSignal.timeout(20000),
      });
      this.store(res);

      const loc = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && loc) {
        current = new URL(loc, current).href;
        continue;
      }
      if (res.status >= 400) {
        throw new HttpError(`فشل جلب: ${url} (${res.status})`, 502);
      }
      return { text: await res.text(), finalUrl: current };
    }
    throw new HttpError(`تحويلات كثيرة: ${url}`, 502);
  }
}

function randomString(n = 10) {
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let out = '';
  for (let i = 0; i < n; i++) out += chars[crypto.randomInt(chars.length)];
  return out;
}

async function resolve(input, wantSubs) {
  if (!input) throw new HttpError('الرجاء تمرير الرابط عبر ?url=');

  const m = input.match(PATTERN);
  if (!m) throw new HttpError('الرابط غير مدعوم (DoodStream)');

  let host = m[1];
  const mediaId = m[2];

  if (!['doodstream.com', 'myvidplay.com', 'playmogo.com'].includes(host)) {
    host = 'playmogo.com';
  }

  let webUrl = `https://${host}/d/${mediaId}`;
  const headers = { 'User-Agent': UA, Referer: `https://${host}/` };
  const session = new Session();

  // 1) صفحة /d/
  let { text: html, finalUrl } = await session.get(webUrl, headers);

  // إذا تغيّر النطاق بسبب تحويل
  if (finalUrl !== webUrl) {
    const hm = finalUrl.match(/(?:\/\/|\.)([^/]+)/);
    if (hm) {
      host = hm[1];
      webUrl = `https://${host}/d/${mediaId}`;
      headers.Referer = webUrl;
    }
  }

  // 2) iframe أو /e/
  const im = html.match(/<iframe\s*src="([^"]+)/);
  const embedUrl = im ? new URL(im[1], webUrl).href : webUrl.replace('/d/', '/e/');
  html = (await session.get(embedUrl, headers)).text;

  // 3) الترجمات (اختياري)
  const subtitles = {};
  if (wantSubs) {
    const re =
      /dsplayer\.addRemoteTextTrack\(\{src:'([^']+)',\s*label:'([^']*)',kind:'captions'/g;
    for (const s of html.matchAll(re)) {
      const [, src, label] = s;
      if (label.length > 1) subtitles[label] = src.startsWith('//') ? 'https:' + src : src;
    }
  }

  // 4) استخراج pass_md5 والتوكن
  const pm = html.match(
    /dsplayer\.hotkeys[^']+'([^']+).+?function\s*makePlay.+?return[^?]+([^"]+)/s
  );
  if (!pm) throw new HttpError('Video Link Not Found', 404);

  const token = pm[2];
  const passUrl = new URL(pm[1], embedUrl).href;
  const passHtml = (await session.get(passUrl, headers)).text;

  // 5) تركيب الرابط النهائي
  const video = passHtml.includes('cloudflarestorage.')
    ? passHtml.trim()
    : passHtml + randomString(10) + token + Date.now();

  return { video, headers, subtitles };
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');

  if (req.method === 'OPTIONS') return res.status(204).end();

  const q = req.query || {};
  const wantSubs = !!q.subs;

  try {
    const { video, headers, subtitles } = await resolve(String(q.url || ''), wantSubs);

    if (q.redirect) {
      res.setHeader('Location', video);
      return res.status(302).end();
    }

    const out = { success: true, url: video, headers };
    if (wantSubs) out.subtitles = subtitles;
    return res.status(200).json(out);
  } catch (e) {
    if (e instanceof HttpError) return res.status(e.status).json({ success: false, error: e.message });
    return res.status(500).json({ success: false, error: 'خطأ داخلي: ' + e.message });
  }
};
