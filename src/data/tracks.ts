export interface LyricLine {
  time: number; // seconds
  text: string;
  translation?: string;
}

export interface TrackItem {
  id: string;
  title: string;
  artist: string;
  duration: number; // seconds
  palette: {
    left: [number, number, number];
    center: [number, number, number];
    right: [number, number, number];
    accent: string;
  };
  freqHz: number;
  lyrics: LyricLine[];
  videoId?: string;
  thumbnailUrl?: string;
}

export const INITIAL_TRACKS: TrackItem[] = [
  {
    id: 'mp_midnight_signal',
    title: 'Midnight Signal (Tokyo Rain Mix)',
    artist: 'Kaito & Solis',
    duration: 214,
    palette: {
      left: [92, 61, 196],
      center: [168, 85, 247],
      right: [56, 118, 224],
      accent: '#bb86fc'
    },
    freqHz: 220,
    lyrics: [
      { time: 0, text: 'Rain tracing neon down the station glass' },
      { time: 18, text: 'Static hums softly through the midnight train' },
      { time: 36, text: 'Violet reflections on the wet asphalt' },
      { time: 54, text: 'Waiting for the last signal to clear' },
      { time: 75, text: 'Every streetlight fades into a quiet blur' },
      { time: 98, text: 'Hold the frequency until the city sleeps' },
      { time: 124, text: 'Footsteps echoing under silver rain' },
      { time: 150, text: 'Drift a little further past the overpass' },
      { time: 178, text: 'Morning feels a thousand miles away' },
      { time: 198, text: 'Only the warm tape hiss remains' }
    ]
  },
  {
    id: 'mp_amber_tape',
    title: 'Amber Tape Loops IV',
    artist: 'Nadia Lindqvist',
    duration: 186,
    palette: {
      left: [217, 119, 6],
      center: [245, 158, 11],
      right: [180, 68, 42],
      accent: '#f59e0b'
    },
    freqHz: 246.94,
    lyrics: [
      { time: 0, text: 'Dust motes spinning in the afternoon light' },
      { time: 20, text: 'Four-track reels turning at half speed' },
      { time: 42, text: 'Warm brass chords linger in the floorboards' },
      { time: 66, text: 'Golden hour stretches across the desk' },
      { time: 92, text: 'Memory caught inside a magnetic loop' },
      { time: 118, text: 'Every note softens around the edges' },
      { time: 145, text: 'Let the tape run until the spool runs dry' },
      { time: 168, text: 'Stillness settles in the quiet room' }
    ]
  },
  {
    id: 'mp_emerald_echo',
    title: 'Fjord Reflections',
    artist: 'Soren Halvorsen',
    duration: 248,
    palette: {
      left: [13, 148, 136],
      center: [52, 211, 153],
      right: [29, 78, 216],
      accent: '#34d399'
    },
    freqHz: 261.63,
    lyrics: [
      { time: 0, text: 'Cold mist drifting over dark green water' },
      { time: 24, text: 'Pine shadows lengthen down the granite wall' },
      { time: 52, text: 'A distant ferry bell answers the wind' },
      { time: 80, text: 'Ripples carry light across the surface' },
      { time: 112, text: 'Breathe in the crisp northern air' },
      { time: 144, text: 'Clouds part slow above the mountain ridge' },
      { time: 176, text: 'Emerald currents pulling softly out to sea' },
      { time: 212, text: 'Silence returns to the harbor' }
    ]
  },
  {
    id: 'mp_crimson_vinyl',
    title: 'Velvet Room Sessions',
    artist: 'Marcus Vance Quartet',
    duration: 202,
    palette: {
      left: [190, 24, 93],
      center: [244, 63, 94],
      right: [217, 119, 6],
      accent: '#fb7185'
    },
    freqHz: 293.66,
    lyrics: [
      { time: 0, text: 'Needle drops onto heavy midnight wax' },
      { time: 22, text: 'Brushed snare whispers in the corner booth' },
      { time: 45, text: 'Crimson curtains catch the stage lamp glow' },
      { time: 72, text: 'Upright bass walks through the smoke' },
      { time: 98, text: 'Tenor horn answers in a lower key' },
      { time: 126, text: 'Glasses clink softly near the back bar' },
      { time: 154, text: 'One more chorus before closing time' },
      { time: 180, text: 'Run-out groove spins into quiet' }
    ]
  },
  {
    id: 'mp_cobalt_drift',
    title: 'Cobalt Horizon',
    artist: 'Aether & Glass',
    duration: 231,
    palette: {
      left: [37, 99, 235],
      center: [96, 165, 250],
      right: [124, 58, 237],
      accent: '#60a5fa'
    },
    freqHz: 329.63,
    lyrics: [
      { time: 0, text: 'Open highway beneath a deep blue sky' },
      { time: 25, text: 'Horizon shimmers like liquid glass' },
      { time: 52, text: 'Synthesizers rise with the evening tide' },
      { time: 84, text: 'Weightless motion past the city edge' },
      { time: 118, text: 'Stars flicker on above the coastal road' },
      { time: 152, text: 'Sub-bass steady as a distant heartbeat' },
      { time: 186, text: 'Cobalt light fades into indigo' },
      { time: 210, text: 'Cruising past the edge of night' }
    ]
  },
  {
    id: 'mp_silver_static',
    title: 'Late Night FM',
    artist: 'Mira Takahashi',
    duration: 175,
    palette: {
      left: [120, 113, 198],
      center: [216, 180, 254],
      right: [14, 165, 233],
      accent: '#c084fc'
    },
    freqHz: 196,
    lyrics: [
      { time: 0, text: 'Tuning through the dial past 1:00 AM' },
      { time: 20, text: 'A voice comes through between two distant towers' },
      { time: 44, text: 'Dedications written for sleepless drivers' },
      { time: 70, text: 'Silver static blooms behind the Rhodes' },
      { time: 96, text: 'Headlights sweeping across empty avenues' },
      { time: 122, text: 'Every station fades before the dawn' },
      { time: 148, text: 'Keep the dial lit until sunrise' }
    ]
  },
  {
    id: 'mp_bosnian_miljacka',
    title: 'Miljacka',
    artist: 'Halid Bešlić',
    duration: 218,
    palette: {
      left: [147, 51, 234],
      center: [192, 132, 252],
      right: [217, 119, 6],
      accent: '#c084fc'
    },
    freqHz: 233.08,
    lyrics: []
  },
  {
    id: 'mp_balkan_session',
    title: 'Sarajevo Nocturne (Unreleased Live)',
    artist: 'Studio 033',
    duration: 194,
    palette: {
      left: [225, 29, 72],
      center: [251, 113, 133],
      right: [124, 58, 237],
      accent: '#fb7185'
    },
    freqHz: 207.65,
    lyrics: []
  }
];

