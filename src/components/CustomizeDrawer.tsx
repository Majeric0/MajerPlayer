import { ReactNode, useState } from 'react';
import { Bookmark, ExternalLink, Keyboard, Moon, RotateCcw, X } from 'lucide-react';
import {
  ArtEqStyle,
  BUILTIN_PRESETS,
  CardRadius,
  CardSize,
  ClockFont,
  ClockSize,
  CUSTOM_PRESET_KEY,
  CustomizationSettings,
  DEFAULT_CUSTOMIZATION,
  EqPlacement,
  GlassDepth,
  loadSavedPreset,
  LyricsLanguage,
  ParticleStyle,
  STANDBY_PALETTES,
  StandbyThemeId,
  VideoEqStyle,
  VideoSize
} from '../types/customization';

interface CustomizeDrawerProps {
  open: boolean;
  onClose: () => void;
  settings: CustomizationSettings;
  onChange: (next: CustomizationSettings) => void;
  videoMode: boolean;
  accentColor: string;
  sleepRemainingSec: number | null;
  onSetSleepTimer: (minutes: number) => void;
  onOpenShortcuts: () => void;
  discordStatus?: { status: string; message: string; username?: string } | null;
}

type SectionTab = 'ambient' | 'art-eq' | 'video-eq' | 'layout';

const ART_EQ_OPTIONS: { value: ArtEqStyle; label: string }[] = [
  { value: 'bars', label: 'Floating Bars' },
  { value: 'wave', label: 'Silk Wave' },
  { value: 'ring', label: 'Orbital Ring' },
  { value: 'pulse', label: 'Pulse Aura' },
  { value: 'off', label: 'Off' }
];

const VIDEO_EQ_OPTIONS: { value: VideoEqStyle; label: string }[] = [
  { value: 'wave', label: 'Mirror Wave' },
  { value: 'bars', label: 'Spectrum Bars' },
  { value: 'ring', label: 'Radial Halo' },
  { value: 'minimal', label: 'Horizon Line' },
  { value: 'off', label: 'Off' }
];

const EQ_PLACEMENTS: { value: EqPlacement; label: string }[] = [
  { value: 'inside', label: 'Inside Card' },
  { value: 'under', label: 'Below Card' },
  { value: 'around', label: 'Around Frame' },
  { value: 'backdrop', label: 'Full Backdrop' },
  { value: 'dock', label: 'Control Dock' }
];

const CLOCK_FONTS: { value: ClockFont; label: string }[] = [
  { value: 'sans', label: 'Thin Sans' },
  { value: 'serif', label: 'Editorial Serif' },
  { value: 'mono', label: 'Mono Tech' },
  { value: 'condensed', label: 'Condensed' },
  { value: 'rounded', label: 'Soft Rounded' }
];

const STANDBY_THEMES: { id: StandbyThemeId; label: string; swatch: string }[] = [
  { id: 'purple', label: 'Purple', swatch: STANDBY_PALETTES.purple.accent },
  { id: 'midnight', label: 'Midnight', swatch: STANDBY_PALETTES.midnight.accent },
  { id: 'rose', label: 'Rose', swatch: STANDBY_PALETTES.rose.accent },
  { id: 'emerald', label: 'Emerald', swatch: STANDBY_PALETTES.emerald.accent },
  { id: 'amber', label: 'Amber', swatch: STANDBY_PALETTES.amber.accent }
];

const PARTICLE_OPTIONS: { value: ParticleStyle; label: string }[] = [
  { value: 'embers', label: 'Floating Embers' },
  { value: 'stardust', label: 'Stardust Bokeh' },
  { value: 'constellation', label: 'Constellation' },
  { value: 'off', label: 'Off' }
];

const VIDEO_SIZES: { value: VideoSize; label: string }[] = [
  { value: 'standard', label: 'Standard' },
  { value: 'large', label: 'Large' },
  { value: 'theater', label: 'Theater' },
  { value: 'cinema', label: 'Cinema XL' }
];

