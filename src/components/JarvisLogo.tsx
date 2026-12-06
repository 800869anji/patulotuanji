interface JarvisLogoProps {
  size?: number;
  active?: boolean;
  className?: string;
}

/**
 * Geometric precision-ring JARVIS emblem.
 * Uses pure vector geometry with optional subtle orbital animation when active.
 */
export function JarvisLogo({ size = 32, active = false, className = '' }: JarvisLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      {/* Subtle outer structural halo */}
      <circle
        cx="24"
        cy="24"
        r="21"
        stroke="currentColor"
        strokeOpacity="0.22"
        strokeWidth="1.25"
        className="text-sky-400"
      />

      {/* Segmented precision orbital arc */}
      <g className={active ? 'jarvis-spin-slow' : ''}>
        <path
          d="M24 5.5A18.5 18.5 0 0 1 40.9 16.5"
          stroke="#38BDF8"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M42.2 27.5A18.5 18.5 0 0 1 24 42.5"
          stroke="#2563EB"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M11.2 37.3A18.5 18.5 0 0 1 7.1 16.5"
          stroke="#38BDF8"
          strokeOpacity="0.65"
          strokeWidth="1.75"
          strokeLinecap="round"
        />
      </g>

      {/* Inner calibrated ring */}
      <circle
        cx="24"
        cy="24"
        r="12.5"
        stroke="#60A5FA"
        strokeOpacity="0.45"
        strokeWidth="1.25"
        strokeDasharray="4 3"
      />

      {/* Cardinal calibration ticks */}
      <line x1="24" y1="9" x2="24" y2="12" stroke="#93C5FD" strokeWidth="1.5" strokeLinecap="round" />
      <line x1="24" y1="36" x2="24" y2="39" stroke="#93C5FD" strokeWidth="1.5" strokeLinecap="round" />
      <line x1="9" y1="24" x2="12" y2="24" stroke="#93C5FD" strokeWidth="1.5" strokeLinecap="round" />
      <line x1="36" y1="24" x2="39" y2="24" stroke="#93C5FD" strokeWidth="1.5" strokeLinecap="round" />

      {/* Luminous geometric core */}
      <g className={active ? 'jarvis-core-pulse' : ''}>
        <circle cx="24" cy="24" r="6.5" fill="#2563EB" fillOpacity="0.28" />
        <circle cx="24" cy="24" r="3.75" fill="#38BDF8" />
        <circle cx="24" cy="24" r="1.5" fill="#F0F9FF" />
      </g>
    </svg>
  );
}
