import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Compass, Loader2, Play, Plus, Search, X } from 'lucide-react';

export interface YoutubeSearchResult {
  videoId: string;
  title: string;
  artist: string;
  duration: number;
  durationText: string;
  thumbnail: string;
}

interface YoutubeSearchModalProps {
  open: boolean;
  onClose: () => void;
  accentColor: string;
  currentVideoId?: string;
  currentTrackTitle?: string;
  initialQuery?: string;
  onPlayNow: (item: YoutubeSearchResult) => void;
  onAddToQueue: (item: YoutubeSearchResult) => void;
}

const HOME_CATEGORIES: Array<{ id: string; label: string; feed?: string; query?: string; requiresAuth?: boolean }> = [
  { id: 'for-you', label: 'YouTube Home', feed: 'home' },
  { id: 'subscriptions', label: 'Subscriptions', feed: 'subscriptions', requiresAuth: true },
  { id: 'history', label: 'History', feed: 'history', requiresAuth: true },
  { id: 'balkan', label: 'Balkan', query: 'Halid Beslic Dino Merlin Crvena Jabuka Bijelo Dugme' },
  { id: 'late-night', label: 'Late Night', query: 'late night ambient chill electronic music mix' },
  { id: 'lofi', label: 'Lofi & Focus', query: 'lofi chill beats mix' },
  { id: 'electronic', label: 'Club & House', query: 'melodic techno deep house mix' },
  { id: 'classics', label: 'Classics', query: 'timeless rock pop music classics' }
];

