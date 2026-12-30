const { app, BrowserWindow, ipcMain, desktopCapturer, session, shell, globalShortcut } = require('electron');
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const net = require('net');
const crypto = require('crypto');
const { execFile } = require('child_process');

let mainWindow = null;
let ytSessionConfigured = false;
const YT_PARTITION = 'persist:majer-youtube';
const ADBLOCK_YT_EXT_ID = 'cmedhionkhpnakcndndgjdbohmhepckk';
const UBOL_EXT_ID = 'ddkjiahejlhfcafbddmgiahcphecmpfh';

if (app && app.commandLine) {
  app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
  app.commandLine.appendSwitch('disable-background-timer-throttling');
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion,HardwareMediaKeyHandling');
  app.commandLine.appendSwitch('ignore-gpu-blocklist');
  app.commandLine.appendSwitch('enable-gpu-rasterization');
  app.commandLine.appendSwitch('enable-accelerated-video-decode');
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml'
};

let GoogleGenAI = null;
let GenAiType = null;
try {
  ({ GoogleGenAI, Type: GenAiType } = require('@google/genai'));
} catch {
  // Optional in standalone Electron setup; falls back to MAJERPLAYER_API_URL if configured
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 22 * 1024 * 1024) {
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

function languageFocusPrompt(hint) {
  if (hint === 'balkan') {
    return 'The user expects Balkan music (Bosnian, Serbian, Croatian, or Montenegrin). Pay special attention to Bosnian/Croatian/Serbian vocabulary, slang, ekavica and ijekavica variants, and preserve exact Latin diacritics (č, ć, ž, š, đ).';
  }
  if (hint === 'en') return 'Primary expected language is English unless clearly another language.';
  return 'Detect the exact language automatically. Full support includes Bosnian, Serbian, Croatian (preserving č, ć, ž, š, đ), English, German, Spanish, French, Turkish, Arabic, Russian, Japanese, Korean, and mixed-language lyrics.';
}

function parseTimestampedTranscript(rawText, offsetSec) {
  const trimmed = String(rawText || '').trim();
  if (!trimmed || /^\[?INSTRUMENTAL\]?$/i.test(trimmed)) return [];
  const lines = [];
  let fallbackOffset = 0;
  for (const row of trimmed.split('\n').map((r) => r.trim()).filter(Boolean)) {
    if (/^\[?INSTRUMENTAL\]?$/i.test(row)) continue;
    const m = row.match(/^\[(\d{1,2}):(\d{2})(?:\.\d+)?\]\s*(.+)$/);
    if (m) {
      lines.push({ time: Math.max(0, Math.round(offsetSec + parseInt(m[1], 10) * 60 + parseInt(m[2], 10))), text: m[3].trim() });
    } else {
      const cleaned = row.replace(/^[-•*]\s*/, '').trim();
      if (cleaned) {
        lines.push({ time: Math.max(0, Math.round(offsetSec + fallbackOffset)), text: cleaned });
        fallbackOffset += 2.5;
      }
    }
  }
  return lines;
}

async function handleAiLyricsApi(req, res, cleanUrl) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  const sendJson = (status, data) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(data));
  };

  try {
    const body = await readJsonBody(req);
    const remoteBase = process.env.MAJERPLAYER_API_URL ? process.env.MAJERPLAYER_API_URL.replace(/\/+$/, '') : '';
    const apiKey = process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim();

    if ((!apiKey || !GoogleGenAI) && remoteBase) {
      const upstream = await fetch(`${remoteBase}${cleanUrl}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const text = await upstream.text();
      res.writeHead(upstream.status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(text);
      return;
    }

    if (!apiKey || !GoogleGenAI) {
      sendJson(503, { error: 'Set GEMINI_API_KEY (with @google/genai installed) or MAJERPLAYER_API_URL in your desktop environment for AI lyrics.' });
      return;
    }

    const ai = new GoogleGenAI({ apiKey, httpOptions: { headers: { 'User-Agent': 'aistudio-build' } } });

    if (cleanUrl === '/api/ai-lyrics/lookup') {
      const { title = '', artist = '', duration = 200, languageHint = 'auto', translateToEnglish = false } = body;
      if (!String(title).trim()) return sendJson(400, { error: 'Title is required.' });
      const searchRes = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [
          `Find the complete, exact original lyrics for the song "${title.trim()}"${artist ? ` by "${String(artist).trim()}"` : ''}.`,
          languageFocusPrompt(languageHint),
          'Use Google Search to verify real lyrics. Do NOT invent lyrics. If not found or instrumental, reply strictly with: LYRICS_NOT_FOUND',
          'Otherwise start with `LANGUAGE: <name>` on the first line followed by the lyric lines only.'
        ].join('\n'),
        config: { tools: [{ googleSearch: {} }] }
      });
      const rawText = (searchRes.text || '').trim();
      const chunks = searchRes?.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      const sources = chunks.filter((c) => c?.web?.uri).slice(0, 5).map((c) => ({ uri: c.web.uri, title: c.web.title || c.web.uri }));
      if (!rawText || /LYRICS_NOT_FOUND/i.test(rawText)) {
        return sendJson(200, { found: false, source: 'ai-search', lines: [], sources });
      }
      const safeDur = Math.max(45, Math.min(900, Number(duration) || 200));
      const structured = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [
          `Structure these lyrics for "${title.trim()}" (${safeDur}s) into timed JSON lines from ~6s to ~${Math.max(20, safeDur - 8)}s.`,
          translateToEnglish ? 'Include natural English translation in `translation`.' : 'Set `translation` to empty string.',
          'Preserve original spelling and diacritics (č, ć, ž, š, đ).\n\n' + rawText
        ].join('\n'),
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: GenAiType.OBJECT,
            properties: {
              detectedLanguage: { type: GenAiType.STRING },
              lines: {
                type: GenAiType.ARRAY,
                items: {
                  type: GenAiType.OBJECT,
                  properties: {
                    time: { type: GenAiType.NUMBER },
                    text: { type: GenAiType.STRING },
                    translation: { type: GenAiType.STRING }
                  },
                  required: ['time', 'text']
                }
              }
            },
            required: ['detectedLanguage', 'lines']
          }
        }
      });
      const parsed = JSON.parse((structured.text || '{}').trim());
      const lines = (Array.isArray(parsed.lines) ? parsed.lines : [])
        .filter((l) => l && l.text && String(l.text).trim())
        .map((l) => ({ time: Math.max(0, Math.round(Number(l.time) || 0)), text: String(l.text).trim(), ...(l.translation ? { translation: String(l.translation).trim() } : {}) }))
        .sort((a, b) => a.time - b.time);
      return sendJson(200, { found: lines.length > 0, source: 'ai-search', detectedLanguage: parsed.detectedLanguage || 'Auto', lines, sources });
    }

    if (cleanUrl === '/api/ai-lyrics/transcribe') {
      const { audioBase64 = '', mimeType = 'audio/webm', offsetSec = 0, title = '', artist = '', languageHint = 'auto', translateToEnglish = false } = body;
      if (!audioBase64) return sendJson(400, { error: 'audioBase64 required' });
      const cleanB64 = String(audioBase64).includes(',') ? String(audioBase64).split(',')[1] : String(audioBase64);
      const tRes = await ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            { inlineData: { mimeType, data: cleanB64 } },
            {
              text: [
                (title ? `Track: "${title}"${artist ? ` by ${artist}` : ''}. ` : '') + 'Transcribe ONLY sung/spoken vocal lyrics in original language.',
                languageFocusPrompt(languageHint),
                'Format each phrase as `[mm:ss] lyric line`. If instrumental with no vocals, reply strictly `[INSTRUMENTAL]`.'
              ].join('\n')
            }
          ]
        }
      });
      let lines = parseTimestampedTranscript(tRes.text || '', Number(offsetSec) || 0);
      if (translateToEnglish && lines.length > 0) {
        const tr = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Translate each line to English (${lines.length} items):\n` + lines.map((l, i) => `${i + 1}. ${l.text}`).join('\n'),
          config: {
            responseMimeType: 'application/json',
            responseSchema: { type: GenAiType.OBJECT, properties: { translations: { type: GenAiType.ARRAY, items: { type: GenAiType.STRING } } }, required: ['translations'] }
          }
        });
        const tp = JSON.parse((tr.text || '{}').trim());
        lines = lines.map((l, i) => ({ ...l, translation: tp.translations?.[i] || '' }));
      }
      return sendJson(200, { instrumental: lines.length === 0, source: 'ai-audio', lines });
    }

    if (cleanUrl === '/api/ai-lyrics/translate') {
      const { lines = [], targetLanguage = 'English' } = body;
      if (!Array.isArray(lines) || lines.length === 0) return sendJson(200, { lines: [] });
      const tr = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Translate each lyric line naturally to ${targetLanguage} (${lines.length} items):\n` + lines.map((l, i) => `${i + 1}. ${l.text}`).join('\n'),
        config: {
          responseMimeType: 'application/json',
          responseSchema: { type: GenAiType.OBJECT, properties: { translations: { type: GenAiType.ARRAY, items: { type: GenAiType.STRING } } }, required: ['translations'] }
        }
      });
      const tp = JSON.parse((tr.text || '{}').trim());
      return sendJson(200, { lines: lines.map((l, i) => ({ ...l, translation: tp.translations?.[i] || l.translation || '' })) });
    }

    sendJson(404, { error: 'Unknown AI lyrics route' });
  } catch (err) {
    let msg = err?.message || 'AI lyrics request failed';
    try {
      const parsed = JSON.parse(msg);
      if (parsed?.error?.status === 'RESOURCE_EXHAUSTED') {
        msg = 'Gemini quota/rate limit reached — try again shortly or tap Listen Live.';
      } else if (parsed?.error?.message) {
        msg = parsed.error.message;
      }
    } catch {}
    sendJson(500, { error: msg });
  }
}

function extractYoutubeVideoId(input) {
  const raw = String(input || '').trim();
  if (!raw) return null;
  if (/^[a-zA-Z0-9_-]{11}$/.test(raw)) return raw;
  try {
    const u = new URL(raw);
    const v = u.searchParams.get('v');
    if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
    if (u.hostname.includes('youtu.be')) {
      const seg = u.pathname.replace(/^\/+/, '').split('/')[0];
      if (/^[a-zA-Z0-9_-]{11}$/.test(seg)) return seg;
    }
    const pathMatch = u.pathname.match(/\/(?:embed|shorts|live|v)\/([a-zA-Z0-9_-]{11})/);
    if (pathMatch) return pathMatch[1];
  } catch {
    const inlineMatch = raw.match(/(?:v=|youtu\.be\/|\/embed\/|\/shorts\/)([a-zA-Z0-9_-]{11})/);
    if (inlineMatch) return inlineMatch[1];
  }
  return null;
}

function parseDurationTextToSec(text) {
  const clean = String(text || '').trim();
  if (!clean || /live/i.test(clean)) return 0;
  const parts = clean.split(':').map((n) => parseInt(n, 10));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function extractBalancedJson(source, marker) {
  const idx = source.indexOf(marker);
  if (idx === -1) return null;
  const start = source.indexOf('{', idx);
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(source.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function cleanTrackTitleAndArtist(rawTitle, rawChannel) {
  let title = String(rawTitle || '').trim();
  let artist = String(rawChannel || '').replace(/\s*-\s*Topic$/i, '').trim();
  if (title.includes(' - ')) {
    const parts = title.split(' - ');
    if (parts.length >= 2 && parts[0].trim().length > 1 && parts[0].trim().length < 48) {
      artist = parts[0].trim();
      title = parts.slice(1).join(' - ').trim();
    }
  }
  title = title
    .replace(/\((?:official\s*(?:music\s*)?video|lyric\s*video|audio|hd|4k|hq)\)/gi, '')
    .replace(/\[(?:official\s*(?:music\s*)?video|lyric\s*video|audio|hd|4k|hq)\]/gi, '')
    .trim();
  return {
    title: title || String(rawTitle || '').trim(),
    artist: artist || 'YouTube'
  };
}

function isAdRendererNode(node) {
  if (!node || typeof node !== 'object') return false;
  return Boolean(
    node.adSlotRenderer ||
    node.promotedSparklesWebRenderer ||
    node.promotedVideoRenderer ||
    node.compactPromotedVideoRenderer ||
    node.inFeedAdLayoutRenderer ||
    node.brandVideoSingletonRenderer ||
    node.displayAdRenderer
  );
}

function readYoutubeRuns(node) {
  if (!node) return '';
  if (typeof node.simpleText === 'string') return node.simpleText;
  if (Array.isArray(node.runs)) return node.runs.map((r) => r.text || '').join('');
  if (typeof node.content === 'string') return node.content;
  return '';
}

function extractLockupDuration(lv) {
  try {
    const overlays = lv?.contentImage?.thumbnailViewModel?.overlays || [];
    for (const ov of overlays) {
      const badges = ov?.thumbnailBottomOverlayViewModel?.badges || ov?.thumbnailOverlayBadgeViewModel?.thumbnailBadges || [];
      for (const b of badges) {
        const txt = b?.thumbnailBadgeViewModel?.text;
        if (typeof txt === 'string' && /\d+:\d+/.test(txt)) return txt.trim();
      }
    }
  } catch {}
  return '';
}

function extractYoutubeItemFromNode(node) {
  if (!node || typeof node !== 'object' || isAdRendererNode(node)) return null;

  const vr = node.videoRenderer || node.compactVideoRenderer || node.playlistPanelVideoRenderer || node.gridVideoRenderer;
  if (vr && vr.videoId && /^[a-zA-Z0-9_-]{11}$/.test(vr.videoId)) {
    const rawTitle = readYoutubeRuns(vr.title);
    if (!rawTitle) return null;
    const rawArtist = readYoutubeRuns(vr.ownerText) || readYoutubeRuns(vr.longBylineText) || readYoutubeRuns(vr.shortBylineText);
    const durText = readYoutubeRuns(vr.lengthText);
    const { title, artist } = cleanTrackTitleAndArtist(rawTitle, rawArtist);
    return {
      id: vr.videoId,
      videoId: vr.videoId,
      title,
      artist,
      durationText: String(durText || '').trim(),
      duration: parseDurationTextToSec(durText),
      thumbnail: `/api/youtube/thumb?id=${encodeURIComponent(vr.videoId)}`
    };
  }

  const lv = node.lockupViewModel;
  if (lv && lv.contentId && /^[a-zA-Z0-9_-]{11}$/.test(lv.contentId)) {
    if (lv.contentType && lv.contentType !== 'LOCKUP_CONTENT_TYPE_VIDEO') return null;
    const rawTitle = lv?.metadata?.lockupMetadataViewModel?.title?.content || '';
    if (!rawTitle) return null;
    const metaRows = lv?.metadata?.lockupMetadataViewModel?.metadata?.contentMetadataViewModel?.metadataRows;
    const rawArtist = Array.isArray(metaRows) && metaRows[0]?.metadataParts?.[0]?.text?.content
      ? metaRows[0].metadataParts[0].text.content
      : '';
    const durText = extractLockupDuration(lv);
    const { title, artist } = cleanTrackTitleAndArtist(rawTitle, rawArtist);
    return {
      id: lv.contentId,
      videoId: lv.contentId,
      title,
      artist,
      durationText: String(durText || '').trim(),
      duration: parseDurationTextToSec(durText),
      thumbnail: `/api/youtube/thumb?id=${encodeURIComponent(lv.contentId)}`
    };
  }

  return null;
}

function collectYoutubeRenderers(root, limit = 16) {
  const results = [];
  const seen = new Set();

  const stack = [root];
  while (stack.length > 0 && results.length < limit) {
    const node = stack.pop();
    if (!node || typeof node !== 'object' || isAdRendererNode(node)) continue;

    const extracted = extractYoutubeItemFromNode(node);
    if (extracted) {
      if (!seen.has(extracted.videoId)) {
        seen.add(extracted.videoId);
        results.push(extracted);
      }
      continue;
    }

    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) stack.push(node[i]);
    } else {
      const vals = Object.values(node);
      for (let i = vals.length - 1; i >= 0; i--) stack.push(vals[i]);
    }
  }
  return results;
}

function extractWatchQueue(initialData, currentVideoId, limit = 16) {
  const results = [];
  const seen = new Set();
  const pushUnique = (item) => {
    if (!item || !item.videoId || item.videoId === currentVideoId || seen.has(item.videoId)) return;
    seen.add(item.videoId);
    results.push(item);
  };

  // 1. Active Playlist / YouTube Mix queue in exact order
  const playlistContents = initialData?.contents?.twoColumnWatchNextResults?.playlist?.playlist?.contents;
  if (Array.isArray(playlistContents) && playlistContents.length > 0) {
    const curIdx = playlistContents.findIndex((c) => c?.playlistPanelVideoRenderer?.videoId === currentVideoId);
    const ordered = curIdx >= 0
      ? [...playlistContents.slice(curIdx + 1), ...playlistContents.slice(0, curIdx)]
      : playlistContents;
    for (const entry of ordered) {
      const item = extractYoutubeItemFromNode(entry);
      if (item) pushUnique(item);
      if (results.length >= limit) return results;
    }
  }

  // 2. Exact Watch Page Right-Hand Up Next sidebar (secondaryResults) top-to-bottom
  const secondary = initialData?.contents?.twoColumnWatchNextResults?.secondaryResults?.secondaryResults?.results;
  if (Array.isArray(secondary) && secondary.length > 0) {
    for (const entry of secondary) {
      if (!entry || isAdRendererNode(entry) || entry.reelShelfRenderer) continue;
      const direct = extractYoutubeItemFromNode(entry);
      if (direct) {
        pushUnique(direct);
      } else if (entry.itemSectionRenderer?.contents) {
        for (const sub of entry.itemSectionRenderer.contents) {
          const subItem = extractYoutubeItemFromNode(sub);
          if (subItem) pushUnique(subItem);
          if (results.length >= limit) break;
        }
      }
      if (results.length >= limit) return results;
    }
  }

  if (results.length > 0) return results.slice(0, limit);
  return collectYoutubeRenderers(initialData, limit + 4).filter((item) => item.videoId !== currentVideoId).slice(0, limit);
}

const ytHttpsAgent = new https.Agent({ keepAlive: true, maxSockets: 8 });

function fetchHttpsBuffer(targetUrl, headers = {}, redirects = 0) {
  return new Promise((resolve, reject) => {
    const req = https.get(targetUrl, { headers, agent: ytHttpsAgent }, (upstream) => {
      if (upstream.statusCode && upstream.statusCode >= 300 && upstream.statusCode < 400 && upstream.headers.location && redirects < 4) {
        const nextUrl = new URL(upstream.headers.location, targetUrl).toString();
        upstream.resume();
        resolve(fetchHttpsBuffer(nextUrl, headers, redirects + 1));
        return;
      }
      const chunks = [];
      upstream.on('data', (c) => chunks.push(c));
      upstream.on('end', () => {
        resolve({
          status: upstream.statusCode || 200,
          headers: upstream.headers,
          body: Buffer.concat(chunks)
        });
      });
    });
    req.on('error', reject);
  });
}

const ytCache = new Map();
const ytInflight = new Map();

function fetchCachedBuffer(cacheKey, url, headers = {}, ttlMs = 120000) {
  const now = Date.now();
  const cached = ytCache.get(cacheKey);
  if (cached && cached.expiresAt > now) return Promise.resolve(cached.value);
  const inflight = ytInflight.get(cacheKey);
  if (inflight) return inflight;

  const task = fetchHttpsBuffer(url, headers).then((res) => {
    if (res.status >= 200 && res.status < 400) {
      ytCache.set(cacheKey, { expiresAt: Date.now() + ttlMs, value: res });
      while (ytCache.size > 140) {
        const firstKey = ytCache.keys().next().value;
        if (firstKey === undefined) break;
        ytCache.delete(firstKey);
      }
    }
    return res;
  }).finally(() => ytInflight.delete(cacheKey));

  ytInflight.set(cacheKey, task);
  return task;
}

function parseStoryboardFromHtml(html, videoId) {
  const sbData = extractBalancedJson(html, '"playerStoryboardSpecRenderer":');
  const spec = sbData && typeof sbData.spec === 'string' ? sbData.spec : '';
  if (!spec) return { available: false };
  const [baseUrl, ...levels] = spec.split('|');
  if (!baseUrl || levels.length === 0) return { available: false };
  const chosenIdx = levels.length >= 3 ? 2 : levels.length >= 2 ? 1 : 0;
  const colsMeta = levels[chosenIdx].split('#');
  if (colsMeta.length < 8) return { available: false };
  return {
    available: true,
    videoId,
    levelIndex: chosenIdx,
    width: Math.max(16, parseInt(colsMeta[0], 10) || 80),
    height: Math.max(9, parseInt(colsMeta[1], 10) || 45),
    count: Math.max(1, parseInt(colsMeta[2], 10) || 1),
    cols: Math.max(1, parseInt(colsMeta[3], 10) || 10),
    rows: Math.max(1, parseInt(colsMeta[4], 10) || 10),
    intervalMs: Math.max(0, parseInt(colsMeta[5], 10) || 0),
    sheetPattern: colsMeta[6] || 'M$M',
    baseUrl,
    sigh: colsMeta[7] || ''
  };
}

async function getYoutubeSessionInfo() {
  try {
    const ses = session.fromPartition('persist:majer-youtube');
    const cookies = await ses.cookies.get({ url: 'https://www.youtube.com' });
    const signedIn = cookies.some((c) =>
      c.name === 'SAPISID' || c.name === '__Secure-3PSID' || c.name === 'SID' || c.name === 'LOGIN_INFO'
    );
    const cookieMap = new Map();
    for (const c of cookies) {
      cookieMap.set(c.name, c.value);
    }
    if (!cookieMap.has('CONSENT')) cookieMap.set('CONSENT', 'YES+cb');
    if (!cookieMap.has('SOCS')) cookieMap.set('SOCS', 'CAI');
    const cookieHeader = Array.from(cookieMap.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
    return { signedIn, cookieHeader };
  } catch {
    return { signedIn: false, cookieHeader: 'CONSENT=YES+cb; SOCS=CAI' };
  }
}

function setupYoutubeAdblockSession() {
  if (ytSessionConfigured || !session || typeof session.fromPartition !== 'function') return;
  ytSessionConfigured = true;
  const ses = session.fromPartition(YT_PARTITION);

  // Combined built-in blocking engine:
  // - AdBlock for YouTube (cmedhionkhpnakcndndgjdbohmhepckk)
  // - uBlock Origin Lite (ddkjiahejlhfcafbddmgiahcphecmpfh)
  // Safe allowlist preserves auth, thumbnails, player bundles, and real googlevideo streams (e.g. ctier=l).
  const ytAdBlockPatterns = [
    'doubleclick.net',
    'ad.doubleclick.net',
    'static.doubleclick.net',
    'pubads.g.doubleclick.net',
    'securepubads.g.doubleclick.net',
    'googleads.g.doubleclick.net',
    'googlesyndication.com',
    'pagead2.googlesyndication.com',
    'tpc.googlesyndication.com',
    'googleadservices.com',
    'adservice.google.',
    'imasdk.googleapis.com',
    's0.2mdn.net',
    'google-analytics.com',
    'googletagmanager.com',
    'play.google.com/log',
    'youtube.com/api/stats/ads',
    'youtube.com/pagead/',
    'youtube.com/ptracking',
    'youtube.com/get_midroll_',
    'youtube.com/get_ad_tags',
    'youtube.com/annotations_invideo',
    'youtube.com/youtubei/v1/player/ad_break'
  ];

  ses.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (details, callback) => {
    const url = details.url || '';
    if (
      url.includes('accounts.google.com') ||
      url.includes('i.ytimg.com') ||
      url.includes('s.ytimg.com') ||
      url.includes('yt3.ggpht.com') ||
      url.includes('youtube.com/iframe_api') ||
      url.includes('youtube.com/s/player/') ||
      url.includes('jnn-pa.googleapis.com')
    ) {
      callback({ cancel: false });
      return;
    }
    const lower = url.toLowerCase();
    const isPatternBlocked = ytAdBlockPatterns.some((pat) => lower.includes(pat));
    callback({ cancel: isPatternBlocked });
  });

  ses.webRequest.onBeforeSendHeaders(
    {
      urls: [
        'https://www.youtube.com/embed/*',
        'https://www.youtube-nocookie.com/embed/*',
        'https://www.youtube.com/youtubei/*'
      ]
    },
    (details, callback) => {
      const headers = { ...details.requestHeaders };
      const existingRef = headers.Referer || headers.referer || '';
      if (!existingRef || existingRef.includes('localhost') || existingRef.includes('127.0.0.1')) {
        delete headers.referer;
        headers.Referer = 'https://www.youtube.com/';
      }
      callback({ requestHeaders: headers });
    }
  );

  try {
    if (typeof ses.preconnect === 'function') {
      ses.preconnect({ url: 'https://www.youtube.com', numSockets: 4 });
      ses.preconnect({ url: 'https://www.youtube-nocookie.com', numSockets: 2 });
      ses.preconnect({ url: 'https://s.ytimg.com', numSockets: 4 });
      ses.preconnect({ url: 'https://i.ytimg.com', numSockets: 2 });
      ses.preconnect({ url: 'https://youtubei.googleapis.com', numSockets: 2 });
      ses.preconnect({ url: 'https://jnn-pa.googleapis.com', numSockets: 2 });
    }
  } catch {}
}

async function handleYoutubeApi(req, res, cleanUrl, rawUrl) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const sendJson = (status, data) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(data));
  };

  try {
    const parsedUrl = new URL(rawUrl || cleanUrl, 'http://localhost');
    const { signedIn, cookieHeader } = await getYoutubeSessionInfo();
    const ytHeaders = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
      'Accept-Language': 'en-US,en;q=0.9',
      Cookie: cookieHeader
    };

    if (cleanUrl === '/api/youtube/auth-status') {
      return sendJson(200, { signedIn, mode: 'electron' });
    }

    const authScope = signedIn ? 'auth' : 'anon';

    if (cleanUrl === '/api/youtube/thumb') {
      const id = String(parsedUrl.searchParams.get('id') || '').trim();
      if (!/^[a-zA-Z0-9_-]{11}$/.test(id)) {
        res.writeHead(400);
        res.end('Invalid video id');
        return;
      }
      const up = await fetchCachedBuffer(`thumb:${id}`, `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, {}, 900000);
      if (up.status >= 400) {
        res.writeHead(up.status);
        res.end('Thumbnail unavailable');
        return;
      }
      res.writeHead(200, {
        'Content-Type': up.headers['content-type'] || 'image/jpeg',
        'Cache-Control': 'public, max-age=86400'
      });
      res.end(up.body);
      return;
    }

    if (cleanUrl === '/api/youtube/storyboard') {
      const videoId = String(parsedUrl.searchParams.get('videoId') || '').trim();
      if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return sendJson(200, { available: false });
      const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
      const page = await fetchCachedBuffer(`watch:${authScope}:${videoId}`, watchUrl, ytHeaders, 240000);
      return sendJson(200, parseStoryboardFromHtml(page.body.toString('utf8'), videoId));
    }

    if (cleanUrl === '/api/youtube/sb-img') {
      const targetUrl = String(parsedUrl.searchParams.get('url') || '').trim();
      const targetParsed = new URL(targetUrl);
      const host = targetParsed.hostname.toLowerCase();
      if (targetParsed.protocol !== 'https:' || !(host === 'i.ytimg.com' || host.endsWith('.ytimg.com'))) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      const up = await fetchCachedBuffer(`sb:${targetParsed.toString()}`, targetParsed.toString(), ytHeaders, 900000);
      if (up.status >= 400) {
        res.writeHead(up.status);
        res.end('Unavailable');
        return;
      }
      res.writeHead(200, {
        'Content-Type': up.headers['content-type'] || 'image/jpeg',
        'Cache-Control': 'public, max-age=86400'
      });
      res.end(up.body);
      return;
    }

    if (cleanUrl === '/api/youtube/home') {
      const feed = String(parsedUrl.searchParams.get('feed') || 'home').toLowerCase();
      let targetUrl = 'https://www.youtube.com/';
      if (feed === 'subscriptions') targetUrl = 'https://www.youtube.com/feed/subscriptions';
      else if (feed === 'history') targetUrl = 'https://www.youtube.com/feed/history';
      else if (feed === 'music' || !signedIn) targetUrl = 'https://www.youtube.com/channel/UC-9-kyTW8ZkZNDHQJ6FgpwQ';

      const page = await fetchCachedBuffer(`home:${authScope}:${feed}`, targetUrl, ytHeaders, 90000);
      const html = page.body.toString('utf8');
      const initialData = extractBalancedJson(html, 'var ytInitialData =') || extractBalancedJson(html, 'window["ytInitialData"] =');
      let items = initialData ? collectYoutubeRenderers(initialData, 24) : [];

      if (items.length < 4 && feed === 'home') {
        const musicPage = await fetchCachedBuffer('home:music', 'https://www.youtube.com/channel/UC-9-kyTW8ZkZNDHQJ6FgpwQ', ytHeaders, 120000);
        const musicHtml = musicPage.body.toString('utf8');
        const musicData = extractBalancedJson(musicHtml, 'var ytInitialData =') || extractBalancedJson(musicHtml, 'window["ytInitialData"] =');
        if (musicData) items = collectYoutubeRenderers(musicData, 24);
      }

      return sendJson(200, { signedIn, feed, items, results: items });
    }

    if (cleanUrl === '/api/youtube/search') {
      const q = String(parsedUrl.searchParams.get('q') || '').trim();
      if (!q) return sendJson(200, { items: [], results: [] });

      const directId = extractYoutubeVideoId(q);
      if (directId) {
        try {
          const oe = await fetchCachedBuffer(`oembed:${directId}`, `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${directId}`)}&format=json`, {}, 600000);
          if (oe.status === 200) {
            const meta = JSON.parse(oe.body.toString('utf8'));
            const { title, artist } = cleanTrackTitleAndArtist(meta.title || 'YouTube Track', meta.author_name || 'YouTube');
            const items = [{
              id: directId, videoId: directId, title, artist, durationText: '', duration: 0,
              thumbnail: `/api/youtube/thumb?id=${encodeURIComponent(directId)}`
            }];
            return sendJson(200, { signedIn, items, results: items });
          }
        } catch {}
        const fallbackItems = [{
          id: directId, videoId: directId, title: 'YouTube Video', artist: directId, durationText: '', duration: 0,
          thumbnail: `/api/youtube/thumb?id=${encodeURIComponent(directId)}`
        }];
        return sendJson(200, { signedIn, items: fallbackItems, results: fallbackItems });
      }

      const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&sp=EgIQAQ%253D%253D`;
      const page = await fetchCachedBuffer(`search:${authScope}:${q}`, searchUrl, ytHeaders, 90000);
      const html = page.body.toString('utf8');
      const initialData = extractBalancedJson(html, 'var ytInitialData =') || extractBalancedJson(html, 'window["ytInitialData"] =');
      const items = initialData ? collectYoutubeRenderers(initialData, 18) : [];
      return sendJson(200, { signedIn, items, results: items });
    }

    if (cleanUrl === '/api/youtube/related') {
      const videoId = String(parsedUrl.searchParams.get('videoId') || '').trim();
      const listId = String(parsedUrl.searchParams.get('list') || '').trim();
      if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return sendJson(200, { items: [], results: [] });
      const watchUrl = listId
        ? `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&list=${encodeURIComponent(listId)}`
        : `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
      const cacheKey = listId ? `watch:${authScope}:${videoId}:${listId}` : `watch:${authScope}:${videoId}`;
      const page = await fetchCachedBuffer(cacheKey, watchUrl, ytHeaders, 240000);
      const html = page.body.toString('utf8');
      const initialData = extractBalancedJson(html, 'var ytInitialData =') || extractBalancedJson(html, 'window["ytInitialData"] =');
      const items = initialData ? extractWatchQueue(initialData, videoId, 16) : [];
      return sendJson(200, { signedIn, items, results: items });
    }

    sendJson(404, { error: 'Unknown YouTube route' });
  } catch (err) {
    sendJson(500, { error: err?.message || 'YouTube request failed' });
  }
}

// Tiny HTTP server so the app runs on http://localhost (YouTube embeds reject file:// origins)
function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const cleanUrl = (req.url || '/').split('?')[0];
      if (cleanUrl.startsWith('/api/ai-lyrics/')) {
        handleAiLyricsApi(req, res, cleanUrl);
        return;
      }
      if (cleanUrl.startsWith('/api/youtube/')) {
        handleYoutubeApi(req, res, cleanUrl, req.url || '/');
        return;
      }
      const relativePath = cleanUrl === '/' ? 'index.html' : cleanUrl.replace(/^\/+/, '');
      const filePath = path.join(__dirname, relativePath);
      const ext = path.extname(filePath).toLowerCase();

      fs.readFile(filePath, (err, data) => {
        if (err) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
        res.end(data);
      });
    });

    server.on('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        console.warn('Port 3000 is in use; binding to an available localhost port...');
        server.listen(0, '127.0.0.1');
      } else {
        console.error('HTTP server error:', err);
      }
    });

    server.listen(3000, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 3000;
      console.log(`HTTP server on http://localhost:${port}`);
      resolve({ server, port });
    });
  });
}

