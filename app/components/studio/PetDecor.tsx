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

export function YappyHead({ className }: DecorProps) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 120 112"
      className={cn("shrink-0", className)}
    >
      <path d="M28 36 C12 27 3 42 7 61 C10 76 25 76 29 61 C32 49 35 42 28 36Z" fill="#e58f5c" stroke="#4a2a24" strokeWidth="3" strokeLinejoin="round" />
      <path d="M92 36 C108 27 117 42 113 61 C110 76 95 76 91 61 C88 49 85 42 92 36Z" fill="#e58f5c" stroke="#4a2a24" strokeWidth="3" strokeLinejoin="round" />
      <path d="M22 58 C22 30 40 18 60 18 C80 18 98 30 98 58 C98 84 82 98 60 98 C38 98 22 84 22 58Z" fill="#ffc896" stroke="#4a2a24" strokeWidth="3" strokeLinejoin="round" />
      <ellipse cx="79" cy="52" rx="14" ry="17" fill="#c9753f" opacity="0.55" transform="rotate(-14 79 52)" />
      <path d="M55 21 C50 11 61 8 61 16 M61 20 C67 11 76 14 71 23" fill="none" stroke="#c9753f" strokeWidth="3.5" strokeLinecap="round" />
      <ellipse cx="60" cy="68" rx="22" ry="16" fill="#fff4e8" />
      <ellipse cx="33" cy="67" rx="6.5" ry="3.8" fill="#ff8fa3" opacity="0.65" />
      <ellipse cx="87" cy="67" rx="6.5" ry="3.8" fill="#ff8fa3" opacity="0.65" />
      <ellipse cx="43" cy="54" rx="5.4" ry="6.8" fill="#241518" />
      <ellipse cx="77" cy="54" rx="5.4" ry="6.8" fill="#241518" />
      <circle cx="41.2" cy="51.5" r="2.1" fill="#fff" />
      <circle cx="75.2" cy="51.5" r="2.1" fill="#fff" />
      <path d="M55 61 Q60 58 65 61 Q63.5 66 60 66.5 Q56.5 66 55 61Z" fill="#4a2a24" />
      <ellipse cx="58" cy="60.5" rx="1.7" ry="0.8" fill="#fff" opacity="0.6" />
      <path d="M48 72 Q60 83 72 72" fill="none" stroke="#4a2a24" strokeWidth="3" strokeLinecap="round" />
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
