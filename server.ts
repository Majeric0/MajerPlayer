import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import net from 'net';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string; status?: string } };
    if (parsed?.error?.status === 'RESOURCE_EXHAUSTED') {
      return 'Gemini quota/rate limit reached — wait a moment and try again, or tap Listen Live.';
    }
    if (parsed?.error?.message) return parsed.error.message;
  } catch {
    // Plain text error
  }
  return raw;
}

interface LyricLine {
  time: number;
  text: string;
  translation?: string;
}

interface GroundingSource {
  title: string;
  uri: string;
}

function extractGroundingSources(response: unknown): GroundingSource[] {
  const res = response as {
    candidates?: Array<{
      groundingMetadata?: {
        groundingChunks?: Array<{
          web?: { uri?: string; title?: string };
        }>;
      };
    }>;
  };
  const chunks = res?.candidates?.[0]?.groundingMetadata?.groundingChunks;
  if (!Array.isArray(chunks)) return [];
  const seen = new Set<string>();
  const sources: GroundingSource[] = [];
  for (const chunk of chunks) {
    const uri = chunk?.web?.uri;
    if (!uri || seen.has(uri)) continue;
    seen.add(uri);
    sources.push({
      uri,
      title: chunk?.web?.title || uri,
    });
  }
  return sources.slice(0, 5);
}

function languageFocusPrompt(languageHint?: string): string {
  if (languageHint === 'balkan') {
    return (
      'The user expects Balkan music (Bosnian, Serbian, Croatian, or Montenegrin). ' +
      'Pay special attention to Bosnian/Croatian/Serbian vocabulary, slang, ekavica and ijekavica variants, ' +
      'and preserve exact Latin diacritics (č, ć, ž, š, đ). Keep lyrics in Latin script unless originally Cyrillic.'
    );
  }
  if (languageHint === 'en') {
    return 'Primary expected language is English, unless the vocals or track are clearly in another language.';
  }
  return (
    'Detect the exact language automatically. Full support includes Bosnian, Serbian, Croatian (preserving č, ć, ž, š, đ), ' +
    'English, German, Spanish, French, Turkish, Arabic, Russian, Japanese, Korean, and mixed-language lyrics.'
  );
}

function parseTimestampedTranscript(rawText: string, offsetSec: number): LyricLine[] {
  const trimmed = rawText.trim();
  if (!trimmed || /^\[?INSTRUMENTAL\]?$/i.test(trimmed)) {
    return [];
  }

  const lines: LyricLine[] = [];
  const rows = trimmed.split('\n').map((r) => r.trim()).filter(Boolean);
  let fallbackOffset = 0;

  for (const row of rows) {
    if (/^\[?INSTRUMENTAL\]?$/i.test(row)) continue;
    const match = row.match(/^\[(\d{1,2}):(\d{2})(?:\.\d+)?\]\s*(.+)$/);
    if (match) {
      const mins = parseInt(match[1], 10);
      const secs = parseInt(match[2], 10);
      const text = match[3].trim();
      if (text) {
        lines.push({
          time: Math.max(0, Math.round(offsetSec + mins * 60 + secs)),
          text,
        });
      }
    } else {
      const cleaned = row.replace(/^[-•*]\s*/, '').trim();
      if (cleaned) {
        lines.push({
          time: Math.max(0, Math.round(offsetSec + fallbackOffset)),
          text: cleaned,
        });
        fallbackOffset += 2.5;
      }
    }
  }
  return lines;
}

async function translateLinesBatch(
  ai: GoogleGenAI,
  lines: LyricLine[],
  targetLanguage = 'English'
): Promise<LyricLine[]> {
  if (lines.length === 0) return lines;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents:
      `Translate each numbered song lyric line naturally into ${targetLanguage}, preserving poetic meaning ` +
      `and Balkan/international slang nuance. Return an array with the exact same length (${lines.length}) ` +
      `in the same order.\n\n` +
      lines.map((l, idx) => `${idx + 1}. ${l.text}`).join('\n'),
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          translations: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: ['translations'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as { translations?: string[] };
  const translations = Array.isArray(parsed.translations) ? parsed.translations : [];
  return lines.map((line, i) => ({
    ...line,
    translation: translations[i] || line.translation || '',
  }));
}

function extractYoutubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const u = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    if (u.hostname.includes('youtu.be')) {
      const id = u.pathname.replace(/^\/+/, '').split('/')[0];
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (u.hostname.includes('youtube.com')) {
      const v = u.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = u.pathname.split('/').filter(Boolean);
      const embedIdx = parts.findIndex((p) => p === 'embed' || p === 'shorts' || p === 'live');
      if (embedIdx >= 0 && parts[embedIdx + 1] && /^[a-zA-Z0-9_-]{11}$/.test(parts[embedIdx + 1])) {
        return parts[embedIdx + 1];
      }
    }
  } catch {
    // Not a URL
  }
  return null;
}

function parseDurationTextToSec(text?: string): number {
  if (!text) return 210;
  const parts = text
    .trim()
    .split(':')
    .map((p) => parseInt(p, 10))
    .filter((n) => !Number.isNaN(n));
  if (parts.length === 2) return Math.max(15, parts[0] * 60 + parts[1]);
  if (parts.length === 3) return Math.max(15, parts[0] * 3600 + parts[1] * 60 + parts[2]);
  return 210;
}

