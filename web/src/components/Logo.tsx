import { FlapText } from './FlapText';

/** Animated Lemail logo: split-flap tile cycling glyphs → envelope mark + wordmark. */
export function Logo({ size = 44, wordmark = true }: { size?: number; wordmark?: boolean }) {
  return (
    <div className="flex items-center gap-3 select-none">
      <svg width={size} height={size} viewBox="0 0 96 96" className="glow-pulse rounded-lg shrink-0">
        <defs>
          <linearGradient id="lg-t" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#1c2130" /><stop offset=".5" stopColor="#1c2130" />
            <stop offset=".51" stopColor="#14171f" /><stop offset="1" stopColor="#14171f" />
          </linearGradient>
        </defs>
        <rect x="4" y="4" width="88" height="88" rx="10" fill="url(#lg-t)" stroke="#232838" strokeWidth="2" />
        <rect x="4" y="47" width="88" height="2" fill="#0a0c10" />
        <g stroke="#f5c542" strokeWidth="5" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <rect x="20" y="30" width="56" height="38" rx="4" />
          <path d="M22 33 L48 54 L74 33" />
        </g>
        <circle cx="72" cy="70" r="7" fill="#4ade80">
          <animate attributeName="opacity" values="1;.35;1" dur="2.2s" repeatCount="indefinite" />
        </circle>
      </svg>
      {wordmark && (
        <div className="leading-none">
          <FlapText text="LEMAIL" className="text-2xl tracking-widest flap-amber" stagger={70} />
          <div className="text-[10px] text-slate-500 tracking-[.3em] mt-1">DEPARTURES · INBOX</div>
        </div>
      )}
    </div>
  );
}