function ensureYoutubeAdblockPreloadFile() {
  try {
    const preloadPath = path.join(app.getPath('userData'), 'majer-yt-adblock-preload.js');
    const code = [
      "const { webFrame } = require('electron');",
      'try {',
      '  const injectCode = `(() => {',
      '    if (window.__mpEarlyAdblockInstalled) return;',
      '    window.__mpEarlyAdblockInstalled = true;',
      '    try {',
      '      Object.defineProperty(document, "hidden", { configurable: true, get() { return false; } });',
      '      Object.defineProperty(document, "webkitHidden", { configurable: true, get() { return false; } });',
      '      Object.defineProperty(document, "visibilityState", { configurable: true, get() { return "visible"; } });',
      '      Object.defineProperty(document, "webkitVisibilityState", { configurable: true, get() { return "visible"; } });',
      '    } catch {}',
      '    const pruneAds = (obj) => {',
      '      if (!obj || typeof obj !== "object") return obj;',
      '      try {',
      '        if ("adPlacements" in obj) delete obj.adPlacements;',
      '        if ("playerAds" in obj) delete obj.playerAds;',
      '        if ("adSlots" in obj) delete obj.adSlots;',
      '        if ("adBreakHeartbeatParams" in obj) delete obj.adBreakHeartbeatParams;',
      '        if (obj.playerResponse && typeof obj.playerResponse === "object") pruneAds(obj.playerResponse);',
      '      } catch {}',
      '      return obj;',
      '    };',
      '    try {',
      '      let _ytInitResp = pruneAds(window.ytInitialPlayerResponse);',
      '      const desc = Object.getOwnPropertyDescriptor(window, "ytInitialPlayerResponse");',
      '      if (!desc || desc.configurable) {',
      '        Object.defineProperty(window, "ytInitialPlayerResponse", {',
      '          configurable: true, enumerable: true,',
      '          get() { return _ytInitResp; },',
      '          set(val) { _ytInitResp = pruneAds(val); }',
      '        });',
      '      }',
      '    } catch {}',
      '    const origJsonParse = JSON.parse;',
      '    if (typeof origJsonParse === "function") {',
      '      JSON.parse = function(text, reviver) {',
      '        const parsed = origJsonParse.call(this, text, reviver);',
      '        if (parsed && typeof parsed === "object" && ("adPlacements" in parsed || "playerAds" in parsed || "adSlots" in parsed || "adBreakHeartbeatParams" in parsed || "playerResponse" in parsed)) {',
      '          pruneAds(parsed);',
      '        }',
      '        return parsed;',
      '      };',
      '    }',
      '    const origFetch = window.fetch;',
      '    if (typeof origFetch === "function") {',
      '      window.fetch = async function(...args) {',
      '        const url = String((args[0] && args[0].url) || args[0] || "");',
      '        if (url.includes("/pagead/") || url.includes("/api/stats/ads") || url.includes("/get_midroll_") || url.includes("/ptracking") || url.includes("/youtubei/v1/player/ad_break")) {',
      '          return new Response("", { status: 204 });',
      '        }',
      '        const res = await origFetch.apply(this, args);',
      '        if (url.includes("/youtubei/v1/player")) {',
      '          try {',
      '            const clone = res.clone();',
      '            const data = await clone.json();',
      '            if (data && (data.adPlacements || data.playerAds || data.adSlots || data.adBreakHeartbeatParams || data.playerResponse)) {',
      '              pruneAds(data);',
      '              return new Response(JSON.stringify(data), { status: res.status, statusText: res.statusText, headers: res.headers });',
      '            }',
      '          } catch {}',
      '        }',
      '        return res;',
      '      };',
      '    }',
      '  })();`;',
      '  const p = webFrame.executeJavaScript(injectCode, true);',
      '  if (p && typeof p.catch === "function") p.catch(() => {});',
      '} catch {}'
    ].join('\n');
    fs.writeFileSync(preloadPath, code, 'utf8');
    return preloadPath;
  } catch {
    return null;
  }
}

