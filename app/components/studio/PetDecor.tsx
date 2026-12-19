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