function extractBalancedJson(html: string, marker: string): unknown {
  const idx = html.indexOf(marker);
  if (idx < 0) return null;
  const braceStart = html.indexOf('{', idx + marker.length);
  if (braceStart < 0) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = braceStart; i < html.length; i++) {
    const ch = html[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(braceStart, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

interface YoutubeTrackSummary {
  videoId: string;
  title: string;
  artist: string;
  duration: number;
  durationText: string;
  thumbnail: string;
}

function cleanTrackTitleAndArtist(rawTitle: string, channelName: string): { title: string; artist: string } {
  const cleanChannel = channelName.replace(/\s*-\s*Topic$/i, '').trim() || 'YouTube';
  const sepIdx = rawTitle.indexOf(' - ');
  if (sepIdx > 1 && sepIdx < rawTitle.length - 3) {
    const left = rawTitle.slice(0, sepIdx).trim();
    const right = rawTitle.slice(sepIdx + 3).trim();
    if (left.length <= 42 && right.length >= 2) {
      return { artist: left, title: right };
    }
  }
  return { title: rawTitle.trim(), artist: cleanChannel };
}

function isAdRendererNode(node: Record<string, unknown>): boolean {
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

function readYoutubeRuns(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const obj = node as { simpleText?: string; runs?: Array<{ text?: string }>; content?: string };
  if (typeof obj.simpleText === 'string') return obj.simpleText;
  if (Array.isArray(obj.runs)) return obj.runs.map((r) => r.text || '').join('');
  if (typeof obj.content === 'string') return obj.content;
  return '';
}

function extractLockupDuration(lockup: Record<string, unknown>): string {
  try {
    const contentImage = lockup.contentImage as {
      thumbnailViewModel?: {
        overlays?: Array<{
          thumbnailBottomOverlayViewModel?: {
            badges?: Array<{ thumbnailBadgeViewModel?: { text?: string } }>;
          };
          thumbnailOverlayBadgeViewModel?: {
            thumbnailBadges?: Array<{ thumbnailBadgeViewModel?: { text?: string } }>;
          };
        }>;
      };
    };
    const overlays = contentImage?.thumbnailViewModel?.overlays || [];
    for (const ov of overlays) {
      const badges =
        ov?.thumbnailBottomOverlayViewModel?.badges ||
        ov?.thumbnailOverlayBadgeViewModel?.thumbnailBadges ||
        [];
      for (const b of badges) {
        const txt = b?.thumbnailBadgeViewModel?.text;
        if (typeof txt === 'string' && /\d+:\d+/.test(txt)) return txt.trim();
      }
    }
  } catch {
    // ignore
  }
  return '';
}

function extractYoutubeItemFromNode(node: unknown): YoutubeTrackSummary | null {
  if (!node || typeof node !== 'object' || Array.isArray(node)) return null;
  const obj = node as Record<string, unknown>;
  if (isAdRendererNode(obj)) return null;

  const vr = (obj.videoRenderer ||
    obj.compactVideoRenderer ||
    obj.playlistPanelVideoRenderer ||
    obj.gridVideoRenderer) as Record<string, unknown> | undefined;
  if (vr && typeof vr === 'object' && typeof vr.videoId === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(vr.videoId)) {
    const rawTitle = readYoutubeRuns(vr.title);
    if (!rawTitle) return null;
    const rawArtist =
      readYoutubeRuns(vr.ownerText) ||
      readYoutubeRuns(vr.longBylineText) ||
      readYoutubeRuns(vr.shortBylineText) ||
      'YouTube';
    const durText = readYoutubeRuns(vr.lengthText);
    if (!durText && /LIVE/i.test(rawArtist)) return null;
    const parsed = cleanTrackTitleAndArtist(rawTitle, rawArtist);
    return {
      videoId: vr.videoId,
      title: parsed.title,
      artist: parsed.artist,
      duration: parseDurationTextToSec(durText),
      durationText: durText || '3:30',
      thumbnail: `https://i.ytimg.com/vi/${vr.videoId}/hqdefault.jpg`
    };
  }

  const lockup = obj.lockupViewModel as Record<string, unknown> | undefined;
  if (
    lockup &&
    typeof lockup === 'object' &&
    typeof lockup.contentId === 'string' &&
    /^[a-zA-Z0-9_-]{11}$/.test(lockup.contentId) &&
    (!lockup.contentType || lockup.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO')
  ) {
    const meta = lockup.metadata as
      | {
          lockupMetadataViewModel?: {
            title?: { content?: string };
            metadata?: {
              contentMetadataViewModel?: {
                metadataRows?: Array<{ metadataParts?: Array<{ text?: { content?: string } }> }>;
              };
            };
          };
        }
      | undefined;
    const rawTitle = meta?.lockupMetadataViewModel?.title?.content || '';
    if (!rawTitle) return null;
    const rawArtist =
      meta?.lockupMetadataViewModel?.metadata?.contentMetadataViewModel?.metadataRows?.[0]
        ?.metadataParts?.[0]?.text?.content || 'YouTube';
    const durText = extractLockupDuration(lockup);
    const parsed = cleanTrackTitleAndArtist(rawTitle, rawArtist);
    return {
      videoId: lockup.contentId,
      title: parsed.title,
      artist: parsed.artist,
      duration: parseDurationTextToSec(durText),
      durationText: durText || '3:30',
      thumbnail: `https://i.ytimg.com/vi/${lockup.contentId}/hqdefault.jpg`
    };
  }

  return null;
}

function collectYoutubeRenderers(root: unknown, limit = 16): YoutubeTrackSummary[] {
  const seen = new Set<string>();
  const out: YoutubeTrackSummary[] = [];

  const stack: unknown[] = [root];
  while (stack.length > 0 && out.length < limit) {
    const node = stack.pop();
    if (!node || typeof node !== 'object') continue;
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) stack.push(node[i]);
      continue;
    }

    const obj = node as Record<string, unknown>;
    if (isAdRendererNode(obj)) continue;

    const extracted = extractYoutubeItemFromNode(obj);
    if (extracted) {
      if (!seen.has(extracted.videoId)) {
        seen.add(extracted.videoId);
        out.push(extracted);
      }
      continue;
    }

    const vals = Object.values(obj);
    for (let i = vals.length - 1; i >= 0; i--) {
      const val = vals[i];
      if (val && typeof val === 'object') stack.push(val);
    }
  }

  return out;
}

function extractWatchQueue(initialData: unknown, currentVideoId: string, limit = 16): YoutubeTrackSummary[] {
  const results: YoutubeTrackSummary[] = [];
  const seen = new Set<string>();
  const pushUnique = (item: YoutubeTrackSummary | null) => {
    if (!item || !item.videoId || item.videoId === currentVideoId || seen.has(item.videoId)) return;
    seen.add(item.videoId);
    results.push(item);
  };

  const watchNext = (initialData as Record<string, any>)?.contents?.twoColumnWatchNextResults;
  const playlistContents = watchNext?.playlist?.playlist?.contents;
  if (Array.isArray(playlistContents) && playlistContents.length > 0) {
    const curIdx = playlistContents.findIndex(
      (c: any) => c?.playlistPanelVideoRenderer?.videoId === currentVideoId
    );
    const ordered =
      curIdx >= 0
        ? [...playlistContents.slice(curIdx + 1), ...playlistContents.slice(0, curIdx)]
        : playlistContents;
    for (const entry of ordered) {
      pushUnique(extractYoutubeItemFromNode(entry));
      if (results.length >= limit) return results;
    }
  }

  const secondary = watchNext?.secondaryResults?.secondaryResults?.results;
  if (Array.isArray(secondary) && secondary.length > 0) {
    for (const entry of secondary) {
      if (!entry || typeof entry !== 'object' || isAdRendererNode(entry) || entry.reelShelfRenderer) continue;
      const direct = extractYoutubeItemFromNode(entry);
      if (direct) {
        pushUnique(direct);
      } else if (Array.isArray(entry.itemSectionRenderer?.contents)) {
        for (const sub of entry.itemSectionRenderer.contents) {
          pushUnique(extractYoutubeItemFromNode(sub));
          if (results.length >= limit) break;
        }
      }
      if (results.length >= limit) return results;
    }
  }

  if (results.length > 0) return results.slice(0, limit);
  return collectYoutubeRenderers(initialData, limit + 4)
    .filter((item) => item.videoId !== currentVideoId)
    .slice(0, limit);
}

const ytHeaders = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9'
};

const htmlCache = new Map<string, { expiresAt: number; text: string }>();
const htmlInflight = new Map<string, Promise<string>>();
const imgCache = new Map<string, { expiresAt: number; contentType: string; body: Buffer }>();

function pruneMap<K, V>(map: Map<K, V>, maxEntries: number) {
  while (map.size > maxEntries) {
    const firstKey = map.keys().next().value;
    if (firstKey === undefined) break;
    map.delete(firstKey);
  }
}

async function fetchYoutubeHtml(url: string, ttlMs = 120_000): Promise<string> {
  const now = Date.now();
  const cached = htmlCache.get(url);
  if (cached && cached.expiresAt > now) return cached.text;

  const inflight = htmlInflight.get(url);
  if (inflight) return inflight;

  const task = (async () => {
    const res = await fetch(url, { headers: ytHeaders });
    if (!res.ok) throw new Error(`YouTube HTTP ${res.status}`);
    const text = await res.text();
    htmlCache.set(url, { expiresAt: Date.now() + ttlMs, text });
    pruneMap(htmlCache, 64);
    return text;
  })();

  htmlInflight.set(url, task);
  try {
    return await task;
  } finally {
    htmlInflight.delete(url);
  }
}

async function fetchCachedBinary(url: string, ttlMs = 900_000): Promise<{ status: number; contentType: string; body: Buffer }> {
  const now = Date.now();
  const cached = imgCache.get(url);
  if (cached && cached.expiresAt > now) {
    return { status: 200, contentType: cached.contentType, body: cached.body };
  }
  const res = await fetch(url);
  if (!res.ok) {
    return { status: res.status, contentType: '', body: Buffer.alloc(0) };
  }
  const contentType = res.headers.get('content-type') || 'image/jpeg';
  const body = Buffer.from(await res.arrayBuffer());
  imgCache.set(url, { expiresAt: now + ttlMs, contentType, body });
  pruneMap(imgCache, 140);
  return { status: 200, contentType, body };
}

function parseStoryboardFromHtml(html: string, videoId: string) {
  const sbData = extractBalancedJson(html, '"playerStoryboardSpecRenderer":') as { spec?: string } | null;
  const spec = sbData?.spec;
  if (!spec || typeof spec !== 'string') return { available: false };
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

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '20mb' }));

  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // ===== Discord Rich Presence Local IPC (works when server runs on user's desktop) =====
  const DISCORD_OP_HANDSHAKE = 0;
  const DISCORD_OP_FRAME = 1;
  const DISCORD_OP_CLOSE = 2;
  const DISCORD_OP_PING = 3;
  const DISCORD_OP_PONG = 4;

  interface DiscordPresencePayload {
    enabled?: boolean;
    clientId?: string;
    videoId?: string;
    title?: string;
    artist?: string;
    isPlaying?: boolean;
    videoMode?: boolean;
    currentTime?: number;
    duration?: number;
    force?: boolean;
  }

  const discordRpc = {
    enabled: true,
    clientId: String(process.env.MAJERPLAYER_DISCORD_CLIENT_ID || process.env.DISCORD_CLIENT_ID || '').trim(),
    socket: null as net.Socket | null,
    ready: false,
    connecting: false,
    status: 'needs-client-id',
    message: 'Paste your Discord App ID below to connect',
    username: '',
    rxBuffer: Buffer.alloc(0),
    lastPresencePayload: null as DiscordPresencePayload | null,
    lastSentSig: '',
    lastSentAt: 0,
    lastPositionSent: 0,
    retryTimer: null as ReturnType<typeof setTimeout> | null,
    debounceTimer: null as ReturnType<typeof setTimeout> | null,
    fallbackAttemptedForSig: ''
  };

  const clipRpcText = (val: unknown, maxLen = 128): string => {
    const s = String(val || '').replace(/\s+/g, ' ').trim();
    if (!s) return '';
    if (s.length === 1) return `${s}\u200B`;
    return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s;
  };

  const encodeDiscordPacket = (op: number, data: unknown): Buffer => {
    const jsonBuf = Buffer.from(JSON.stringify(data), 'utf8');
    const header = Buffer.alloc(8);
    header.writeInt32LE(op, 0);
    header.writeInt32LE(jsonBuf.length, 4);
    return Buffer.concat([header, jsonBuf]);
  };

  const getDiscordStatusSnapshot = () => ({
    enabled: discordRpc.enabled,
    hasClientId: /^\d{17,22}$/.test(discordRpc.clientId),
    status: discordRpc.status,
    message: discordRpc.message,
    username: discordRpc.username
  });

  const getDiscordIpcCandidates = (): string[] => {
    if (process.platform === 'win32') {
      return Array.from({ length: 10 }, (_, i) => `\\\\?\\pipe\\discord-ipc-${i}`);
    }
    const bases = [process.env.XDG_RUNTIME_DIR, process.env.TMPDIR, process.env.TMP, process.env.TEMP, '/tmp'].filter(
      (b): b is string => Boolean(b)
    );
    const dirs: string[] = [];
    for (const b of bases) {
      if (!dirs.includes(b)) dirs.push(b);
      const flatpak = path.join(b, 'app', 'com.discordapp.Discord');
      const snap = path.join(b, 'snap.discord');
      if (!dirs.includes(flatpak)) dirs.push(flatpak);
      if (!dirs.includes(snap)) dirs.push(snap);
    }
    const out: string[] = [];
    for (let i = 0; i < 10; i++) {
      for (const d of dirs) out.push(path.join(d, `discord-ipc-${i}`));
    }
    return out;
  };

  const destroyDiscordSocket = () => {
    discordRpc.ready = false;
    discordRpc.connecting = false;
    discordRpc.rxBuffer = Buffer.alloc(0);
    if (discordRpc.socket) {
      try { discordRpc.socket.removeAllListeners(); } catch {}
      try { discordRpc.socket.destroy(); } catch {}
      discordRpc.socket = null;
    }
  };

  const buildDiscordActivity = (payload: DiscordPresencePayload | null, stripped = false) => {
    if (!payload || (!payload.title && !payload.videoId)) return null;
    const title = clipRpcText(payload.title || 'YouTube Track', 128) || 'MajerPlayer';
    const artistBase = clipRpcText(payload.artist || 'YouTube', 96) || 'YouTube';
    const isPlaying = Boolean(payload.isPlaying);
    const videoMode = Boolean(payload.videoMode);
    const stateText = clipRpcText(`${artistBase}${!isPlaying ? ' · Paused' : ''}`, 128);
    const videoId = String(payload.videoId || '').trim();
    const hasYtId = /^[a-zA-Z0-9_-]{11}$/.test(videoId);
    const dur = Number(payload.duration) || 0;
    const cur = Math.max(0, Number(payload.currentTime) || 0);

    const activity: Record<string, unknown> = {
      details: title,
      state: stateText,
      instance: false
    };
    if (!stripped) activity.type = videoMode ? 3 : 2;
    if (isPlaying && dur > 0) {
      const nowSec = Math.floor(Date.now() / 1000);
      const clamped = Math.min(dur, cur);
      activity.timestamps = {
        start: nowSec - Math.floor(clamped),
        end: nowSec + Math.max(1, Math.floor(dur - clamped))
      };
    }
    if (hasYtId) {
      activity.assets = {
        large_image: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        large_text: clipRpcText(`${title} — ${artistBase}`, 128)
      };
      if (!stripped) {
        activity.buttons = [{ label: 'Listen on YouTube', url: `https://www.youtube.com/watch?v=${videoId}` }];
      }
    } else {
      activity.assets = { large_text: 'MajerPlayer Ambient Studio' };
    }
    return activity;
  };

  const sendDiscordActivityNow = (payload: DiscordPresencePayload | null, stripped = false) => {
    if (!discordRpc.ready || !discordRpc.socket || discordRpc.socket.destroyed) return;
    const activity = discordRpc.enabled ? buildDiscordActivity(payload, stripped) : null;
    const args = activity ? { pid: process.pid, activity } : { pid: process.pid };
    try {
      discordRpc.socket.write(
        encodeDiscordPacket(DISCORD_OP_FRAME, {
          cmd: 'SET_ACTIVITY',
          args,
          nonce: crypto.randomUUID()
        })
      );
      discordRpc.lastSentAt = Date.now();
      discordRpc.lastPositionSent = Math.max(0, Number(payload?.currentTime) || 0);
    } catch {
      destroyDiscordSocket();
    }
  };

  const scheduleDiscordReconnect = () => {
    if (discordRpc.retryTimer) return;
    if (!discordRpc.enabled || !/^\d{17,22}$/.test(discordRpc.clientId)) return;
    if (discordRpc.status === 'invalid-client-id') return;
    discordRpc.retryTimer = setTimeout(() => {
      discordRpc.retryTimer = null;
      if (discordRpc.enabled && !discordRpc.ready && !discordRpc.connecting) {
        void connectDiscordRpc();
      }
    }, 10000);
  };

  const connectDiscordRpc = async () => {
    if (discordRpc.connecting || discordRpc.ready) return;
    if (!discordRpc.enabled) {
      discordRpc.status = 'disabled';
      discordRpc.message = 'Discord Rich Presence is turned off';
      return;
    }
    if (!/^\d{17,22}$/.test(discordRpc.clientId)) {
      discordRpc.status = 'needs-client-id';
      discordRpc.message = 'Paste your Discord App ID below to connect';
      return;
    }

    discordRpc.connecting = true;
    discordRpc.status = 'connecting';
    discordRpc.message = 'Connecting to local Discord…';

    const tryCandidate = (ipcPath: string) =>
      new Promise<net.Socket | null>((resolve) => {
        let settled = false;
        const sock = net.createConnection(ipcPath);
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          try { sock.destroy(); } catch {}
          resolve(null);
        }, 450);
        sock.once('connect', () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(sock);
        });
        sock.once('error', () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          try { sock.destroy(); } catch {}
          resolve(null);
        });
      });

    let activeSock: net.Socket | null = null;
    for (const p of getDiscordIpcCandidates()) {
      if (!discordRpc.enabled) break;
      activeSock = await tryCandidate(p);
      if (activeSock) break;
    }

    if (!activeSock) {
      discordRpc.connecting = false;
      if (discordRpc.enabled) {
        discordRpc.status = 'discord-not-found';
        discordRpc.message = 'No local Discord client found (use Desktop App if viewing remotely)';
        scheduleDiscordReconnect();
      }
      return;
    }

    discordRpc.socket = activeSock;
    discordRpc.rxBuffer = Buffer.alloc(0);

    activeSock.on('data', (chunk: Buffer) => {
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
        const raw = discordRpc.rxBuffer.subarray(8, 8 + len).toString('utf8');
        discordRpc.rxBuffer = discordRpc.rxBuffer.subarray(8 + len);
        try {
          const msg = JSON.parse(raw) as Record<string, any>;
          if (op === DISCORD_OP_PING && discordRpc.socket && !discordRpc.socket.destroyed) {
            discordRpc.socket.write(encodeDiscordPacket(DISCORD_OP_PONG, msg));
          } else if (op === DISCORD_OP_CLOSE) {
            const code = Number(msg?.code || 0);
            destroyDiscordSocket();
            if (code === 4000 || code === 4004) {
              discordRpc.status = 'invalid-client-id';
              discordRpc.message = 'Invalid Discord App ID — check Discord Developer Portal';
            } else {
              discordRpc.status = 'discord-not-found';
              discordRpc.message = 'Disconnected from Discord — retrying';
              scheduleDiscordReconnect();
            }
          } else if (op === DISCORD_OP_FRAME) {
            if (msg.cmd === 'DISPATCH' && msg.evt === 'READY') {
              discordRpc.ready = true;
              discordRpc.connecting = false;
              const uname = String(msg?.data?.user?.global_name || msg?.data?.user?.username || '').trim();
              discordRpc.username = uname;
              discordRpc.status = 'connected';
              discordRpc.message = uname ? `Connected as ${uname}` : 'Connected to Discord';
              if (discordRpc.lastPresencePayload && discordRpc.enabled) {
                sendDiscordActivityNow(discordRpc.lastPresencePayload, false);
              }
            } else if (msg.evt === 'ERROR') {
              const code = Number(msg?.data?.code || 0);
              const errMsg = String(msg?.data?.message || '');
              if (code === 4000 || code === 4004) {
                if (msg.cmd === 'SET_ACTIVITY' && discordRpc.lastPresencePayload && discordRpc.fallbackAttemptedForSig !== discordRpc.lastSentSig) {
                  discordRpc.fallbackAttemptedForSig = discordRpc.lastSentSig;
                  sendDiscordActivityNow(discordRpc.lastPresencePayload, true);
                } else if (/client/i.test(errMsg)) {
                  destroyDiscordSocket();
                  discordRpc.status = 'invalid-client-id';
                  discordRpc.message = 'Invalid Discord App ID — check Discord Developer Portal';
                }
              }
            }
          }
        } catch {}
      }
    });

    activeSock.on('close', () => {
      const wasInvalid = discordRpc.status === 'invalid-client-id';
      destroyDiscordSocket();
      if (discordRpc.enabled && !wasInvalid) {
        discordRpc.status = 'discord-not-found';
        discordRpc.message = 'Disconnected from Discord — retrying';
        scheduleDiscordReconnect();
      }
    });

    activeSock.on('error', () => {
      destroyDiscordSocket();
      if (discordRpc.enabled) scheduleDiscordReconnect();
    });

    try {
      activeSock.write(encodeDiscordPacket(DISCORD_OP_HANDSHAKE, { v: 1, client_id: discordRpc.clientId }));
    } catch {
      destroyDiscordSocket();
      scheduleDiscordReconnect();
    }
  };

  const clearDiscordPresence = () => {
    discordRpc.lastPresencePayload = null;
    discordRpc.lastSentSig = '';
    if (discordRpc.debounceTimer) {
      clearTimeout(discordRpc.debounceTimer);
      discordRpc.debounceTimer = null;
    }
    if (discordRpc.ready && discordRpc.socket && !discordRpc.socket.destroyed) {
      try {
        discordRpc.socket.write(
          encodeDiscordPacket(DISCORD_OP_FRAME, {
            cmd: 'SET_ACTIVITY',
            args: { pid: process.pid },
            nonce: crypto.randomUUID()
          })
        );
      } catch {}
    }
  };

  app.get('/api/discord-rpc/status', (_req: Request, res: Response) => {
    res.json(getDiscordStatusSnapshot());
  });

  app.post('/api/discord-rpc/clear', (_req: Request, res: Response) => {
    clearDiscordPresence();
    res.json({ ok: true, status: getDiscordStatusSnapshot() });
  });

  app.post('/api/discord-rpc/update', (req: Request, res: Response) => {
    const payload = (req.body || {}) as DiscordPresencePayload;
    const nextEnabled = payload.enabled !== false;
    const incomingId = typeof payload.clientId === 'string' ? payload.clientId.trim() : discordRpc.clientId;
    const resolvedId = incomingId || String(process.env.MAJERPLAYER_DISCORD_CLIENT_ID || process.env.DISCORD_CLIENT_ID || '').trim();
    const clientChanged = resolvedId !== discordRpc.clientId;
    const enabledChanged = nextEnabled !== discordRpc.enabled;

    discordRpc.enabled = nextEnabled;
    discordRpc.clientId = resolvedId;
    discordRpc.lastPresencePayload = payload;

    if (!discordRpc.enabled) {
      if (discordRpc.retryTimer) { clearTimeout(discordRpc.retryTimer); discordRpc.retryTimer = null; }
      clearDiscordPresence();
      destroyDiscordSocket();
      discordRpc.status = 'disabled';
      discordRpc.message = 'Discord Rich Presence is turned off';
      res.json({ ok: true, status: getDiscordStatusSnapshot() });
      return;
    }

    if (!/^\d{17,22}$/.test(discordRpc.clientId)) {
      clearDiscordPresence();
      destroyDiscordSocket();
      discordRpc.status = 'needs-client-id';
      discordRpc.message = 'Paste your Discord App ID below to connect';
      res.json({ ok: true, status: getDiscordStatusSnapshot() });
      return;
    }

    if (clientChanged || enabledChanged || (!discordRpc.ready && !discordRpc.connecting)) {
      if (clientChanged) {
        if (discordRpc.retryTimer) { clearTimeout(discordRpc.retryTimer); discordRpc.retryTimer = null; }
        destroyDiscordSocket();
        discordRpc.lastSentSig = '';
      }
      void connectDiscordRpc();
      res.json({ ok: true, status: getDiscordStatusSnapshot() });
      return;
    }

    if (discordRpc.ready) {
      const sig = JSON.stringify([
        discordRpc.clientId,
        payload.videoId || '',
        payload.title || '',
        payload.artist || '',
        Boolean(payload.isPlaying),
        Boolean(payload.videoMode),
        Math.floor(Number(payload.duration) || 0)
      ]);
      const curPos = Math.max(0, Number(payload.currentTime) || 0);
      const elapsedSec = (Date.now() - discordRpc.lastSentAt) / 1000;
      const seekJumped = Boolean(payload.isPlaying) && (Number(payload.duration) || 0) > 0 &&
        Math.abs((curPos - discordRpc.lastPositionSent) - elapsedSec) > 3.2;

      if (sig !== discordRpc.lastSentSig || seekJumped || payload.force) {
        discordRpc.lastSentSig = sig;
        discordRpc.fallbackAttemptedForSig = '';
        const msSince = Date.now() - discordRpc.lastSentAt;
        if (discordRpc.debounceTimer) clearTimeout(discordRpc.debounceTimer);
        if (msSince >= 900) {
          sendDiscordActivityNow(payload, false);
        } else {
          discordRpc.debounceTimer = setTimeout(() => {
            discordRpc.debounceTimer = null;
            if (discordRpc.lastPresencePayload && discordRpc.enabled) {
              sendDiscordActivityNow(discordRpc.lastPresencePayload, false);
            }
          }, Math.max(150, 950 - msSince));
        }
      }
    }

    res.json({ ok: true, status: getDiscordStatusSnapshot() });
  });

  // 1. Search-Grounded Lyrics Lookup + Timing Alignment
  app.post('/api/ai-lyrics/lookup', async (req: Request, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to enable AI Lyrics.',
      });
      return;
    }

    const {
      title,
      artist = '',
      duration = 200,
      languageHint = 'auto',
      translateToEnglish = false,
    } = req.body as {
      title?: string;
      artist?: string;
      duration?: number;
      languageHint?: string;
      translateToEnglish?: boolean;
    };

    if (!title || !title.trim()) {
      res.status(400).json({ error: 'Track title is required.' });
      return;
    }

    try {
      const searchPrompt = [
        `Find the complete, exact original lyrics for the song "${title.trim()}"${artist ? ` by "${artist.trim()}"` : ''}.`,
        languageFocusPrompt(languageHint),
        'Use Google Search to verify the real lyrics. Do NOT invent or hallucinate lyrics if you cannot find the real song lyrics.',
        'If the song lyrics are not found online or it is an instrumental track, respond strictly with: LYRICS_NOT_FOUND',
        'Otherwise, respond cleanly with the song language on the first line as `LANGUAGE: <name>`, followed by the lyric lines only (no intro commentary, no ads, no chords).',
      ].join('\n');

      const searchResponse = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: searchPrompt,
        config: {
          tools: [{ googleSearch: {} }],
        },
      });

      const rawText = (searchResponse.text ?? '').trim();
      const sources = extractGroundingSources(searchResponse);

      if (!rawText || /LYRICS_NOT_FOUND/i.test(rawText)) {
        res.json({
          found: false,
          source: 'ai-search',
          detectedLanguage: null,
          lines: [],
          sources,
        });
        return;
      }

      const safeDuration = Math.max(45, Math.min(900, Number(duration) || 200));
      const formatPrompt = [
        `Clean and structure these retrieved lyrics for "${title.trim()}" (${safeDuration}s total duration) into timed lyric lines.`,
        translateToEnglish
          ? 'Also provide a natural English translation for every line in the `translation` field (if already English, leave `translation` empty string).'
          : 'Set `translation` to empty string for every line.',
        `Distribute timestamps smoothly from ~6s to ~${Math.max(20, safeDuration - 8)}s proportionally to line density and natural verse/chorus pacing.`,
        'Preserve original spelling and diacritics (č, ć, ž, š, đ).',
        '\nRetrieved text:\n' + rawText,
      ].join('\n');

      const structured = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: formatPrompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              detectedLanguage: { type: Type.STRING },
              lines: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    time: { type: Type.NUMBER },
                    text: { type: Type.STRING },
                    translation: { type: Type.STRING },
                  },
                  required: ['time', 'text'],
                },
              },
            },
            required: ['detectedLanguage', 'lines'],
          },
        },
      });

      const parsed = JSON.parse((structured.text ?? '{}').trim()) as {
        detectedLanguage?: string;
        lines?: LyricLine[];
      };

      const lines = (Array.isArray(parsed.lines) ? parsed.lines : [])
        .filter((l) => l && typeof l.text === 'string' && l.text.trim())
        .map((l) => ({
          time: Math.max(0, Math.round(Number(l.time) || 0)),
          text: l.text.trim(),
          ...(l.translation && l.translation.trim() ? { translation: l.translation.trim() } : {}),
        }))
        .sort((a, b) => a.time - b.time);

      res.json({
        found: lines.length > 0,
        source: 'ai-search',
        detectedLanguage: parsed.detectedLanguage || 'Auto',
        lines,
        sources,
      });
    } catch (err) {
      console.error('AI lyrics lookup error:', err);
      res.status(500).json({ error: `AI lyrics lookup failed: ${getErrorMessage(err)}` });
    }
  });

  // 2. Live Audio Transcription Fallback (Multilingual + Bosnian/Serbian/Croatian)
  app.post('/api/ai-lyrics/transcribe', async (req: Request, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to enable AI Live Transcription.',
      });
      return;
    }

    const {
      audioBase64,
      mimeType = 'audio/webm',
      offsetSec = 0,
      title = '',
      artist = '',
      languageHint = 'auto',
      translateToEnglish = false,
    } = req.body as {
      audioBase64?: string;
      mimeType?: string;
      offsetSec?: number;
      title?: string;
      artist?: string;
      languageHint?: string;
      translateToEnglish?: boolean;
    };

    if (!audioBase64) {
      res.status(400).json({ error: 'audioBase64 payload is required.' });
      return;
    }

    try {
      const cleanBase64 = audioBase64.includes(',') ? audioBase64.split(',')[1] : audioBase64;
      const trackContext = title ? `Track context: "${title}"${artist ? ` by ${artist}` : ''}. ` : '';

      const prompt = [
        trackContext + 'Listen carefully to the singing/vocals in this music audio clip.',
        languageFocusPrompt(languageHint),
        'Transcribe ONLY the sung or spoken vocal lyrics accurately in their original language (preserve č, ć, ž, š, đ for Bosnian/Serbian/Croatian).',
        'Format each vocal phrase on a new line with its timestamp inside this clip as [mm:ss] lyric line.',
        'If there are no audible vocals or it is purely instrumental, respond strictly with [INSTRUMENTAL].',
      ].join('\n');

      const transcribeResponse = await ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: cleanBase64,
              },
            },
            { text: prompt },
          ],
        },
      });

      const rawTranscript = (transcribeResponse.text ?? '').trim();
      let lines = parseTimestampedTranscript(rawTranscript, Number(offsetSec) || 0);

      if (translateToEnglish && lines.length > 0) {
        lines = await translateLinesBatch(ai, lines, 'English');
      }

      res.json({
        instrumental: lines.length === 0,
        source: 'ai-audio',
        lines,
      });
    } catch (err) {
      console.error('AI audio transcription error:', err);
      res.status(500).json({ error: `AI audio transcription failed: ${getErrorMessage(err)}` });
    }
  });

  // 3. Batch Lyrics Translation (works for LrcLib, local tracks, or AI lyrics)
  app.post('/api/ai-lyrics/translate', async (req: Request, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to translate lyrics.',
      });
      return;
    }

    const { lines = [], targetLanguage = 'English' } = req.body as {
      lines?: LyricLine[];
      targetLanguage?: string;
    };

    if (!Array.isArray(lines) || lines.length === 0) {
      res.json({ lines: [] });
      return;
    }

    try {
      const translated = await translateLinesBatch(ai, lines, targetLanguage);
      res.json({ lines: translated });
    } catch (err) {
      console.error('AI lyrics translation error:', err);
      res.status(500).json({ error: `AI translation failed: ${getErrorMessage(err)}` });
    }
  });

  app.get('/api/youtube/auth-status', (_req: Request, res: Response) => {
    res.json({ signedIn: false, mode: 'web' });
  });

  app.get('/api/youtube/home', async (req: Request, res: Response) => {
    const feed = String(req.query.feed || 'home').toLowerCase();
    try {
      const targetUrl = 'https://www.youtube.com/channel/UC-9-kyTW8ZkZNDHQJ6FgpwQ';
      const html = await fetchYoutubeHtml(targetUrl);
      const data = extractBalancedJson(html, 'var ytInitialData =');
      const items = data ? collectYoutubeRenderers(data, 20) : [];
      res.json({ signedIn: false, feed, items });
    } catch (err) {
      console.error('YouTube home feed error:', err);
      res.json({ signedIn: false, feed, items: [] });
    }
  });

  // 4. Built-in YouTube Search, URL Lookup, Related Queue & CORS-safe Thumbnail Proxy
  app.get('/api/youtube/search', async (req: Request, res: Response) => {
    const query = String(req.query.q || '').trim();
    if (!query) {
      res.json({ items: [] });
      return;
    }

    try {
      const directId = extractYoutubeVideoId(query);
      if (directId) {
        const oembedRes = await fetch(
          `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${encodeURIComponent(directId)}&format=json`
        );
        if (oembedRes.ok) {
          const meta = (await oembedRes.json()) as { title?: string; author_name?: string };
          const cleaned = cleanTrackTitleAndArtist(
            meta.title || 'YouTube Track',
            meta.author_name || 'YouTube'
          );
          res.json({
            items: [
              {
                videoId: directId,
                title: cleaned.title,
                artist: cleaned.artist,
                duration: 210,
                durationText: '3:30',
                thumbnail: `https://i.ytimg.com/vi/${directId}/hqdefault.jpg`
              }
            ]
          });
          return;
        }
      }

      const html = await fetchYoutubeHtml(
        `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&sp=EgIQAQ%253D%253D`
      );
      const data = extractBalancedJson(html, 'var ytInitialData =');
      const items = data ? collectYoutubeRenderers(data, 18) : [];
      res.json({ items });
    } catch (err) {
      console.error('YouTube search error:', err);
      res.status(500).json({ error: `YouTube search failed: ${getErrorMessage(err)}`, items: [] });
    }
  });

  app.get('/api/youtube/related', async (req: Request, res: Response) => {
    const videoId = String(req.query.videoId || '').trim();
    const listId = String(req.query.list || '').trim();
    if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
      res.json({ items: [] });
      return;
    }

    try {
      const watchUrl = listId
        ? `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&list=${encodeURIComponent(listId)}`
        : `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
      const html = await fetchYoutubeHtml(watchUrl, 300_000);
      const data = extractBalancedJson(html, 'var ytInitialData =');
      const items = data ? extractWatchQueue(data, videoId, 16) : [];
      res.json({ items });
    } catch (err) {
      console.error('YouTube related error:', err);
      res.json({ items: [] });
    }
  });

  app.get('/api/youtube/thumb', async (req: Request, res: Response) => {
    const videoId = String(req.query.id || '').trim();
    if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
      res.status(400).end();
      return;
    }
    try {
      const img = await fetchCachedBinary(`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`);
      if (img.status !== 200) {
        res.status(img.status === 404 ? 404 : img.status).end();
        return;
      }
      res.setHeader('Content-Type', img.contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(img.body);
    } catch {
      res.status(502).end();
    }
  });

  app.get('/api/youtube/storyboard', async (req: Request, res: Response) => {
    const videoId = String(req.query.videoId || '').trim();
    if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
      res.json({ available: false });
      return;
    }
    try {
      const html = await fetchYoutubeHtml(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`, 300_000);
      res.json(parseStoryboardFromHtml(html, videoId));
    } catch (err) {
      console.error('YouTube storyboard error:', err);
      res.json({ available: false });
    }
  });

  app.get('/api/youtube/sb-img', async (req: Request, res: Response) => {
    const targetUrl = String(req.query.url || '').trim();
    try {
      const parsed = new URL(targetUrl);
      const host = parsed.hostname.toLowerCase();
      if (parsed.protocol !== 'https:' || !(host === 'i.ytimg.com' || host.endsWith('.ytimg.com'))) {
        res.status(403).end();
        return;
      }
      const img = await fetchCachedBinary(parsed.toString());
      if (img.status !== 200) {
        res.status(img.status).end();
        return;
      }
      res.setHeader('Content-Type', img.contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(img.body);
    } catch {
      res.status(400).end();
    }
  });

  if (isProduction) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);

    app.get('/{*splat}', async (req, res, next) => {
      try {
        const htmlPath = path.resolve(__dirname, 'index.html');
        let html = fs.readFileSync(htmlPath, 'utf-8');
        html = await vite.transformIndexHtml(req.originalUrl, html);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
      } catch (e) {
        next(e);
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MajerPlayer server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start MajerPlayer server:', err);
  process.exit(1);
});
