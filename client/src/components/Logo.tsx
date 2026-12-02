import { useId } from 'react';

export function Logo({ size = 32 }: { size?: number }) {
  // Unique gradient id: a shared id breaks when another copy of the logo is hidden.
  const id = `logo-g-${useId().replace(/:/g, '')}`;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f6d58f" />
          <stop offset="1" stopColor="#c4801f" />
        </linearGradient>
      </defs>
      <path d="M32 3 57 17.5v29L32 61 7 46.5v-29z" fill={`url(#${id})`} />
      <path d="M32 3 57 17.5 32 24 7 17.5zM32 24v37M7 17.5 32 24l25-6.5M7 46.5 32 24l25 22.5" fill="none" stroke="#1a1206" strokeWidth="2.5" strokeLinejoin="round" opacity=".5" />
      <text x="32" y="44" textAnchor="middle" fontFamily="Cinzel, Georgia, serif" fontWeight="700" fontSize="15" fill="#1a1206">20</text>
    </svg>
  );
}

/** The site name, styled. */
export function Brand({ size = 'md', className = '' }: { size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const main = size === 'lg' ? 'text-2xl' : size === 'sm' ? 'text-base' : 'text-lg';
  return (
    <span className={`heading leading-none ${className}`}>
      <span className={`gold-text font-bold ${main}`}>Desperate Housewives</span>
      <span className={`ml-1.5 rounded-md bg-ember/15 px-1.5 py-0.5 align-middle font-bold text-ember ${size === 'lg' ? 'text-base' : 'text-xs'}`}>D&amp;D</span>
    </span>
  );
}
