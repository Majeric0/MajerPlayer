export type ArtEqStyle = 'off' | 'bars' | 'ring' | 'wave' | 'pulse';
export type VideoEqStyle = 'off' | 'bars' | 'wave' | 'ring' | 'minimal';
export type EqPlacement = 'inside' | 'under' | 'around' | 'backdrop' | 'dock';
export type CardSize = 'compact' | 'balanced' | 'large';
export type VideoSize = 'standard' | 'large' | 'theater' | 'cinema';
export type GlassDepth = 'subtle' | 'standard' | 'deep';
export type ClockFont = 'sans' | 'serif' | 'mono' | 'condensed' | 'rounded';
export type ClockSize = 'small' | 'medium' | 'large';
export type CardRadius = 'sharp' | 'rounded' | 'pill';
export type StandbyThemeId = 'purple' | 'midnight' | 'rose' | 'emerald' | 'amber' | 'custom';
export type LyricsLanguage = 'auto' | 'balkan' | 'en';
export type ParticleStyle = 'embers' | 'stardust' | 'constellation' | 'off';

export interface PaletteColors {
  left: [number, number, number];
  center: [number, number, number];
  right: [number, number, number];
  accent: string;
}

export const STANDBY_PALETTES: Record<Exclude<StandbyThemeId, 'custom'>, PaletteColors> = {
  purple: {
    left: [92, 61, 196],
    center: [168, 85, 247],
    right: [56, 118, 224],
    accent: '#bb86fc'
  },
  midnight: {
    left: [30, 64, 175],
    center: [59, 130, 246],
    right: [15, 118, 110],
    accent: '#60a5fa'
  },
  rose: {
    left: [190, 24, 93],
    center: [244, 63, 94],
    right: [147, 51, 234],
    accent: '#fb7185'
  },
  emerald: {
    left: [5, 150, 105],
    center: [52, 211, 153],
    right: [14, 116, 144],
    accent: '#34d399'
  },
  amber: {
    left: [180, 83, 9],
    center: [245, 158, 11],
    right: [220, 38, 38],
    accent: '#fbbf24'
  }
};