function createWindow(port) {
  mainWindow = new BrowserWindow({
    width: 2560,
    height: 1440,
    minWidth: 1100,
    minHeight: 700,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#050507',
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
      webviewTag: true,
      backgroundThrottling: false
    }
  });

  try {
    if (mainWindow.webContents && typeof mainWindow.webContents.setBackgroundThrottling === 'function') {
      mainWindow.webContents.setBackgroundThrottling(false);
    }
  } catch {}

  const ytPreloadPath = ensureYoutubeAdblockPreloadFile();
  mainWindow.webContents.on('will-attach-webview', (_event, webPreferences, params) => {
    const part = String((webPreferences && webPreferences.partition) || (params && params.partition) || '');
    webPreferences.backgroundThrottling = false;
    if (!part || part === YT_PARTITION) {
      // Explicitly enable hardware-accelerated GPU/WebGL compositing on the YouTube webview partition
      webPreferences.partition = YT_PARTITION;
      webPreferences.offscreen = false;
      webPreferences.webgl = true;
      if (ytPreloadPath) {
        webPreferences.preload = ytPreloadPath;
        webPreferences.sandbox = false;
      }
    }
  });

  mainWindow.webContents.on('did-attach-webview', (_event, guestWebContents) => {
    try {
      if (guestWebContents && typeof guestWebContents.setBackgroundThrottling === 'function') {
        guestWebContents.setBackgroundThrottling(false);
      }
    } catch {}
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.maximize();
    mainWindow.show();
  });

  mainWindow.loadURL(`http://localhost:${port}`);
}

