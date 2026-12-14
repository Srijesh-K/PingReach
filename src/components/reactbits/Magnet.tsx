import React, { useRef } from 'react';

export interface MagnetProps {
  children: React.ReactNode;
  padding?: number;
  magnetStrength?: number;
  disabled?: boolean;
  className?: string;
}

export const Magnet: React.FC<MagnetProps> = ({
  children,
  padding = 60,
  magnetStrength = 4,
  disabled = false,
  className = '',
}) => {
  const magnetRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (disabled || !magnetRef.current || !innerRef.current) return;
    const rect = magnetRef.current.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;

    const distX = Math.abs(centerX - e.clientX);
    const distY = Math.abs(centerY - e.clientY);

    if (distX < rect.width / 2 + padding && distY < rect.height / 2 + padding) {
      const x = (e.clientX - centerX) / magnetStrength;
      const y = (e.clientY - centerY) / magnetStrength;
      innerRef.current.style.transition = 'transform 0.16s ease-out';
      innerRef.current.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    } else {
      innerRef.current.style.transition = 'transform 0.35s cubic-bezier(0.22, 1, 0.36, 1)';
      innerRef.current.style.transform = 'translate3d(0, 0, 0)';
    }
  };

  const handleMouseLeave = () => {
    if (!innerRef.current) return;
    innerRef.current.style.transition = 'transform 0.35s cubic-bezier(0.22, 1, 0.36, 1)';
    innerRef.current.style.transform = 'translate3d(0, 0, 0)';
  };

  return (
    <div
      ref={magnetRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className={`inline-block ${className}`}
    >
      <div ref={innerRef}>{children}</div>
    </div>
  );
};

export default Magnet;
