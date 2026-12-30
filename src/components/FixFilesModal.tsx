import { useEffect, useState } from 'react';
import { Check, Copy, Download, X } from 'lucide-react';

interface FixFilesModalProps {
  open: boolean;
  onClose: () => void;
}

type FileTab = 'index.html' | 'main.js';

export function FixFilesModal({ open, onClose }: FixFilesModalProps) {
  const [activeTab, setActiveTab] = useState<FileTab>('index.html');
  const [files, setFiles] = useState<Record<FileTab, string>>({
    'index.html': '',
    'main.js': ''
  });
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (files['index.html'] && files['main.js']) return;

    setLoading(true);
    Promise.all([
      fetch('/fixed/index.html').then((r) => r.text()),
      fetch('/fixed/main.js').then((r) => r.text())
    ])
      .then(([htmlText, mainText]) => {
        setFiles({
          'index.html': htmlText,
          'main.js': mainText
        });
      })
      .finally(() => setLoading(false));
  }, [open, files]);

  if (!open) return null;

  const currentCode = files[activeTab];

  const handleCopy = async () => {
    if (!currentCode) return;
    try {
      await navigator.clipboard.writeText(currentCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored if clipboard permissions are restricted
    }
  };

  const handleDownload = () => {
    if (!currentCode) return;
    const blob = new Blob([currentCode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeTab;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="fix-modal-title"
    >
      <div className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-2xl border border-white/10 bg-[#0d0d11] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <div>
            <h2 id="fix-modal-title" className="text-base font-semibold text-white">
              Fixed Electron Source Files
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Drop-in replacements for MajerPlayer fixing queue click cancellation
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5 transition-colors"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 py-4 border-b border-white/10 bg-white/[0.02] space-y-2 text-xs text-zinc-300 leading-relaxed">
          <p className="font-medium text-white">Standalone Electron Desktop Bundle:</p>
          <p>
            Drop-in desktop files with signature-diffed queue rendering, a{' '}
            <code className="font-mono-tabular text-violet-300">pointerdown</code> render lock until{' '}
            <code className="font-mono-tabular text-violet-300">pointerup</code>, global media keys
            (Play/Pause/Prev/Next), unthrottled background playback, Discord Rich Presence IPC sync, and a chrome-free
            YouTube embed engine with built-in AdBlock for YouTube and uBlock Origin Lite blocking—no browser extension
            required.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3 border-b border-white/10">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-white/5">
            <button
              type="button"
              onClick={() => setActiveTab('index.html')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'index.html'
                  ? 'bg-white text-zinc-950'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              index.html
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('main.js')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'main.js'
                  ? 'bg-white text-zinc-950'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              main.js
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : `Copy ${activeTab}`}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white text-zinc-950 hover:bg-zinc-200 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download {activeTab}
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-auto bg-[#070709] p-5">
          {loading ? (
            <div className="text-xs text-zinc-400">Loading fixed source...</div>
          ) : (
            <pre className="font-mono-tabular text-[12px] leading-relaxed text-zinc-200 whitespace-pre">
              <code>{currentCode}</code>
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
