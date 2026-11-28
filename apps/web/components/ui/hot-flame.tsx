'use client';

import { useId } from 'react';

export type HotMeterValue = 'TRENDING' | 'POPULAR' | number | null | undefined;

interface HotFlameProps {
  readonly level?: HotMeterValue;
  readonly isHot?: boolean;
  readonly size?: 'sm' | 'md' | 'lg';
  readonly showLabel?: boolean;
  readonly className?: string;
  readonly style?: React.CSSProperties;
}

export function isHotActive(level?: HotMeterValue, isHot?: boolean): boolean {
  return Boolean(
    isHot ||
      level === 'TRENDING' ||
      level === 'POPULAR' ||
      (typeof level === 'number' && level > 0),
  );
}

export function resolveHotLabel(level?: HotMeterValue, isHot?: boolean): string {
  if (level === 'TRENDING') return 'Trending';
  if (level === 'POPULAR') return 'Popular';
  return isHot ? 'Hot Seller' : '';
}

export function HotFlame({
  level,
  isHot = false,
  size = 'sm',
  showLabel = false,
  className = '',
  style,
}: HotFlameProps) {
  const uid = useId().replace(/:/g, '');
  if (!isHotActive(level, isHot)) return null;

  const outerId = `flameOut-${uid}`;
  const midId = `flameMid-${uid}`;
  const coreId = `flameCore-${uid}`;
  const label = resolveHotLabel(level, isHot);

  const isLg = size === 'lg';
  const isMd = size === 'md';
  const width = isLg ? 24 : isMd ? 20 : 15;
  const height = isLg ? 30 : isMd ? 25 : 19;

  return (
    <span
      title={label}
      aria-label={label}
      className={`relative inline-flex shrink-0 items-center justify-center bg-transparent border-0 p-0 m-0 align-middle pointer-events-none select-none ${className}`.trim()}
      style={{
        width: `${width}px`,
        height: `${height}px`,
        background: 'transparent',
        ...style,
      }}
    >
      <style>{`
        /* 1. Continuous organic living flame licking animation */
        @keyframes flameContinuousLick_${uid} {
          0% {
            transform: translate3d(0, 0, 0) scale(1, 1) rotate(-2deg) skewX(-1.5deg);
          }
          15% {
            transform: translate3d(0.4px, -1.8px, 0) scale(0.96, 1.08) rotate(2.5deg) skewX(2deg);
          }
          30% {
            transform: translate3d(-0.5px, -0.6px, 0) scale(1.04, 0.96) rotate(-3deg) skewX(-2.5deg);
          }
          45% {
            transform: translate3d(0.6px, -2.4px, 0) scale(0.93, 1.12) rotate(2deg) skewX(1.8deg);
          }
          60% {
            transform: translate3d(-0.4px, -1.2px, 0) scale(1.05, 0.98) rotate(-1.5deg) skewX(-1deg);
          }
          75% {
            transform: translate3d(0.5px, -2.8px, 0) scale(0.94, 1.15) rotate(3deg) skewX(2.2deg);
          }
          90% {
            transform: translate3d(-0.3px, -1px, 0) scale(1.02, 1.01) rotate(-1deg) skewX(-0.8deg);
          }
          100% {
            transform: translate3d(0, 0, 0) scale(1, 1) rotate(-2deg) skewX(-1.5deg);
          }
        }

        /* 2. Dancing inner golden flame tongue */
        @keyframes flameMidLick_${uid} {
          0% {
            transform: translate3d(0, 0, 0) scale(1, 1) rotate(0deg);
            opacity: 0.95;
          }
          25% {
            transform: translate3d(-0.5px, -1.5px, 0) scale(1.08, 1.22) rotate(3deg) skewX(2deg);
            opacity: 1;
          }
          50% {
            transform: translate3d(0.4px, 0.5px, 0) scale(0.94, 0.95) rotate(-2.5deg) skewX(-2deg);
            opacity: 0.88;
          }
          75% {
            transform: translate3d(-0.3px, -1.8px, 0) scale(1.1, 1.24) rotate(2deg) skewX(1.5deg);
            opacity: 1;
          }
          100% {
            transform: translate3d(0, 0, 0) scale(1, 1) rotate(0deg);
            opacity: 0.95;
          }
        }

        /* 3. White-hot incandescent core pulse */
        @keyframes flameCoreHeat_${uid} {
          0%, 100% {
            transform: translate3d(0, 0, 0) scale(1, 1);
            opacity: 0.92;
          }
          35% {
            transform: translate3d(0, -1.2px, 0) scale(1.16, 1.28);
            opacity: 1;
          }
          70% {
            transform: translate3d(0, 0.4px, 0) scale(0.92, 0.96);
            opacity: 0.86;
          }
        }

        /* 4. Rising micro embers / sparks */
        @keyframes emberFly1_${uid} {
          0% {
            transform: translate3d(0, 0, 0) scale(1);
            opacity: 0.95;
          }
          100% {
            transform: translate3d(-3.5px, -15px, 0) scale(0.2);
            opacity: 0;
          }
        }
        @keyframes emberFly2_${uid} {
          0% {
            transform: translate3d(0, 0, 0) scale(0.9);
            opacity: 0.9;
          }
          100% {
            transform: translate3d(3.5px, -18px, 0) scale(0.15);
            opacity: 0;
          }
        }
      `}</style>

      {/* Main Living Flame SVG — clean vectors without extra shadow smudges */}
      <svg
        width={width}
        height={height}
        viewBox="0 0 24 30"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="overflow-visible"
        aria-hidden="true"
        style={{
          transformOrigin: '50% 92%',
          animation: `flameContinuousLick_${uid} 0.78s cubic-bezier(0.42, 0, 0.58, 1) infinite`,
          display: 'block',
          willChange: 'transform',
        }}
      >
        <defs>
          {/* Outer flame: Deep ruby crimson to fiery neon orange */}
          <linearGradient id={outerId} x1="12" y1="2" x2="12" y2="28" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#ff2200" />
            <stop offset="25%" stopColor="#ff6200" />
            <stop offset="65%" stopColor="#ea580c" />
            <stop offset="100%" stopColor="#dc2626" />
          </linearGradient>

          {/* Mid flame: Bright gold to blazing orange */}
          <linearGradient id={midId} x1="12" y1="8" x2="12" y2="27" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#ffe600" />
            <stop offset="35%" stopColor="#f59e0b" />
            <stop offset="100%" stopColor="#ea580c" />
          </linearGradient>

          {/* Hot core: Incandescent white to yellow */}
          <linearGradient id={coreId} x1="12" y1="14" x2="12" y2="26" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="45%" stopColor="#fffde7" />
            <stop offset="100%" stopColor="#facc15" />
          </linearGradient>
        </defs>

        {/* 1. Outer Red/Orange Flame Body */}
        <path
          d="M12 2C11.1 4.7 9.4 7 7.7 9.2 5.5 12 3.5 15.1 3.5 19.2c0 5 3.8 8.8 8.5 8.8s8.5-3.8 8.5-8.8c0-3.2-1.3-6-3.3-8.1-.4 1.8-1.5 3.3-3.2 4.2.3-2.3-.2-4.6-1.3-6.6C11.5 6.3 11.8 4.2 12 2z"
          fill={`url(#${outerId})`}
        />

        {/* 2. Mid Dancing Golden Flame Tongue */}
        <path
          d="M12 8.5c-.8 2-2.1 3.8-3.3 5.5-1.2 1.8-1.7 3.5-1.7 5.2 0 3 2.2 5.3 5 5.3s5-2.3 5-5.3c0-2-.9-3.8-2.2-5.1-.2 1.1-.9 2.1-1.9 2.7.2-1.5-.1-3-.8-4.3-.6-1.5-.9-2.8-1-4z"
          fill={`url(#${midId})`}
          style={{
            transformOrigin: '50% 88%',
            animation: `flameMidLick_${uid} 0.52s ease-in-out infinite`,
            willChange: 'transform',
          }}
        />

        {/* 3. Incandescent White-Hot Flame Core */}
        <path
          d="M12 14.5c-.5 1.2-1.2 2.3-1.8 3.3-.6 1-.8 1.9-.8 2.7 0 1.5 1.2 2.7 2.6 2.7s2.6-1.2 2.6-2.7c0-.9-.4-1.8-1-2.4-.1.6-.5 1.1-1.1 1.4.1-.8-.1-1.6-.5-2.3-.4-.9-.6-1.7-.6-2.4z"
          fill={`url(#${coreId})`}
          style={{
            transformOrigin: '50% 84%',
            animation: `flameCoreHeat_${uid} 0.38s ease-in-out infinite`,
            willChange: 'transform',
          }}
        />
      </svg>

      {/* Floating Sparks / Embers */}
      <span
        aria-hidden="true"
        style={{
          position: 'absolute',
          top: '2px',
          left: '46%',
          width: '1.8px',
          height: '1.8px',
          background: '#ffffff',
          borderRadius: '50%',
          animation: `emberFly1_${uid} 0.95s cubic-bezier(0.25, 1, 0.5, 1) infinite`,
          pointerEvents: 'none',
        }}
      />
      <span
        aria-hidden="true"
        style={{
          position: 'absolute',
          top: '4px',
          left: '55%',
          width: '1.5px',
          height: '1.5px',
          background: '#fff9c4',
          borderRadius: '50%',
          animation: `emberFly2_${uid} 1.15s cubic-bezier(0.25, 1, 0.5, 1) 0.35s infinite`,
          pointerEvents: 'none',
        }}
      />

      {showLabel && (
        <span className="ml-1.5 text-[11px] font-bold uppercase tracking-wider text-rose-600">
          {label}
        </span>
      )}
    </span>
  );
}
