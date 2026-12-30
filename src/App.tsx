import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  ExternalLink,
  FileCode2,
  Image as ImageIcon,
  Keyboard,
  ListMusic,
  Loader2,
  Mic,
  MonitorSpeaker,
  Moon,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Square,
  Video,
  Volume1,
  Volume2,
  VolumeX,
  X
} from 'lucide-react';
import { INITIAL_TRACKS, LyricLine, renderArtworkDataUrl, TrackItem } from './data/tracks';
import { FixFilesModal } from './components/FixFilesModal';
import { CustomizeDrawer } from './components/CustomizeDrawer';
import { EqualizerOverlay } from './components/EqualizerOverlay';
import { AudioReactiveCanvas } from './components/AudioReactiveCanvas';
import { AmbilightBackdrop } from './components/AmbilightBackdrop';
import { YoutubeSearchModal, YoutubeSearchResult } from './components/YoutubeSearchModal';
import {
  AmbilightGrid,
  analyzeThumbnailUrl,
  extractFrameGridFromImage,
  gridFromPalette
} from './utils/thumbPalette';
import { BeatDetector } from './utils/audioReactor';
import {
  ClockFont,
  CustomizationSettings,
  loadCustomization,
  resolveStandbyPalette,
  STORAGE_KEY
} from './types/customization';

function formatTime(seconds: number): string {
  if (!seconds || Number.isNaN(seconds)) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

const SPRING_QUEUE = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 34,
  mass: 0.8
};

const CLOCK_FONT_FAMILIES: Record<ClockFont, string> = {
  sans: "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif",
  serif: "'Cormorant Garamond', Georgia, serif",
  mono: "'JetBrains Mono', ui-monospace, monospace",
  condensed: "'Oswald', sans-serif",
  rounded: "'Outfit', sans-serif"
};

const AUDIO_SINK_STORAGE_KEY = 'majerplayer_audio_sink_v1';
const AUDIO_SINK_LABEL_KEY = 'majerplayer_audio_sink_label_v1';
const VOLUME_STORAGE_KEY = 'majerplayer_volume_v1';
const AI_LYRICS_CACHE_KEY = 'majerplayer_ai_lyrics_v1';

interface AiGroundingSource {
  title: string;
  uri: string;
}

interface CachedTrackLyrics {
  lines: LyricLine[];
  source: 'ai-search' | 'ai-audio';
  detectedLanguage?: string;
  sources?: AiGroundingSource[];
}

interface AudioOutputDevice {
  deviceId: string;
  label: string;
}

type SinkCapableAudioContext = AudioContext & {
  setSinkId?: (sinkId: string) => Promise<void>;
};

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return [187, 134, 252];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function useHoverGate(delayMs = 900) {
  const [hovered, setHovered] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    []
  );

  const onEnter = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setHovered(true);
  }, []);

  const onLeave = useCallback(() => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setHovered(false), delayMs);
  }, [delayMs]);

  return { hovered, setHovered, onEnter, onLeave };
}

function computeAmbientOverlayStyles(
  palette: TrackItem['palette'],
  settings: Pick<CustomizationSettings, 'boost' | 'position' | 'spread' | 'edgeAura'>
) {
  const boostScale = 1 + (settings.boost / 100) * 0.55;
  const glow = (rgb: [number, number, number], alpha: number) =>
    `rgba(${Math.min(255, Math.round(rgb[0] * boostScale))}, ${Math.min(
      255,
      Math.round(rgb[1] * boostScale)
    )}, ${Math.min(255, Math.round(rgb[2] * boostScale))}, ${alpha})`;
  const edge = settings.edgeAura / 100;

  const background =
    settings.position === 'screen'
      ? `radial-gradient(ellipse at 0% 0%, ${glow(palette.left, 0.72)} 0%, transparent ${settings.spread}%), radial-gradient(ellipse at 100% 0%, ${glow(palette.right, 0.68)} 0%, transparent ${settings.spread}%), radial-gradient(ellipse at 0% 100%, ${glow(palette.left, 0.65)} 0%, transparent ${settings.spread}%), radial-gradient(ellipse at 100% 100%, ${glow(palette.right, 0.65)} 0%, transparent ${settings.spread}%), radial-gradient(ellipse at 50% 50%, ${glow(palette.center, 0.45)} 0%, transparent ${Math.min(100, settings.spread + 15)}%)`
      : `radial-gradient(ellipse at 50% 48%, ${glow(palette.center, 0.62)} 0%, transparent ${Math.round(settings.spread * 0.85)}%), radial-gradient(ellipse at 12% 28%, ${glow(palette.left, 0.58)} 0%, transparent ${Math.round(settings.spread * 0.9)}%), radial-gradient(ellipse at 88% 72%, ${glow(palette.right, 0.54)} 0%, transparent ${Math.round(settings.spread * 0.9)}%)`;

  const boxShadow = `inset 0 0 ${Math.round(120 * edge)}px ${Math.round(10 * edge)}px ${glow(
    palette.center,
    0.55 * edge
  )}, inset 0 0 ${Math.round(32 * edge)}px 2px ${glow(palette.left, 0.72 * edge)}`;

  return { background, boxShadow };
}

const GLASS_CLASSES = {
  subtle: 'bg-[#14141a]/30 backdrop-blur-xl',
  standard: 'bg-[#14141a]/48 backdrop-blur-2xl',
  deep: 'bg-[#14141a]/65 backdrop-blur-3xl'
} as const;

const VIDEO_WIDTH_CLASSES = {
  standard: 'w-[min(520px,78vw)]',
  large: 'w-[min(680px,82vw)]',
  theater: 'w-[min(860px,86vw)]',
  cinema: 'w-[min(1040px,90vw)]'
} as const;

const CARD_WIDTH_CLASSES = {
  compact: 'w-[min(245px,62vw)]',
  balanced: 'w-[min(300px,68vw)]',
  large: 'w-[min(350px,74vw)]'
} as const;

const OUTER_RADIUS_CLASSES = {
  sharp: 'rounded-xl',
  rounded: 'rounded-[24px]',
  pill: 'rounded-[34px]'
} as const;

const INNER_RADIUS_CLASSES = {
  sharp: 'rounded-lg',
  rounded: 'rounded-2xl',
  pill: 'rounded-[26px]'
} as const;

const CLOCK_SIZE_CLASSES = {
  small: 'text-3xl sm:text-4xl',
  medium: 'text-4xl sm:text-5xl',
  large: 'text-5xl sm:text-7xl'
} as const;