export function renderArtworkDataUrl(track: TrackItem): string {
  if (track.videoId) {
    return `/api/youtube/thumb?id=${encodeURIComponent(track.videoId)}`;
  }
  if (track.thumbnailUrl) {
    return track.thumbnailUrl;
  }
  const [lr, lg, lb] = track.palette.left;
  const [cr, cg, cb] = track.palette.center;
  const [rr, rg, rb] = track.palette.right;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720" width="1280" height="720">
    <defs>
      <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="rgb(${Math.round(lr * 0.25)},${Math.round(lg * 0.25)},${Math.round(lb * 0.25)})"/>
        <stop offset="50%" stop-color="#09090c"/>
        <stop offset="100%" stop-color="rgb(${Math.round(rr * 0.22)},${Math.round(rg * 0.22)},${Math.round(rb * 0.22)})"/>
      </linearGradient>
      <radialGradient id="g1" cx="25%" cy="35%" r="55%">
        <stop offset="0%" stop-color="rgba(${lr},${lg},${lb},0.85)"/>
        <stop offset="100%" stop-color="rgba(${lr},${lg},${lb},0)"/>
      </radialGradient>
      <radialGradient id="g2" cx="55%" cy="55%" r="50%">
        <stop offset="0%" stop-color="rgba(${cr},${cg},${cb},0.75)"/>
        <stop offset="100%" stop-color="rgba(${cr},${cg},${cb},0)"/>
      </radialGradient>
      <radialGradient id="g3" cx="82%" cy="32%" r="48%">
        <stop offset="0%" stop-color="rgba(${rr},${rg},${rb},0.8)"/>
        <stop offset="100%" stop-color="rgba(${rr},${rg},${rb},0)"/>
      </radialGradient>
    </defs>
    <rect width="1280" height="720" fill="url(#bg)"/>
    <rect width="1280" height="720" fill="url(#g1)"/>
    <rect width="1280" height="720" fill="url(#g2)"/>
    <rect width="1280" height="720" fill="url(#g3)"/>
    <g opacity="0.22" stroke="rgba(255,255,255,0.45)" fill="none">
      <circle cx="640" cy="360" r="140" stroke-width="1.5"/>
      <circle cx="640" cy="360" r="220" stroke-width="1"/>
      <circle cx="640" cy="360" r="300" stroke-width="0.75"/>
    </g>
    <circle cx="640" cy="360" r="18" fill="rgba(255,255,255,0.85)"/>
  </svg>`;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
