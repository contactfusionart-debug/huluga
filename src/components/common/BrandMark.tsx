import React, { useId } from 'react';
import { cn } from '../../utils/cn';

export interface BrandMarkProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  tone?: 'dark' | 'light';
  className?: string;
}

const sizeMap = {
  sm: 'w-8 h-8',
  md: 'w-9 h-9',
  lg: 'w-11 h-11',
  xl: 'w-14 h-14',
};

export const BrandMark: React.FC<BrandMarkProps> = ({
  size = 'md',
  tone = 'dark',
  className,
}) => {
  const uid = useId().replace(/:/g, '');
  const bgId = `huluga-bg-${uid}`;
  const emId = `huluga-em-${uid}`;
  const isLight = tone === 'light';

  return (
    <span
      className={cn(
        'inline-flex items-center justify-center shrink-0 select-none',
        sizeMap[size],
        className
      )}
      aria-hidden="true"
    >
      <svg viewBox="0 0 64 64" fill="none" className="w-full h-full">
        <defs>
          <linearGradient id={bgId} x1="6" y1="2" x2="58" y2="62" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#0B3B2E" />
            <stop offset="55%" stopColor="#07261E" />
            <stop offset="100%" stopColor="#041712" />
          </linearGradient>
          <linearGradient id={emId} x1="30" y1="14" x2="50" y2="50" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={isLight ? '#10B981' : '#6EE7B7'} />
            <stop offset="55%" stopColor={isLight ? '#059669' : '#10B981'} />
            <stop offset="100%" stopColor={isLight ? '#047857' : '#059669'} />
          </linearGradient>
        </defs>
        <rect
          width="64"
          height="64"
          rx="16"
          fill={isLight ? '#FFFFFF' : `url(#${bgId})`}
        />
        <rect
          x="0.75"
          y="0.75"
          width="62.5"
          height="62.5"
          rx="15.25"
          stroke={isLight ? '#E4E4E7' : '#34D399'}
          strokeOpacity={isLight ? '1' : '0.24'}
          strokeWidth="1.5"
        />
        {/* Left Cooperative Pillar + Upper-Beveled Contribution Flow */}
        <path
          d="M15 17.5 C15 15.567 16.567 14 18.5 14 H20.5 C22.433 14 24 15.567 24 17.5 V27.5 H33.2 L28.4 36.5 H24 V46.5 C24 48.433 22.433 50 20.5 50 H18.5 C16.567 50 15 48.433 15 46.5 V17.5 Z"
          fill={isLight ? '#07261E' : '#FFFFFF'}
        />
        {/* Right Treasury Pillar + Lower-Beveled Growth & Dividend Flow */}
        <path
          d="M49 46.5 C49 48.433 47.433 50 45.5 50 H43.5 C41.567 50 40 48.433 40 46.5 V36.5 H30.8 L35.6 27.5 H40 V17.5 C40 15.567 41.567 14 43.5 14 H45.5 C47.433 14 49 15.567 49 17.5 V46.5 Z"
          fill={`url(#${emId})`}
        />
      </svg>
    </span>
  );
};