export default function App() {
  const [currentTrackId, setCurrentTrackId] = useState<string>(INITIAL_TRACKS[0].id);
  const [upcomingIds, setUpcomingIds] = useState<string[]>(
    INITIAL_TRACKS.slice(1).map((t) => t.id)
  );
  const [historyIds, setHistoryIds] = useState<string[]>([]);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(42);
  const [volume, setVolume] = useState<number>(() => {
    try {
      const saved = window.localStorage.getItem(VOLUME_STORAGE_KEY);
      if (saved !== null) {
        const parsed = parseFloat(saved);
        if (Number.isFinite(parsed)) return Math.max(0, Math.min(1, parsed));
      }
    } catch {
      // Ignore storage errors
    }
    return 0.75;
  });
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [videoMode, setVideoMode] = useState<boolean>(false);
  const [customizeOpen, setCustomizeOpen] = useState<boolean>(false);
  const [fixModalOpen, setFixModalOpen] = useState<boolean>(false);
  const [searchOpen, setSearchOpen] = useState<boolean>(false);
  const [discoverInitialQuery, setDiscoverInitialQuery] = useState<string | undefined>(undefined);
  const [queueHiddenManual, setQueueHiddenManual] = useState<boolean>(false);
  const [queueQuery, setQueueQuery] = useState<string>('');
  const [queueSearchFocused, setQueueSearchFocused] = useState<boolean>(false);
  const [queueYtResults, setQueueYtResults] = useState<YoutubeSearchResult[]>([]);
  const [queueYtLoading, setQueueYtLoading] = useState<boolean>(false);
  const [lyricsOpen, setLyricsOpen] = useState<boolean>(false);
  const [shortcutsOpen, setShortcutsOpen] = useState<boolean>(false);
  const [sleepMenuOpen, setSleepMenuOpen] = useState<boolean>(false);
  const [soundMenuOpen, setSoundMenuOpen] = useState<boolean>(false);
  const [dynamicTracks, setDynamicTracks] = useState<Record<string, TrackItem>>({});
  const [cropScaleMap, setCropScaleMap] = useState<Record<string, number>>({});
  const [trackGridMap, setTrackGridMap] = useState<Record<string, AmbilightGrid>>({});
  const [liveVideoGrid, setLiveVideoGrid] = useState<AmbilightGrid | null>(null);
  const [liveVideoPalette, setLiveVideoPalette] = useState<TrackItem['palette'] | null>(null);
  const [ytDurationOverride, setYtDurationOverride] = useState<number | null>(null);
  const [ytEmbedError, setYtEmbedError] = useState<string | null>(null);
  const [videoBootReady, setVideoBootReady] = useState<boolean>(true);
  const videoBootReadyRef = useRef<boolean>(true);
  const lastPolledSecRef = useRef<number>(-1);
  const lastPolledDurRef = useRef<number>(-1);
  const [ytAutoplayMuted, setYtAutoplayMuted] = useState<boolean>(false);
  const [discordStatus, setDiscordStatus] = useState<{ status: string; message: string; username?: string } | null>(null);
  const lastDiscordSyncRef = useRef<{ sig: string; pos: number; sentAt: number }>({ sig: '', pos: 0, sentAt: 0 });
  const ytHostRef = useRef<HTMLDivElement | null>(null);
  const artWrapRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerReadyRef = useRef<boolean>(false);
  const ytLastErrorRef = useRef<boolean>(false);
  const isPlayingRef = useRef<boolean>(false);
  const volumeRef = useRef<number>(volume);
  const isMutedRef = useRef<boolean>(isMuted);
  const sleepRemainingSecRef = useRef<number | null>(null);
  const ytPlayerRef = useRef<{
    loadVideoById?: (id: string) => void;
    playVideo?: () => void;
    pauseVideo?: () => void;
    seekTo?: (sec: number, allowSeekAhead?: boolean) => void;
    setVolume?: (vol: number) => void;
    mute?: () => void;
    unMute?: () => void;
    isMuted?: () => boolean;
    getPlayerState?: () => number;
    getCurrentTime?: () => number;
    getDuration?: () => number;
    unloadModule?: (moduleName: string) => void;
    setOption?: (moduleName: string, option: string, value: unknown) => void;
    destroy?: () => void;
  } | null>(null);
  const handleNextRef = useRef<() => void>(() => {});
  const userQueuedIdsRef = useRef<Set<string>>(new Set());
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number | null>(null);
  const [audioOutputs, setAudioOutputs] = useState<AudioOutputDevice[]>([]);
  const [selectedSinkId, setSelectedSinkId] = useState<string>(() => {
    try {
      return window.localStorage.getItem(AUDIO_SINK_STORAGE_KEY) || 'default';
    } catch {
      return 'default';
    }
  });
  const [soundStatusMsg, setSoundStatusMsg] = useState<string | null>(null);
  const [nowTime, setNowTime] = useState<Date>(() => new Date());
  const [settings, setSettings] = useState<CustomizationSettings>(() => loadCustomization());
  const [analyserNode, setAnalyserNode] = useState<AnalyserNode | null>(null);
  const [aiLyricsMap, setAiLyricsMap] = useState<Record<string, CachedTrackLyrics>>(() => {
    try {
      const raw = window.localStorage.getItem(AI_LYRICS_CACHE_KEY);
      return raw ? (JSON.parse(raw) as Record<string, CachedTrackLyrics>) : {};
    } catch {
      return {};
    }
  });
  const [aiLyricsLoading, setAiLyricsLoading] = useState<boolean>(false);
  const [aiLyricsError, setAiLyricsError] = useState<string | null>(null);
  const [liveListening, setLiveListening] = useState<boolean>(false);
  const liveRecorderRef = useRef<MediaRecorder | null>(null);
  const liveStreamRef = useRef<MediaStream | null>(null);
  const liveStopFlagRef = useRef<boolean>(false);
  const currentTimeRef = useRef<number>(42);
  const [startupPhase, setStartupPhase] = useState<'intro' | 'fading' | 'done'>('intro');
  const [isPurpleStandby, setIsPurpleStandby] = useState<boolean>(true);
  const initialStandby = resolveStandbyPalette(settings.standbyTheme, settings.standbyCustomHex);
  const [displayPalette, setDisplayPalette] = useState<TrackItem['palette']>(initialStandby);
  const displayPaletteRef = useRef<TrackItem['palette']>(initialStandby);

  // Inactivity auto-hide state (once idle, elements unhide strictly on direct hover)
  const [isIdle, setIsIdle] = useState<boolean>(false);
  const { hovered: topHovered, onEnter: enterTop, onLeave: leaveTop } = useHoverGate();
  const { hovered: queueHovered, setHovered: setQueueHovered, onEnter: enterQueue, onLeave: leaveQueue } = useHoverGate();
  const { hovered: dockHovered, onEnter: enterDock, onLeave: leaveDock } = useHoverGate();
  const idleTimerRef = useRef<number | null>(null);

  const videoCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const ambientOverlayRef = useRef<HTMLDivElement | null>(null);
  const edgeFrameRef = useRef<HTMLDivElement | null>(null);
  const cardPulseRef = useRef<HTMLDivElement | null>(null);
  const dockPulseRef = useRef<HTMLDivElement | null>(null);
  const cardTiltRef = useRef<HTMLDivElement | null>(null);
  const cardSheenRef = useRef<HTMLDivElement | null>(null);
  const [driftOffset, setDriftOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const audioCtxRef = useRef<AudioContext | null>(null);
  const oscSubRef = useRef<OscillatorNode | null>(null);
  const oscHarmRef = useRef<OscillatorNode | null>(null);
  const oscSparkRef = useRef<OscillatorNode | null>(null);
  const lfoRef = useRef<OscillatorNode | null>(null);
  const kickGainRef = useRef<GainNode | null>(null);
  const hatGainRef = useRef<GainNode | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const grooveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota issues
    }
  }, [settings]);

  useEffect(() => {
    volumeRef.current = volume;
    try {
      window.localStorage.setItem(VOLUME_STORAGE_KEY, String(volume));
    } catch {
      // Ignore storage quota issues
    }
  }, [volume]);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    sleepRemainingSecRef.current = sleepRemainingSec;
  }, [sleepRemainingSec]);



  const scheduleIdleTimer = useCallback(() => {
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    if (settings.autoHideSeconds <= 0) {
      setIsIdle(false);
      return;
    }
    if (customizeOpen || fixModalOpen || searchOpen || lyricsOpen || shortcutsOpen || sleepMenuOpen || soundMenuOpen) {
      setIsIdle(false);
      return;
    }

    idleTimerRef.current = window.setTimeout(() => {
      setIsIdle(true);
    }, settings.autoHideSeconds * 1000);
  }, [
    settings.autoHideSeconds,
    customizeOpen,
    fixModalOpen,
    searchOpen,
    lyricsOpen,
    shortcutsOpen,
    sleepMenuOpen,
    soundMenuOpen
  ]);

  useEffect(() => {
    scheduleIdleTimer();

    // Only real interactions during the initial active window reset the countdown;
    // once idle, moving the mouse globally will NOT unhide controls.
    const handleInteraction = () => {
      if (!isIdle) {
        scheduleIdleTimer();
      }
    };

    window.addEventListener('pointerdown', handleInteraction, { passive: true });
    window.addEventListener('keydown', handleInteraction, { passive: true });

    return () => {
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
      }
      window.removeEventListener('pointerdown', handleInteraction);
      window.removeEventListener('keydown', handleInteraction);
    };
  }, [scheduleIdleTimer, isIdle]);

  const trackMap = useMemo(() => {
    const map = new Map<string, TrackItem>();
    for (const t of INITIAL_TRACKS) {
      map.set(t.id, t);
    }
    for (const t of Object.values(dynamicTracks)) {
      map.set(t.id, t);
    }
    return map;
  }, [dynamicTracks]);

  const currentTrack = trackMap.get(currentTrackId) ?? INITIAL_TRACKS[0];
  const currentArtUrl = useMemo(() => renderArtworkDataUrl(currentTrack), [currentTrack]);
  const hasActiveYoutube = Boolean(currentTrack.videoId);
  const effectiveDuration = ytDurationOverride && ytDurationOverride > 5 ? ytDurationOverride : currentTrack.duration;
  const activeCropScale = settings.autoCropBars ? cropScaleMap[currentTrack.id] ?? 1 : 1;

  // Short startup splash lifecycle (~1.35s hold -> 0.55s fade -> done)
  useEffect(() => {
    const fadeTimer = window.setTimeout(() => setStartupPhase('fading'), 1350);
    const doneTimer = window.setTimeout(() => setStartupPhase('done'), 1900);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(doneTimer);
    };
  }, []);

  // Switch smoothly to chosen standby palette when paused or no song playing for 10s
  useEffect(() => {
    if (isPlaying) {
      setIsPurpleStandby(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setIsPurpleStandby(true);
    }, 10000);
    return () => window.clearTimeout(timer);
  }, [isPlaying]);

  const standbyPalette = useMemo(
    () => resolveStandbyPalette(settings.standbyTheme, settings.standbyCustomHex),
    [settings.standbyTheme, settings.standbyCustomHex]
  );

  const targetPalette = isPurpleStandby
    ? standbyPalette
    : videoMode && liveVideoPalette
      ? liveVideoPalette
      : currentTrack.palette;

  const targetAmbilightGrid = useMemo<AmbilightGrid>(() => {
    if (isPurpleStandby) return gridFromPalette(standbyPalette);
    if (videoMode && liveVideoGrid) return liveVideoGrid;
    return trackGridMap[currentTrack.id] ?? gridFromPalette(currentTrack.palette);
  }, [isPurpleStandby, standbyPalette, videoMode, liveVideoGrid, trackGridMap, currentTrack]);

  useEffect(() => {
    const from = displayPaletteRef.current;
    const to = targetPalette;
    if (
      from.accent === to.accent &&
      from.left[0] === to.left[0] &&
      from.left[1] === to.left[1] &&
      from.left[2] === to.left[2] &&
      from.center[0] === to.center[0] &&
      from.center[1] === to.center[1] &&
      from.center[2] === to.center[2] &&
      from.right[0] === to.right[0] &&
      from.right[1] === to.right[1] &&
      from.right[2] === to.right[2]
    ) {
      return;
    }

    const fromAccent = hexToRgb(from.accent);
    const toAccent = hexToRgb(to.accent);
    const start = performance.now();
    const durationMs = !isPurpleStandby && videoMode && liveVideoPalette ? 320 : 1800;
    let rafId = 0;
    let lastReactCommit = start;
    let lastOverlaySig = '';

    const lerpTuple = (
      a: [number, number, number],
      b: [number, number, number],
      t: number
    ): [number, number, number] => [
      Math.round(a[0] + (b[0] - a[0]) * t),
      Math.round(a[1] + (b[1] - a[1]) * t),
      Math.round(a[2] + (b[2] - a[2]) * t)
    ];

    const step = (now: number) => {
      const raw = Math.min(1, (now - start) / durationMs);
      const ease = raw < 0.5 ? 2 * raw * raw : 1 - Math.pow(-2 * raw + 2, 2) / 2;

      const accentTuple = lerpTuple(fromAccent, toAccent, ease);
      const nextPalette: TrackItem['palette'] = {
        left: lerpTuple(from.left, to.left, ease),
        center: lerpTuple(from.center, to.center, ease),
        right: lerpTuple(from.right, to.right, ease),
        accent: rgbToHex(accentTuple[0], accentTuple[1], accentTuple[2])
      };

      displayPaletteRef.current = nextPalette;

      // Update ambient gradient overlay only when quantized RGB shifts or transition completes
      if (ambientOverlayRef.current) {
        const qSig = `${nextPalette.left[0] >> 2},${nextPalette.left[1] >> 2},${nextPalette.left[2] >> 2}|${nextPalette.center[0] >> 2},${nextPalette.center[1] >> 2},${nextPalette.center[2] >> 2}|${nextPalette.right[0] >> 2},${nextPalette.right[1] >> 2},${nextPalette.right[2] >> 2}`;
        if (raw >= 1 || qSig !== lastOverlaySig) {
          lastOverlaySig = qSig;
          const { background, boxShadow } = computeAmbientOverlayStyles(nextPalette, settings);
          ambientOverlayRef.current.style.background = background;
          ambientOverlayRef.current.style.boxShadow = boxShadow;
        }
      }

      if (raw >= 1 || now - lastReactCommit >= 110) {
        lastReactCommit = now;
        setDisplayPalette(nextPalette);
      }

      if (raw < 1) {
        rafId = window.requestAnimationFrame(step);
      }
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [targetPalette, isPurpleStandby, videoMode, liveVideoPalette, settings.boost, settings.position, settings.spread, settings.edgeAura]);

  const upcomingTracks = useMemo(
    () =>
      upcomingIds
        .filter((id) => id !== currentTrackId)
        .map((id) => trackMap.get(id))
        .filter((t): t is TrackItem => Boolean(t)),
    [upcomingIds, currentTrackId, trackMap]
  );

  const historyTracks = useMemo(
    () =>
      historyIds
        .filter((id) => id !== currentTrackId)
        .map((id) => trackMap.get(id))
        .filter((t): t is TrackItem => Boolean(t))
        .slice(0, 5),
    [historyIds, currentTrackId, trackMap]
  );

  const totalQueueCount = 1 + upcomingTracks.length + historyTracks.length;

  const trimmedQueueQuery = queueQuery.trim().toLowerCase();
  const filteredUpcomingTracks = useMemo(() => {
    if (!trimmedQueueQuery) return upcomingTracks;
    return upcomingTracks.filter(
      (t) =>
        t.title.toLowerCase().includes(trimmedQueueQuery) ||
        t.artist.toLowerCase().includes(trimmedQueueQuery)
    );
  }, [upcomingTracks, trimmedQueueQuery]);

  const filteredHistoryTracks = useMemo(() => {
    if (!trimmedQueueQuery) return historyTracks;
    return historyTracks.filter(
      (t) =>
        t.title.toLowerCase().includes(trimmedQueueQuery) ||
        t.artist.toLowerCase().includes(trimmedQueueQuery)
    );
  }, [historyTracks, trimmedQueueQuery]);

  useEffect(() => {
    const clean = queueQuery.trim();
    if (clean.length < 2) {
      setQueueYtResults([]);
      setQueueYtLoading(false);
      return;
    }

    let cancelled = false;
    setQueueYtLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/youtube/search?q=${encodeURIComponent(clean)}`);
        const data = (await res.json()) as { items?: YoutubeSearchResult[] };
        if (cancelled) return;
        setQueueYtResults(Array.isArray(data.items) ? data.items.slice(0, 6) : []);
      } catch {
        if (!cancelled) setQueueYtResults([]);
      } finally {
        if (!cancelled) setQueueYtLoading(false);
      }
    }, 340);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [queueQuery]);

  useEffect(() => {
    const id = window.setInterval(() => setNowTime(new Date()), 10000);
    return () => window.clearInterval(id);
  }, []);

  // Multi-band Web Audio groove engine feeding a snappy 512-bin FFT AnalyserNode
  useEffect(() => {
    if (!isPlaying) {
      if (grooveTimerRef.current !== null) {
        window.clearInterval(grooveTimerRef.current);
        grooveTimerRef.current = null;
      }
      if (gainRef.current && audioCtxRef.current) {
        gainRef.current.gain.setTargetAtTime(0, audioCtxRef.current.currentTime, 0.08);
      }
      return;
    }

    try {
      const AudioContextCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioContextCtor) return;

      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioContextCtor();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      if (!oscSubRef.current || !gainRef.current) {
        const subOsc = ctx.createOscillator();
        const harmOsc = ctx.createOscillator();
        const sparkOsc = ctx.createOscillator();
        const lfo = ctx.createOscillator();
        const lfoGain = ctx.createGain();
        const filter = ctx.createBiquadFilter();
        const kickGain = ctx.createGain();
        const hatGain = ctx.createGain();
        const analyser = ctx.createAnalyser();
        const masterGain = ctx.createGain();

        subOsc.type = 'sine';
        harmOsc.type = 'triangle';
        sparkOsc.type = 'sawtooth';
        lfo.type = 'sine';
        lfo.frequency.value = 2.08;
        lfoGain.gain.value = 620;

        filter.type = 'lowpass';
        filter.frequency.value = 960;
        filter.Q.value = 2.6;

        kickGain.gain.value = 0.55;
        hatGain.gain.value = 0.08;

        analyser.fftSize = 512;
        analyser.smoothingTimeConstant = 0.42;
        masterGain.gain.value = 0;

        lfo.connect(lfoGain);
        lfoGain.connect(filter.frequency);

        subOsc.connect(kickGain);
        kickGain.connect(analyser);
        harmOsc.connect(filter);
        sparkOsc.connect(hatGain);
        hatGain.connect(filter);
        filter.connect(analyser);
        analyser.connect(masterGain);
        masterGain.connect(ctx.destination);

        subOsc.start();
        harmOsc.start();
        sparkOsc.start();
        lfo.start();

        oscSubRef.current = subOsc;
        oscHarmRef.current = harmOsc;
        oscSparkRef.current = sparkOsc;
        lfoRef.current = lfo;
        kickGainRef.current = kickGain;
        hatGainRef.current = hatGain;
        gainRef.current = masterGain;
        setAnalyserNode(analyser);
      }

      if (selectedSinkId && selectedSinkId !== 'default') {
        const sinkCtx = ctx as SinkCapableAudioContext;
        sinkCtx.setSinkId?.(selectedSinkId).catch(() => {});
      }

      const baseFreq = currentTrack.freqHz;
      oscSubRef.current.frequency.setTargetAtTime(baseFreq * 0.5, ctx.currentTime, 0.09);
      oscHarmRef.current?.frequency.setTargetAtTime(baseFreq * 2, ctx.currentTime, 0.1);
      oscSparkRef.current?.frequency.setTargetAtTime(baseFreq * 6, ctx.currentTime, 0.1);

      const sleepFade =
        sleepRemainingSec !== null && sleepRemainingSec <= 30
          ? Math.max(0.05, sleepRemainingSec / 30)
          : 1;
      // Mute synth audio output when real YouTube playback is active so only YouTube audio is heard
      const targetGain = isMuted || hasActiveYoutube ? 0 : Math.min(0.036, volume * sleepFade * 0.036);
      gainRef.current.gain.setTargetAtTime(targetGain, ctx.currentTime, 0.08);

      // Pulse kick & treble transients on an 8th-note grid (~125 BPM -> 240ms)
      let beatStep = 0;
      if (grooveTimerRef.current !== null) {
        window.clearInterval(grooveTimerRef.current);
      }
      grooveTimerRef.current = window.setInterval(() => {
        if (!audioCtxRef.current || !kickGainRef.current || !hatGainRef.current) return;
        const now = audioCtxRef.current.currentTime;
        const isDownbeat = beatStep % 2 === 0;
        if (isDownbeat && oscSubRef.current) {
          oscSubRef.current.frequency.setValueAtTime(baseFreq * 0.92, now);
          oscSubRef.current.frequency.exponentialRampToValueAtTime(Math.max(42, baseFreq * 0.45), now + 0.14);
          kickGainRef.current.gain.setValueAtTime(1.0, now);
          kickGainRef.current.gain.exponentialRampToValueAtTime(0.24, now + 0.18);
        }
        hatGainRef.current.gain.setValueAtTime(isDownbeat ? 0.16 : 0.44, now);
        hatGainRef.current.gain.exponentialRampToValueAtTime(0.04, now + 0.11);
        beatStep += 1;
      }, 240);
    } catch {
      // Ignore if browser blocks audio context
    }

    return () => {
      if (grooveTimerRef.current !== null) {
        window.clearInterval(grooveTimerRef.current);
        grooveTimerRef.current = null;
      }
    };
  }, [isPlaying, currentTrack.freqHz, volume, isMuted, selectedSinkId, sleepRemainingSec, hasActiveYoutube]);

  useEffect(() => {
    return () => {
      try {
        if (grooveTimerRef.current !== null) window.clearInterval(grooveTimerRef.current);
        oscSubRef.current?.stop();
        oscHarmRef.current?.stop();
        oscSparkRef.current?.stop();
        lfoRef.current?.stop();
        audioCtxRef.current?.close();
      } catch {
        // Ignore cleanup errors
      }
    };
  }, []);

  // Audio-reactive screen edge frame + card beat pulse + dock bloom (GPU transforms/opacity + quantized static shadows)
  useEffect(() => {
    let rafId = 0;
    let lastTickTime = 0;
    let phase = 0;
    let smoothEnergy = 0.14;
    let lastEdgeSig = '';
    let lastCardSig = '';
    let lastDockSig = '';
    const detector = new BeatDetector();
    const freqBuf = analyserNode ? new Uint8Array(analyserNode.frequencyBinCount) : null;

    const tick = (now: number) => {
      rafId = window.requestAnimationFrame(tick);
      if (document.hidden) return;

      const minInterval = isPlaying ? 14 : 48;
      if (lastTickTime && now - lastTickTime < minInterval) return;
      const dt = lastTickTime ? now - lastTickTime : 16.67;
      lastTickTime = now;
      const dtScale = Math.min(2.5, Math.max(0.5, dt / 16.67));

      phase += (isPlaying ? 0.072 : 0.014) * dtScale;
      const bands = detector.sample(analyserNode, freqBuf, isPlaying, phase);
      const targetEnergy = isPlaying
        ? Math.min(1, bands.bass * 0.85 + bands.beatPulse * 0.45)
        : 0.1 + Math.sin(phase) * 0.03;

      smoothEnergy += (targetEnergy - smoothEnergy) * (targetEnergy > smoothEnergy ? 0.55 : 0.16);

      const pal = displayPaletteRef.current;
      const [lr, lg, lb] = pal.left;
      const [cr, cg, cb] = pal.center;
      const [rr, rg, rb] = pal.right;
      const palSig = `${lr >> 2},${lg >> 2},${lb >> 2}|${cr >> 2},${cg >> 2},${cb >> 2}|${rr >> 2},${rg >> 2},${rb >> 2}`;
      const fade =
        sleepRemainingSec !== null && sleepRemainingSec <= 30
          ? Math.max(0.15, sleepRemainingSec / 30)
          : 1;

      const edgeEl = edgeFrameRef.current;
      if (edgeEl) {
        if (!settings.audioEdgeFrame) {
          if (lastEdgeSig !== 'off') {
            lastEdgeSig = 'off';
            edgeEl.style.opacity = '0';
          }
        } else {
          const mult = settings.edgeFrameIntensity;
          const edgeSig = `${palSig}:${mult.toFixed(2)}`;
          if (edgeSig !== lastEdgeSig) {
            lastEdgeSig = edgeSig;
            const spreadPx = Math.round(58 * mult);
            const rimAlpha = Math.min(0.95, 0.72 * mult);
            const glowAlpha = Math.min(0.88, 0.62 * mult);
            const borderAlpha = Math.min(0.75, 0.48 * mult);

            edgeEl.style.borderColor = `rgba(${cr}, ${cg}, ${cb}, ${borderAlpha.toFixed(2)})`;
            edgeEl.style.boxShadow = [
              `inset 0 0 ${Math.round(18 * mult)}px 1px rgba(${cr}, ${cg}, ${cb}, ${rimAlpha.toFixed(2)})`,
              `inset ${Math.round(spreadPx * 0.35)}px 0 ${spreadPx}px -10px rgba(${lr}, ${lg}, ${lb}, ${glowAlpha.toFixed(2)})`,
              `inset -${Math.round(spreadPx * 0.35)}px 0 ${spreadPx}px -10px rgba(${rr}, ${rg}, ${rb}, ${glowAlpha.toFixed(2)})`,
              `inset 0 0 ${Math.round(spreadPx * 1.4)}px -6px rgba(${cr}, ${cg}, ${cb}, ${(glowAlpha * 0.7).toFixed(2)})`
            ].join(', ');
          }
          const pulseOp = Math.min(1, (0.34 + smoothEnergy * 0.66) * fade);
          edgeEl.style.opacity = pulseOp.toFixed(3);
        }
      }

      const cardEl = cardPulseRef.current;
      if (cardEl) {
        const cardSig = `${palSig}:${isPlaying ? 1 : 0}`;
        if (cardSig !== lastCardSig) {
          lastCardSig = cardSig;
          cardEl.style.boxShadow = isPlaying
            ? `0 28px 75px rgba(0,0,0,0.68), 0 0 105px -8px rgba(${cr}, ${cg}, ${cb}, 0.52)`
            : `0 28px 75px rgba(0,0,0,0.68), 0 0 90px -10px rgba(${cr}, ${cg}, ${cb}, 0.40)`;
        }
        if (settings.cardAudioPulse && isPlaying) {
          const pulseAmt = Math.min(1, bands.bass * 0.72 + bands.beatPulse * 0.45);
          const scale = 1 + pulseAmt * (videoMode ? 0.01 : 0.022);
          cardEl.style.transform = `scale3d(${scale.toFixed(4)}, ${scale.toFixed(4)}, 1)`;
        } else {
          cardEl.style.transform = 'scale3d(1, 1, 1)';
        }
      }

      const dockEl = dockPulseRef.current;
      if (dockEl) {
        const dockSig = `${palSig}:${isPlaying && settings.ambientReactive ? 1 : 0}`;
        if (dockSig !== lastDockSig) {
          lastDockSig = dockSig;
          const dockGlow = isPlaying && settings.ambientReactive ? 56 : 42;
          const dockAlpha = isPlaying && settings.ambientReactive ? 0.28 : 0.16;
          dockEl.style.boxShadow = `0 20px 55px rgba(0,0,0,0.75), 0 0 ${dockGlow}px rgba(${cr}, ${cg}, ${cb}, ${dockAlpha})`;
        }
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [
    settings.audioEdgeFrame,
    settings.edgeFrameIntensity,
    settings.cardAudioPulse,
    settings.ambientReactive,
    videoMode,
    isPlaying,
    analyserNode,
    sleepRemainingSec
  ]);

  // Idle Drift / Screensaver Mode (gentle burn-in protection shift while idle)
  useEffect(() => {
    const anyOpen =
      customizeOpen || fixModalOpen || searchOpen || lyricsOpen || shortcutsOpen || sleepMenuOpen || soundMenuOpen;
    if (!isIdle || !settings.idleDrift || anyOpen) {
      setDriftOffset({ x: 0, y: 0 });
      return;
    }

    let step = 0;
    const move = () => {
      step += 1;
      const x = Math.round(Math.sin(step * 1.15) * 18);
      const y = Math.round(Math.cos(step * 0.85) * 11);
      setDriftOffset({ x, y });
    };

    const initialTimer = window.setTimeout(move, 2500);
    const id = window.setInterval(move, 14000);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(id);
    };
  }, [
    isIdle,
    settings.idleDrift,
    customizeOpen,
    fixModalOpen,
    searchOpen,
    lyricsOpen,
    shortcutsOpen,
    sleepMenuOpen,
    soundMenuOpen
  ]);

  const handleCardTiltMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!settings.hoverTilt || !cardTiltRef.current) return;
      const rect = cardTiltRef.current.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const nx = (e.clientX - rect.left) / rect.width - 0.5;
      const ny = (e.clientY - rect.top) / rect.height - 0.5;
      const maxDeg = videoMode ? 2.8 : 7.5;
      const rx = (-ny * maxDeg * 2).toFixed(2);
      const ry = (nx * maxDeg * 2).toFixed(2);
      cardTiltRef.current.style.transition = 'transform 110ms ease-out';
      cardTiltRef.current.style.transform = `perspective(1100px) rotateX(${rx}deg) rotateY(${ry}deg) scale3d(1.014, 1.014, 1.014)`;
      if (cardSheenRef.current) {
        const sx = ((nx + 0.5) * 100).toFixed(1);
        const sy = ((ny + 0.5) * 100).toFixed(1);
        cardSheenRef.current.style.opacity = videoMode ? '0.35' : '0.65';
        cardSheenRef.current.style.background = `radial-gradient(circle at ${sx}% ${sy}%, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0.04) 36%, transparent 68%)`;
      }
    },
    [settings.hoverTilt, videoMode]
  );

  const handleCardTiltLeave = useCallback(() => {
    if (cardTiltRef.current) {
      cardTiltRef.current.style.transition = 'transform 520ms cubic-bezier(0.16, 1, 0.3, 1)';
      cardTiltRef.current.style.transform =
        'perspective(1100px) rotateX(0deg) rotateY(0deg) scale3d(1, 1, 1)';
    }
    if (cardSheenRef.current) {
      cardSheenRef.current.style.opacity = '0';
    }
  }, []);

  useEffect(() => {
    if (!settings.hoverTilt) {
      handleCardTiltLeave();
    }
  }, [settings.hoverTilt, handleCardTiltLeave]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    setYtEmbedError(null);
    setYtDurationOverride(null);
    lastPolledDurRef.current = -1;
    lastPolledSecRef.current = -1;
    setLiveVideoGrid(null);
    setLiveVideoPalette(null);
    setYtAutoplayMuted(false);
    const ready = !currentTrack.videoId;
    videoBootReadyRef.current = ready;
    setVideoBootReady(ready);
  }, [currentTrack.id, currentTrack.videoId]);

  useEffect(() => {
    if (videoBootReady) return;
    if (!hasActiveYoutube || !isPlaying || ytEmbedError) {
      videoBootReadyRef.current = true;
      setVideoBootReady(true);
      return;
    }
    const fallbackTimer = window.setTimeout(() => {
      videoBootReadyRef.current = true;
      setVideoBootReady(true);
    }, 3000);
    return () => window.clearTimeout(fallbackTimer);
  }, [videoBootReady, hasActiveYoutube, isPlaying, ytEmbedError]);

  // Eagerly preload YouTube IFrame API so the first video selection starts immediately
  useEffect(() => {
    const ytWin = window as unknown as { YT?: { Player?: unknown } };
    if (ytWin.YT?.Player) return;
    if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      document.head.appendChild(tag);
    }
  }, []);

  // Built-in YouTube IFrame Engine (video loads FIRST, chrome-free, captions disabled)
  useEffect(() => {
    if (!hasActiveYoutube || !currentTrack.videoId) {
      ytPlayerReadyRef.current = false;
      ytLastErrorRef.current = false;
      if (ytPlayerRef.current?.destroy) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // ignore
        }
        ytPlayerRef.current = null;
      }
      return;
    }

    const ytWin = window as unknown as {
      YT?: {
        Player: new (el: HTMLElement, opts: Record<string, unknown>) => typeof ytPlayerRef.current;
        PlayerState?: { ENDED: number };
      };
      onYouTubeIframeAPIReady?: () => void;
    };

    let cancelled = false;
    let pollId = 0;
    let watchdog1 = 0;
    let watchdog2 = 0;
    let autoplayForcedMute = false;

    const stripCaptions = (p: typeof ytPlayerRef.current) => {
      try {
        p?.unloadModule?.('captions');
        p?.setOption?.('captions', 'track', {});
      } catch {
        // ignore if captions module is not mounted
      }
    };

    const syncPlayerVolume = (p: typeof ytPlayerRef.current) => {
      if (!p) return;
      const curSleep = sleepRemainingSecRef.current;
      const sleepF = curSleep !== null && curSleep <= 30 ? Math.max(0.15, curSleep / 30) : 1;
      if (isMutedRef.current || volumeRef.current <= 0) {
        p.mute?.();
      } else {
        p.unMute?.();
        p.setVolume?.(Math.round(volumeRef.current * sleepF * 100));
      }
    };

    const scheduleAutoplayWatchdog = (p: typeof ytPlayerRef.current) => {
      if (watchdog1) window.clearTimeout(watchdog1);
      if (watchdog2) window.clearTimeout(watchdog2);
      watchdog1 = window.setTimeout(() => {
        if (cancelled || !isPlayingRef.current || !p) return;
        const st = p.getPlayerState?.();
        if (st === -1 || st === 2 || st === 5 || st === undefined) {
          p.playVideo?.();
        }
      }, 350);
      watchdog2 = window.setTimeout(() => {
        if (cancelled || !isPlayingRef.current || !p) return;
        const st = p.getPlayerState?.();
        if (st === -1 || st === 2 || st === 5) {
          try {
            autoplayForcedMute = true;
            p.mute?.();
            p.playVideo?.();
            setYtAutoplayMuted(true);
          } catch {
            // ignore
          }
        }
      }, 1200);
    };

    const startPoll = () => {
      if (pollId) window.clearInterval(pollId);
      pollId = window.setInterval(() => {
        const p = ytPlayerRef.current;
        if (!p) return;
        const ct = p.getCurrentTime?.();
        const dur = p.getDuration?.();
        if (typeof dur === 'number' && dur > 5) {
          const roundedDur = Math.round(dur);
          if (roundedDur !== lastPolledDurRef.current) {
            lastPolledDurRef.current = roundedDur;
            setYtDurationOverride(roundedDur);
          }
        }
        if (typeof ct === 'number' && !Number.isNaN(ct)) {
          const sec = Math.floor(ct);
          if (sec !== lastPolledSecRef.current) {
            lastPolledSecRef.current = sec;
            setCurrentTime(sec);
          }
          if (ct > 0.05 && !videoBootReadyRef.current) {
            videoBootReadyRef.current = true;
            setVideoBootReady(true);
          }
        }
      }, 250);
    };

    const mountPlayer = () => {
      if (cancelled || !ytWin.YT?.Player || !ytHostRef.current) return;
      const canReuse =
        ytPlayerReadyRef.current &&
        !ytLastErrorRef.current &&
        typeof ytPlayerRef.current?.loadVideoById === 'function' &&
        Boolean(ytHostRef.current.querySelector('iframe'));

      if (canReuse && ytPlayerRef.current) {
        autoplayForcedMute = false;
        ytPlayerRef.current.loadVideoById!(currentTrack.videoId!);
        syncPlayerVolume(ytPlayerRef.current);
        if (isPlayingRef.current) {
          ytPlayerRef.current.playVideo?.();
          scheduleAutoplayWatchdog(ytPlayerRef.current);
        }
        stripCaptions(ytPlayerRef.current);
        startPoll();
        return;
      }

      if (ytPlayerRef.current?.destroy) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // ignore
        }
        ytPlayerRef.current = null;
      }
      ytPlayerReadyRef.current = false;
      ytLastErrorRef.current = false;
      autoplayForcedMute = false;

      ytHostRef.current.innerHTML = '';
      const mountEl = document.createElement('div');
      mountEl.style.width = '100%';
      mountEl.style.height = '100%';
      ytHostRef.current.appendChild(mountEl);

      ytPlayerRef.current = new ytWin.YT.Player(mountEl, {
        videoId: currentTrack.videoId,
        width: '100%',
        height: '100%',
        playerVars: {
          autoplay: isPlayingRef.current ? 1 : 0,
          controls: 0,
          disablekb: 1,
          fs: 0,
          cc_load_policy: 0,
          iv_load_policy: 3,
          modestbranding: 1,
          rel: 0,
          playsinline: 1,
          enablejsapi: 1,
          origin: window.location.origin
        },
        events: {
          onReady: (ev: { target: typeof ytPlayerRef.current }) => {
            if (cancelled) return;
            ytPlayerReadyRef.current = true;
            ytLastErrorRef.current = false;
            syncPlayerVolume(ev.target);
            stripCaptions(ev.target);
            if (isPlayingRef.current) {
              ev.target?.playVideo?.();
              scheduleAutoplayWatchdog(ev.target);
            } else {
              ev.target?.pauseVideo?.();
            }
            startPoll();
          },
          onStateChange: (ev: { data: number; target?: typeof ytPlayerRef.current }) => {
            if (ev.data === 1) {
              if (!videoBootReadyRef.current) {
                videoBootReadyRef.current = true;
                setVideoBootReady(true);
              }
              const playerTarget = ev.target ?? ytPlayerRef.current;
              stripCaptions(playerTarget);
              if (autoplayForcedMute && playerTarget?.isMuted?.() && !isMutedRef.current) {
                setYtAutoplayMuted(true);
              } else {
                autoplayForcedMute = false;
                syncPlayerVolume(playerTarget);
                setYtAutoplayMuted(false);
              }
            } else if (ev.data === 0) {
              handleNextRef.current();
            }
          },
          onError: (ev: { data: number }) => {
            ytLastErrorRef.current = true;
            videoBootReadyRef.current = true;
            setVideoBootReady(true);
            if (ev.data === 153 || ev.data === 101 || ev.data === 150 || ev.data === 2 || ev.data === 5) {
              setYtEmbedError(
                'This track restricts web embeds — use Electron Desktop for unrestricted playback or try another result.'
              );
            }
          }
        }
      });
    };

    if (!ytWin.YT?.Player) {
      const existing = document.querySelector('script[src*="youtube.com/iframe_api"]');
      if (!existing) {
        const tag = document.createElement('script');
        tag.src = 'https://www.youtube.com/iframe_api';
        document.head.appendChild(tag);
      }
      const prevReady = ytWin.onYouTubeIframeAPIReady;
      ytWin.onYouTubeIframeAPIReady = () => {
        prevReady?.();
        mountPlayer();
      };
      const waitId = window.setInterval(() => {
        if (ytWin.YT?.Player) {
          window.clearInterval(waitId);
          mountPlayer();
        }
      }, 50);
      return () => {
        cancelled = true;
        window.clearInterval(waitId);
        if (watchdog1) window.clearTimeout(watchdog1);
        if (watchdog2) window.clearTimeout(watchdog2);
        if (pollId) window.clearInterval(pollId);
      };
    }

    mountPlayer();
    return () => {
      cancelled = true;
      if (watchdog1) window.clearTimeout(watchdog1);
      if (watchdog2) window.clearTimeout(watchdog2);
      if (pollId) window.clearInterval(pollId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasActiveYoutube, currentTrack.videoId]);

  useEffect(() => {
    const p = ytPlayerRef.current;
    if (!p || !hasActiveYoutube || !ytPlayerReadyRef.current) return;
    if (isPlaying) {
      if (!isMuted && p.isMuted?.()) {
        p.unMute?.();
        p.setVolume?.(Math.round(volume * 100));
        setYtAutoplayMuted(false);
      }
      p.playVideo?.();
    } else {
      p.pauseVideo?.();
    }
  }, [isPlaying, hasActiveYoutube, isMuted, volume]);

  useEffect(() => {
    const p = ytPlayerRef.current;
    if (!p || !hasActiveYoutube || !ytPlayerReadyRef.current) return;
    const sleepF =
      sleepRemainingSec !== null && sleepRemainingSec <= 30
        ? Math.max(0.15, sleepRemainingSec / 30)
        : 1;
    if (isMuted) {
      p.mute?.();
    } else {
      p.unMute?.();
      p.setVolume?.(Math.round(volume * sleepF * 100));
      setYtAutoplayMuted(false);
    }
  }, [volume, isMuted, sleepRemainingSec, hasActiveYoutube]);

  useEffect(() => {
    if (!isPlaying || hasActiveYoutube) return;
    const timer = window.setInterval(() => {
      setCurrentTime((prev) => {
        if (prev + 1 >= currentTrack.duration) {
          handleNext();
          return 0;
        }
        return prev + 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying, hasActiveYoutube, currentTrack.id, currentTrack.duration, upcomingTracks]);

  // Audio-reactive video stage atmospheric canvas background (only runs when YouTube embed is not covering it)
  useEffect(() => {
    if (!videoMode || (hasActiveYoutube && !ytEmbedError)) return;
    const canvas = videoCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let phase = 0;
    const detector = new BeatDetector();
    const freqBuf = analyserNode ? new Uint8Array(analyserNode.frequencyBinCount) : null;

    const draw = () => {
      if (document.hidden) {
        rafId = window.requestAnimationFrame(draw);
        return;
      }
      const w = canvas.width;
      const h = canvas.height;
      phase += isPlaying ? 0.042 : 0.008;
      const bands = detector.sample(analyserNode, freqBuf, isPlaying, phase);

      const [lr, lg, lb] = displayPaletteRef.current.left;
      const [cr, cg, cb] = displayPaletteRef.current.center;
      const [rr, rg, rb] = displayPaletteRef.current.right;

      ctx.fillStyle = '#07070b';
      ctx.fillRect(0, 0, w, h);

      const pulseBoost = bands.bass * 0.25 + bands.beatPulse * 0.22;
      const x1 = w * (0.28 + Math.sin(phase * 0.65) * (0.08 + bands.mids * 0.05));
      const y1 = h * (0.42 + Math.cos(phase * 0.55) * (0.08 + bands.mids * 0.04));
      const g1 = ctx.createRadialGradient(x1, y1, 16, x1, y1, w * (0.5 + pulseBoost * 0.2));
      g1.addColorStop(0, `rgba(${lr}, ${lg}, ${lb}, ${Math.min(0.95, 0.58 + pulseBoost).toFixed(3)})`);
      g1.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g1;
      ctx.fillRect(0, 0, w, h);

      const x2 = w * (0.72 + Math.cos(phase * 0.6) * (0.08 + bands.highs * 0.05));
      const y2 = h * (0.56 + Math.sin(phase * 0.5) * (0.08 + bands.highs * 0.04));
      const g2 = ctx.createRadialGradient(x2, y2, 16, x2, y2, w * (0.48 + pulseBoost * 0.18));
      g2.addColorStop(0, `rgba(${rr}, ${rg}, ${rb}, ${Math.min(0.92, 0.54 + pulseBoost).toFixed(3)})`);
      g2.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g2;
      ctx.fillRect(0, 0, w, h);

      const g3 = ctx.createRadialGradient(
        w * 0.5,
        h * 0.48,
        10,
        w * 0.5,
        h * 0.48,
        w * (0.36 + bands.beatPulse * 0.22)
      );
      g3.addColorStop(0, `rgba(${cr}, ${cg}, ${cb}, ${Math.min(0.85, 0.36 + bands.beatPulse * 0.42).toFixed(3)})`);
      g3.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g3;
      ctx.fillRect(0, 0, w, h);

      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(rafId);
  }, [videoMode, isPlaying, analyserNode, hasActiveYoutube, ytEmbedError]);

  const buildYoutubeTrackItem = useCallback((item: YoutubeSearchResult): TrackItem => {
    return {
      id: `yt_${item.videoId}`,
      videoId: item.videoId,
      thumbnailUrl: `/api/youtube/thumb?id=${encodeURIComponent(item.videoId)}`,
      title: item.title,
      artist: item.artist,
      duration: item.duration || 210,
      palette: standbyPalette,
      freqHz: 220,
      lyrics: []
    };
  }, [standbyPalette]);

  useEffect(() => {
    if (!hasActiveYoutube || !currentTrack.videoId || !videoBootReady) return;

    const vid = currentTrack.videoId;
    let cancelled = false;
    let sampleTimer = 0;

    interface StoryboardMeta {
      available: boolean;
      levelIndex: number;
      width: number;
      height: number;
      count: number;
      cols: number;
      rows: number;
      intervalMs: number;
      sheetPattern: string;
      baseUrl: string;
      sigh: string;
    }

    const sheetCache = new Map<number, HTMLImageElement>();
    const pendingSheets = new Set<number>();

    const buildSheetProxyUrl = (spec: StoryboardMeta, sheetIdx: number) => {
      const token = spec.sheetPattern === 'default' ? 'default' : `M${sheetIdx}`;
      const raw = `${spec.baseUrl
        .replace('$L', String(spec.levelIndex))
        .replace('$N', token)}&sigh=${spec.sigh}`;
      return `/api/youtube/sb-img?url=${encodeURIComponent(raw)}`;
    };

    const loadSheet = (spec: StoryboardMeta, sheetIdx: number) => {
      if (sheetCache.has(sheetIdx) || pendingSheets.has(sheetIdx)) return;
      pendingSheets.add(sheetIdx);
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        pendingSheets.delete(sheetIdx);
        if (!cancelled) sheetCache.set(sheetIdx, img);
      };
      img.onerror = () => {
        pendingSheets.delete(sheetIdx);
      };
      img.src = buildSheetProxyUrl(spec, sheetIdx);
    };

    fetch(`/api/youtube/storyboard?videoId=${encodeURIComponent(vid)}`)
      .then((r) => r.json())
      .then((spec: StoryboardMeta) => {
        if (cancelled || !spec.available) return;
        loadSheet(spec, 0);

        let lastFrameIdx = -1;
        const perSheet = Math.max(1, spec.cols * spec.rows);

        const tick = () => {
          if (cancelled) return;
          const playerTime = ytPlayerRef.current?.getCurrentTime?.();
          const sec =
            typeof playerTime === 'number' && !Number.isNaN(playerTime)
              ? playerTime
              : currentTimeRef.current;
          const totalDur = Math.max(10, ytPlayerRef.current?.getDuration?.() || effectiveDuration || 200);
          const intervalMs =
            spec.intervalMs > 0 ? spec.intervalMs : Math.max(400, (totalDur * 1000) / spec.count);

          const frameIdx = Math.max(0, Math.min(spec.count - 1, Math.floor((sec * 1000) / intervalMs)));
          const sheetIdx = Math.floor(frameIdx / perSheet);
          loadSheet(spec, sheetIdx);
          if ((frameIdx % perSheet) > perSheet * 0.65) {
            loadSheet(spec, sheetIdx + 1);
          }

          if (frameIdx !== lastFrameIdx) {
            const sheetImg = sheetCache.get(sheetIdx);
            if (sheetImg && sheetImg.complete && sheetImg.naturalWidth > 0) {
              const localIdx = frameIdx % perSheet;
              const col = localIdx % spec.cols;
              const row = Math.floor(localIdx / spec.cols);
              const extracted = extractFrameGridFromImage(
                sheetImg,
                col * spec.width,
                row * spec.height,
                spec.width,
                spec.height
              );
              if (extracted) {
                lastFrameIdx = frameIdx;
                setLiveVideoGrid(extracted.grid);
                setLiveVideoPalette(extracted.palette);
              }
            }
          }
        };

        sampleTimer = window.setInterval(tick, 180);
        tick();
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      if (sampleTimer) window.clearInterval(sampleTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasActiveYoutube, currentTrack.id, currentTrack.videoId, videoBootReady]);

  const preloadedThumbIdsRef = useRef<Set<string>>(new Set());

  const enrichTrackFromThumb = useCallback((trackId: string, videoId: string) => {
    preloadedThumbIdsRef.current.add(trackId);
    analyzeThumbnailUrl(`/api/youtube/thumb?id=${encodeURIComponent(videoId)}`).then((info) => {
      if (!info) return;
      setCropScaleMap((prev) => (prev[trackId] === info.cropScale ? prev : { ...prev, [trackId]: info.cropScale }));
      setTrackGridMap((prev) => (prev[trackId] ? prev : { ...prev, [trackId]: info.grid }));
      setDynamicTracks((prev) => {
        const target = prev[trackId];
        if (!target) return prev;
        return { ...prev, [trackId]: { ...target, palette: info.palette } };
      });
    });
  }, []);

  const syncYoutubeRelatedQueue = useCallback(
    (videoId: string, currentId: string) => {
      if (!videoId) return;
      fetch(`/api/youtube/related?videoId=${encodeURIComponent(videoId)}`)
        .then((r) => r.json())
        .then((data: { items?: YoutubeSearchResult[] }) => {
          const related = Array.isArray(data.items) ? data.items : [];
          if (related.length === 0) return;
          const addedIds: string[] = [];
          const nextMap: Record<string, TrackItem> = {};
          for (const rel of related) {
            const relTrack = buildYoutubeTrackItem(rel);
            nextMap[relTrack.id] = relTrack;
            addedIds.push(relTrack.id);
          }
          setDynamicTracks((prev) => ({ ...nextMap, ...prev }));
          setUpcomingIds((prev) => {
            const manual = prev.filter(
              (id) => userQueuedIdsRef.current.has(id) && id !== currentId && !addedIds.includes(id)
            );
            return [...manual, ...addedIds.filter((id) => id !== currentId)];
          });
        })
        .catch(() => {});
    },
    [buildYoutubeTrackItem]
  );

  // Phase 2 after video playback starts: enrich thumb palette, fetch related queue & pre-warm next thumbs
  useEffect(() => {
    if (!videoBootReady || !currentTrack.videoId) return;
    if (!preloadedThumbIdsRef.current.has(currentTrack.id)) {
      enrichTrackFromThumb(currentTrack.id, currentTrack.videoId);
    }
    syncYoutubeRelatedQueue(currentTrack.videoId, currentTrack.id);
  }, [videoBootReady, currentTrack.id, currentTrack.videoId, enrichTrackFromThumb, syncYoutubeRelatedQueue]);

  useEffect(() => {
    if (!videoBootReady) return;
    let count = 0;
    for (const track of upcomingTracks) {
      if (track.videoId && !preloadedThumbIdsRef.current.has(track.id)) {
        enrichTrackFromThumb(track.id, track.videoId);
        if (++count >= 3) break;
      }
    }
  }, [upcomingTracks, videoBootReady, enrichTrackFromThumb]);

  // Sync Discord Rich Presence when playback metadata/state changes or user seeks
  useEffect(() => {
    const cleanClientId = settings.discordClientId.trim();
    const sig = JSON.stringify([
      settings.discordRpcEnabled,
      cleanClientId,
      currentTrack.videoId || '',
      currentTrack.title,
      currentTrack.artist,
      isPlaying,
      videoMode,
      Math.floor(effectiveDuration)
    ]);
    const now = Date.now();
    const prev = lastDiscordSyncRef.current;
    const elapsedSec = (now - prev.sentAt) / 1000;
    const seekJumped =
      prev.sentAt > 0 &&
      isPlaying &&
      effectiveDuration > 0 &&
      Math.abs(currentTime - prev.pos - elapsedSec) > 3.2;

    if (sig === prev.sig && !seekJumped) return;

    lastDiscordSyncRef.current = { sig, pos: currentTime, sentAt: now };
    fetch('/api/discord-rpc/update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        enabled: settings.discordRpcEnabled,
        clientId: cleanClientId,
        videoId: currentTrack.videoId || '',
        title: currentTrack.title,
        artist: currentTrack.artist,
        isPlaying,
        videoMode,
        currentTime,
        duration: effectiveDuration
      })
    })
      .then((r) => r.json())
      .then((data: { status?: { status: string; message: string; username?: string } }) => {
        if (data?.status) setDiscordStatus(data.status);
      })
      .catch(() => {});
  }, [
    settings.discordRpcEnabled,
    settings.discordClientId,
    currentTrack.videoId,
    currentTrack.title,
    currentTrack.artist,
    isPlaying,
    videoMode,
    effectiveDuration,
    currentTime
  ]);

  useEffect(() => {
    if (!customizeOpen) return;
    fetch('/api/discord-rpc/status')
      .then((r) => r.json())
      .then((st: { status: string; message: string; username?: string }) => {
        if (st && st.status) setDiscordStatus(st);
      })
      .catch(() => {});
  }, [customizeOpen]);

  useEffect(() => {
    const handleUnload = () => {
      if (navigator.sendBeacon) {
        navigator.sendBeacon('/api/discord-rpc/clear', '{}');
      }
    };
    window.addEventListener('beforeunload', handleUnload);
    return () => window.removeEventListener('beforeunload', handleUnload);
  }, []);

  const selectTrack = (targetId: string) => {
    if (!targetId || !trackMap.has(targetId)) return;
    if (targetId === currentTrackId) {
      setCurrentTime(0);
      setIsPlaying(true);
      return;
    }

    const previousId = currentTrackId;
    userQueuedIdsRef.current.delete(targetId);
    setCurrentTrackId(targetId);
    setCurrentTime(0);
    setIsPlaying(true);

    setHistoryIds((prev) => [previousId, ...prev.filter((id) => id !== previousId && id !== targetId)]);
    setUpcomingIds((prev) => prev.filter((id) => id !== targetId && id !== previousId));
  };

  const handleAddYoutubeToQueue = useCallback(
    (item: YoutubeSearchResult) => {
      const track = buildYoutubeTrackItem(item);
      userQueuedIdsRef.current.add(track.id);
      setDynamicTracks((prev) => ({ ...prev, [track.id]: track }));
      enrichTrackFromThumb(track.id, item.videoId);
      setUpcomingIds((prev) => (prev.includes(track.id) || track.id === currentTrackId ? prev : [track.id, ...prev]));
    },
    [buildYoutubeTrackItem, enrichTrackFromThumb, currentTrackId]
  );

  const handlePlayYoutubeNow = useCallback(
    (item: YoutubeSearchResult) => {
      const track = buildYoutubeTrackItem(item);
      userQueuedIdsRef.current.delete(track.id);
      setDynamicTracks((prev) => ({ ...prev, [track.id]: track }));

      const previousId = currentTrackId;
      setCurrentTrackId(track.id);
      setCurrentTime(0);
      setIsPlaying(true);
      setHistoryIds((prev) =>
        previousId && previousId !== track.id
          ? [previousId, ...prev.filter((id) => id !== previousId && id !== track.id)]
          : prev
      );
      setUpcomingIds((prev) => prev.filter((id) => id !== track.id && id !== previousId));
    },
    [buildYoutubeTrackItem, currentTrackId]
  );

  const handleNext = () => {
    if (upcomingTracks.length > 0) {
      selectTrack(upcomingTracks[0].id);
    } else if (historyTracks.length > 0) {
      selectTrack(historyTracks[historyTracks.length - 1].id);
    }
  };
  handleNextRef.current = handleNext;

  const handlePrev = () => {
    if (currentTime > 3) {
      setCurrentTime(0);
      if (hasActiveYoutube) ytPlayerRef.current?.seekTo?.(0, true);
      return;
    }
    if (historyTracks.length > 0) {
      selectTrack(historyTracks[0].id);
    } else {
      setCurrentTime(0);
      if (hasActiveYoutube) ytPlayerRef.current?.seekTo?.(0, true);
    }
  };

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const sec = Math.round(pct * effectiveDuration);
    setCurrentTime(sec);
    if (hasActiveYoutube) ytPlayerRef.current?.seekTo?.(sec, true);
  };

  // Sleep Timer countdown (fades volume & ambient light smoothly over the final 30s)
  useEffect(() => {
    if (sleepRemainingSec === null) return;
    if (sleepRemainingSec <= 0) {
      setIsPlaying(false);
      setSleepRemainingSec(null);
      return;
    }
    const id = window.setInterval(() => {
      setSleepRemainingSec((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          setIsPlaying(false);
          return null;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [sleepRemainingSec]);

  const handleSetSleepTimer = useCallback((minutes: number) => {
    if (minutes <= 0) {
      setSleepRemainingSec(null);
    } else {
      setSleepRemainingSec(minutes * 60);
    }
    setSleepMenuOpen(false);
  }, []);

  // Audio Output Device enumeration & sink switching
  const refreshAudioOutputs = useCallback(async (requestPermission = false) => {
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
        setAudioOutputs([{ deviceId: 'default', label: 'System Default Output' }]);
        return;
      }
      if (requestPermission && navigator.mediaDevices.getUserMedia) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          stream.getTracks().forEach((t) => t.stop());
        } catch {
          setSoundStatusMsg('Microphone permission denied — showing default output.');
        }
      }
      const devices = await navigator.mediaDevices.enumerateDevices();
      const outputs = devices.filter((d) => d.kind === 'audiooutput');
      if (outputs.length === 0) {
        setAudioOutputs([{ deviceId: 'default', label: 'System Default Output' }]);
        return;
      }
      setAudioOutputs(
        outputs.map((d, idx) => ({
          deviceId: d.deviceId || 'default',
          label:
            d.label ||
            (d.deviceId === 'default'
              ? 'System Default Output'
              : `Audio Output ${idx + 1}`)
        }))
      );
      setSoundStatusMsg(null);
    } catch {
      setAudioOutputs([{ deviceId: 'default', label: 'System Default Output' }]);
    }
  }, []);

  useEffect(() => {
    refreshAudioOutputs(false);
    const media = navigator.mediaDevices;
    if (!media || !media.addEventListener) return;
    const onChange = () => refreshAudioOutputs(false);
    media.addEventListener('devicechange', onChange);
    return () => media.removeEventListener('devicechange', onChange);
  }, [refreshAudioOutputs]);

  const handleSelectAudioOutput = async (deviceId: string, label?: string) => {
    setSelectedSinkId(deviceId);
    try {
      window.localStorage.setItem(AUDIO_SINK_STORAGE_KEY, deviceId);
      if (label) window.localStorage.setItem(AUDIO_SINK_LABEL_KEY, label);
    } catch {
      // Ignore storage errors
    }

    const sinkTarget = deviceId === 'default' ? '' : deviceId;
    const mediaEls = document.querySelectorAll('audio, video');
    for (const el of mediaEls) {
      const sinkEl = el as HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> };
      if (typeof sinkEl.setSinkId === 'function') {
        try {
          await sinkEl.setSinkId(sinkTarget);
        } catch {
          // Ignore unsupported element sink error
        }
      }
    }

    const ctx = audioCtxRef.current as SinkCapableAudioContext | null;
    if (ctx && typeof ctx.setSinkId === 'function') {
      try {
        await ctx.setSinkId(sinkTarget);
        setSoundStatusMsg(`Default output set to ${label || 'selected device'}`);
      } catch {
        setSoundStatusMsg('Browser blocked switching to this output');
      }
    } else {
      setSoundStatusMsg(
        'Saved as app default (OS default switching requires Desktop Electron)'
      );
    }
    setSoundMenuOpen(false);
  };

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'SELECT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((v) => !v);
      } else if (e.key === '/' && !e.shiftKey) {
        e.preventDefault();
        setSearchOpen(true);
      } else if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
      } else if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (e.shiftKey) handleNext();
        else {
          const next = Math.min(effectiveDuration, currentTime + 5);
          setCurrentTime(next);
          if (hasActiveYoutube) ytPlayerRef.current?.seekTo?.(next, true);
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (e.shiftKey) handlePrev();
        else {
          const next = Math.max(0, currentTime - 5);
          setCurrentTime(next);
          if (hasActiveYoutube) ytPlayerRef.current?.seekTo?.(next, true);
        }
      } else if (e.key.toLowerCase() === 'l') {
        e.preventDefault();
        const next = Math.min(effectiveDuration, currentTime + 10);
        setCurrentTime(next);
        if (hasActiveYoutube) ytPlayerRef.current?.seekTo?.(next, true);
      } else if (e.key.toLowerCase() === 'j') {
        e.preventDefault();
        const next = Math.max(0, currentTime - 10);
        setCurrentTime(next);
        if (hasActiveYoutube) ytPlayerRef.current?.seekTo?.(next, true);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setIsMuted(false);
        setVolume((v) => Math.min(1, Number((v + 0.05).toFixed(2))));
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setVolume((v) => Math.max(0, Number((v - 0.05).toFixed(2))));
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        setIsMuted((m) => !m);
      } else if (e.key.toLowerCase() === 'v') {
        e.preventDefault();
        setVideoMode((v) => !v);
      } else if (e.key.toLowerCase() === 'c') {
        e.preventDefault();
        setCustomizeOpen((s) => !s);
      } else if (e.key.toLowerCase() === 'q') {
        e.preventDefault();
        setQueueHiddenManual((h) => !h);
      } else if (e.key.toLowerCase() === 't') {
        e.preventDefault();
        setSoundMenuOpen(false);
        setSleepMenuOpen((s) => !s);
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        } else {
          document.documentElement.requestFullscreen().catch(() => {});
        }
      } else if (e.key === 'Escape') {
        setCustomizeOpen(false);
        setFixModalOpen(false);
        setSearchOpen(false);
        setLyricsOpen(false);
        setShortcutsOpen(false);
        setSleepMenuOpen(false);
        setSoundMenuOpen(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTrack.id, effectiveDuration, upcomingTracks, historyTracks, currentTime, hasActiveYoutube]);

  useEffect(() => {
    currentTimeRef.current = currentTime;
  }, [currentTime]);

  useEffect(() => {
    try {
      window.localStorage.setItem(AI_LYRICS_CACHE_KEY, JSON.stringify(aiLyricsMap));
    } catch {
      // Ignore storage quota issues
    }
  }, [aiLyricsMap]);

  const stopLiveTranscription = useCallback(() => {
    liveStopFlagRef.current = true;
    try {
      if (liveRecorderRef.current && liveRecorderRef.current.state !== 'inactive') {
        liveRecorderRef.current.stop();
      }
    } catch {
      // Ignore stop errors
    }
    liveRecorderRef.current = null;
    if (liveStreamRef.current) {
      liveStreamRef.current.getTracks().forEach((t) => t.stop());
      liveStreamRef.current = null;
    }
    setLiveListening(false);
  }, []);

  useEffect(() => {
    return () => stopLiveTranscription();
  }, [stopLiveTranscription]);

  const runAiLyricsLookup = useCallback(
    async (track: TrackItem) => {
      setAiLyricsLoading(true);
      setAiLyricsError(null);
      try {
        const res = await fetch('/api/ai-lyrics/lookup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: track.title,
            artist: track.artist,
            duration: track.duration,
            languageHint: settings.aiLyricsLanguage,
            translateToEnglish: settings.aiLyricsTranslate
          })
        });
        const data = (await res.json()) as {
          found?: boolean;
          lines?: LyricLine[];
          detectedLanguage?: string;
          sources?: AiGroundingSource[];
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || 'AI lyrics lookup failed');
        }
        if (data.found && Array.isArray(data.lines) && data.lines.length > 0) {
          setAiLyricsMap((prev) => ({
            ...prev,
            [track.id]: {
              lines: data.lines!,
              source: 'ai-search',
              detectedLanguage: data.detectedLanguage,
              sources: data.sources
            }
          }));
        } else {
          setAiLyricsError('No online lyrics found — tap Listen Live to transcribe audio.');
        }
      } catch (err) {
        setAiLyricsError(err instanceof Error ? err.message : 'AI lyrics lookup failed');
      } finally {
        setAiLyricsLoading(false);
      }
    },
    [settings.aiLyricsLanguage, settings.aiLyricsTranslate]
  );

  const startLiveTranscription = useCallback(async () => {
    if (liveListening) {
      stopLiveTranscription();
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
      setAiLyricsError('Audio recording is unavailable in this browser.');
      return;
    }

    setAiLyricsError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      liveStreamRef.current = stream;
      liveStopFlagRef.current = false;
      setLiveListening(true);

      const targetTrackId = currentTrack.id;
      const targetTitle = currentTrack.title;
      const targetArtist = currentTrack.artist;

      const recordNextChunk = () => {
        if (liveStopFlagRef.current || !liveStreamRef.current) return;
        const chunkOffset = currentTimeRef.current;
        const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : 'audio/webm';
        const recorder = new MediaRecorder(liveStreamRef.current, { mimeType });
        liveRecorderRef.current = recorder;
        const chunks: BlobPart[] = [];

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) chunks.push(ev.data);
        };

        recorder.onstop = async () => {
          const blob = new Blob(chunks, { type: mimeType });
          if (blob.size > 500) {
            try {
              const base64 = await new Promise<string>((resolve, reject) => {
                const reader = new FileReader();
                reader.onloadend = () => resolve(String(reader.result || ''));
                reader.onerror = () => reject(new Error('Failed to encode audio'));
                reader.readAsDataURL(blob);
              });
              const res = await fetch('/api/ai-lyrics/transcribe', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  audioBase64: base64,
                  mimeType: mimeType.split(';')[0],
                  offsetSec: chunkOffset,
                  title: targetTitle,
                  artist: targetArtist,
                  languageHint: settings.aiLyricsLanguage,
                  translateToEnglish: settings.aiLyricsTranslate
                })
              });
              const data = (await res.json()) as { lines?: LyricLine[]; error?: string };
              if (!res.ok) {
                setAiLyricsError(data.error || 'Live transcription failed');
              } else if (Array.isArray(data.lines) && data.lines.length > 0) {
                setAiLyricsMap((prev) => {
                  const existing = prev[targetTrackId]?.lines || [];
                  const merged = [...existing, ...data.lines!]
                    .filter(
                      (line, idx, arr) =>
                        arr.findIndex(
                          (x) => x.text === line.text && Math.abs(x.time - line.time) <= 3
                        ) === idx
                    )
                    .sort((a, b) => a.time - b.time);
                  return {
                    ...prev,
                    [targetTrackId]: {
                      lines: merged,
                      source: 'ai-audio',
                      detectedLanguage: prev[targetTrackId]?.detectedLanguage || 'Live Audio'
                    }
                  };
                });
              }
            } catch (err) {
              setAiLyricsError(err instanceof Error ? err.message : 'Audio upload error');
            }
          }
          if (!liveStopFlagRef.current) {
            recordNextChunk();
          }
        };

        recorder.start();
        window.setTimeout(() => {
          if (recorder.state === 'recording') {
            recorder.stop();
          }
        }, 6000);
      };

      recordNextChunk();
    } catch {
      setAiLyricsError('Microphone permission denied — allow mic access for live audio lyrics.');
      setLiveListening(false);
    }
  }, [
    liveListening,
    stopLiveTranscription,
    currentTrack.id,
    currentTrack.title,
    currentTrack.artist,
    settings.aiLyricsLanguage,
    settings.aiLyricsTranslate
  ]);

  // Automatic AI lyrics lookup when a track has no built-in lyrics (runs after video starts)
  useEffect(() => {
    stopLiveTranscription();
    setAiLyricsError(null);
    if (!settings.showLyrics || !settings.aiLyricsEnabled) return;
    if (currentTrack.videoId && !videoBootReady) return;
    if (currentTrack.lyrics.length > 0) return;
    if (aiLyricsMap[currentTrack.id]?.lines?.length) return;
    runAiLyricsLookup(currentTrack);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTrack.id, settings.showLyrics, settings.aiLyricsEnabled, videoBootReady]);

  const activeCachedLyrics = aiLyricsMap[currentTrack.id];
  const resolvedLyrics: LyricLine[] = useMemo(() => {
    if (currentTrack.lyrics.length > 0) return currentTrack.lyrics;
    return activeCachedLyrics?.lines ?? [];
  }, [currentTrack.lyrics, activeCachedLyrics]);

  // Translate existing lyrics to English when translation toggle is enabled
  useEffect(() => {
    if (!settings.aiLyricsTranslate || resolvedLyrics.length === 0) return;
    const needsTranslation = resolvedLyrics.some((l) => !l.translation);
    if (!needsTranslation) return;

    let cancelled = false;
    fetch('/api/ai-lyrics/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lines: resolvedLyrics, targetLanguage: 'English' })
    })
      .then((r) => r.json())
      .then((data: { lines?: LyricLine[]; error?: string }) => {
        if (cancelled || !Array.isArray(data.lines) || data.lines.length === 0) return;
        setAiLyricsMap((prev) => ({
          ...prev,
          [currentTrack.id]: {
            lines: data.lines!,
            source: prev[currentTrack.id]?.source || 'ai-search',
            detectedLanguage: prev[currentTrack.id]?.detectedLanguage,
            sources: prev[currentTrack.id]?.sources
          }
        }));
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [settings.aiLyricsTranslate, currentTrack.id, resolvedLyrics]);

  const displayLyrics: LyricLine[] = useMemo(() => {
    if (currentTrack.lyrics.length > 0 && activeCachedLyrics?.lines?.length === currentTrack.lyrics.length) {
      return activeCachedLyrics.lines;
    }
    return resolvedLyrics;
  }, [currentTrack.lyrics, activeCachedLyrics, resolvedLyrics]);

  const sleepFadeFactor =
    sleepRemainingSec !== null && sleepRemainingSec <= 30
      ? Math.max(0.15, sleepRemainingSec / 30)
      : 1;
  const effectiveVolume = isMuted ? 0 : volume;
  const progressPct = Math.max(0, Math.min(100, (currentTime / Math.max(1, effectiveDuration)) * 100));

  const activeLyricIndex = useMemo(() => {
    if (!displayLyrics || displayLyrics.length === 0) return -1;
    let idx = 0;
    for (let i = 0; i < displayLyrics.length; i++) {
      if (displayLyrics[i].time <= currentTime) idx = i;
      else break;
    }
    return idx;
  }, [displayLyrics, currentTime]);
  const activeLyricLine = activeLyricIndex >= 0 ? displayLyrics[activeLyricIndex] : undefined;
  const activeLyricText = activeLyricLine?.text ?? '';
  const activeLyricTranslation =
    settings.aiLyricsTranslate && activeLyricLine?.translation ? activeLyricLine.translation : '';

  const ambientOverlayStyles = useMemo(
    () => computeAmbientOverlayStyles(displayPalette, settings),
    [displayPalette, settings.boost, settings.position, settings.spread, settings.edgeAura]
  );

  const glassClass = GLASS_CLASSES[settings.glassDepth] ?? GLASS_CLASSES.standard;
  const artWidthClass = videoMode
    ? VIDEO_WIDTH_CLASSES[settings.videoSize] ?? VIDEO_WIDTH_CLASSES.large
    : CARD_WIDTH_CLASSES[settings.cardSize] ?? CARD_WIDTH_CLASSES.balanced;
  const outerRadiusClass = OUTER_RADIUS_CLASSES[settings.cardRadius] ?? OUTER_RADIUS_CLASSES.rounded;
  const innerRadiusClass = INNER_RADIUS_CLASSES[settings.cardRadius] ?? INNER_RADIUS_CLASSES.rounded;
  const clockSizeClass = CLOCK_SIZE_CLASSES[settings.clockSize] ?? CLOCK_SIZE_CLASSES.medium;

  const formattedClock = settings.clock24h
    ? nowTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
    : nowTime
        .toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true })
        .replace(/\s?(AM|PM)$/i, '');

  const formattedDate = nowTime.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric'
  });

  const activeEqMode = videoMode ? 'video' : 'art';
  const activeEqStyle = videoMode ? settings.videoEqStyle : settings.artEqStyle;
  const activeEqPlacement = videoMode ? settings.videoEqPlacement : settings.artEqPlacement;
  const activeEqSens = videoMode ? settings.videoEqSensitivity : settings.artEqSensitivity;
  const activeEqOpacity = videoMode ? settings.videoEqOpacity : settings.artEqOpacity;

  const eqProps = {
    mode: activeEqMode as 'art' | 'video',
    style: activeEqStyle,
    placement: activeEqPlacement,
    isPlaying,
    sensitivity: activeEqSens,
    opacity: activeEqOpacity,
    analyser: analyserNode,
    palette: displayPalette
  };

  const modalLock =
    customizeOpen ||
    fixModalOpen ||
    searchOpen ||
    lyricsOpen ||
    shortcutsOpen ||
    sleepMenuOpen ||
    soundMenuOpen;
  const showTopButtons = !isIdle || topHovered || modalLock;
  const showQueue = (!isIdle && !queueHiddenManual) || queueHovered || queueSearchFocused || modalLock;
  const showDock = !isIdle || dockHovered || modalLock;

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#050507] text-white flex flex-col">
      {/* Full-bleed blurred album artwork layer (with optional smooth track crossfade) */}
      <AnimatePresence mode="sync" initial={false}>
        <motion.img
          key={settings.trackCrossfade ? currentTrack.id : 'static-bg'}
          src={currentArtUrl}
          alt=""
          aria-hidden="true"
          initial={settings.trackCrossfade ? { opacity: 0 } : false}
          animate={{ opacity: isPurpleStandby ? 0.25 : 0.45 }}
          exit={settings.trackCrossfade ? { opacity: 0 } : undefined}
          transition={{ duration: settings.trackCrossfade ? 0.9 : 0 }}
          className="pointer-events-none fixed inset-0 w-full h-full object-cover scale-110 saturate-150 brightness-75"
          style={{
            filter: `blur(${settings.backdropBlur}px) saturate(150%) brightness(0.75)`,
            transform: 'translateZ(0) scale(1.1)',
            willChange: 'transform, opacity',
            contain: 'strict'
          }}
        />
      </AnimatePresence>

      {/* Luminous Multi-Zone YouTube-Ambilight Canvas + Customizable Edge Aura */}
      <AmbilightBackdrop
        grid={targetAmbilightGrid}
        intensity={settings.intensity}
        spread={settings.spread}
        boost={settings.boost}
        position={settings.position}
        ambientReactive={settings.ambientReactive}
        isPlaying={isPlaying}
        analyser={analyserNode}
        sleepFadeFactor={sleepFadeFactor}
        fastTransition={Boolean(videoMode && !isPurpleStandby && liveVideoGrid)}
        targetRef={artWrapRef}
      />
      <div
        ref={ambientOverlayRef}
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 transition-opacity duration-500 z-[1]"
        style={{
          opacity: settings.intensity * sleepFadeFactor,
          background: ambientOverlayStyles.background,
          mixBlendMode: 'soft-light',
          boxShadow: ambientOverlayStyles.boxShadow,
          willChange: 'opacity',
          contain: 'strict'
        }}
      />

      {/* Audio-Reactive Volumetric Ambient Glow + Particle Field + Beat Shockwaves */}
      <AudioReactiveCanvas
        isPlaying={isPlaying}
        analyser={analyserNode}
        palette={displayPalette}
        intensity={settings.intensity}
        spread={settings.spread}
        boost={settings.boost}
        position={settings.position}
        ambientReactive={settings.ambientReactive}
        particleStyle={settings.particleStyle}
        particleDensity={settings.particleDensity}
        beatRipples={settings.beatRipples}
        sleepFadeFactor={sleepFadeFactor}
      />

      {/* Audio-Reactive Screen Edge Frame */}
      <div
        ref={edgeFrameRef}
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[4] border border-transparent transition-opacity duration-500"
        style={{ willChange: 'opacity', contain: 'strict' }}
      />

      {/* Full-screen Backdrop Equalizer Placement */}
      {activeEqPlacement === 'backdrop' && <EqualizerOverlay {...eqProps} />}

      {/* Subtle edge vignette */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_center,transparent_48%,rgba(0,0,0,0.45)_100%)]"
      />

      {/* Spatial Foreground Workspace */}
      <div className="relative z-10 flex-1 min-h-0 flex flex-col px-6 sm:px-8 pt-4 pb-5 max-w-[1440px] w-full mx-auto">
        {/* Top Row */}
        <header className="grid grid-cols-3 items-start shrink-0">
          <span className="text-base sm:text-lg font-semibold tracking-[0.18em] uppercase text-white/80 pt-1.5 whitespace-nowrap shrink-0">
            MajerPlayer
          </span>

          <div
            className="text-center select-none pointer-events-none min-h-[52px] transition-transform duration-[6500ms] ease-in-out"
            style={{
              transform: `translate3d(${Math.round(driftOffset.x * 0.7)}px, ${Math.round(driftOffset.y * 0.5)}px, 0)`
            }}
          >
            {settings.showClock && (
              <>
                {settings.showDate && (
                  <div
                    className="text-xs font-medium tracking-wide"
                    style={{ color: displayPalette.accent }}
                  >
                    {formattedDate}
                  </div>
                )}
                <div
                  className={`font-mono-tabular ${clockSizeClass} font-light tracking-tight text-white/85 leading-none mt-0.5 transition-all duration-300`}
                  style={{
                    fontFamily: CLOCK_FONT_FAMILIES[settings.clockFont],
                    textShadow: `0 6px 28px ${displayPalette.accent}55`
                  }}
                >
                  {formattedClock}
                </div>
              </>
            )}
          </div>

          <div className="flex items-start justify-end pt-1">
            <div
              onMouseEnter={enterTop}
              onMouseLeave={leaveTop}
              className="-m-2.5 p-2.5 min-w-[230px] min-h-[48px] flex items-center justify-end"
            >
              <div
                className={`flex items-center justify-end gap-2 transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                  showTopButtons
                    ? 'translate-y-0 opacity-100 pointer-events-auto'
                    : '-translate-y-4 opacity-0 pointer-events-none'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setVideoMode((v) => !v)}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-white/15 bg-black/40 backdrop-blur-xl hover:bg-white/15 text-xs font-medium text-white/90 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {videoMode ? <Video className="w-3.5 h-3.5" /> : <ImageIcon className="w-3.5 h-3.5" />}
                  <span className="hidden sm:inline">{videoMode ? 'Video' : 'Art'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCustomizeOpen((s) => !s)}
                  className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full border backdrop-blur-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    customizeOpen
                      ? 'border-white/40 bg-white/20 text-white'
                      : 'border-white/15 bg-black/40 hover:bg-white/15 text-white/90'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Customize</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFixModalOpen(true)}
                  className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full bg-white text-zinc-950 hover:bg-zinc-200 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FileCode2 className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">Electron Files</span>
                </button>
              </div>
            </div>
          </div>
        </header>

        {/* Center Spatial Stage */}
        <main className="relative flex-1 min-h-0 flex flex-col lg:flex-row items-center justify-center gap-6 py-2">
          {/* Left-Edge Glass Handle when Queue is Hidden (clean off-screen hide with subtle edge tab) */}
          <button
            type="button"
            onMouseEnter={enterQueue}
            onClick={() => {
              setQueueHiddenManual(false);
              enterQueue();
            }}
            aria-label="Open queue"
            title="Show Queue (Q)"
            style={{ opacity: showQueue ? 0 : settings.queuePeekOpacity }}
            className={`hidden lg:flex fixed left-0 top-1/2 -translate-y-1/2 z-30 flex-col items-center gap-2 py-3.5 px-2 rounded-r-2xl border-y border-r border-white/15 bg-[#0e0e14]/75 backdrop-blur-2xl shadow-2xl transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] cursor-pointer hover:!opacity-100 ${
              showQueue ? '-translate-x-full pointer-events-none' : 'translate-x-0 pointer-events-auto'
            }`}
          >
            <span
              className="w-1 h-5 rounded-full"
              style={{ backgroundColor: displayPalette.accent, boxShadow: `0 0 12px ${displayPalette.accent}` }}
            />
            <ListMusic className="w-3.5 h-3.5 text-white/85" />
            <span className="font-mono-tabular text-[11px] font-semibold" style={{ color: displayPalette.accent }}>
              {totalQueueCount}
            </span>
            <ChevronRight className="w-3.5 h-3.5 text-white/60" />
          </button>

          {/* Left Floating Glass Queue Drawer — Searchable Queue + Clean Off-Edge Tuck */}
          <aside
            onMouseEnter={enterQueue}
            onMouseLeave={leaveQueue}
            className={`order-2 lg:order-none lg:absolute lg:left-0 lg:top-1/2 lg:-translate-y-1/2 lg:w-[356px] w-full z-20 flex flex-col max-h-[38vh] lg:max-h-[64vh] min-h-0 rounded-2xl border border-white/12 bg-[#0d0d13]/62 backdrop-blur-2xl p-3 shadow-[0_24px_64px_rgba(0,0,0,0.65)] transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${
              showQueue
                ? 'translate-x-0 opacity-100 pointer-events-auto'
                : 'lg:-translate-x-[calc(100%+28px)] lg:opacity-0 lg:pointer-events-none opacity-60'
            }`}
          >
            <div className="flex items-center justify-between gap-2 px-1 pb-2.5 shrink-0">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-white">Continue Playing</div>
                <div className="text-[11px] text-white/55">Click track or search below</div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <span
                  className="font-mono-tabular text-xs font-semibold px-1.5"
                  style={{ color: displayPalette.accent }}
                >
                  {totalQueueCount}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setQueueHovered(false);
                    setQueueHiddenManual(true);
                  }}
                  title="Hide queue (Q)"
                  aria-label="Hide queue"
                  className="hidden lg:inline-flex items-center justify-center w-7 h-7 rounded-lg border border-white/10 bg-white/[0.05] hover:bg-white/15 text-white/70 hover:text-white transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Inline Queue & YouTube Search Input */}
            <div className="px-0.5 pb-2.5 shrink-0">
              <div className="flex items-center gap-2 h-9 px-3 rounded-xl border border-white/12 bg-white/[0.06] focus-within:border-white/30 focus-within:bg-white/[0.09] transition-colors">
                {queueYtLoading ? (
                  <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" style={{ color: displayPalette.accent }} />
                ) : (
                  <Search className="w-3.5 h-3.5 shrink-0 text-white/50" />
                )}
                <input
                  type="text"
                  value={queueQuery}
                  onFocus={() => setQueueSearchFocused(true)}
                  onBlur={() => setQueueSearchFocused(false)}
                  onChange={(e) => setQueueQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setQueueQuery('');
                      (e.target as HTMLInputElement).blur();
                    }
                  }}
                  placeholder="Search queue or YouTube..."
                  className="flex-1 min-w-0 bg-transparent text-xs text-white placeholder-white/40 focus:outline-none"
                />
                {queueQuery && (
                  <button
                    type="button"
                    onClick={() => setQueueQuery('')}
                    aria-label="Clear queue search"
                    className="p-0.5 rounded text-white/50 hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setDiscoverInitialQuery(queueQuery.trim() || undefined);
                    setSearchOpen(true);
                  }}
                  title="Open YouTube Home Discover view"
                  className="px-2 py-0.5 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] font-medium text-white/85 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                >
                  Home
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-0.5 space-y-3">
              {/* Active Track — Animated Layout Elevation */}
              {!trimmedQueueQuery && (
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.button
                    key={`active-${currentTrack.id}`}
                    layout="position"
                    initial={{ opacity: 0, y: 10, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -8, scale: 0.96 }}
                    transition={SPRING_QUEUE}
                    whileHover={{ x: 4 }}
                    whileTap={{ scale: 0.985 }}
                    type="button"
                    onClick={() => selectTrack(currentTrack.id)}
                    className="relative w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left border border-white/25 backdrop-blur-2xl cursor-pointer overflow-hidden"
                    style={{
                      background: `linear-gradient(120deg, rgba(255,255,255,0.18) 0%, ${displayPalette.accent}32 100%)`,
                      boxShadow: `0 14px 32px rgba(0,0,0,0.45), 0 0 26px ${displayPalette.accent}38`
                    }}
                  >
                    <img
                      src={currentArtUrl}
                      alt={currentTrack.title}
                      className="w-10 h-10 rounded-lg object-cover shrink-0 border border-white/20"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-white truncate">
                        {currentTrack.title}
                      </div>
                      <div
                        className="text-xs truncate mt-0.5 font-mono-tabular"
                        style={{ color: displayPalette.accent }}
                      >
                        {currentTrack.artist}
                      </div>
                    </div>

                    {/* Animated EQ bars on active queue card */}
                    <span className="flex items-end gap-0.5 h-3.5 shrink-0" aria-hidden="true">
                      {[0, 1, 2].map((barIdx) => (
                        <motion.span
                          key={barIdx}
                          className="w-0.5 rounded-full"
                          style={{ backgroundColor: displayPalette.accent }}
                          animate={
                            isPlaying
                              ? {
                                  height:
                                    barIdx === 0
                                      ? ['4px', '12px', '6px', '14px', '4px']
                                      : barIdx === 1
                                        ? ['12px', '5px', '14px', '7px', '12px']
                                        : ['7px', '14px', '5px', '11px', '7px']
                                }
                              : { height: barIdx === 1 ? '10px' : '6px' }
                          }
                          transition={
                            isPlaying
                              ? {
                                  duration: 0.75 + barIdx * 0.14,
                                  repeat: Infinity,
                                  ease: 'easeInOut'
                                }
                              : { duration: 0.2 }
                          }
                        />
                      ))}
                    </span>
                  </motion.button>
                </AnimatePresence>
              )}

              {/* Up Next */}
              {filteredUpcomingTracks.length > 0 && (
                <div className="space-y-0.5">
                  <div className="px-2 pt-1 pb-1 text-[10px] font-semibold uppercase tracking-widest text-white/45">
                    {trimmedQueueQuery ? 'Matching Queue' : 'Up Next'}
                  </div>
                  <AnimatePresence initial={false}>
                    {filteredUpcomingTracks.map((song, idx) => (
                      <motion.button
                        key={song.id}
                        layout="position"
                        initial={{ opacity: 0, x: -10 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: 14 }}
                        transition={{ ...SPRING_QUEUE, delay: Math.min(idx * 0.025, 0.12) }}
                        whileHover={{ x: 4, backgroundColor: 'rgba(255,255,255,0.09)' }}
                        whileTap={{ scale: 0.985 }}
                        type="button"
                        onClick={() => selectTrack(song.id)}
                        className="w-full flex items-center gap-3 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer"
                      >
                        <img
                          src={renderArtworkDataUrl(song)}
                          alt={song.title}
                          className="w-9 h-9 rounded-lg object-cover shrink-0 border border-white/10"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium text-white/95 truncate">
                            {song.title}
                          </div>
                          <div className="text-xs text-white/55 truncate mt-0.5 font-mono-tabular">
                            Next #{idx + 1} · {song.artist}
                          </div>
                        </div>
                      </motion.button>
                    ))}
                  </AnimatePresence>
                </div>
              )}

              {/* History */}
              {filteredHistoryTracks.length > 0 && (
                <div className="space-y-0.5">
                  <div className="px-2 pt-1 pb-1 text-[10px] font-semibold uppercase tracking-widest text-white/45">
                    History
                  </div>
                  <AnimatePresence initial={false}>
                    {filteredHistoryTracks.map((song, idx) => (
                      <motion.button
                        key={song.id}
                        layout="position"
                        initial={{ opacity: 0, y: -8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 8 }}
                        transition={{ ...SPRING_QUEUE, delay: Math.min(idx * 0.02, 0.1) }}
                        whileHover={{ x: 4, backgroundColor: 'rgba(255,255,255,0.09)' }}
                        whileTap={{ scale: 0.985 }}
                        type="button"
                        onClick={() => selectTrack(song.id)}
                        className="w-full flex items-center gap-3 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer"
                      >
                        <img
                          src={renderArtworkDataUrl(song)}
                          alt={song.title}
                          className="w-9 h-9 rounded-lg object-cover shrink-0 border border-white/10"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium text-white/85 truncate">
                            {song.title}
                          </div>
                          <div className="text-xs text-white/50 truncate mt-0.5">
                            History · {song.artist}
                          </div>
                        </div>
                      </motion.button>
                    ))}
                  </AnimatePresence>
                </div>
              )}

              {/* Inline YouTube Quick Results inside Queue UI */}
              {trimmedQueueQuery.length >= 2 && (
                <div className="space-y-1 pt-1 border-t border-white/10">
                  <div className="flex items-center justify-between px-2 pt-1 pb-0.5">
                    <span className="text-[10px] font-semibold uppercase tracking-widest text-white/45">
                      YouTube Results
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setDiscoverInitialQuery(queueQuery.trim());
                        setSearchOpen(true);
                      }}
                      className="text-[11px] font-medium hover:underline cursor-pointer"
                      style={{ color: displayPalette.accent }}
                    >
                      All in Home ↗
                    </button>
                  </div>

                  {queueYtResults.map((item) => (
                    <div
                      key={item.videoId}
                      className="group flex items-center gap-2.5 px-2 py-1.5 rounded-xl hover:bg-white/[0.08] transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          handlePlayYoutubeNow(item);
                          setQueueQuery('');
                        }}
                        className="flex-1 min-w-0 flex items-center gap-2.5 text-left cursor-pointer"
                      >
                        <div className="relative w-12 h-8 rounded-lg overflow-hidden shrink-0 bg-zinc-900 border border-white/10">
                          <img
                            src={`/api/youtube/thumb?id=${encodeURIComponent(item.videoId)}`}
                            alt={item.title}
                            className="w-full h-full object-cover"
                          />
                          <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                            <Play className="w-3.5 h-3.5 fill-white text-white" />
                          </div>
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-medium text-white truncate">{item.title}</div>
                          <div className="text-[11px] text-white/55 truncate">
                            {item.artist}
                            {item.durationText ? ` · ${item.durationText}` : ''}
                          </div>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAddYoutubeToQueue(item)}
                        title="Add to Up Next"
                        className="w-7 h-7 rounded-lg border border-white/10 bg-white/[0.05] hover:bg-white/20 text-white/80 hover:text-white inline-flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>

          {/* Center Floating Glass Album / Video Card — stays centered in Art Mode; shifts right in Video Mode when queue is open */}
          <section
            className={`order-1 lg:order-none flex flex-col items-center justify-center min-w-0 transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] ${
              showQueue && videoMode ? 'lg:translate-x-[155px]' : 'lg:translate-x-0'
            }`}
          >
            <div
              className="relative max-w-full transition-transform duration-[6500ms] ease-in-out"
              style={{
                transform: `translate3d(${driftOffset.x}px, ${driftOffset.y}px, 0)`
              }}
            >
              {activeEqPlacement === 'around' && <EqualizerOverlay {...eqProps} />}

              <div
                ref={cardTiltRef}
                onMouseMove={handleCardTiltMove}
                onMouseLeave={handleCardTiltLeave}
                style={{ willChange: 'transform', transformStyle: 'preserve-3d' }}
              >
                <div
                  ref={cardPulseRef}
                  className={`relative z-10 p-3.5 pb-4 ${outerRadiusClass} border border-white/20 transition-[border-color,background-color,border-radius,box-shadow] duration-300 max-w-full overflow-hidden ${glassClass}`}
                  style={{
                    willChange: 'transform, box-shadow',
                    boxShadow: `0 28px 75px rgba(0,0,0,0.68), 0 0 95px -10px ${displayPalette.accent}66`
                  }}
                >
                  {/* Specular light sheen on 3D hover tilt */}
                  <div
                    ref={cardSheenRef}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 z-20 opacity-0 transition-opacity duration-300"
                  />

                  <div
                    ref={artWrapRef}
                    className={`relative ${innerRadiusClass} overflow-hidden bg-zinc-950 transition-[width,aspect-ratio,border-radius] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${artWidthClass} ${
                      videoMode ? 'aspect-video' : 'aspect-square'
                    }`}
                  >
                    {hasActiveYoutube && (
                      <div
                        ref={ytHostRef}
                        className={`pointer-events-none [&_iframe]:pointer-events-none [&_iframe]:w-full [&_iframe]:h-full [&_iframe]:block absolute inset-0 w-full h-full scale-[1.04] transition-opacity duration-300 ease-out ${
                          videoMode && !ytEmbedError ? 'opacity-100 z-[5]' : 'opacity-0 z-[1]'
                        }`}
                      />
                    )}

                    <canvas
                      ref={videoCanvasRef}
                      width={960}
                      height={540}
                      className={`absolute inset-0 w-full h-full block transition-opacity duration-300 ${
                        videoMode && (!hasActiveYoutube || ytEmbedError) ? 'opacity-100 z-[2]' : 'opacity-0 z-0 pointer-events-none'
                      }`}
                    />

                    <div
                      className={`absolute inset-0 transition-opacity duration-300 ease-out ${
                        videoMode && (!hasActiveYoutube || (videoBootReady && !ytEmbedError))
                          ? 'opacity-0 pointer-events-none z-[1]'
                          : 'opacity-100 z-[3]'
                      }`}
                    >
                      {settings.trackCrossfade ? (
                        <AnimatePresence mode="sync" initial={false}>
                          <motion.img
                            key={currentTrack.id}
                            src={currentArtUrl}
                            alt={`${currentTrack.title} cover artwork`}
                            initial={{ opacity: 0, scale: activeCropScale * 1.06, filter: 'blur(12px)' }}
                            animate={{ opacity: 1, scale: activeCropScale, filter: 'blur(0px)' }}
                            exit={{ opacity: 0, scale: activeCropScale * 0.96, filter: 'blur(10px)' }}
                            transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
                            className="absolute inset-0 w-full h-full object-cover"
                          />
                        </AnimatePresence>
                      ) : (
                        <img
                          src={currentArtUrl}
                          alt={`${currentTrack.title} cover artwork`}
                          style={{ transform: `scale(${activeCropScale})` }}
                          className="w-full h-full object-cover transition-transform duration-300"
                        />
                      )}
                    </div>

                    {hasActiveYoutube && ytAutoplayMuted && !ytEmbedError && (
                      <button
                        type="button"
                        onClick={() => {
                          const p = ytPlayerRef.current;
                          p?.unMute?.();
                          p?.setVolume?.(Math.round(volume * 100));
                          p?.playVideo?.();
                          setIsMuted(false);
                          setYtAutoplayMuted(false);
                        }}
                        className="absolute bottom-3 right-3 z-20 px-3 py-1.5 rounded-lg border border-white/25 bg-black/75 backdrop-blur-md text-xs font-medium text-white hover:bg-black/90 cursor-pointer"
                      >
                        🔊 Tap to Unmute
                      </button>
                    )}

                    {videoMode && ytEmbedError && (
                      <div className="relative z-10 w-full h-full flex flex-col items-center justify-center gap-2.5 p-6 text-center bg-black/75">
                        <p className="text-xs text-zinc-300 max-w-xs">{ytEmbedError}</p>
                        <button
                          type="button"
                          onClick={() => setVideoMode(false)}
                          className="px-3 py-1.5 rounded-full border border-white/20 bg-white/15 hover:bg-white/25 text-xs font-medium text-white cursor-pointer"
                        >
                          Switch to Art Mode
                        </button>
                      </div>
                    )}

                    {activeEqPlacement === 'inside' && <EqualizerOverlay {...eqProps} />}
                  </div>

                  {activeEqPlacement === 'under' && (
                    <div className={`w-full ${artWidthClass}`}>
                      <EqualizerOverlay {...eqProps} />
                    </div>
                  )}

                  <div className="text-center mt-3.5 px-1 max-w-full">
                    {settings.trackCrossfade ? (
                      <AnimatePresence mode="wait" initial={false}>
                        <motion.div
                          key={currentTrack.id}
                          initial={{ opacity: 0, y: 5, filter: 'blur(5px)' }}
                          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                          exit={{ opacity: 0, y: -5, filter: 'blur(5px)' }}
                          transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                        >
                          <h1 className="text-lg font-semibold tracking-tight text-white truncate">
                            {currentTrack.title}
                          </h1>
                          <p className="text-xs text-white/60 mt-0.5 truncate">{currentTrack.artist}</p>
                        </motion.div>
                      </AnimatePresence>
                    ) : (
                      <>
                        <h1 className="text-lg font-semibold tracking-tight text-white truncate">
                          {currentTrack.title}
                        </h1>
                        <p className="text-xs text-white/60 mt-0.5 truncate">{currentTrack.artist}</p>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Live Synced Lyric Line / AI Lyrics Fallback Below Cover Card */}
              {settings.showLyrics && (
                <div className="mt-3 flex flex-col items-center gap-1.5">
                  {activeLyricText ? (
                    <button
                      type="button"
                      onClick={() => setLyricsOpen((v) => !v)}
                      className={`group max-w-[min(480px,84vw)] px-4 py-2 rounded-2xl border border-white/12 ${glassClass} hover:border-white/25 transition-all duration-300 cursor-pointer text-center`}
                      title="Click to view full synced lyrics"
                    >
                      <AnimatePresence mode="wait">
                        <motion.div
                          key={`${currentTrack.id}-${activeLyricIndex}`}
                          initial={{ opacity: 0, y: 4 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -4 }}
                          transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                          className="space-y-0.5"
                        >
                          <div className="text-xs sm:text-[13px] font-medium text-white/90 tracking-tight leading-snug">
                            {activeLyricText}
                          </div>
                          {activeLyricTranslation && (
                            <div className="text-[11px] text-white/55 italic leading-snug">
                              {activeLyricTranslation}
                            </div>
                          )}
                        </motion.div>
                      </AnimatePresence>
                      <div className="mt-1 flex items-center justify-center gap-2 text-[10px] text-white/45 group-hover:text-white/75 transition-colors">
                        <span className="inline-flex items-center gap-1">
                          <ListMusic className="w-3 h-3" />
                          <span>
                            {activeCachedLyrics?.source === 'ai-audio'
                              ? 'AI Live Audio'
                              : activeCachedLyrics?.source === 'ai-search'
                                ? `AI Synced${activeCachedLyrics.detectedLanguage ? ` · ${activeCachedLyrics.detectedLanguage}` : ''}`
                                : 'All lyrics'}
                          </span>
                        </span>
                        {liveListening && <span style={{ color: displayPalette.accent }}>Listening...</span>}
                      </div>
                    </button>
                  ) : (
                    <div
                      className={`max-w-[min(480px,86vw)] px-3.5 py-2 rounded-2xl border border-white/12 ${glassClass} flex flex-wrap items-center justify-center gap-2 text-xs`}
                    >
                      {aiLyricsLoading ? (
                        <span className="inline-flex items-center gap-1.5 text-white/80">
                          <Sparkles className="w-3.5 h-3.5" style={{ color: displayPalette.accent }} />
                          <span>Finding lyrics with AI...</span>
                        </span>
                      ) : liveListening ? (
                        <button
                          type="button"
                          onClick={stopLiveTranscription}
                          className="inline-flex items-center gap-1.5 text-white font-medium cursor-pointer"
                        >
                          <Square className="w-3 h-3 fill-current" style={{ color: displayPalette.accent }} />
                          <span>Listening for vocals (tap to stop)</span>
                        </button>
                      ) : (
                        <>
                          <span className="text-white/65 truncate max-w-[230px]">
                            {aiLyricsError || 'No synced lyrics yet'}
                          </span>
                          <button
                            type="button"
                            onClick={() => runAiLyricsLookup(currentTrack)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/12 hover:bg-white/20 text-[11px] font-medium text-white transition-colors cursor-pointer"
                          >
                            <Sparkles className="w-3 h-3" />
                            <span>AI Find</span>
                          </button>
                          <button
                            type="button"
                            onClick={startLiveTranscription}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/12 hover:bg-white/20 text-[11px] font-medium text-white transition-colors cursor-pointer"
                          >
                            <Mic className="w-3 h-3" />
                            <span>Listen Live</span>
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>
        </main>

        {/* Bottom Floating Glass Pill Dock — glides smoothly downward after idle, unhides only on hover */}
        <footer
          onMouseEnter={enterDock}
          onMouseLeave={leaveDock}
          className={`flex justify-center pt-2 shrink-0 transition-all duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] ${
            showDock
              ? 'translate-y-0 opacity-100 pointer-events-auto'
              : 'translate-y-[calc(100%+28px)] opacity-0 pointer-events-none'
          }`}
        >
          <div
            ref={dockPulseRef}
            className={`relative overflow-hidden w-full max-w-[760px] flex flex-wrap sm:flex-nowrap items-center gap-4 px-5 py-2.5 rounded-[20px] border border-white/15 ${glassClass}`}
            style={{
              boxShadow: `0 20px 55px rgba(0,0,0,0.75), 0 0 42px ${displayPalette.accent}28`
            }}
          >
            {activeEqPlacement === 'dock' && <EqualizerOverlay {...eqProps} />}

            <div className="relative z-10 flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handlePrev}
                className="w-8 h-8 rounded-full flex items-center justify-center text-white/80 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                aria-label="Previous track"
              >
                <SkipBack className="w-4 h-4 fill-current" />
              </button>
              <button
                type="button"
                onClick={() => setIsPlaying((p) => !p)}
                className="w-9 h-9 rounded-full flex items-center justify-center text-zinc-950 hover:scale-105 active:scale-95 transition-transform cursor-pointer"
                style={{
                  backgroundColor: displayPalette.accent,
                  boxShadow: `0 0 20px ${displayPalette.accent}88`
                }}
                aria-label={isPlaying ? 'Pause' : 'Play'}
              >
                {isPlaying ? (
                  <Pause className="w-4 h-4 fill-current" />
                ) : (
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                )}
              </button>
              <button
                type="button"
                onClick={handleNext}
                className="w-8 h-8 rounded-full flex items-center justify-center text-white/80 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                aria-label="Next track"
              >
                <SkipForward className="w-4 h-4 fill-current" />
              </button>
            </div>

            <div className="relative z-10 flex-1 min-w-[160px] flex items-center gap-2.5">
              <span className="font-mono-tabular text-[11px] text-white/60 w-9">
                {formatTime(currentTime)}
              </span>
              <div
                onClick={handleSeek}
                role="slider"
                aria-label="Seek progress"
                aria-valuemin={0}
                aria-valuemax={effectiveDuration}
                aria-valuenow={currentTime}
                tabIndex={0}
                className="flex-1 h-1.5 rounded-full bg-white/15 cursor-pointer overflow-hidden"
              >
                <div
                  className="h-full rounded-full transition-[width] duration-150"
                  style={{
                    width: `${progressPct}%`,
                    background: `linear-gradient(90deg, #ffffff, ${displayPalette.accent})`
                  }}
                />
              </div>
              <span className="font-mono-tabular text-[11px] text-white/60 w-9 text-right">
                {formatTime(effectiveDuration)}
              </span>
            </div>

            <div className="relative z-10 flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setIsMuted((m) => !m)}
                className="p-1 text-white/70 hover:text-white transition-colors cursor-pointer"
                aria-label={isMuted ? 'Unmute' : 'Mute'}
              >
                {effectiveVolume === 0 ? (
                  <VolumeX className="w-4 h-4" />
                ) : effectiveVolume < 0.5 ? (
                  <Volume1 className="w-4 h-4" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={effectiveVolume}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  setVolume(val);
                  if (val > 0 && isMuted) setIsMuted(false);
                }}
                aria-label="Volume"
                className="w-20 h-1 accent-white cursor-pointer"
              />

              {/* Sleep Timer Button */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setSoundMenuOpen(false);
                    setSleepMenuOpen((v) => !v);
                  }}
                  className={`inline-flex items-center gap-1 h-7 px-2 rounded-full text-xs transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    sleepRemainingSec !== null || sleepMenuOpen
                      ? 'bg-white/15 text-white'
                      : 'text-white/70 hover:text-white hover:bg-white/10'
                  }`}
                  aria-label="Sleep timer"
                  title="Sleep timer (T)"
                >
                  <Moon className="w-3.5 h-3.5" />
                  {sleepRemainingSec !== null && (
                    <span
                      className="font-mono-tabular text-[11px]"
                      style={{ color: displayPalette.accent }}
                    >
                      {Math.floor(sleepRemainingSec / 60)}:
                      {(sleepRemainingSec % 60).toString().padStart(2, '0')}
                    </span>
                  )}
                </button>
              </div>

              {/* Sound Output Selector Button */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setSleepMenuOpen(false);
                    refreshAudioOutputs(false);
                    setSoundMenuOpen((v) => !v);
                  }}
                  className={`inline-flex items-center justify-center w-7 h-7 rounded-full transition-colors cursor-pointer ${
                    soundMenuOpen || selectedSinkId !== 'default'
                      ? 'bg-white/15 text-white'
                      : 'text-white/70 hover:text-white hover:bg-white/10'
                  }`}
                  aria-label="Change sound output"
                  title="Change sound output"
                >
                  <MonitorSpeaker className="w-3.5 h-3.5" />
                </button>
              </div>

              <span className="w-px h-4 bg-white/15 mx-0.5 shrink-0" aria-hidden="true" />
              <button
                type="button"
                onClick={() => {
                  setDiscoverInitialQuery(undefined);
                  setSearchOpen(true);
                }}
                title="Discover & YouTube Home (/ or Ctrl+K)"
                className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  searchOpen
                    ? 'border-white/35 bg-white/20 text-white'
                    : 'border-white/15 bg-white/[0.07] hover:bg-white/15 text-white/90'
                }`}
              >
                <Compass className="w-3.5 h-3.5" style={{ color: displayPalette.accent }} />
                <span className="hidden sm:inline">Discover</span>
              </button>
            </div>
          </div>
        </footer>
      </div>

      {/* Sound Output Popover */}
      {soundMenuOpen && (
        <div
          className="fixed bottom-20 left-1/2 -translate-x-1/2 z-40 w-[320px] max-w-[calc(100vw-2rem)] rounded-2xl border border-white/15 bg-[#121218]/95 backdrop-blur-3xl shadow-2xl p-3"
          role="dialog"
          aria-label="Sound output devices"
        >
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-white/10">
            <span className="text-xs font-semibold text-white">Sound Output</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => refreshAudioOutputs(true)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] text-zinc-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                title="Refresh or reveal device names"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                onClick={() => setSoundMenuOpen(false)}
                className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
                aria-label="Close sound output menu"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          <div className="space-y-1 max-h-52 overflow-y-auto">
            {audioOutputs.map((dev) => {
              const active = selectedSinkId === dev.deviceId;
              return (
                <button
                  key={dev.deviceId}
                  type="button"
                  onClick={() => handleSelectAudioOutput(dev.deviceId, dev.label)}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-left text-xs transition-colors cursor-pointer ${
                    active
                      ? 'bg-white/15 text-white font-medium'
                      : 'text-zinc-300 hover:bg-white/[0.08] hover:text-white'
                  }`}
                >
                  <span className="truncate">{dev.label}</span>
                  {active && (
                    <Check className="w-3.5 h-3.5 shrink-0" style={{ color: displayPalette.accent }} />
                  )}
                </button>
              );
            })}
          </div>
          {soundStatusMsg && (
            <div className="mt-2 pt-2 border-t border-white/10 text-[11px] text-zinc-400">
              {soundStatusMsg}
            </div>
          )}
        </div>
      )}

      {/* Sleep Timer Popover */}
      {sleepMenuOpen && (
        <div
          className="fixed bottom-20 left-1/2 -translate-x-1/2 z-40 w-[260px] rounded-2xl border border-white/15 bg-[#121218]/95 backdrop-blur-3xl shadow-2xl p-3"
          role="dialog"
          aria-label="Sleep timer"
        >
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-white/10">
            <span className="text-xs font-semibold text-white">Sleep Timer</span>
            <button
              type="button"
              onClick={() => setSleepMenuOpen(false)}
              className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
              aria-label="Close sleep timer menu"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {[15, 30, 45, 60, 0].map((min) => (
              <button
                key={min}
                type="button"
                onClick={() => handleSetSleepTimer(min)}
                className={`py-2 px-2 rounded-xl border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  (min === 0 && sleepRemainingSec === null) ||
                  (min > 0 &&
                    sleepRemainingSec !== null &&
                    Math.ceil(sleepRemainingSec / 60) === min)
                    ? 'border-white/40 bg-white/15 text-white'
                    : 'border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                {min === 0 ? 'Off' : `${min} min`}
              </button>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-zinc-400">
            Fades volume and ambient glow smoothly during the final 30s.
          </p>
        </div>
      )}

      {/* Expanded Full Synced Lyrics Modal */}
      {lyricsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-md p-4"
          onClick={() => setLyricsOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-white/15 bg-[#121218]/95 backdrop-blur-3xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label="Synced Lyrics"
          >
            <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-b border-white/10">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-white truncate">{currentTrack.title}</h3>
                <p className="text-[11px] text-zinc-400 truncate">
                  {currentTrack.artist}
                  {activeCachedLyrics?.source === 'ai-audio'
                    ? ' · AI Audio Transcribed'
                    : activeCachedLyrics?.source === 'ai-search'
                      ? ` · AI Synced${activeCachedLyrics.detectedLanguage ? ` (${activeCachedLyrics.detectedLanguage})` : ''}`
                      : ' · Tap a line to jump'}
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => runAiLyricsLookup(currentTrack)}
                  disabled={aiLyricsLoading}
                  title="Search lyrics with AI"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-medium text-white transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>AI Find</span>
                </button>
                <button
                  type="button"
                  onClick={startLiveTranscription}
                  title="Listen live and transcribe vocals"
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                    liveListening
                      ? 'bg-white text-zinc-950'
                      : 'bg-white/10 hover:bg-white/20 text-white'
                  }`}
                >
                  {liveListening ? <Square className="w-3 h-3 fill-current" /> : <Mic className="w-3 h-3" />}
                  <span>{liveListening ? 'Stop' : 'Listen'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLyricsOpen(false)}
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
                  aria-label="Close lyrics"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-5 max-h-[58vh] overflow-y-auto space-y-2.5">
              {aiLyricsError && (
                <div className="px-3 py-2 rounded-xl border border-amber-400/25 bg-amber-500/10 text-xs text-amber-200">
                  {aiLyricsError}
                </div>
              )}
              {displayLyrics.length === 0 ? (
                <div className="text-xs text-zinc-400 py-6 text-center">
                  {aiLyricsLoading
                    ? 'Searching lyrics and aligning timestamps...'
                    : 'No lyrics loaded yet. Use AI Find or Listen to transcribe vocals.'}
                </div>
              ) : (
                displayLyrics.map((line, i) => {
                  const isActive = i === activeLyricIndex;
                  return (
                    <button
                      key={`${line.time}-${i}`}
                      type="button"
                      onClick={() => {
                        setCurrentTime(line.time);
                        if (hasActiveYoutube) ytPlayerRef.current?.seekTo?.(line.time, true);
                      }}
                      className={`w-full flex items-baseline gap-3 px-3 py-2 rounded-xl text-left transition-all cursor-pointer ${
                        isActive
                          ? 'bg-white/12 text-white font-semibold'
                          : 'text-zinc-400 hover:text-white hover:bg-white/[0.05]'
                      }`}
                    >
                      <span
                        className="font-mono-tabular text-[11px] shrink-0"
                        style={{ color: isActive ? displayPalette.accent : undefined }}
                      >
                        {formatTime(line.time)}
                      </span>
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm leading-snug">{line.text}</span>
                        {settings.aiLyricsTranslate && line.translation && (
                          <span className="block text-xs text-zinc-400 font-normal italic mt-0.5">
                            {line.translation}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })
              )}

              {activeCachedLyrics?.sources && activeCachedLyrics.sources.length > 0 && (
                <div className="pt-3 mt-3 border-t border-white/10 space-y-1">
                  <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                    Sources
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {activeCachedLyrics.sources.map((src) => (
                      <a
                        key={src.uri}
                        href={src.uri}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-white underline decoration-white/20"
                      >
                        <span className="truncate max-w-[200px]">{src.title}</span>
                        <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Keyboard Shortcuts Overlay */}
      {shortcutsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-md p-4"
          onClick={() => setShortcutsOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-white/15 bg-[#121218]/95 backdrop-blur-3xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label="Keyboard Shortcuts"
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10">
              <div className="flex items-center gap-2">
                <Keyboard className="w-4 h-4 text-zinc-300" />
                <h3 className="text-sm font-semibold text-white">Keyboard Shortcuts</h3>
              </div>
              <button
                type="button"
                onClick={() => setShortcutsOpen(false)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
                aria-label="Close shortcuts"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-2 text-xs">
              {[
                ['/ or Ctrl+K', 'Open Discover / Search'],
                ['Q', 'Show / hide Queue'],
                ['Space', 'Play / Pause'],
                ['← / →', 'Seek -5s / +5s'],
                ['Shift + ← / →', 'Previous / Next track'],
                ['↑ / ↓', 'Volume up / down'],
                ['M', 'Mute / Unmute'],
                ['V', 'Switch Art / Video mode'],
                ['C', 'Open Customize'],
                ['T', 'Sleep Timer'],
                ['F', 'Fullscreen'],
                ['?', 'Show / hide shortcuts']
              ].map(([keyLabel, desc]) => (
                <div key={keyLabel} className="flex items-center justify-between py-1">
                  <span className="text-zinc-300">{desc}</span>
                  <kbd className="font-mono-tabular px-2 py-0.5 rounded-md bg-white/10 border border-white/15 text-[11px] text-white">
                    {keyLabel}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Bottom hover wake zone + subtle hidden-dock line indicator */}
      <div
        aria-hidden="true"
        onMouseEnter={enterDock}
        onMouseLeave={leaveDock}
        className="fixed bottom-0 left-1/2 -translate-x-1/2 w-[min(780px,calc(100vw-2rem))] h-8 z-30 flex items-end justify-center pb-2.5"
      >
        <div
          className={`h-1 w-28 rounded-full transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${
            showDock ? 'opacity-0 scale-x-75' : 'opacity-80 scale-x-100'
          }`}
          style={{
            backgroundColor: 'rgba(255, 255, 255, 0.36)',
            boxShadow: `0 0 14px ${displayPalette.accent}88`
          }}
        />
      </div>

      <CustomizeDrawer
        open={customizeOpen}
        onClose={() => setCustomizeOpen(false)}
        settings={settings}
        onChange={setSettings}
        videoMode={videoMode}
        accentColor={displayPalette.accent}
        sleepRemainingSec={sleepRemainingSec}
        onSetSleepTimer={handleSetSleepTimer}
        onOpenShortcuts={() => {
          setCustomizeOpen(false);
          setShortcutsOpen(true);
        }}
        discordStatus={discordStatus}
      />

      <FixFilesModal open={fixModalOpen} onClose={() => setFixModalOpen(false)} />

      <YoutubeSearchModal
        open={searchOpen}
        onClose={() => {
          setSearchOpen(false);
          setDiscoverInitialQuery(undefined);
        }}
        accentColor={displayPalette.accent}
        currentVideoId={currentTrack.videoId}
        currentTrackTitle={currentTrack.videoId ? currentTrack.title : undefined}
        initialQuery={discoverInitialQuery}
        onPlayNow={handlePlayYoutubeNow}
        onAddToQueue={handleAddYoutubeToQueue}
      />

      {/* Short Startup Splash Intro */}
      {startupPhase !== 'done' && (
        <div
          onClick={() => setStartupPhase('done')}
          className={`fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#050507] transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] cursor-pointer ${
            startupPhase === 'fading' ? 'opacity-0 scale-105 pointer-events-none' : 'opacity-100 scale-100'
          }`}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(circle at 50% 50%, rgba(168,85,247,0.32) 0%, rgba(92,61,196,0.16) 36%, transparent 68%)'
            }}
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
            className="relative flex flex-col items-center gap-4"
          >
            <div className="flex items-end gap-1.5 h-10" aria-hidden="true">
              {[0.55, 0.9, 1.0, 0.75, 0.5].map((scale, i) => (
                <motion.span
                  key={i}
                  initial={{ height: 8, opacity: 0.3 }}
                  animate={{ height: [`${Math.round(scale * 18)}px`, `${Math.round(scale * 40)}px`, `${Math.round(scale * 24)}px`], opacity: 1 }}
                  transition={{ duration: 0.9, delay: i * 0.06, repeat: Infinity, repeatType: 'mirror', ease: 'easeInOut' }}
                  className="w-1.5 rounded-full"
                  style={{
                    background: 'linear-gradient(180deg, #e9d5ff 0%, #bb86fc 55%, #5c3dc4 100%)',
                    boxShadow: '0 0 18px rgba(187, 134, 252, 0.65)'
                  }}
                />
              ))}
            </div>
            <div
              className="text-2xl sm:text-3xl font-light tracking-[0.28em] uppercase text-white/95 pl-[0.28em]"
              style={{ textShadow: '0 0 30px rgba(187, 134, 252, 0.55)' }}
            >
              MajerPlayer
            </div>
            <motion.div
              initial={{ scaleX: 0, opacity: 0 }}
              animate={{ scaleX: 1, opacity: 1 }}
              transition={{ duration: 0.75, delay: 0.15, ease: [0.16, 1, 0.3, 1] }}
              className="w-28 h-[2px] rounded-full origin-center"
              style={{
                background: 'linear-gradient(90deg, transparent, #bb86fc, transparent)'
              }}
            />
          </motion.div>
        </div>
      )}
    </div>
  );
}
