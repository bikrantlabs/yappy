import { cn } from "@/lib/utils";

interface DecorProps {
  className?: string;
}

interface SizedDecorProps extends DecorProps {
  size?: number;
}

export function PawPrint({ className, size = 18 }: SizedDecorProps) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      className={cn("shrink-0", className)}
    >
      <ellipse cx="12" cy="15.5" rx="5.2" ry="4.4" />
      <ellipse cx="5.6" cy="10.2" rx="2.4" ry="3" transform="rotate(-20 5.6 10.2)" />
      <ellipse cx="9.7" cy="6.2" rx="2.4" ry="3.2" transform="rotate(-8 9.7 6.2)" />
      <ellipse cx="14.3" cy="6.2" rx="2.4" ry="3.2" transform="rotate(8 14.3 6.2)" />
      <ellipse cx="18.4" cy="10.2" rx="2.4" ry="3" transform="rotate(20 18.4 10.2)" />
    </svg>
  );
}

export function YappyLogo({ className }: DecorProps) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 180 150"
      className={cn("shrink-0", className)}
    >
      <defs>
        <linearGradient id="yappy-logo-fur" x1="0.15" y1="0" x2="0.85" y2="1">
          <stop offset="0" stopColor="#ffe3bc" />
          <stop offset="0.55" stopColor="#ffc48a" />
          <stop offset="1" stopColor="#ee9c5c" />
        </linearGradient>
        <linearGradient id="yappy-logo-ear" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f2a066" />
          <stop offset="1" stopColor="#c9743f" />
        </linearGradient>
        <linearGradient id="yappy-logo-box" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffd875" />
          <stop offset="1" stopColor="#eba935" />
        </linearGradient>
        <clipPath id="yappy-logo-head-clip">
          <path d="M42 64 C42 32 60 14 90 14 C120 14 138 32 138 64 C138 96 118 114 90 114 C62 114 42 96 42 64 Z" />
        </clipPath>
      </defs>

      <ellipse cx="90" cy="139" rx="34" ry="4" fill="#3a211c" opacity="0.12" />

      <g transform="rotate(-13 90 62) translate(0 -8)">
        <g transform="translate(5 7)">
          <path d="M54 38 C34 24 12 34 14 58 C16 80 40 84 50 66 C56 54 60 46 54 38 Z" fill="#b96c3c" />
          <path d="M126 38 C146 24 168 34 166 58 C164 80 140 84 130 66 C124 54 120 46 126 38 Z" fill="#b96c3c" />
          <path d="M42 64 C42 32 60 14 90 14 C120 14 138 32 138 64 C138 96 118 114 90 114 C62 114 42 96 42 64 Z" fill="#b96c3c" />
        </g>

        <path d="M54 38 C34 24 12 34 14 58 C16 80 40 84 50 66 C56 54 60 46 54 38 Z" fill="url(#yappy-logo-ear)" stroke="#4a2a24" strokeWidth="3.5" strokeLinejoin="round" />
        <path d="M126 38 C146 24 168 34 166 58 C164 80 140 84 130 66 C124 54 120 46 126 38 Z" fill="url(#yappy-logo-ear)" stroke="#4a2a24" strokeWidth="3.5" strokeLinejoin="round" />
        <path d="M46 42 C32 34 20 42 21 58" fill="none" stroke="#8f4d2a" strokeWidth="3" strokeLinecap="round" opacity="0.55" />
        <path d="M134 42 C148 34 160 42 159 58" fill="none" stroke="#8f4d2a" strokeWidth="3" strokeLinecap="round" opacity="0.55" />

        <path d="M42 64 C42 32 60 14 90 14 C120 14 138 32 138 64 C138 96 118 114 90 114 C62 114 42 96 42 64 Z" fill="url(#yappy-logo-fur)" stroke="#4a2a24" strokeWidth="3.5" strokeLinejoin="round" />

        <g clipPath="url(#yappy-logo-head-clip)">
          <ellipse cx="76" cy="30" rx="26" ry="12" fill="#fff2dc" opacity="0.55" transform="rotate(-10 76 30)" />
          <ellipse cx="119" cy="50" rx="19" ry="24" fill="#c9753f" opacity="0.8" transform="rotate(-14 119 50)" />
          <ellipse cx="90" cy="112" rx="52" ry="14" fill="#e08c50" opacity="0.45" />
        </g>

        <path d="M78 17 C72 6 85 3 87 13 M92 15 C98 4 111 9 104 20" fill="none" stroke="#c9753f" strokeWidth="4" strokeLinecap="round" />

        <ellipse cx="90" cy="84" rx="30" ry="21" fill="#fff4e8" stroke="#4a2a24" strokeWidth="2.4" />
        <ellipse cx="58" cy="84" rx="8" ry="4.6" fill="#ff8fa3" opacity="0.65" />
        <ellipse cx="122" cy="84" rx="8" ry="4.6" fill="#ff8fa3" opacity="0.65" />

        <ellipse cx="70" cy="65" rx="7" ry="8.8" fill="#241518" />
        <ellipse cx="110" cy="65" rx="7" ry="8.8" fill="#241518" />
        <circle cx="67.6" cy="61.6" r="2.6" fill="#fff" />
        <circle cx="107.6" cy="61.6" r="2.6" fill="#fff" />
        <circle cx="72" cy="68.5" r="1.2" fill="#fff" opacity="0.7" />
        <circle cx="112" cy="68.5" r="1.2" fill="#fff" opacity="0.7" />

        <path d="M81 76 Q90 71.5 99 76 Q97 84 90 85.5 Q83 84 81 76 Z" fill="#4a2a24" />
        <ellipse cx="87.5" cy="75.5" rx="2.4" ry="1.1" fill="#fff" opacity="0.55" />

        <path d="M78 89 Q90 101 102 89" fill="none" stroke="#4a2a24" strokeWidth="3.2" strokeLinecap="round" />
        <path d="M84 95 Q90 106 96 95 Z" fill="#f07c72" stroke="#4a2a24" strokeWidth="2" strokeLinejoin="round" />
      </g>

      <g transform="rotate(2 90 112)">
        <rect x="58" y="94" width="76" height="34" rx="9" fill="#d08f2b" stroke="#4a2a24" strokeWidth="3" />
        <rect x="52" y="104" width="76" height="30" rx="9" fill="url(#yappy-logo-box)" stroke="#4a2a24" strokeWidth="3" />
        <path d="M59 110 C72 108 108 108 121 110" fill="none" stroke="#fff0b8" strokeWidth="3" strokeLinecap="round" opacity="0.75" />
        <path d="M90 129 C84 125 81 121.5 81 118 C81 115.5 83 114 85.2 114 C87.2 114 89 115.2 90 117 C91 115.2 92.8 114 94.8 114 C97 114 99 115.5 99 118 C99 121.5 96 125 90 129 Z" fill="#f07c72" stroke="#4a2a24" strokeWidth="2.4" strokeLinejoin="round" />
        <ellipse cx="86" cy="117.5" rx="2.2" ry="1.2" fill="#fff" opacity="0.45" transform="rotate(-24 86 117.5)" />
        <path d="M67 115 L67 123 M73 113 L73 125" stroke="#4a2a24" strokeWidth="2.6" strokeLinecap="round" opacity="0.75" />
        <path d="M113 115 L113 123 M107 113 L107 125" stroke="#4a2a24" strokeWidth="2.6" strokeLinecap="round" opacity="0.75" />
      </g>
    </svg>
  );
}

