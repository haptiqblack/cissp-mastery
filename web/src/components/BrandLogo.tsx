import { useAppContext } from '../context/AuthContext';

interface BrandLogoProps {
  className?: string;
  mode?: 'light' | 'dark';
}

const PALETTES = {
  light: {
    bg: '#ffffff',
    border: '#cbd5e1',
    primary: '#3730a3',
    primaryMid: '#4f46e5',
    primarySoft: '#e0e7ff',
    shieldOpacity: 0.55,
    accent: '#b45309',
    accentBright: '#d97706',
  },
  dark: {
    bg: '#0f172a',
    border: '#334155',
    primary: '#818cf8',
    primaryMid: '#6366f1',
    primarySoft: '#1e1b4b',
    shieldOpacity: 0.65,
    accent: '#f59e0b',
    accentBright: '#fbbf24',
  },
} as const;

export function BrandLogo({ className = 'w-10 h-10', mode }: BrandLogoProps) {
  const { theme } = useAppContext();
  const activeMode = mode ?? theme;
  const p = PALETTES[activeMode];

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 128 128"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <rect width="128" height="128" rx="28" fill={p.bg} stroke={p.border} strokeWidth="2" />
      <path
        d="M64 14L104 30V62C104 88 86.5 107.5 64 115C41.5 107.5 24 88 24 62V30L64 14Z"
        fill={p.primarySoft}
        fillOpacity={p.shieldOpacity}
        stroke={p.primary}
        strokeWidth="4.5"
        strokeLinejoin="round"
      />
      <path
        d="M64 21L97 34.5V61.5C97 83.2 82.6 99.6 64 106.4C45.4 99.6 31 83.2 31 61.5V34.5L64 21Z"
        stroke={p.accent}
        strokeWidth="1.5"
        strokeOpacity="0.65"
        strokeLinejoin="round"
      />
      <path
        d="M44 41L54 47H74L84 41L81 55C81 64 73.5 70 64 70C54.5 70 47 64 47 55L44 41Z"
        fill={p.bg}
        stroke={p.primary}
        strokeWidth="3.2"
        strokeLinejoin="round"
      />
      <path
        d="M47 45L64 53L81 45"
        stroke={p.accentBright}
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="55.5" cy="56" r="4.2" fill={p.accentBright} />
      <circle cx="55.5" cy="56" r="1.7" fill={p.bg} />
      <circle cx="72.5" cy="56" r="4.2" fill={p.accentBright} />
      <circle cx="72.5" cy="56" r="1.7" fill={p.bg} />
      <path d="M61 60L64 66L67 60Z" fill={p.accent} />
      <path
        d="M47 67L42 84L57 93L64 74L71 93L86 84L81 67"
        stroke={p.primary}
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M56 71L64 96L72 71"
        fill={p.primaryMid}
        fillOpacity="0.25"
        stroke={p.primary}
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <path
        d="M49 95C53 98 58 100 64 101C70 100 75 98 79 95"
        stroke={p.accentBright}
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
}