ipcMain.on('toggle-fullscreen', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setFullScreen(!mainWindow.isFullScreen());
  }
});

let ytLoginWindow = null;
ipcMain.on('open-youtube-login', () => {
  setupYoutubeAdblockSession();
  if (ytLoginWindow && !ytLoginWindow.isDestroyed()) {
    ytLoginWindow.focus();
    return;
  }
  ytLoginWindow = new BrowserWindow({
    width: 520,
    height: 700,
    autoHideMenuBar: true,
    backgroundColor: '#0f0f12',
    title: 'YouTube Sign-In — MajerPlayer',
    webPreferences: {
      partition: 'persist:majer-youtube',
      nodeIntegration: false,
      contextIsolation: true
    }
  });
  ytLoginWindow.loadURL('https://accounts.google.com/ServiceLogin?continue=https://www.youtube.com');
  ytLoginWindow.webContents.on('did-navigate', async (_ev, navUrl) => {
    if (navUrl.startsWith('https://www.youtube.com') || navUrl.startsWith('https://m.youtube.com')) {
      const info = await getYoutubeSessionInfo();
      if (info.signedIn && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('youtube-login-updated', { signedIn: true });
      }
    }
  });
  ytLoginWindow.on('closed', async () => {
    ytLoginWindow = null;
    const info = await getYoutubeSessionInfo();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('youtube-login-updated', { signedIn: info.signedIn });
    }
  });
});

