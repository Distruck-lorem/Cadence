import React from 'react';

interface IconProps {
  className?: string;
}

export const PixelGlobeIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} shapeRendering="crispEdges">
    <rect x="7" y="2" width="10" height="2" fill="currentColor" />
    <rect x="4" y="4" width="3" height="2" fill="currentColor" />
    <rect x="17" y="4" width="3" height="2" fill="currentColor" />
    <rect x="2" y="6" width="2" height="12" fill="currentColor" />
    <rect x="20" y="6" width="2" height="12" fill="currentColor" />
    <rect x="4" y="18" width="3" height="2" fill="currentColor" />
    <rect x="17" y="18" width="3" height="2" fill="currentColor" />
    <rect x="7" y="20" width="10" height="2" fill="currentColor" />
    <rect x="11" y="4" width="2" height="16" fill="currentColor" />
    <rect x="4" y="11" width="16" height="2" fill="currentColor" />
    <rect x="7" y="6" width="2" height="12" fill="currentColor" opacity="0.65" />
    <rect x="15" y="6" width="2" height="12" fill="currentColor" opacity="0.65" />
    <rect x="6" y="7" width="12" height="1" fill="currentColor" opacity="0.55" />
    <rect x="6" y="16" width="12" height="1" fill="currentColor" opacity="0.55" />
  </svg>
);

export const PixelHomeIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 16 16" fill="currentColor" className={className} shapeRendering="crispEdges">
    <rect x="7" y="1" width="2" height="2" />
    <rect x="5" y="3" width="6" height="2" />
    <rect x="3" y="5" width="10" height="2" />
    <rect x="1" y="7" width="14" height="2" />
    <rect x="3" y="9" width="3" height="6" />
    <rect x="10" y="9" width="3" height="6" />
    <rect x="6" y="9" width="4" height="2" />
  </svg>
);

export const PixelCrtIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 16 16" fill="currentColor" className={className} shapeRendering="crispEdges">
    <rect x="1" y="2" width="14" height="10" />
    <rect x="3" y="4" width="8" height="6" fill="#0B0E1A" />
    <rect x="12" y="4" width="2" height="2" fill="#3EE6B0" />
    <rect x="12" y="7" width="2" height="2" fill="#8BA2FF" />
    <rect x="5" y="12" width="6" height="1" />
    <rect x="4" y="13" width="8" height="2" />
  </svg>
);

export const PixelCdIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 16 16" fill="currentColor" className={className} shapeRendering="crispEdges">
    <rect x="5" y="1" width="6" height="2" />
    <rect x="3" y="3" width="2" height="2" />
    <rect x="11" y="3" width="2" height="2" />
    <rect x="1" y="5" width="2" height="6" />
    <rect x="13" y="5" width="2" height="6" />
    <rect x="3" y="11" width="2" height="2" />
    <rect x="11" y="11" width="2" height="2" />
    <rect x="5" y="13" width="6" height="2" />
    <rect x="6" y="6" width="4" height="4" />
    <rect x="7" y="7" width="2" height="2" fill="#0B0E1A" />
    <rect x="4" y="4" width="2" height="2" opacity="0.55" />
    <rect x="10" y="10" width="2" height="2" opacity="0.55" />
  </svg>
);

export const PixelCartridgeIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 16 16" fill="currentColor" className={className} shapeRendering="crispEdges">
    <rect x="2" y="1" width="10" height="2" />
    <rect x="2" y="3" width="12" height="12" />
    <rect x="4" y="4" width="8" height="5" fill="#0B0E1A" />
    <rect x="5" y="5" width="6" height="2" fill="#4768FF" />
    <rect x="5" y="11" width="6" height="3" fill="#0B0E1A" />
    <rect x="6" y="12" width="4" height="1" fill="#97A6D4" />
  </svg>
);

