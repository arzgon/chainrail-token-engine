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

  if (chainId === 1 || chainId === 11155111) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
        <rect width="24" height="24" rx="6" fill="#475569" fillOpacity="0.12" />
        <path d="M12 5.5L7.5 12.4L12 15L16.5 12.4L12 5.5Z" stroke="#334155" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M7.5 13.8L12 18.5L16.5 13.8L12 16.3L7.5 13.8Z" stroke="#334155" strokeWidth="1.4" strokeLinejoin="round" />
      </svg>
    );
  }

  if (chainId === 56) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
        <rect width="24" height="24" rx="6" fill="#D97706" fillOpacity="0.12" />
        <path d="M12 6.5L14.5 9L12 11.5L9.5 9L12 6.5Z" stroke="#B45309" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M7.5 11L9.5 13L7.5 15L5.5 13L7.5 11Z" stroke="#B45309" strokeWidth="1.4" strokeLinejoin="round" />
        <path d="M16.5 11L18.5 13L16.5 15L14.5 13L16.5 11Z" stroke="#B45309" strokeWidth="1.4" strokeLinejoin="round" />
        <path d="M12 13.5L14.5 16L12 18.5L9.5 16L12 13.5Z" stroke="#B45309" strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
    );
  }

  if (chainId === 10) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
        <rect width="24" height="24" rx="6" fill="#E11D48" fillOpacity="0.12" />
        <circle cx="9.2" cy="12" r="2.7" stroke="#E11D48" strokeWidth="1.65" />
        <path d="M14 14.7V9.3H16.2C17.2 9.3 17.8 9.9 17.8 10.8C17.8 11.7 17.2 12.3 16.2 12.3H14" stroke="#E11D48" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  if (chainId === 43114) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
        <rect width="24" height="24" rx="6" fill="#DC2626" fillOpacity="0.12" />
        <path d="M12 6.5L6.5 16.8H10.1L12.7 12.1L12 6.5Z" stroke="#DC2626" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M14.7 12.8L12.6 16.8H17.5L14.7 12.8Z" stroke="#DC2626" strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
    );
  }

  if (chainId === 42161 || chainId === 421614) {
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
