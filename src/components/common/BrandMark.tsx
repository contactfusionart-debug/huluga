import React from 'react';
import { cn } from '../../utils/cn';

export interface BrandMarkProps {
  size?: 'sm' | 'md' | 'lg';
  tone?: 'pine' | 'ivory';
  className?: string;
}

const sizeMap = {
  sm: 'w-8 h-8',
  md: 'w-9 h-9',
  lg: 'w-11 h-11',
};

/**
 * Crafted cooperative ledger emblem: two balanced capital pillars bridged
 * by a burnished ochre balance beam.
 */
export const BrandMark: React.FC<BrandMarkProps> = ({
  size = 'md',
  tone = 'pine',
  className,
}) => {
  const isIvory = tone === 'ivory';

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
        <rect
          width="64"
          height="64"
          rx="14"
          fill={isIvory ? '#FFFDF8' : '#0C3B2B'}
        />
        <rect
          x="4.5"
          y="4.5"
          width="55"
          height="55"
          rx="10"
          stroke={isIvory ? '#0C3B2B' : '#FFFDF8'}
          strokeOpacity={isIvory ? '0.18' : '0.22'}
          strokeWidth="1.5"
        />
        <path
          d="M20 17V47"
          stroke={isIvory ? '#0C3B2B' : '#FFFDF8'}
          strokeWidth="5"
          strokeLinecap="square"
        />
        <path
          d="M44 17V47"
          stroke={isIvory ? '#0C3B2B' : '#FFFDF8'}
          strokeWidth="5"
          strokeLinecap="square"
        />
        <path
          d="M20 32H44"
          stroke={isIvory ? '#B5761E' : '#DEB05E'}
          strokeWidth="4.5"
          strokeLinecap="square"
        />
        <rect
          x="29"
          y="29"
          width="6"
          height="6"
          rx="1"
          fill={isIvory ? '#0C3B2B' : '#FFFDF8'}
        />
      </svg>
    </span>
  );
};
