import React, { useState } from 'react';
import { motion } from 'motion/react';

export interface DockItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  onClick?: () => void;
}

export interface DockProps {
  items: DockItem[];
  className?: string;
}

export const Dock: React.FC<DockProps> = ({ items, className = '' }) => {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  return (
    <div
      className={`inline-flex items-end gap-2 px-3 py-2 rounded-2xl bg-white/90 backdrop-blur-md border border-neutral-200/90 shadow-lg ${className}`}
      onMouseLeave={() => setHoveredIndex(null)}
    >
      {items.map((item, idx) => {
        const dist = hoveredIndex === null ? 99 : Math.abs(hoveredIndex - idx);
        const scale = dist === 0 ? 1.35 : dist === 1 ? 1.16 : 1;
        const lift = dist === 0 ? -8 : dist === 1 ? -3 : 0;

        return (
          <motion.button
            key={item.id}
            type="button"
            onMouseEnter={() => setHoveredIndex(idx)}
            onClick={item.onClick}
            animate={{ scale, y: lift }}
            transition={{ type: 'spring', stiffness: 420, damping: 24 }}
            title={item.label}
            aria-label={item.label}
            className="relative group w-10 h-10 rounded-xl bg-[#F4F6F5] hover:bg-[#E6F3F0] border border-neutral-200/80 hover:border-[#008069]/40 text-[#008069] flex items-center justify-center cursor-pointer origin-bottom"
          >
            {item.icon}
            <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute -top-8 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-md bg-[#111B21] text-white text-[10px] font-medium whitespace-nowrap shadow">
              {item.label}
            </span>
          </motion.button>
        );
      })}
    </div>
  );
};

export default Dock;