ipcMain.handle('get-desktop-source-id', async () => {
  try {
    const sources = await desktopCapturer.getSources({ types: ['screen'] });
    return sources && sources.length > 0 ? sources[0].id : null;
  } catch (err) {
    console.warn('desktopCapturer error:', err);
    return null;
  }
});

function setWindowsDefaultAudioOutput(cleanLabel) {
  return new Promise((resolve) => {
    const psScript = `
$target = ($env:MP_TARGET_AUDIO_LABEL + '').Trim()
if ([string]::IsNullOrWhiteSpace($target)) { Write-Output '{"ok":false}'; exit 0 }
$renderKey = 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\MMDevices\\Audio\\Render'
if (-not (Test-Path $renderKey)) { Write-Output '{"ok":false}'; exit 0 }
$candidates = @()
Get-ChildItem -Path $renderKey -ErrorAction SilentlyContinue | ForEach-Object {
  $dev = Get-ItemProperty -Path $_.PSPath -ErrorAction SilentlyContinue
  if ($dev.DeviceState -ne 1) { return }
  $propsPath = Join-Path $_.PSPath 'Properties'
  if (-not (Test-Path $propsPath)) { return }
  $props = Get-ItemProperty -Path $propsPath -ErrorAction SilentlyContinue
  $desc = ($props.'{a45c254e-df1c-4efd-8020-67d146a850e0},14' + '').Trim()
  $iface = ($props.'{b3f8fa53-0004-438e-9003-51a46e139bfc},6' + '').Trim()
  $fullName = if ($desc -and $iface) { "$desc ($iface)" } elseif ($desc) { $desc } else { $iface }
  if (-not $fullName) { return }
  $guid = $_.PSChildName
  $score = 0
  if ($fullName.Equals($target, [System.StringComparison]::OrdinalIgnoreCase)) { $score = 100 }
  elseif ($desc.Equals($target, [System.StringComparison]::OrdinalIgnoreCase)) { $score = 90 }
  elseif ($fullName.IndexOf($target, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) { $score = 70 }
  elseif ($target.IndexOf($fullName, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) { $score = 60 }
  elseif ($desc -and $target.IndexOf($desc, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) { $score = 50 }
  if ($score -gt 0) {
    $candidates += [PSCustomObject]@{ Id = "{0.0.0.00000000}.$guid"; Name = $fullName; Score = $score }
  }
}
$best = $candidates | Sort-Object -Property Score -Descending | Select-Object -First 1
if (-not $best) { Write-Output '{"ok":false,"reason":"not-found"}'; exit 0 }
$code = @"
using System;
using System.Runtime.InteropServices;
namespace MajerAudio {
  [ComImport, Guid("870AF99C-171D-4F9E-AF0D-E63DF40C2BC9")]
  public class PolicyConfigClient {}
  [Guid("F8679F50-850A-41CF-9C72-430F290290C8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IPolicyConfig {
    [PreserveSig] int GetMixFormat(string a, IntPtr b);
    [PreserveSig] int GetDeviceFormat(string a, bool b, IntPtr c);
    [PreserveSig] int ResetDeviceFormat(string a);
    [PreserveSig] int SetDeviceFormat(string a, IntPtr b, IntPtr c);
    [PreserveSig] int GetProcessingPeriod(string a, bool b, IntPtr c, IntPtr d);
    [PreserveSig] int SetProcessingPeriod(string a, IntPtr b);
    [PreserveSig] int GetShareMode(string a, IntPtr b);
    [PreserveSig] int SetShareMode(string a, IntPtr b);
    [PreserveSig] int GetPropertyValue(string a, bool b, IntPtr c, IntPtr d);
    [PreserveSig] int SetPropertyValue(string a, bool b, IntPtr c, IntPtr d);
    [PreserveSig] int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string wszDeviceId, int role);
    [PreserveSig] int SetEndpointVisibility(string a, bool b);
  }
  public static class Switcher {
    public static void SetDefault(string id) {
      var client = (IPolicyConfig)new PolicyConfigClient();
      client.SetDefaultEndpoint(id, 0);
      client.SetDefaultEndpoint(id, 1);
      client.SetDefaultEndpoint(id, 2);
    }
  }
}
"@
Add-Type -TypeDefinition $code -ErrorAction Stop
[MajerAudio.Switcher]::SetDefault($best.Id)
Write-Output ("{""ok"":true,""name"":" + (ConvertTo-Json $best.Name -Compress) + "}")
`;
    const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { env: { ...process.env, MP_TARGET_AUDIO_LABEL: cleanLabel }, timeout: 6000 },
      (err, stdout) => {
        if (err) {
          resolve({ ok: false, systemChanged: false });
          return;
        }
        try {
          const parsed = JSON.parse(String(stdout || '').trim().split('\n').pop() || '{}');
          resolve({ ok: Boolean(parsed.ok), systemChanged: Boolean(parsed.ok), matchedName: parsed.name || cleanLabel });
        } catch {
          resolve({ ok: false, systemChanged: false });
        }
      }
    );
  });
}