export function CustomizeDrawer({
  open,
  onClose,
  settings,
  onChange,
  videoMode,
  accentColor,
  sleepRemainingSec,
  onSetSleepTimer,
  onOpenShortcuts,
  discordStatus
}: CustomizeDrawerProps) {
  const [tab, setTab] = useState<SectionTab>(videoMode ? 'video-eq' : 'ambient');
  const [savedPreset, setSavedPreset] = useState<CustomizationSettings | null>(() => loadSavedPreset());
  const [justSaved, setJustSaved] = useState(false);

  if (!open) return null;

  const update = <K extends keyof CustomizationSettings>(key: K, value: CustomizationSettings[K]) => {
    onChange({ ...settings, [key]: value });
  };

  const handleSaveCustomPreset = () => {
    try {
      window.localStorage.setItem(CUSTOM_PRESET_KEY, JSON.stringify(settings));
      setSavedPreset(settings);
      setJustSaved(true);
      window.setTimeout(() => setJustSaved(false), 1600);
    } catch {
      // Ignore storage quota issues
    }
  };

  return (
    <div
      className="fixed top-16 right-6 z-40 w-[372px] max-w-[calc(100vw-2rem)] rounded-2xl border border-white/15 bg-[#121218]/94 backdrop-blur-3xl shadow-2xl overflow-hidden"
      role="dialog"
      aria-label="Customize Player"
    >
      <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10">
        <div>
          <h3 className="text-sm font-semibold text-white">Customize</h3>
          <p className="text-[11px] text-zinc-400">Presets, equalizers, standby color &amp; sleep timer</p>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onOpenShortcuts}
            title="Keyboard shortcuts (?)"
            aria-label="Keyboard shortcuts"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <Keyboard className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onChange(DEFAULT_CUSTOMIZATION)}
            title="Reset to defaults"
            aria-label="Reset to defaults"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close customization panel"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Mood Presets Strip */}
      <div className="px-4 pt-3 pb-1 space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-zinc-400">Mood Presets</span>
          <button
            type="button"
            onClick={handleSaveCustomPreset}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-300 hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Bookmark className="w-3 h-3" />
            <span>{justSaved ? 'Saved' : 'Save mine'}</span>
          </button>
        </div>
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {BUILTIN_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => onChange({ ...DEFAULT_CUSTOMIZATION, ...preset.patch })}
              className="px-2.5 py-1 rounded-lg border border-white/10 bg-white/[0.04] hover:bg-white/15 hover:border-white/25 text-[11px] font-medium text-zinc-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {preset.name}
            </button>
          ))}
          {savedPreset && (
            <button
              type="button"
              onClick={() => onChange(savedPreset)}
              className="px-2.5 py-1 rounded-lg border border-white/25 bg-white/10 hover:bg-white/20 text-[11px] font-medium text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              My Preset
            </button>
          )}
        </div>
      </div>

      {/* Section Tabs */}
      <div className="grid grid-cols-4 gap-1 p-1.5 mx-4 mt-2 rounded-xl bg-white/[0.06] border border-white/[0.06]">
        {(
          [
            ['ambient', 'Ambient'],
            ['art-eq', 'Art EQ'],
            ['video-eq', 'Video EQ'],
            ['layout', 'Clock & UI']
          ] as [SectionTab, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`py-1.5 px-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === id ? 'bg-white text-zinc-950 shadow-sm' : 'text-zinc-400 hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="p-5 space-y-4 text-xs max-h-[58vh] overflow-y-auto">
        {tab === 'ambient' && (
          <>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-zinc-300 font-medium">Startup &amp; Standby Color</span>
                <span className="text-[11px] text-zinc-500">10s pause fade</span>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                {STANDBY_THEMES.map((theme) => (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() => update('standbyTheme', theme.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      settings.standbyTheme === theme.id
                        ? 'border-white/45 bg-white/15 text-white'
                        : 'border-white/10 bg-white/[0.03] text-zinc-400 hover:text-white'
                    }`}
                  >
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: theme.swatch }} />
                    <span>{theme.label}</span>
                  </button>
                ))}
                <label
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    settings.standbyTheme === 'custom'
                      ? 'border-white/45 bg-white/15 text-white'
                      : 'border-white/10 bg-white/[0.03] text-zinc-400 hover:text-white'
                  }`}
                >
                  <input
                    type="color"
                    value={settings.standbyCustomHex}
                    onChange={(e) => onChange({ ...settings, standbyTheme: 'custom', standbyCustomHex: e.target.value })}
                    className="w-3.5 h-3.5 rounded bg-transparent border-0 p-0 cursor-pointer"
                    aria-label="Custom standby color"
                  />
                  <span>Custom</span>
                </label>
              </div>
            </div>

            <SliderRow
              label="Intensity"
              valueDisplay={`${Math.round(settings.intensity * 100)}%`}
              min={0}
              max={1}
              step={0.05}
              value={settings.intensity}
              accentColor={accentColor}
              onChange={(v) => update('intensity', v)}
            />
            <SliderRow
              label="Spread"
              valueDisplay={`${settings.spread}%`}
              min={30}
              max={100}
              step={5}
              value={settings.spread}
              accentColor={accentColor}
              onChange={(v) => update('spread', v)}
            />
            <SliderRow
              label="Brightness boost"
              valueDisplay={`${settings.boost}%`}
              min={0}
              max={100}
              step={5}
              value={settings.boost}
              accentColor={accentColor}
              onChange={(v) => update('boost', v)}
            />
            <SliderRow
              label="Edge aura"
              valueDisplay={`${settings.edgeAura}%`}
              min={0}
              max={100}
              step={5}
              value={settings.edgeAura}
              accentColor={accentColor}
              onChange={(v) => update('edgeAura', v)}
            />

            <ToggleRow
              label="Audio-reactive ambient glow"
              checked={settings.ambientReactive}
              onText="Reactive On"
              offText="Static"
              onToggle={() => update('ambientReactive', !settings.ambientReactive)}
            />
            <ToggleRow
              label="Card beat pulse"
              checked={settings.cardAudioPulse}
              onText="Pulse On"
              onToggle={() => update('cardAudioPulse', !settings.cardAudioPulse)}
            />
            <ToggleRow
              label="Beat shockwave rings"
              checked={settings.beatRipples}
              onText="Ripples On"
              onToggle={() => update('beatRipples', !settings.beatRipples)}
            />

            <OptionGrid
              label="Audio Particles"
              options={PARTICLE_OPTIONS}
              value={settings.particleStyle}
              onChange={(v) => update('particleStyle', v)}
            />

            {settings.particleStyle !== 'off' && (
              <SliderRow
                label="Particle density"
                valueDisplay={`${Math.round(settings.particleDensity * 100)}%`}
                min={0.3}
                max={1.5}
                step={0.05}
                value={settings.particleDensity}
                accentColor={accentColor}
                onChange={(v) => update('particleDensity', v)}
              />
            )}

            <ToggleRow
              label="Audio-reactive edge frame"
              checked={settings.audioEdgeFrame}
              onText="Reactive On"
              onToggle={() => update('audioEdgeFrame', !settings.audioEdgeFrame)}
            />
            {settings.audioEdgeFrame && (
              <SliderRow
                label="Edge frame glow"
                valueDisplay={`${Math.round(settings.edgeFrameIntensity * 100)}%`}
                min={0.2}
                max={1.5}
                step={0.05}
                value={settings.edgeFrameIntensity}
                accentColor={accentColor}
                onChange={(v) => update('edgeFrameIntensity', v)}
              />
            )}

            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="text-zinc-300">Position</span>
              <div className="inline-flex p-0.5 rounded-lg bg-white/[0.07] border border-white/10">
                {(
                  [
                    ['video', 'Center'],
                    ['screen', 'Full Screen']
                  ] as const
                ).map(([val, text]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => update('position', val)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      settings.position === val ? 'bg-white/20 text-white' : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {text}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {tab === 'art-eq' && (
          <EqSettingsSection
            modeLabel="Art Mode Style"
            placementLabel="Art EQ Placement"
            styleOptions={ART_EQ_OPTIONS}
            styleValue={settings.artEqStyle}
            placementValue={settings.artEqPlacement}
            sensitivity={settings.artEqSensitivity}
            opacity={settings.artEqOpacity}
            accentColor={accentColor}
            onStyleChange={(v) => update('artEqStyle', v)}
            onPlacementChange={(v) => update('artEqPlacement', v)}
            onSensitivityChange={(v) => update('artEqSensitivity', v)}
            onOpacityChange={(v) => update('artEqOpacity', v)}
            headerSlot={
              <ToggleRow
                label="Auto-crop black bars"
                checked={settings.autoCropBars}
                onText="Zoom & Crop On"
                onToggle={() => update('autoCropBars', !settings.autoCropBars)}
              />
            }
          />
        )}

        {tab === 'video-eq' && (
          <EqSettingsSection
            modeLabel="Video Mode Style"
            placementLabel="Video EQ Placement"
            styleOptions={VIDEO_EQ_OPTIONS}
            styleValue={settings.videoEqStyle}
            placementValue={settings.videoEqPlacement}
            sensitivity={settings.videoEqSensitivity}
            opacity={settings.videoEqOpacity}
            accentColor={accentColor}
            onStyleChange={(v) => update('videoEqStyle', v)}
            onPlacementChange={(v) => update('videoEqPlacement', v)}
            onSensitivityChange={(v) => update('videoEqSensitivity', v)}
            onOpacityChange={(v) => update('videoEqOpacity', v)}
            headerSlot={
              <SegmentedRow
                label="Video Player Size"
                colsClass="grid-cols-4"
                options={VIDEO_SIZES}
                value={settings.videoSize}
                onChange={(v) => update('videoSize', v)}
              />
            }
          />
        )}

        {tab === 'layout' && (
          <>
            <div className="flex items-center justify-between">
              <span className="text-zinc-300">Top clock &amp; lyrics</span>
              <div className="flex items-center gap-1.5">
                <ToggleButton
                  checked={settings.showClock}
                  onText="Clock On"
                  offText="Clock Off"
                  onToggle={() => update('showClock', !settings.showClock)}
                />
                <button
                  type="button"
                  onClick={() => update('clock24h', !settings.clock24h)}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-medium border border-white/15 bg-white/5 text-zinc-300 hover:text-white cursor-pointer whitespace-nowrap shrink-0"
                >
                  {settings.clock24h ? '24h' : '12h'}
                </button>
                <ToggleButton
                  checked={settings.showLyrics}
                  onText="Lyrics On"
                  offText="Lyrics Off"
                  onToggle={() => update('showLyrics', !settings.showLyrics)}
                />
              </div>
            </div>

            {settings.showLyrics && (
              <div className="space-y-2 p-2.5 rounded-xl bg-white/[0.04] border border-white/10">
                <ToggleRow
                  label="AI lyrics fallback"
                  labelClass="text-zinc-300 font-medium"
                  checked={settings.aiLyricsEnabled}
                  onText="AI Auto On"
                  onToggle={() => update('aiLyricsEnabled', !settings.aiLyricsEnabled)}
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-400">Language focus</span>
                  <select
                    value={settings.aiLyricsLanguage}
                    onChange={(e) => update('aiLyricsLanguage', e.target.value as LyricsLanguage)}
                    className="rounded-lg border border-white/15 bg-white/10 px-2 py-1 text-[11px] text-white"
                  >
                    <option value="auto" className="bg-zinc-900">Auto (All Languages)</option>
                    <option value="balkan" className="bg-zinc-900">Balkan (BS / HR / SR)</option>
                    <option value="en" className="bg-zinc-900">English</option>
                  </select>
                </div>
                <ToggleRow
                  label="Translate to English"
                  labelClass="text-zinc-400"
                  checked={settings.aiLyricsTranslate}
                  onText="Showing EN"
                  onToggle={() => update('aiLyricsTranslate', !settings.aiLyricsTranslate)}
                />
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-zinc-300 flex items-center gap-1.5">
                  <Moon className="w-3.5 h-3.5 text-zinc-400" />
                  <span>Sleep timer</span>
                </span>
                {sleepRemainingSec !== null && (
                  <span className="font-mono-tabular text-[11px]" style={{ color: accentColor }}>
                    {Math.floor(sleepRemainingSec / 60)}:{(sleepRemainingSec % 60).toString().padStart(2, '0')} left
                  </span>
                )}
              </div>
              <div className="grid grid-cols-5 gap-1 p-0.5 rounded-lg bg-white/[0.06] border border-white/10">
                {[0, 15, 30, 45, 60].map((min) => {
                  const active =
                    (min === 0 && sleepRemainingSec === null) ||
                    (min > 0 && sleepRemainingSec !== null && Math.ceil(sleepRemainingSec / 60) === min);
                  return (
                    <button
                      key={min}
                      type="button"
                      onClick={() => onSetSleepTimer(min)}
                      className={`py-1.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        active ? 'bg-white/20 text-white' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      {min === 0 ? 'Off' : `${min}m`}
                    </button>
                  );
                })}
              </div>
            </div>

            <OptionGrid
              label="Clock font"
              labelClass="text-zinc-300 block"
              options={CLOCK_FONTS}
              value={settings.clockFont}
              onChange={(v) => update('clockFont', v)}
            />

            <SegmentedRow
              label="Clock size"
              colsClass="grid-cols-3"
              capitalize
              options={(['small', 'medium', 'large'] as ClockSize[]).map((sz) => ({ value: sz, label: sz }))}
              value={settings.clockSize}
              onChange={(v) => update('clockSize', v)}
            />

            <SegmentedRow
              label="Auto-hide dock, queue & top buttons"
              colsClass="grid-cols-5"
              options={[10, 20, 30, 60, 0].map((sec) => ({ value: sec, label: sec === 0 ? 'Off' : `${sec}s` }))}
              value={settings.autoHideSeconds}
              onChange={(v) => update('autoHideSeconds', v)}
            />

            <SliderRow
              label="Tucked queue visibility"
              valueDisplay={`${Math.round(settings.queuePeekOpacity * 100)}%`}
              min={0.15}
              max={0.6}
              step={0.05}
              value={settings.queuePeekOpacity}
              accentColor={accentColor}
              onChange={(v) => update('queuePeekOpacity', v)}
            />

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <span className="text-zinc-300 block">Card size</span>
                <select
                  value={settings.cardSize}
                  onChange={(e) => update('cardSize', e.target.value as CardSize)}
                  className="w-full rounded-lg border border-white/15 bg-white/10 px-2.5 py-1.5 text-xs text-white"
                >
                  <option value="compact" className="bg-zinc-900">Compact</option>
                  <option value="balanced" className="bg-zinc-900">Balanced</option>
                  <option value="large" className="bg-zinc-900">Large</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <span className="text-zinc-300 block">Card corners</span>
                <select
                  value={settings.cardRadius}
                  onChange={(e) => update('cardRadius', e.target.value as CardRadius)}
                  className="w-full rounded-lg border border-white/15 bg-white/10 px-2.5 py-1.5 text-xs text-white"
                >
                  <option value="sharp" className="bg-zinc-900">Sharp</option>
                  <option value="rounded" className="bg-zinc-900">Rounded</option>
                  <option value="pill" className="bg-zinc-900">Soft</option>
                </select>
              </div>
            </div>

            <SegmentedRow
              label="Glass frost depth"
              colsClass="grid-cols-3"
              capitalize
              options={(['subtle', 'standard', 'deep'] as GlassDepth[]).map((gd) => ({ value: gd, label: gd }))}
              value={settings.glassDepth}
              onChange={(v) => update('glassDepth', v)}
            />

            <SliderRow
              label="Backdrop blur"
              valueDisplay={`${settings.backdropBlur}px`}
              min={20}
              max={100}
              step={4}
              value={settings.backdropBlur}
              accentColor={accentColor}
              onChange={(v) => update('backdropBlur', v)}
            />

            <div className="space-y-2 pt-1 border-t border-white/10">
              <span className="text-zinc-300 font-medium block">Motion &amp; Screensaver</span>
              <ToggleRow
                label="Idle screensaver drift"
                labelClass="text-zinc-400"
                checked={settings.idleDrift}
                onText="Drift On"
                onToggle={() => update('idleDrift', !settings.idleDrift)}
              />
              <ToggleRow
                label="3D hover tilt"
                labelClass="text-zinc-400"
                checked={settings.hoverTilt}
                onText="Tilt On"
                onToggle={() => update('hoverTilt', !settings.hoverTilt)}
              />
              <ToggleRow
                label="Track crossfade"
                labelClass="text-zinc-400"
                checked={settings.trackCrossfade}
                onText="Smooth On"
                onToggle={() => update('trackCrossfade', !settings.trackCrossfade)}
              />
            </div>

            <div className="space-y-2 p-2.5 rounded-xl bg-white/[0.04] border border-white/10">
              <ToggleRow
                label="Discord Rich Presence"
                labelClass="text-zinc-300 font-medium"
                checked={settings.discordRpcEnabled}
                onText="On"
                onToggle={() => update('discordRpcEnabled', !settings.discordRpcEnabled)}
              />
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={settings.discordClientId}
                  onChange={(e) => update('discordClientId', e.target.value.replace(/[^\d]/g, '').slice(0, 22))}
                  placeholder="Discord App ID (18-19 digits)"
                  spellCheck={false}
                  autoComplete="off"
                  className="flex-1 min-w-0 rounded-lg border border-white/15 bg-white/10 px-2.5 py-1.5 font-mono-tabular text-[11px] text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/35"
                />
                <a
                  href="https://discord.com/developers/applications"
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Create a free Discord Application named MajerPlayer and copy its Application ID"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/15 bg-white/10 hover:bg-white/20 text-[11px] font-medium text-zinc-200 hover:text-white transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Portal</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-zinc-400 leading-snug">
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    discordStatus?.status === 'connected'
                      ? 'bg-emerald-400'
                      : discordStatus?.status === 'invalid-client-id'
                        ? 'bg-rose-400'
                        : 'bg-amber-400'
                  }`}
                />
                <span className="truncate">
                  {discordStatus?.message || 'Paste Discord App ID (Desktop App or local host)'}
                </span>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function ToggleButton({
  checked,
  onText,
  offText = 'Off',
  onToggle
}: {
  checked: boolean;
  onText: string;
  offText?: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
        checked ? 'bg-white/20 border-white/30 text-white' : 'bg-white/5 border-white/10 text-zinc-400'
      }`}
    >
      {checked ? onText : offText}
    </button>
  );
}