function hexToTuple(hex: string): [number, number, number] {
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

export function resolveStandbyPalette(
  theme: StandbyThemeId,
  customHex: string
): PaletteColors {
  if (theme !== 'custom') {
    return STANDBY_PALETTES[theme] || STANDBY_PALETTES.purple;
  }
  const [r, g, b] = hexToTuple(customHex || '#bb86fc');
  return {
    left: [Math.round(r * 0.68), Math.round(g * 0.62), Math.min(255, Math.round(b * 1.05))],
    center: [r, g, b],
    right: [Math.min(255, Math.round(r * 0.55 + 40)), Math.round(g * 0.78), Math.min(255, Math.round(b * 1.1))],
    accent: customHex || '#bb86fc'
  };
}

export interface CustomizationSettings {
  // Ambient Light, Standby, Particles & Screen Edge Frame
  intensity: number;
  spread: number;
  boost: number;
  edgeAura: number;
  ambientReactive: boolean;
  audioEdgeFrame: boolean;
  edgeFrameIntensity: number;
  particleStyle: ParticleStyle;
  particleDensity: number;
  beatRipples: boolean;
  cardAudioPulse: boolean;
  position: 'video' | 'screen';
  standbyTheme: StandbyThemeId;
  standbyCustomHex: string;

  // Clock, Lyrics & Typography
  showClock: boolean;
  showDate: boolean;
  showLyrics: boolean;
  aiLyricsEnabled: boolean;
  aiLyricsLanguage: LyricsLanguage;
  aiLyricsTranslate: boolean;
  clockFont: ClockFont;
  clockSize: ClockSize;
  clock24h: boolean;

  // Layout, Effects & Idle Auto-Hide
  cardSize: CardSize;
  videoSize: VideoSize;
  autoCropBars: boolean;
  idleDrift: boolean;
  hoverTilt: boolean;
  trackCrossfade: boolean;
  cardRadius: CardRadius;
  glassDepth: GlassDepth;
  backdropBlur: number;
  autoHideSeconds: number; // 0 = never, default 30
  queuePeekOpacity: number; // 0.15..0.55 when hidden to left

  // Separate Equalizers & Placements for Art Mode & Video Mode
  artEqStyle: ArtEqStyle;
  artEqPlacement: EqPlacement;
  artEqSensitivity: number;
  artEqOpacity: number;

  videoEqStyle: VideoEqStyle;
  videoEqPlacement: EqPlacement;
  videoEqSensitivity: number;
  videoEqOpacity: number;

  // Discord Rich Presence
  discordRpcEnabled: boolean;
  discordClientId: string;
}

export const DEFAULT_CUSTOMIZATION: CustomizationSettings = {
  intensity: 1,
  spread: 78,
  boost: 60,
  edgeAura: 70,
  ambientReactive: true,
  audioEdgeFrame: true,
  edgeFrameIntensity: 0.75,
  particleStyle: 'embers',
  particleDensity: 0.85,
  beatRipples: true,
  cardAudioPulse: true,
  position: 'video',
  standbyTheme: 'purple',
  standbyCustomHex: '#bb86fc',
  showClock: true,
  showDate: true,
  showLyrics: true,
  aiLyricsEnabled: true,
  aiLyricsLanguage: 'auto',
  aiLyricsTranslate: false,
  clockFont: 'sans',
  clockSize: 'medium',
  clock24h: false,
  cardSize: 'balanced',
  videoSize: 'large',
  autoCropBars: true,
  idleDrift: true,
  hoverTilt: true,
  trackCrossfade: true,
  cardRadius: 'rounded',
  glassDepth: 'standard',
  backdropBlur: 64,
  autoHideSeconds: 30,
  queuePeekOpacity: 0.3,
  artEqStyle: 'bars',
  artEqPlacement: 'inside',
  artEqSensitivity: 1.15,
  artEqOpacity: 0.92,
  videoEqStyle: 'wave',
  videoEqPlacement: 'under',
  videoEqSensitivity: 1.2,
  videoEqOpacity: 0.95,
  discordRpcEnabled: true,
  discordClientId: ''
};

export interface MoodPreset {
  id: string;
  name: string;
  patch: Partial<CustomizationSettings>;
}

export const BUILTIN_PRESETS: MoodPreset[] = [
  {
    id: 'purple-studio',
    name: 'Purple Studio',
    patch: {
      ...DEFAULT_CUSTOMIZATION
    }
  },
  {
    id: 'late-night',
    name: 'Late Night',
    patch: {
      standbyTheme: 'midnight',
      intensity: 0.85,
      edgeAura: 55,
      clockFont: 'serif',
      clockSize: 'large',
      glassDepth: 'deep',
      artEqStyle: 'pulse',
      artEqPlacement: 'backdrop',
      videoEqStyle: 'minimal',
      videoEqPlacement: 'under',
      autoHideSeconds: 10
    }
  },
  {
    id: 'cinema-neon',
    name: 'Cinema Neon',
    patch: {
      standbyTheme: 'rose',
      position: 'screen',
      boost: 95,
      edgeAura: 90,
      spread: 95,
      clockFont: 'condensed',
      cardSize: 'large',
      cardRadius: 'sharp',
      artEqStyle: 'ring',
      artEqPlacement: 'around',
      videoEqStyle: 'wave',
      videoEqPlacement: 'under'
    }
  },
  {
    id: 'minimal-desk',
    name: 'Minimal Desk',
    patch: {
      standbyTheme: 'emerald',
      intensity: 0.65,
      edgeAura: 30,
      clockFont: 'mono',
      clock24h: true,
      clockSize: 'small',
      cardSize: 'compact',
      glassDepth: 'subtle',
      artEqStyle: 'bars',
      artEqPlacement: 'dock',
      videoEqStyle: 'minimal',
      videoEqPlacement: 'dock'
    }
  }
];

export const STORAGE_KEY = 'majerplayer_customization_v2';
export const CUSTOM_PRESET_KEY = 'majerplayer_custom_preset_v1';

export function loadCustomization(): CustomizationSettings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_CUSTOMIZATION;
    return { ...DEFAULT_CUSTOMIZATION, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_CUSTOMIZATION;
  }
}

export function loadSavedPreset(): CustomizationSettings | null {
  try {
    const raw = window.localStorage.getItem(CUSTOM_PRESET_KEY);
    if (!raw) return null;
    return { ...DEFAULT_CUSTOMIZATION, ...JSON.parse(raw) };
  } catch {
    return null;
  }
}