ipcMain.handle('set-system-default-audio-output', async (_event, payload) => {
  const rawLabel = String(payload?.label || '').trim();
  const cleanLabel = rawLabel.replace(/^(Default|Communications)\s*-\s*/i, '').trim();
  if (!cleanLabel || /^System Default Output$/i.test(cleanLabel)) {
    return { ok: true, systemChanged: false };
  }
  if (process.platform === 'win32') {
    return setWindowsDefaultAudioOutput(cleanLabel);
  }
  if (process.platform === 'darwin') {
    return new Promise((resolve) => {
      execFile('SwitchAudioSource', ['-s', cleanLabel, '-t', 'output'], { timeout: 3000 }, (err) => {
        resolve({ ok: !err, systemChanged: !err, matchedName: cleanLabel });
      });
    });
  }
  return { ok: false, systemChanged: false };
});

// ===== Native Zero-Dependency Discord Rich Presence (IPC Socket) =====
const DISCORD_OP_HANDSHAKE = 0;
const DISCORD_OP_FRAME = 1;
const DISCORD_OP_CLOSE = 2;
const DISCORD_OP_PING = 3;
const DISCORD_OP_PONG = 4;

const discordRpc = {
  enabled: true,
  clientId: String(process.env.MAJERPLAYER_DISCORD_CLIENT_ID || process.env.DISCORD_CLIENT_ID || '').trim(),
  socket: null,
  ready: false,
  connecting: false,
  status: 'needs-client-id',
  message: 'Enter your Discord Application ID in Customize',
  username: '',
  rxBuffer: Buffer.alloc(0),
  lastPresencePayload: null,
  lastSentSig: '',
  lastSentAt: 0,
  lastPositionSent: 0,
  retryTimer: null,
  debounceTimer: null,
  fallbackAttemptedForSig: ''
};

function clipRpcText(val, maxLen = 128) {
  const s = String(val || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  if (s.length === 1) return `${s}\u200B`;
  return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s;
}

function encodeDiscordPacket(op, data) {
  const jsonBuf = Buffer.from(JSON.stringify(data), 'utf8');
  const header = Buffer.alloc(8);
  header.writeInt32LE(op, 0);
  header.writeInt32LE(jsonBuf.length, 4);
  return Buffer.concat([header, jsonBuf]);
}

function getDiscordStatusSnapshot() {
  return {
    enabled: discordRpc.enabled,
    hasClientId: /^\d{17,22}$/.test(discordRpc.clientId),
    status: discordRpc.status,
    message: discordRpc.message,
    username: discordRpc.username
  };
}

function emitDiscordStatusToWindow() {
  if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents) {
    try {
      mainWindow.webContents.send('discord-rpc-status', getDiscordStatusSnapshot());
    } catch {}
  }
}

