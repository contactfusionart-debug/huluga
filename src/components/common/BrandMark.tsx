import React from 'react';
import { cn } from '../../utils/cn';

export interface BrandMarkProps {
  size?: 'sm' | 'md' | 'lg';
  tone?: 'dark' | 'light';
  className?: string;
}

const sizeMap = {
  sm: 'w-8 h-8',
  md: 'w-9 h-9',
  lg: 'w-11 h-11',
};

export const BrandMark: React.FC<BrandMarkProps> = ({
  size = 'md',
  tone = 'dark',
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
          rx="16"
          fill={isLight ? '#FFFFFF' : '#10141C'}
        />
        <path
          d="M21 18V46"
          stroke={isLight ? '#10141C' : '#FFFFFF'}
          strokeWidth="5.5"
          strokeLinecap="round"
        />
        <path
          d="M43 18V46"
          stroke={isLight ? '#10141C' : '#FFFFFF'}
          strokeWidth="5.5"
          strokeLinecap="round"
        />
        <path
          d="M21 32H43"
          stroke="#10B981"
          strokeWidth="5.5"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
};
