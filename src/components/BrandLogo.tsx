import { useState } from 'react';
import { Crown } from 'lucide-react';
import { LOGO_PATH } from '../types';

interface BrandLogoProps {
  className?: string;
  alt?: string;
}

export function BrandLogo({ className = 'w-9 h-9 rounded-lg', alt = 'IDLEB GAME' }: BrandLogoProps) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`bg-[#4B00B5] flex items-center justify-center text-white shrink-0 ${className}`}
        aria-label={alt}
      >
        <Crown className="w-1/2 h-1/2" />
      </div>
    );
  }

  return (
    <img
      src={LOGO_PATH}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover bg-[#4B00B5] shrink-0 ${className}`}
    />
  );
}