function setDiscordRpcState(status, message, username = discordRpc.username) {
  const changed = discordRpc.status !== status || discordRpc.message !== message || discordRpc.username !== username;
  discordRpc.status = status;
  discordRpc.message = message;
  discordRpc.username = username;
  if (changed) emitDiscordStatusToWindow();
}

function getDiscordIpcCandidates() {
  const candidates = [];
  if (process.platform === 'win32') {
    for (let i = 0; i < 10; i++) candidates.push(`\\\\?\\pipe\\discord-ipc-${i}`);
    return candidates;
  }
  const bases = [
    process.env.XDG_RUNTIME_DIR,
    process.env.TMPDIR,
    process.env.TMP,
    process.env.TEMP,
    '/tmp'
  ].filter(Boolean);
  const dirs = [];
  for (const b of bases) {
    if (!dirs.includes(b)) dirs.push(b);
    const flatpak = path.join(b, 'app', 'com.discordapp.Discord');
    const snap = path.join(b, 'snap.discord');
    if (!dirs.includes(flatpak)) dirs.push(flatpak);
    if (!dirs.includes(snap)) dirs.push(snap);
  }
  for (let i = 0; i < 10; i++) {
    for (const d of dirs) candidates.push(path.join(d, `discord-ipc-${i}`));
  }
  return candidates;
}

function destroyDiscordSocket() {
  discordRpc.ready = false;
  discordRpc.connecting = false;
  discordRpc.rxBuffer = Buffer.alloc(0);
  if (discordRpc.socket) {
    try { discordRpc.socket.removeAllListeners(); } catch {}
    try { discordRpc.socket.destroy(); } catch {}
    discordRpc.socket = null;
  }
}

function scheduleDiscordReconnect() {
  if (discordRpc.retryTimer) return;
  if (!discordRpc.enabled || !/^\d{17,22}$/.test(discordRpc.clientId)) return;
  if (discordRpc.status === 'invalid-client-id') return;
  discordRpc.retryTimer = setTimeout(() => {
    discordRpc.retryTimer = null;
    if (discordRpc.enabled && !discordRpc.ready && !discordRpc.connecting) {
      connectDiscordRpc();
    }
  }, 8000);
}

function buildDiscordActivity(payload, stripped = false) {
  if (!payload || (!payload.title && !payload.videoId)) return null;
  const title = clipRpcText(payload.title || 'YouTube Track', 128) || 'MajerPlayer';
  const artistBase = clipRpcText(payload.artist || 'YouTube', 96) || 'YouTube';
  const isPlaying = Boolean(payload.isPlaying);
  const videoMode = Boolean(payload.videoMode);
  const statusSuffix = !isPlaying ? ' · Paused' : '';
  const stateText = clipRpcText(`${artistBase}${statusSuffix}`, 128);
  const videoId = String(payload.videoId || '').trim();
  const hasYtId = /^[a-zA-Z0-9_-]{11}$/.test(videoId);
  const duration = Number(payload.duration) || 0;
  const currentTime = Math.max(0, Number(payload.currentTime) || 0);

  const activity = {
    details: title,
    state: stateText,
    instance: false
  };

  if (!stripped) {
    activity.type = videoMode ? 3 : 2;
  }

  if (isPlaying && duration > 0) {
    const nowSec = Math.floor(Date.now() / 1000);
    const clampedPos = Math.min(duration, currentTime);
    activity.timestamps = {
      start: nowSec - Math.floor(clampedPos),
      end: nowSec + Math.max(1, Math.floor(duration - clampedPos))
    };
  }

  if (hasYtId) {
    activity.assets = {
      large_image: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      large_text: clipRpcText(`${title} — ${artistBase}`, 128)
    };
    if (!stripped) {
      activity.buttons = [
        { label: 'Listen on YouTube', url: `https://www.youtube.com/watch?v=${videoId}` }
      ];
    }
  } else {
    activity.assets = {
      large_text: 'MajerPlayer Ambient Studio'
    };
  }

  return activity;
}

function sendDiscordActivityNow(payload, stripped = false) {
  if (!discordRpc.ready || !discordRpc.socket || discordRpc.socket.destroyed) return;
  const activity = discordRpc.enabled ? buildDiscordActivity(payload, stripped) : null;
  const args = activity ? { pid: process.pid, activity } : { pid: process.pid };
  const frame = {
    cmd: 'SET_ACTIVITY',
    args,
    nonce: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`
  };
  try {
    discordRpc.socket.write(encodeDiscordPacket(DISCORD_OP_FRAME, frame));
    discordRpc.lastSentAt = Date.now();
    discordRpc.lastPositionSent = Math.max(0, Number(payload?.currentTime) || 0);
  } catch {
    destroyDiscordSocket();
    scheduleDiscordReconnect();
  }
}

function handleDiscordIncomingPacket(op, data) {
  if (op === DISCORD_OP_PING) {
    if (discordRpc.socket && !discordRpc.socket.destroyed) {
      try { discordRpc.socket.write(encodeDiscordPacket(DISCORD_OP_PONG, data || {})); } catch {}
    }
    return;
  }
  if (op === DISCORD_OP_CLOSE) {
    const code = Number(data?.code || 0);
    destroyDiscordSocket();
    if (code === 4000 || code === 4004) {
      setDiscordRpcState('invalid-client-id', 'Invalid Discord App ID — check Discord Developer Portal', '');
    } else {
      setDiscordRpcState('discord-not-found', data?.message || 'Discord closed connection — retrying', '');
      scheduleDiscordReconnect();
    }
    return;
  }
  if (op !== DISCORD_OP_FRAME || !data) return;

  if (data.cmd === 'DISPATCH' && data.evt === 'READY') {
    discordRpc.ready = true;
    discordRpc.connecting = false;
    const uname = String(data?.data?.user?.global_name || data?.data?.user?.username || '').trim();
    setDiscordRpcState('connected', uname ? `Connected as ${uname}` : 'Connected to Discord', uname);
    if (discordRpc.lastPresencePayload && discordRpc.enabled) {
      sendDiscordActivityNow(discordRpc.lastPresencePayload, false);
    }
    return;
  }

  if (data.evt === 'ERROR') {
    const code = Number(data?.data?.code || 0);
    const msg = String(data?.data?.message || 'Discord RPC error');
    if (code === 4000 || code === 4004) {
      if (data.cmd === 'SET_ACTIVITY' && discordRpc.lastPresencePayload && discordRpc.fallbackAttemptedForSig !== discordRpc.lastSentSig) {
        discordRpc.fallbackAttemptedForSig = discordRpc.lastSentSig;
        sendDiscordActivityNow(discordRpc.lastPresencePayload, true);
        return;
      }
      if (/client/i.test(msg)) {
        destroyDiscordSocket();
        setDiscordRpcState('invalid-client-id', 'Invalid Discord App ID — check Discord Developer Portal', '');
      }
    }
  }
}

async function connectDiscordRpc() {
  if (discordRpc.connecting || discordRpc.ready) return;
  if (!discordRpc.enabled) {
    setDiscordRpcState('disabled', 'Discord Rich Presence is turned off', '');
    return;
  }
  if (!/^\d{17,22}$/.test(discordRpc.clientId)) {
    setDiscordRpcState('needs-client-id', 'Paste your Discord App ID below to connect', '');
    return;
  }

  discordRpc.connecting = true;
  setDiscordRpcState('connecting', 'Connecting to Discord…', discordRpc.username);
  const candidates = getDiscordIpcCandidates();

  const tryCandidate = (ipcPath) => new Promise((resolve) => {
    let settled = false;
    const sock = net.createConnection(ipcPath);
    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { sock.destroy(); } catch {}
      resolve(null);
    }, 650);

    sock.once('connect', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      resolve(sock);
    });
    sock.once('error', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      try { sock.destroy(); } catch {}
      resolve(null);
    });
  });

  let activeSocket = null;
  for (const ipcPath of candidates) {
    if (!discordRpc.enabled) break;
    activeSocket = await tryCandidate(ipcPath);
    if (activeSocket) break;
  }

  if (!activeSocket) {
    discordRpc.connecting = false;
    if (discordRpc.enabled) {
      setDiscordRpcState('discord-not-found', 'Discord desktop not detected — retrying', '');
      scheduleDiscordReconnect();
    }
    return;
  }

  discordRpc.socket = activeSocket;
  discordRpc.rxBuffer = Buffer.alloc(0);

  activeSocket.on('data', (chunk) => {
    discordRpc.rxBuffer = Buffer.concat([discordRpc.rxBuffer, chunk]);
    while (discordRpc.rxBuffer.length >= 8) {
      const op = discordRpc.rxBuffer.readInt32LE(0);
      const len = discordRpc.rxBuffer.readInt32LE(4);
      if (len < 0 || len > 1024 * 1024) {
        destroyDiscordSocket();
        scheduleDiscordReconnect();
        return;
      }
      if (discordRpc.rxBuffer.length < 8 + len) break;
      const bodyStr = discordRpc.rxBuffer.slice(8, 8 + len).toString('utf8');
      discordRpc.rxBuffer = discordRpc.rxBuffer.slice(8 + len);
      try {
        handleDiscordIncomingPacket(op, JSON.parse(bodyStr));
      } catch {}
    }
  });

  activeSocket.on('close', () => {
    const wasInvalid = discordRpc.status === 'invalid-client-id';
    destroyDiscordSocket();
    if (discordRpc.enabled && !wasInvalid) {
      setDiscordRpcState('discord-not-found', 'Disconnected from Discord — retrying', '');
      scheduleDiscordReconnect();
    }
  });

  activeSocket.on('error', () => {
    destroyDiscordSocket();
    if (discordRpc.enabled) scheduleDiscordReconnect();
  });

  try {
    activeSocket.write(encodeDiscordPacket(DISCORD_OP_HANDSHAKE, { v: 1, client_id: discordRpc.clientId }));
  } catch {
    destroyDiscordSocket();
    scheduleDiscordReconnect();
  }
}

function clearDiscordPresence() {
  discordRpc.lastPresencePayload = null;
  discordRpc.lastSentSig = '';
  if (discordRpc.debounceTimer) {
    clearTimeout(discordRpc.debounceTimer);
    discordRpc.debounceTimer = null;
  }
  if (discordRpc.ready && discordRpc.socket && !discordRpc.socket.destroyed) {
    try {
      discordRpc.socket.write(encodeDiscordPacket(DISCORD_OP_FRAME, {
        cmd: 'SET_ACTIVITY',
        args: { pid: process.pid },
        nonce: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}`
      }));
    } catch {}
  }
}