export function HeartTag({ className, size = 16 }: SizedDecorProps) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={cn("shrink-0", className)}
    >
      <circle cx="12" cy="12" r="8.5" fill="currentColor" stroke="var(--cocoa)" strokeWidth="1.6" />
      <path
        d="M12 16.9c-2.9-1.9-4.4-3.5-4.4-5.4 0-1.3 1-2.3 2.2-2.3.9 0 1.7.5 2.2 1.2.5-.7 1.3-1.2 2.2-1.2 1.2 0 2.2 1 2.2 2.3 0 1.9-1.5 3.5-4.4 5.4Z"
        fill="var(--coral)"
      />
    </svg>
  );
}

export function DogBedIllustration({ className }: DecorProps) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 140 84"
      className={cn("shrink-0", className)}
    >
      <defs>
        <linearGradient id="yappy-bed-bone-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFF3DA" />
          <stop offset="0.55" stopColor="#F7D498" />
          <stop offset="1" stopColor="#E8A55C" />
        </linearGradient>
        <clipPath id="yappy-bed-bone-clip">
          <circle cx="15" cy="12" r="8.5" />
          <circle cx="15" cy="28" r="8.5" />
          <circle cx="81" cy="12" r="8.5" />
          <circle cx="81" cy="28" r="8.5" />
          <rect x="15" y="14" width="66" height="12" rx="5" />
        </clipPath>
        <linearGradient id="yappy-bed-rim" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#43B3BF" />
          <stop offset="1" stopColor="#1F8794" />
        </linearGradient>
        <linearGradient id="yappy-bed-basin" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#F6D3AC" />
          <stop offset="0.35" stopColor="#FBE3C6" />
          <stop offset="1" stopColor="#FFF0DC" />
        </linearGradient>
        <clipPath id="yappy-bed-basin-clip">
          <rect x="12.5" y="38.5" width="115" height="28" rx="14" />
        </clipPath>
      </defs>

      <ellipse cx="70" cy="76.5" rx="56" ry="3" fill="#4A2A1C" opacity="0.12" />

      <rect x="8" y="34" width="124" height="36" rx="18" fill="url(#yappy-bed-rim)" />
      <rect x="8" y="34" width="124" height="36" rx="18" fill="none" stroke="#17717D" strokeWidth="1" />
      <path d="M22 36.6 H118" stroke="#FFFFFF" strokeWidth="1.4" strokeLinecap="round" opacity="0.45" />

      <rect x="12.5" y="38.5" width="115" height="28" rx="14" fill="url(#yappy-bed-basin)" />
      <g clipPath="url(#yappy-bed-basin-clip)">
        <rect x="12" y="38" width="116" height="4.5" fill="#D9904A" opacity="0.28" />
        <path d="M24 62.5 H116" stroke="#E5B887" strokeWidth="1" strokeDasharray="2.2 3" strokeLinecap="round" opacity="0.8" />
        <g fill="#E8B98A" opacity="0.55">
          <ellipse cx="29" cy="54.5" rx="2.2" ry="1.8" />
          <circle cx="25.6" cy="51.6" r="0.9" />
          <circle cx="28.2" cy="50.4" r="0.9" />
          <circle cx="30.8" cy="50.4" r="0.9" />
          <circle cx="33.4" cy="51.6" r="0.9" />
        </g>
      </g>

      <g className="dog-bed-bone">
        <ellipse cx="71" cy="62" rx="22" ry="2.2" fill="#B9763A" opacity="0.28" />
        <g transform="translate(70 52) scale(0.5) rotate(-6) translate(-48 -22)">
          <g fill="#4A2A1C" stroke="#4A2A1C" strokeWidth="5.5" strokeLinejoin="round">
            <circle cx="15" cy="12" r="8.5" />
            <circle cx="15" cy="28" r="8.5" />
            <circle cx="81" cy="12" r="8.5" />
            <circle cx="81" cy="28" r="8.5" />
            <rect x="15" y="14" width="66" height="12" rx="5" />
          </g>
          <g fill="url(#yappy-bed-bone-fill)">
            <circle cx="15" cy="12" r="8.5" />
            <circle cx="15" cy="28" r="8.5" />
            <circle cx="81" cy="12" r="8.5" />
            <circle cx="81" cy="28" r="8.5" />
            <rect x="15" y="14" width="66" height="12" rx="5" />
          </g>
          <g clipPath="url(#yappy-bed-bone-clip)">
            <path d="M8 36.5 Q48 31 88 36.5 L88 44 L8 44 Z" fill="#D9904A" opacity="0.35" />
            <rect x="15" y="22.5" width="66" height="3.5" fill="#D9904A" opacity="0.28" />
            <ellipse cx="22" cy="20" rx="3.2" ry="4.5" fill="#D9904A" opacity="0.22" />
            <ellipse cx="74" cy="20" rx="3.2" ry="4.5" fill="#D9904A" opacity="0.22" />
          </g>
          <g fill="none" stroke="#FFFFFF" strokeLinecap="round" opacity="0.7">
            <path d="M26 16.8 H70" strokeWidth="2" />
            <path d="M9.5 9.5 Q11.5 6.5 15 6.2" strokeWidth="1.8" />
            <path d="M75.5 9.5 Q77.5 6.5 81 6.2" strokeWidth="1.8" />
            <path d="M9.5 25.5 Q11 23.5 13.5 23" strokeWidth="1.4" opacity="0.6" />
            <path d="M75.5 25.5 Q77 23.5 79.5 23" strokeWidth="1.4" opacity="0.6" />
          </g>
          <g fill="#C98A4A" opacity="0.55">
            <circle cx="12" cy="14" r="0.9" />
            <circle cx="18.5" cy="9" r="0.7" />
            <circle cx="14" cy="31.5" r="0.8" />
            <circle cx="84" cy="14" r="0.9" />
            <circle cx="78.5" cy="31" r="0.7" />
            <circle cx="84.5" cy="26.5" r="0.7" />
            <circle cx="38" cy="21.5" r="0.7" />
            <circle cx="58" cy="20.5" r="0.8" />
            <circle cx="66" cy="22" r="0.6" />
          </g>
        </g>
      </g>

      <g>
        <g className="dog-bed-z1">
          <path className="dog-bed-z" d="M33 27 h5 l-5 5 h5" strokeWidth="1.5" />
        </g>
        <g className="dog-bed-z2">
          <path className="dog-bed-z" d="M42 17.5 h7 l-7 7 h7" strokeWidth="1.8" />
        </g>
        <g className="dog-bed-z3">
          <path className="dog-bed-z" d="M53 4.5 h10 l-10 10 h10" strokeWidth="2.2" />
        </g>
      </g>
    </svg>
  );
}
