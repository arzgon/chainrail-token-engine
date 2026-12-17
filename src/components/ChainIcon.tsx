import React from 'react';

interface ChainIconProps {
  chainId: number;
  size?: number;
}

export const ChainIcon: React.FC<ChainIconProps> = ({ chainId, size = 20 }) => {
  if (chainId === 137 || chainId === 80002) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
        <rect width="24" height="24" rx="6" fill="#6D28D9" fillOpacity="0.1" />
        <path
          d="M15.7 9.6L12 7.5L8.3 9.6V13.8L12 15.9L15.7 13.8V9.6Z"
          stroke="#6D28D9"
          strokeWidth="1.75"
          strokeLinejoin="round"
        />
        <circle cx="12" cy="11.7" r="1.4" fill="#6D28D9" />
      </svg>
    );
  }

  if (chainId === 728126428 || chainId === 3448148188) {
    // TRON geometric red triangle mark
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
        <rect width="24" height="24" rx="6" fill="#DC2626" fillOpacity="0.1" />
        <path
          d="M6.5 7.5L17.5 10.2L11.2 17.5L6.5 7.5Z"
          stroke="#DC2626"
          strokeWidth="1.65"
          strokeLinejoin="round"
        />
        <path d="M11.2 17.5L12.6 11.4L17.5 10.2" stroke="#DC2626" strokeWidth="1.4" strokeLinejoin="round" />
      </svg>
    );
  }

  if (chainId === 8453 || chainId === 84532) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
        <rect width="24" height="24" rx="6" fill="#1D4ED8" fillOpacity="0.1" />
        <circle cx="12" cy="12" r="5.5" stroke="#1D4ED8" strokeWidth="1.75" />
        <path d="M12 12H17.5" stroke="#1D4ED8" strokeWidth="1.75" strokeLinecap="round" />
      </svg>
    );
  }

  if (chainId === 42161) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
        <rect width="24" height="24" rx="6" fill="#0284C7" fillOpacity="0.1" />
        <path d="M12 6.5L17 9.4V15.1L12 18L7 15.1V9.4L12 6.5Z" stroke="#0284C7" strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M10.2 14.5L12 9.5L13.8 14.5" stroke="#0284C7" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
      <rect width="24" height="24" rx="6" fill="#0F766E" fillOpacity="0.1" />
      <path d="M12 6L16.5 12L12 18L7.5 12L12 6Z" stroke="#0F766E" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
};

export function shortHex(value: string, head = 6, tail = 4): string {
  if (!value || value.length <= head + tail + 2) return value;
  return `${value.slice(0, head)}...${value.slice(-tail)}`;
}