function updateDiscordPresence(payload) {
  const nextEnabled = payload?.enabled !== false;
  const incomingClientId = typeof payload?.clientId === 'string'
    ? payload.clientId.trim()
    : discordRpc.clientId;
  const resolvedClientId = incomingClientId || String(process.env.MAJERPLAYER_DISCORD_CLIENT_ID || process.env.DISCORD_CLIENT_ID || '').trim();
  const clientIdChanged = resolvedClientId !== discordRpc.clientId;
  const enabledChanged = nextEnabled !== discordRpc.enabled;

  discordRpc.enabled = nextEnabled;
  discordRpc.clientId = resolvedClientId;
  discordRpc.lastPresencePayload = payload || null;

  if (!discordRpc.enabled) {
    if (discordRpc.retryTimer) {
      clearTimeout(discordRpc.retryTimer);
      discordRpc.retryTimer = null;
    }
    clearDiscordPresence();
    destroyDiscordSocket();
    setDiscordRpcState('disabled', 'Discord Rich Presence is turned off', '');
    return;
  }

  if (!/^\d{17,22}$/.test(discordRpc.clientId)) {
    clearDiscordPresence();
    destroyDiscordSocket();
    setDiscordRpcState('needs-client-id', 'Paste your Discord App ID below to connect', '');
    return;
  }

  if (clientIdChanged || enabledChanged || (!discordRpc.ready && !discordRpc.connecting)) {
    if (clientIdChanged) {
      if (discordRpc.retryTimer) {
        clearTimeout(discordRpc.retryTimer);
        discordRpc.retryTimer = null;
      }
      destroyDiscordSocket();
      discordRpc.lastSentSig = '';
    }
    connectDiscordRpc();
    return;
  }

  if (!discordRpc.ready) return;

  const sig = JSON.stringify([
    discordRpc.clientId,
    payload?.videoId || '',
    payload?.title || '',
    payload?.artist || '',
    Boolean(payload?.isPlaying),
    Boolean(payload?.videoMode),
    Math.floor(Number(payload?.duration) || 0)
  ]);

  const curPos = Math.max(0, Number(payload?.currentTime) || 0);
  const elapsedSec = (Date.now() - discordRpc.lastSentAt) / 1000;
  const seekJumped = Boolean(payload?.isPlaying) && (Number(payload?.duration) || 0) > 0 &&
    Math.abs((curPos - discordRpc.lastPositionSent) - elapsedSec) > 3.2;

  if (sig === discordRpc.lastSentSig && !seekJumped && !payload?.force) {
    return;
  }

  discordRpc.lastSentSig = sig;
  discordRpc.fallbackAttemptedForSig = '';

  const msSinceSent = Date.now() - discordRpc.lastSentAt;
  if (discordRpc.debounceTimer) clearTimeout(discordRpc.debounceTimer);
  if (msSinceSent >= 900) {
    sendDiscordActivityNow(payload, false);
  } else {
    discordRpc.debounceTimer = setTimeout(() => {
      discordRpc.debounceTimer = null;
      if (discordRpc.lastPresencePayload && discordRpc.enabled) {
        sendDiscordActivityNow(discordRpc.lastPresencePayload, false);
      }
    }, Math.max(150, 950 - msSinceSent));
  }
}

ipcMain.on('discord-rpc-update', (_event, payload) => {
  updateDiscordPresence(payload || {});
});

ipcMain.on('discord-rpc-clear', () => {
  clearDiscordPresence();
});

ipcMain.handle('discord-rpc-get-status', () => getDiscordStatusSnapshot());

ipcMain.on('open-external-url', (_event, rawUrl) => {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      shell.openExternal(parsed.toString()).catch(() => {});
    }
  } catch {}
});

function sendGlobalMediaAction(action) {
  if (!mainWindow || mainWindow.isDestroyed() || !mainWindow.webContents) return;
  try {
    mainWindow.webContents.send('global-media-control', { action });
  } catch {}
}

function registerGlobalMediaShortcuts() {
  if (!globalShortcut) return;
  const bindings = [
    ['MediaPlayPause', 'togglePlay'],
    ['MediaNextTrack', 'next'],
    ['MediaPreviousTrack', 'prev'],
    ['MediaStop', 'pause']
  ];
  for (const [accelerator, action] of bindings) {
    try {
      const ok = globalShortcut.register(accelerator, () => sendGlobalMediaAction(action));
      if (!ok) {
        console.warn(`Global shortcut ${accelerator} is currently claimed by another app.`);
      }
    } catch (err) {
      console.warn(`Failed to register global shortcut ${accelerator}:`, err?.message || err);
    }
  }
}

app.whenReady().then(async () => {
  setupYoutubeAdblockSession();
  if (session && session.defaultSession && typeof session.defaultSession.setDisplayMediaRequestHandler === 'function') {
    session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
      try {
        const sources = await desktopCapturer.getSources({ types: ['screen'] });
        callback({ video: sources[0], audio: 'loopback' });
      } catch {
        callback({});
      }
    });
  }

  const { port } = await startServer();
  createWindow(port);
  registerGlobalMediaShortcuts();
});

app.on('will-quit', () => {
  try {
    if (globalShortcut) globalShortcut.unregisterAll();
  } catch {}
});

app.on('before-quit', () => {
  clearDiscordPresence();
  destroyDiscordSocket();
});

app.on('window-all-closed', () => {
  clearDiscordPresence();
  if (process.platform !== 'darwin') app.quit();
});