export function YoutubeSearchModal({
  open,
  onClose,
  accentColor,
  currentVideoId,
  currentTrackTitle,
  initialQuery,
  onPlayNow,
  onAddToQueue
}: YoutubeSearchModalProps) {
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('for-you');
  const [activeHeading, setActiveHeading] = useState<string>('Recommended for your vibe');
  const [results, setResults] = useState<YoutubeSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [queuedIds, setQueuedIds] = useState<Record<string, boolean>>({});
  const categoryCacheRef = useRef<Record<string, YoutubeSearchResult[]>>({});
  const inputRef = useRef<HTMLInputElement | null>(null);

  const fetchFeed = useCallback(async (searchText: string, cacheKey?: string) => {
    const clean = searchText.trim();
    if (!clean) return;

    if (cacheKey && categoryCacheRef.current[cacheKey]?.length) {
      setResults(categoryCacheRef.current[cacheKey]);
      setError(null);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/youtube/search?q=${encodeURIComponent(clean)}`);
      const data = (await res.json()) as { items?: YoutubeSearchResult[]; error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Search failed');
      }
      const items = Array.isArray(data.items) ? data.items : [];
      setResults(items);
      if (cacheKey && items.length > 0) {
        categoryCacheRef.current[cacheKey] = items;
      }
      if (items.length === 0) {
        setError('No playable tracks found. Try another keyword or paste a YouTube URL.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load tracks right now.');
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchYoutubeAccountFeed = useCallback(async (feed: string, cacheKey: string) => {
    if (categoryCacheRef.current[cacheKey]?.length) {
      setResults(categoryCacheRef.current[cacheKey]);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/youtube/home?feed=${encodeURIComponent(feed)}`);
      const data = (await res.json()) as { signedIn?: boolean; items?: YoutubeSearchResult[] };
      if (typeof data.signedIn === 'boolean') setSignedIn(data.signedIn);
      const items = Array.isArray(data.items) ? data.items : [];
      if (items.length > 0) {
        setResults(items);
        categoryCacheRef.current[cacheKey] = items;
        return true;
      }
      if (!data.signedIn && (feed === 'subscriptions' || feed === 'history')) {
        setResults([]);
        setError('Sign in to YouTube in the Desktop App (Customize -> YouTube account) to load this personal feed.');
        return false;
      }
    } catch {
      // Fallback below
    } finally {
      setLoading(false);
    }
    return false;
  }, []);

  const loadForYouFeed = useCallback(async () => {
    setActiveCategory('for-you');
    setLoading(true);
    setError(null);

    try {
      const homeRes = await fetch('/api/youtube/home?feed=home');
      const homeData = (await homeRes.json()) as { signedIn?: boolean; items?: YoutubeSearchResult[] };
      if (typeof homeData.signedIn === 'boolean') setSignedIn(homeData.signedIn);
      const homeItems = Array.isArray(homeData.items) ? homeData.items : [];
      if (homeItems.length >= 4) {
        setActiveHeading(homeData.signedIn ? 'Your YouTube Home' : 'YouTube Music Home');
        setResults(homeItems);
        setLoading(false);
        return;
      }
    } catch {
      // Fall through to related/curated
    }

    setActiveHeading(currentTrackTitle ? `Because you played ${currentTrackTitle}` : 'Recommended for your vibe');
    if (currentVideoId) {
      try {
        const relRes = await fetch(`/api/youtube/related?videoId=${encodeURIComponent(currentVideoId)}`);
        const relData = (await relRes.json()) as { items?: YoutubeSearchResult[] };
        const relItems = Array.isArray(relData.items) ? relData.items : [];
        if (relItems.length >= 4) {
          setResults(relItems);
          setLoading(false);
          return;
        }
      } catch {
        // Fall through
      }
    }

    setLoading(false);
    await fetchFeed('Halid Beslic Dino Merlin Lofi Midnight ambient mix', 'for-you-fallback');
  }, [currentVideoId, currentTrackTitle, fetchFeed]);

  useEffect(() => {
    if (!open) return;
    fetch('/api/youtube/auth-status')
      .then((r) => r.json())
      .then((d: { signedIn?: boolean }) => setSignedIn(Boolean(d.signedIn)))
      .catch(() => {});

    if (initialQuery && initialQuery.trim()) {
      const q = initialQuery.trim();
      setQuery(q);
      setActiveCategory('search');
      setActiveHeading(`Results for "${q}"`);
      fetchFeed(q);
    } else if (results.length === 0 || activeCategory === 'for-you') {
      loadForYouFeed();
    }

    const t = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 40);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialQuery]);

  const handleCategoryClick = (cat: (typeof HOME_CATEGORIES)[number]) => {
    setQuery('');
    setActiveCategory(cat.id);
    if (cat.id === 'for-you') {
      loadForYouFeed();
      return;
    }
    setActiveHeading(cat.label);
    if (cat.feed) {
      fetchYoutubeAccountFeed(cat.feed, cat.id);
      return;
    }
    if (cat.query) {
      fetchFeed(cat.query, cat.id);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-lg p-3 sm:p-6"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl h-[min(86vh,820px)] rounded-[24px] border border-white/15 bg-[#0c0c12]/90 backdrop-blur-3xl shadow-2xl flex flex-col overflow-hidden"
        style={{
          boxShadow: `0 34px 96px rgba(0,0,0,0.88), 0 0 72px -14px ${accentColor}3a`
        }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="MajerPlayer Discover & YouTube Home"
      >
        {/* Top YouTube-Home-inspired MajerPlayer Header Bar */}
        <div className="px-4 sm:px-6 pt-4 pb-3 border-b border-white/10 space-y-3 shrink-0 bg-white/[0.02]">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setQuery('');
                loadForYouFeed();
              }}
              className="hidden sm:inline-flex items-center gap-2 pr-2 text-left cursor-pointer group shrink-0"
              title="Back to Home Feed"
            >
              <span
                className="w-7 h-7 rounded-xl flex items-center justify-center border border-white/15 bg-white/10 transition-transform group-hover:scale-105"
                style={{ boxShadow: `0 0 18px ${accentColor}45` }}
              >
                <Compass className="w-3.5 h-3.5" style={{ color: accentColor }} />
              </span>
              <span className="text-sm font-semibold tracking-tight text-white whitespace-nowrap">
                Discover
              </span>
            </button>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const clean = query.trim();
                if (!clean) {
                  loadForYouFeed();
                  return;
                }
                setActiveCategory('search');
                setActiveHeading(`Results for "${clean}"`);
                fetchFeed(clean);
              }}
              className="flex-1 flex items-center gap-2.5 h-10 px-4 rounded-full border border-white/15 bg-white/[0.06] focus-within:border-white/35 focus-within:bg-white/[0.09] transition-colors"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 shrink-0 animate-spin" style={{ color: accentColor }} />
              ) : (
                <Search className="w-4 h-4 shrink-0 text-zinc-400" />
              )}
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search songs, artists, mixes, or paste a YouTube link..."
                className="flex-1 min-w-0 bg-transparent text-sm text-white placeholder-zinc-500 focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    loadForYouFeed();
                    inputRef.current?.focus();
                  }}
                  className="px-2 py-0.5 rounded-full text-[11px] text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  Clear
                </button>
              )}
              <button
                type="submit"
                className="px-3.5 py-1 rounded-full text-xs font-semibold text-zinc-950 transition-transform active:scale-95 cursor-pointer shrink-0"
                style={{ backgroundColor: accentColor }}
              >
                Search
              </button>
            </form>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Discover"
              className="w-9 h-9 rounded-full border border-white/10 bg-white/[0.05] hover:bg-white/15 text-zinc-300 hover:text-white inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Interactive YouTube-Home Category Chips in MajerPlayer Glass */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
              {HOME_CATEGORIES.filter((cat) => !cat.requiresAuth || signedIn).map((cat) => {
                const active = activeCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => handleCategoryClick(cat)}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-medium transition-all whitespace-nowrap shrink-0 cursor-pointer border ${
                      active
                        ? 'text-zinc-950 border-transparent font-semibold shadow-sm'
                        : 'text-zinc-300 hover:text-white border-white/10 bg-white/[0.05] hover:bg-white/12'
                    }`}
                    style={
                      active
                        ? { backgroundColor: accentColor, boxShadow: `0 0 20px ${accentColor}55` }
                        : undefined
                    }
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>
            <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-white/10 bg-white/[0.04] text-[11px] text-zinc-400 whitespace-nowrap shrink-0">
              <span
                className="w-1.5 h-1.5 rounded-full"
                style={{ backgroundColor: signedIn ? '#34d399' : accentColor }}
              />
              {signedIn ? 'YouTube Signed In' : 'Music Home'}
            </span>
          </div>
        </div>

        {/* Feed Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-4">
          <div className="flex items-center justify-between mb-3.5">
            <h2 className="text-sm font-semibold text-white/95 truncate">{activeHeading}</h2>
            <span className="text-xs text-zinc-400 font-mono-tabular whitespace-nowrap shrink-0">
              {results.length > 0 ? `${results.length} tracks` : ''}
            </span>
          </div>

          {error && (
            <div className="mb-4 px-4 py-3 rounded-2xl border border-amber-400/20 bg-amber-500/10 text-xs text-amber-200">
              {error}
            </div>
          )}

          {loading && results.length === 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div key={idx} className="space-y-2.5 animate-pulse">
                  <div className="aspect-video rounded-2xl bg-white/[0.06] border border-white/10" />
                  <div className="flex items-start gap-2.5 px-1">
                    <div className="w-8 h-8 rounded-full bg-white/[0.07] shrink-0" />
                    <div className="flex-1 space-y-1.5">
                      <div className="h-3.5 rounded bg-white/[0.08] w-4/5" />
                      <div className="h-3 rounded bg-white/[0.05] w-1/2" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {results.map((item) => {
                const isQueued = Boolean(queuedIds[item.videoId]);
                const initial = (item.artist || item.title || 'M').trim().charAt(0).toUpperCase();
                return (
                  <div
                    key={item.videoId}
                    className="group rounded-2xl p-2 bg-white/[0.025] hover:bg-white/[0.07] border border-white/[0.06] hover:border-white/15 transition-all duration-200 flex flex-col"
                  >
                    <div
                      onClick={() => {
                        onPlayNow(item);
                        onClose();
                      }}
                      className="relative aspect-video rounded-xl overflow-hidden bg-zinc-900 cursor-pointer border border-white/10"
                    >
                      <img
                        src={`/api/youtube/thumb?id=${encodeURIComponent(item.videoId)}`}
                        alt={item.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover scale-[1.03] group-hover:scale-108 transition-transform duration-300"
                      />
                      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-transparent opacity-80 group-hover:opacity-95 transition-opacity" />

                      {item.durationText && (
                        <span className="pointer-events-none absolute bottom-2 right-2 px-1.5 py-0.5 rounded-md bg-black/75 backdrop-blur-md text-[11px] font-mono-tabular text-white/95">
                          {item.durationText}
                        </span>
                      )}

                      <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                        <span
                          className="w-11 h-11 rounded-full flex items-center justify-center text-zinc-950 shadow-xl transition-transform group-hover:scale-105"
                          style={{ backgroundColor: accentColor, boxShadow: `0 0 24px ${accentColor}88` }}
                        >
                          <Play className="w-5 h-5 fill-current ml-0.5" />
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddToQueue(item);
                          setQueuedIds((prev) => ({ ...prev, [item.videoId]: true }));
                        }}
                        className={`absolute top-2 right-2 px-2.5 py-1 rounded-lg backdrop-blur-xl border text-[11px] font-medium inline-flex items-center gap-1 transition-all cursor-pointer ${
                          isQueued
                            ? 'border-white/35 bg-white text-zinc-950 opacity-100'
                            : 'border-white/20 bg-black/60 text-white opacity-90 sm:opacity-0 sm:group-hover:opacity-100 hover:bg-white/25'
                        }`}
                      >
                        {isQueued ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                        <span>{isQueued ? 'Queued' : 'Queue'}</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        onPlayNow(item);
                        onClose();
                      }}
                      className="mt-2.5 px-1 flex items-start gap-2.5 text-left cursor-pointer"
                    >
                      <span
                        className="w-8 h-8 rounded-full shrink-0 flex items-center justify-center text-xs font-semibold border border-white/15 bg-white/[0.08] text-white"
                        style={{
                          background: `linear-gradient(135deg, ${accentColor}38, rgba(255,255,255,0.08))`
                        }}
                        aria-hidden="true"
                      >
                        {initial}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] font-semibold text-white/95 leading-snug line-clamp-2 group-hover:text-white">
                          {item.title}
                        </span>
                        <span className="block text-xs text-zinc-400 truncate mt-1">
                          {item.artist}
                          {item.durationText ? ` · ${item.durationText}` : ''}
                        </span>
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
