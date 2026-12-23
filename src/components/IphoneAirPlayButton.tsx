import { Airplay, ArrowRight, Gamepad2, Tv, X } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useState } from 'react';
import { getKinoDesktop } from '@/src/lib/desktop';

interface WebKitVideoEl extends HTMLVideoElement {
  webkitShowPlaybackTargetPicker?: () => void;
}

interface IphoneAirPlayButtonProps {
  modelLabel: string;
  externalDisplayConnected?: boolean;
  externalDisplayResolution?: string | null;
  onOpenLiveTv: () => void;
}

export function IphoneAirPlayButton({
  modelLabel,
  externalDisplayConnected = false,
  externalDisplayResolution = null,
  onOpenLiveTv,
}: IphoneAirPlayButtonProps) {
  const prefersReducedMotion = useReducedMotion();
  const [showGuide, setShowGuide] = useState(false);

  const isIosApp = getKinoDesktop()?.platform === 'ios';

  const handleAirPlay = () => {
    // Only invoke WebKit's playback target picker when a real video stream is loaded.
    // Calling it on an empty <video> causes iOS to connect AirPlay audio-only.
    const activeVideo = Array.from(document.querySelectorAll('video')).find(
      (v) => v.readyState >= 1 && (v.currentSrc || v.src) && v.videoWidth > 0,
    ) as WebKitVideoEl | undefined;

    if (activeVideo && typeof activeVideo.webkitShowPlaybackTargetPicker === 'function') {
      try {
        activeVideo.webkitShowPlaybackTargetPicker();
        return;
      } catch {
        // Fall through to the full-screen TV guide sheet
      }
    }

    setShowGuide(true);
  };

  return (
    <>
      <motion.button
        type="button"
        onClick={handleAirPlay}
        whileTap={prefersReducedMotion ? undefined : { scale: 0.965 }}
        transition={{ type: 'spring', stiffness: 460, damping: 28 }}
        aria-label={externalDisplayConnected ? 'TV Display Connected — View Controls' : 'Cast to Apple TV'}
        className={`group relative w-full overflow-hidden rounded-[26px] border p-5 text-left cursor-pointer ${
          externalDisplayConnected
            ? 'border-emerald-300/35 bg-[linear-gradient(135deg,rgba(10,36,28,0.96)_0%,rgba(8,20,18,0.98)_50%,rgba(12,32,26,0.95)_100%)] shadow-[0_24px_60px_-24px_rgba(52,211,153,0.45),inset_0_1px_0_rgba(255,255,255,0.2)]'
            : 'border-sky-300/30 bg-[linear-gradient(135deg,rgba(14,24,44,0.96)_0%,rgba(10,16,30,0.98)_48%,rgba(16,28,52,0.95)_100%)] shadow-[0_24px_60px_-24px_rgba(56,189,248,0.45),inset_0_1px_0_rgba(255,255,255,0.2)]'
        }`}
      >
        {/* Soft shimmering gradient sweep */}
        {!prefersReducedMotion && (
          <motion.span
            aria-hidden="true"
            animate={{ x: ['-120%', '140%'] }}
            transition={{ duration: 4.6, repeat: Infinity, repeatDelay: 2.2, ease: 'easeInOut' }}
            className={`pointer-events-none absolute inset-y-0 w-1/2 -skew-x-12 ${
              externalDisplayConnected
                ? 'bg-[linear-gradient(90deg,transparent,rgba(110,231,183,0.14),transparent)]'
                : 'bg-[linear-gradient(90deg,transparent,rgba(125,211,252,0.14),transparent)]'
            }`}
          />
        )}

        {/* Ambient glow corner */}
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute -top-12 -left-10 w-44 h-44 rounded-full blur-3xl ${
            externalDisplayConnected ? 'bg-emerald-400/20' : 'bg-sky-400/20'
          }`}
        />

        <div className="relative z-10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            {/* Animated concentric AirPlay beacon */}
            <div className="relative flex h-16 w-16 shrink-0 items-center justify-center">
              {!prefersReducedMotion && (
                <>
                  <motion.span
                    aria-hidden="true"
                    animate={{ scale: [0.9, 1.55], opacity: [0.55, 0] }}
                    transition={{ duration: 2.2, repeat: Infinity, ease: 'easeOut' }}
                    className={`absolute inset-0 rounded-2xl border ${
                      externalDisplayConnected ? 'border-emerald-300/60' : 'border-sky-300/60'
                    }`}
                  />
                  <motion.span
                    aria-hidden="true"
                    animate={{ scale: [0.9, 1.85], opacity: [0.35, 0] }}
                    transition={{ duration: 2.2, delay: 0.75, repeat: Infinity, ease: 'easeOut' }}
                    className={`absolute inset-0 rounded-2xl border ${
                      externalDisplayConnected ? 'border-teal-300/45' : 'border-indigo-300/45'
                    }`}
                  />
                </>
              )}
              <span
                className={`relative flex h-16 w-16 items-center justify-center rounded-2xl text-white ${
                  externalDisplayConnected
                    ? 'bg-[linear-gradient(145deg,#34D399_0%,#059669_100%)] shadow-[0_12px_30px_-8px_rgba(52,211,153,0.65)]'
                    : 'bg-[linear-gradient(145deg,#38BDF8_0%,#6366F1_100%)] shadow-[0_12px_30px_-8px_rgba(56,189,248,0.65)]'
                }`}
              >
                {externalDisplayConnected ? (
                  <Tv className="w-8 h-8 stroke-[2.2]" aria-hidden="true" />
                ) : (
                  <Airplay className="w-8 h-8 stroke-[2.2]" aria-hidden="true" />
                )}
              </span>
            </div>

            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2">
                <span className="font-display text-xl font-bold tracking-tight text-white">
                  {externalDisplayConnected ? 'Playing on TV' : 'Watch on Apple TV'}
                </span>
              </div>
              <p className="text-xs text-sky-100/75 leading-snug">
                {externalDisplayConnected
                  ? `Full 16:9 HD${externalDisplayResolution ? ` (${externalDisplayResolution})` : ''} active`
                  : 'Full-screen HD TV mode or direct video AirPlay'}
              </p>
              {modelLabel && !externalDisplayConnected && (
                <p className="text-[10px] font-mono uppercase tracking-wider text-sky-200/55">
                  Avoids audio-only AirPlay · {modelLabel}
                </p>
              )}
            </div>
          </div>

          <span className="shrink-0 rounded-full bg-white/12 border border-white/20 px-3.5 py-2 text-xs font-semibold text-white">
            {externalDisplayConnected ? 'HD On' : 'Guide'}
          </span>
        </div>
      </motion.button>

      <AnimatePresence>
        {showGuide && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-md p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
            role="dialog"
            aria-modal="true"
            aria-label="Apple TV AirPlay guide"
            onClick={() => setShowGuide(false)}
          >
            <motion.div
              initial={prefersReducedMotion ? false : { y: 28, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={prefersReducedMotion ? undefined : { y: 24, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-3xl border border-white/[0.14] bg-[#0B0F1A] p-6 space-y-5 shadow-2xl"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="w-10 h-10 rounded-xl bg-sky-500/20 border border-sky-400/35 flex items-center justify-center text-sky-300">
                    <Airplay className="w-5 h-5" aria-hidden="true" />
                  </span>
                  <div>
                    <h2 className="font-display text-lg font-semibold text-white">Watch on Apple TV</h2>
                    <p className="text-xs text-[#8E96A6]">Best quality &amp; remote control</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  aria-label="Close Apple TV guide"
                  className="w-8 h-8 rounded-full bg-white/[0.08] flex items-center justify-center text-[#D1D6E0]"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              <div className="space-y-3 text-sm text-[#B8C0CF] leading-relaxed">
                <div className="rounded-2xl border border-emerald-400/20 bg-emerald-500/[0.07] p-3.5 space-y-1">
                  <p className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
                    1 · Sharpest Quality (Direct HD AirPlay)
                  </p>
                  <p className="text-[13px] leading-snug text-[#D1D6E0]">
                    Open any direct <strong className="text-white">Live TV</strong> channel first, then tap
                    the <strong className="text-white">AirPlay icon inside the video player</strong>. Your
                    Apple TV streams full HD video straight from the source instead of mirroring your phone screen.
                  </p>
                </div>

                <div className="rounded-2xl border border-white/[0.1] bg-white/[0.04] p-3.5 space-y-1">
                  <p className="text-xs font-semibold uppercase tracking-wider text-sky-300">
                    2 · Full-Screen TV Mirroring
                  </p>
                  <p className="text-[13px] leading-snug text-[#B8C0CF]">
                    Swipe down from the top-right corner of your iPhone, tap{' '}
                    <strong className="text-white">Screen Mirroring</strong>, and pick your Apple TV.
                    {isIosApp
                      ? ' Kino automatically switches the TV to native 16:9 HD desktop layout and turns your iPhone into a D-pad remote.'
                      : ' For crisp 16:9 instead of a portrait strip, rotate your iPhone sideways or open inside the Kino iOS app.'}
                  </p>
                </div>

                <div className="rounded-2xl border border-white/[0.1] bg-white/[0.04] p-3.5 space-y-1 flex gap-3 items-start">
                  <Gamepad2 className="w-4 h-4 text-indigo-300 shrink-0 mt-0.5" aria-hidden="true" />
                  <p className="text-[12.5px] leading-snug text-[#B8C0CF]">
                    <strong className="text-white">Apple TV Remote:</strong> Screen Mirroring cannot send
                    Siri Remote arrows back to an iPhone browser. For native Siri Remote control, install{' '}
                    <strong className="text-white">KinoTV</strong> on Apple TV, or use the iPhone D-pad
                    remote while mirroring in the Kino iOS app.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setShowGuide(false);
                  onOpenLiveTv();
                }}
                className="kino-btn-primary w-full inline-flex items-center justify-center gap-2 py-3 rounded-2xl text-sm font-semibold cursor-pointer"
              >
                <Tv className="w-4 h-4" aria-hidden="true" />
                <span>Open Live TV (Direct HD AirPlay)</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
