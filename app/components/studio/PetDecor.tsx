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

      <ellipse cx="92" cy="145" rx="56" ry="5" fill="#3a211c" opacity="0.12" />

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

      <g transform="rotate(2 90 120)">
        <rect x="45" y="87" width="108" height="48" rx="13" fill="#d08f2b" stroke="#4a2a24" strokeWidth="3.5" />
        <rect x="34" y="101" width="112" height="41" rx="12" fill="url(#yappy-logo-box)" stroke="#4a2a24" strokeWidth="3.5" />
        <path d="M44 109 C62 106 118 106 136 109" fill="none" stroke="#fff0b8" strokeWidth="3.5" strokeLinecap="round" opacity="0.75" />
        <path d="M90 136 C80 129 74.5 123.5 74.5 117.5 C74.5 113 78 110 82 110 C85.4 110 88.2 112 90 114.8 C91.8 112 94.6 110 98 110 C102 110 105.5 113 105.5 117.5 C105.5 123.5 100 129 90 136 Z" fill="#f07c72" stroke="#4a2a24" strokeWidth="3" strokeLinejoin="round" />
        <ellipse cx="83.5" cy="115.5" rx="3.4" ry="2" fill="#fff" opacity="0.45" transform="rotate(-24 83.5 115.5)" />
        <path d="M54 119 L54 127 M62 115 L62 131" stroke="#4a2a24" strokeWidth="3.4" strokeLinecap="round" opacity="0.75" />
        <path d="M126 119 L126 127 M118 115 L118 131" stroke="#4a2a24" strokeWidth="3.4" strokeLinecap="round" opacity="0.75" />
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
      viewBox="0 0 120 72"
      className={cn("shrink-0", className)}
    >
      <path
        d="M12 46c0-9 8-15 18-15h60c10 0 18 6 18 15v8c0 5-4 8-9 8H21c-5 0-9-3-9-8v-8Z"
        fill="var(--peach)"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path
        d="M30 46c0-5 4-8 9-8h42c5 0 9 3 9 8v2c0 4-3 7-8 7H38c-5 0-8-3-8-7v-2Z"
        fill="var(--card)"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <g transform="rotate(-12 60 45)">
        <rect x="49" y="42" width="22" height="6" rx="3" fill="var(--gold)" stroke="var(--cocoa)" strokeWidth="2" />
        <circle cx="48" cy="40.5" r="3.2" fill="var(--gold)" stroke="var(--cocoa)" strokeWidth="2" />
        <circle cx="48" cy="49.5" r="3.2" fill="var(--gold)" stroke="var(--cocoa)" strokeWidth="2" />
        <circle cx="72" cy="40.5" r="3.2" fill="var(--gold)" stroke="var(--cocoa)" strokeWidth="2" />
        <circle cx="72" cy="49.5" r="3.2" fill="var(--gold)" stroke="var(--cocoa)" strokeWidth="2" />
      </g>
      <g fill="var(--muted-foreground)" fontFamily="system-ui, sans-serif" fontWeight="700">
        <text x="88" y="20" fontSize="9">z</text>
        <text x="97" y="15" fontSize="12">z</text>
        <text x="108" y="9" fontSize="15">z</text>
      </g>
    </svg>
  );
}