export const PixelHeartIcon: React.FC<{ filled?: boolean; className?: string }> = ({
  filled = true,
  className = 'w-4 h-4',
}) => (
  <svg viewBox="0 0 16 16" fill="none" className={className} shapeRendering="crispEdges">
    {filled ? (
      <>
        <rect x="2" y="3" width="4" height="2" fill="currentColor" />
        <rect x="10" y="3" width="4" height="2" fill="currentColor" />
        <rect x="1" y="5" width="6" height="4" fill="currentColor" />
        <rect x="9" y="5" width="6" height="4" fill="currentColor" />
        <rect x="7" y="6" width="2" height="3" fill="currentColor" />
        <rect x="3" y="9" width="10" height="2" fill="currentColor" />
        <rect x="5" y="11" width="6" height="2" fill="currentColor" />
        <rect x="7" y="13" width="2" height="2" fill="currentColor" />
        <rect x="3" y="5" width="2" height="2" fill="#ECF0FF" opacity="0.7" />
      </>
    ) : (
      <>
        <rect x="2" y="3" width="4" height="1" fill="currentColor" />
        <rect x="10" y="3" width="4" height="1" fill="currentColor" />
        <rect x="1" y="4" width="1" height="5" fill="currentColor" />
        <rect x="14" y="4" width="1" height="5" fill="currentColor" />
        <rect x="6" y="4" width="1" height="2" fill="currentColor" />
        <rect x="9" y="4" width="1" height="2" fill="currentColor" />
        <rect x="7" y="6" width="2" height="1" fill="currentColor" />
        <rect x="2" y="9" width="2" height="2" fill="currentColor" />
        <rect x="12" y="9" width="2" height="2" fill="currentColor" />
        <rect x="4" y="11" width="2" height="2" fill="currentColor" />
        <rect x="10" y="11" width="2" height="2" fill="currentColor" />
        <rect x="6" y="13" width="4" height="2" fill="currentColor" />
      </>
    )}
  </svg>
);

export const PixelGearIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 16 16" fill="currentColor" className={className} shapeRendering="crispEdges">
    <rect x="6" y="1" width="4" height="2" />
    <rect x="6" y="13" width="4" height="2" />
    <rect x="1" y="6" width="2" height="4" />
    <rect x="13" y="6" width="2" height="4" />
    <rect x="3" y="3" width="2" height="2" />
    <rect x="11" y="3" width="2" height="2" />
    <rect x="3" y="11" width="2" height="2" />
    <rect x="11" y="11" width="2" height="2" />
    <rect x="4" y="4" width="8" height="8" />
    <rect x="6" y="6" width="4" height="4" fill="#0B0E1A" />
  </svg>
);

export const PixelTrophyIcon: React.FC<IconProps> = ({ className = 'w-8 h-8' }) => (
  <svg viewBox="0 0 16 16" fill="currentColor" className={className} shapeRendering="crispEdges">
    <rect x="4" y="2" width="8" height="6" />
    <rect x="2" y="3" width="2" height="3" />
    <rect x="12" y="3" width="2" height="3" />
    <rect x="5" y="8" width="6" height="2" />
    <rect x="7" y="10" width="2" height="2" />
    <rect x="4" y="12" width="8" height="2" />
    <rect x="5" y="3" width="2" height="3" fill="#ECF0FF" opacity="0.55" />
  </svg>
);

export const PixelBatteryGauge: React.FC<{
  filledSegments: number;
  totalSegments?: number;
  accentClass?: string;
}> = ({ filledSegments, totalSegments = 5, accentClass = 'bg-[#3EE6B0]' }) => (
  <div className="inline-flex items-center gap-0.5">
    <div className="flex items-center gap-0.5 rounded-[4px] border-[1.5px] border-[#334070] bg-[#0B0E1A] p-0.5">
      {Array.from({ length: totalSegments }).map((_, idx) => (
        <span
          key={idx}
          className={`h-2.5 w-2 rounded-[1px] ${
            idx < filledSegments ? accentClass : 'bg-[#1C233D]'
          }`}
        />
      ))}
    </div>
    <span className="h-2 w-1 rounded-r-[2px] bg-[#334070]" />
  </div>
);
