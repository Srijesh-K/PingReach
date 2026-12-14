import React, { useRef } from 'react';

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
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const updateScales = (hoveredIndex: number | null) => {
    buttonRefs.current.forEach((btn, idx) => {
      if (!btn) return;
      if (hoveredIndex === null) {
        btn.style.transform = 'translate3d(0, 0, 0) scale(1)';
        return;
      }
      const dist = Math.abs(hoveredIndex - idx);
      const scale = dist === 0 ? 1.32 : dist === 1 ? 1.14 : 1;
      const lift = dist === 0 ? -7 : dist === 1 ? -3 : 0;
      btn.style.transform = `translate3d(0, ${lift}px, 0) scale(${scale})`;
    });
  };

  return (
    <div
      className={`inline-flex items-end gap-2 px-3 py-2 rounded-2xl bg-white/95 border border-neutral-200/90 shadow-lg ${className}`}
      onMouseLeave={() => updateScales(null)}
    >
      {items.map((item, idx) => (
        <button
          key={item.id}
          ref={(el) => {
            buttonRefs.current[idx] = el;
          }}
          type="button"
          onMouseEnter={() => updateScales(idx)}
          onClick={item.onClick}
          title={item.label}
          aria-label={item.label}
          className="relative group w-10 h-10 rounded-xl bg-[#F4F6F5] hover:bg-[#E6F3F0] border border-neutral-200/80 hover:border-[#008069]/40 text-[#008069] flex items-center justify-center cursor-pointer origin-bottom transition-transform duration-200 ease-out"
        >
          {item.icon}
          <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute -top-8 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-md bg-[#111B21] text-white text-[10px] font-medium whitespace-nowrap shadow">
            {item.label}
          </span>
        </button>
      ))}
    </div>
  );
};

export default Dock;
