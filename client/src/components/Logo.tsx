export function Logo({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id="qk-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f6d58f" />
          <stop offset="1" stopColor="#c4801f" />
        </linearGradient>
      </defs>
      <path d="M32 3 57 17.5v29L32 61 7 46.5v-29z" fill="url(#qk-g)" />
      <path d="M32 3 57 17.5 32 24 7 17.5zM32 24v37M7 17.5 32 24l25-6.5M7 46.5 32 24l25 22.5" fill="none" stroke="#1a1206" strokeWidth="2.5" strokeLinejoin="round" opacity=".5" />
      <text x="32" y="44" textAnchor="middle" fontFamily="Cinzel, Georgia, serif" fontWeight="700" fontSize="15" fill="#1a1206">20</text>
    </svg>
  );
}
