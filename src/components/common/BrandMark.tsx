import React from 'react';
import { cn } from '../../utils/cn';

export interface BrandMarkProps {
  size?: 'sm' | 'md' | 'lg';
  tone?: 'rail' | 'light';
  className?: string;
}

const sizeMap = {
  sm: 'w-7 h-7',
  md: 'w-8 h-8',
  lg: 'w-10 h-10',
};

export const BrandMark: React.FC<BrandMarkProps> = ({
  size = 'md',
  tone = 'rail',
  className,
}) => {
  const isLight = tone === 'light';

  return (
    <span
      className={cn('inline-flex items-center justify-center shrink-0 select-none', sizeMap[size], className)}
      aria-hidden="true"
    >
      <svg viewBox="0 0 64 64" fill="none" className="w-full h-full">
        <rect
          width="64"
          height="64"
          rx="14"
          fill={isLight ? '#FFFFFF' : '#12231E'}
        />
        <path
          d="M21 18V46"
          stroke={isLight ? '#12231E' : '#FFFFFF'}
          strokeWidth="5.5"
          strokeLinecap="round"
        />
        <path
          d="M43 18V46"
          stroke={isLight ? '#12231E' : '#FFFFFF'}
          strokeWidth="5.5"
          strokeLinecap="round"
        />
        <path
          d="M21 32H43"
          stroke={isLight ? '#0E6A54' : '#6FC0AA'}
          strokeWidth="5"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
};