function ToggleRow({
  label,
  labelClass = 'text-zinc-300',
  checked,
  onText,
  offText = 'Off',
  onToggle
}: {
  label: string;
  labelClass?: string;
  checked: boolean;
  onText: string;
  offText?: string;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-center justify-between pt-0.5">
      <span className={labelClass}>{label}</span>
      <ToggleButton checked={checked} onText={onText} offText={offText} onToggle={onToggle} />
    </div>
  );
}

function OptionGrid<T extends string>({
  label,
  labelClass = 'text-zinc-300 font-medium block',
  options,
  value,
  onChange
}: {
  label: string;
  labelClass?: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="space-y-1.5">
      <span className={labelClass}>{label}</span>
      <div className="grid grid-cols-2 gap-1.5">
        {options.map((opt) => (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            className={`px-3 py-1.5 rounded-lg border text-left text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
              value === opt.value
                ? 'border-white/40 bg-white/15 text-white'
                : 'border-white/10 bg-white/[0.03] text-zinc-400 hover:text-white'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function SegmentedRow<T extends string | number>({
  label,
  colsClass,
  capitalize = false,
  options,
  value,
  onChange
}: {
  label: string;
  colsClass: string;
  capitalize?: boolean;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="space-y-1.5">
      <span className="text-zinc-300 font-medium block">{label}</span>
      <div className={`grid ${colsClass} gap-1 p-0.5 rounded-lg bg-white/[0.06] border border-white/10`}>
        {options.map((opt) => (
          <button
            key={String(opt.value)}
            type="button"
            onClick={() => onChange(opt.value)}
            className={`py-1.5 px-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              capitalize ? 'capitalize ' : ''
            }${value === opt.value ? 'bg-white/20 text-white' : 'text-zinc-400 hover:text-white'}`}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function EqSettingsSection<T extends string>({
  modeLabel,
  placementLabel,
  styleOptions,
  styleValue,
  placementValue,
  sensitivity,
  opacity,
  accentColor,
  onStyleChange,
  onPlacementChange,
  onSensitivityChange,
  onOpacityChange,
  headerSlot
}: {
  modeLabel: string;
  placementLabel: string;
  styleOptions: { value: T; label: string }[];
  styleValue: T;
  placementValue: EqPlacement;
  sensitivity: number;
  opacity: number;
  accentColor: string;
  onStyleChange: (v: T) => void;
  onPlacementChange: (v: EqPlacement) => void;
  onSensitivityChange: (v: number) => void;
  onOpacityChange: (v: number) => void;
  headerSlot?: ReactNode;
}) {
  return (
    <>
      {headerSlot}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-zinc-300 font-medium">{modeLabel}</span>
          <span className="text-[11px] text-zinc-500">Independent</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {styleOptions.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => onStyleChange(opt.value)}
              className={`px-3 py-2 rounded-xl border text-left text-xs font-medium transition-colors cursor-pointer ${
                styleValue === opt.value
                  ? 'border-white/40 bg-white/15 text-white'
                  : 'border-white/10 bg-white/[0.03] text-zinc-400 hover:text-white hover:bg-white/[0.07]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <OptionGrid
        label={placementLabel}
        options={EQ_PLACEMENTS}
        value={placementValue}
        onChange={onPlacementChange}
      />

      <SliderRow
        label="Music reactivity"
        valueDisplay={`${Math.round(sensitivity * 100)}%`}
        min={0.3}
        max={1.8}
        step={0.05}
        value={sensitivity}
        accentColor={accentColor}
        onChange={onSensitivityChange}
      />
      <SliderRow
        label="Overlay opacity"
        valueDisplay={`${Math.round(opacity * 100)}%`}
        min={0.15}
        max={1}
        step={0.05}
        value={opacity}
        accentColor={accentColor}
        onChange={onOpacityChange}
      />
    </>
  );
}

interface SliderRowProps {
  label: string;
  valueDisplay: string;
  min: number;
  max: number;
  step: number;
  value: number;
  accentColor: string;
  onChange: (value: number) => void;
}

function SliderRow({ label, valueDisplay, min, max, step, value, accentColor, onChange }: SliderRowProps) {
  return (
    <label className="block space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-zinc-300">{label}</span>
        <span className="font-mono-tabular text-[11px] text-zinc-400">{valueDisplay}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        style={{ accentColor }}
        className="w-full h-1.5 bg-white/15 rounded-full cursor-pointer"
      />
    </label>
  );
}
