import React, { useEffect, useMemo, useRef, useState } from 'react';

export interface CircularCarouselItem {
  src?: string;
  alt: string;
  title?: string;
  subtitle?: string;
  badge?: string;
  gradient?: string;
  icon?: React.ReactNode;
}

export interface CircularCarouselProps {
  items: CircularCarouselItem[];
  preset?: 'cylinder' | 'carousel';
  intro?: 'rise' | 'none';
  cardWidth?: number;
  aspectRatio?: number;
  speed?: number;
  captions?: boolean;
  gap?: number;
  tilt?: number;
  curve?: number;
  perspective?: number;
  autoplay?: 'drift' | 'off';
  interval?: number;
  direction?: 'left' | 'right';
  momentum?: number;
  snap?: boolean;
  pauseOnHover?: boolean;
  focusOnClick?: boolean;
  draggable?: boolean;
  parallax?: number;
  stretch?: number;
  fadeColor?: string;
  depthFade?: number;
  innerShade?: number;
  cornerRadius?: number;
}

function normalizeDeg(deg: number): number {
  let d = deg % 360;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
}

export const CircularCarousel: React.FC<CircularCarouselProps> = ({
  items,
  preset = 'cylinder',
  intro = 'rise',
  cardWidth = 220,
  aspectRatio = 1,
  speed = 14,
  captions = true,
  gap = 25,
  tilt = -5,
  curve = 1,
  perspective = 2500,
  autoplay = 'drift',
  direction = 'left',
  momentum = 0.6,
  snap = true,
  pauseOnHover = true,
  focusOnClick = true,
  draggable = true,
  parallax = 0.3,
  stretch = 0.5,
  fadeColor = '#000000',
  depthFade = 0.55,
  innerShade = 0.6,
  cornerRadius = 12,
}) => {
  const count = Math.max(1, items.length);
  const stepAngle = 360 / count;
  const cardHeight = Math.round(cardWidth / Math.max(0.25, aspectRatio));

  const radius = useMemo(() => {
    const circumference = count * (cardWidth + gap) * (0.75 + stretch * 0.5);
    const minRadius = Math.max(210, circumference / (2 * Math.PI));
    return Math.round(minRadius / Math.max(0.35, curve));
  }, [count, cardWidth, gap, stretch, curve]);

  const rotationRef = useRef<number>(0);
  const velocityRef = useRef<number>(0);
  const targetRotationRef = useRef<number | null>(null);
  const isDraggingRef = useRef<boolean>(false);
  const lastXRef = useRef<number>(0);
  const dragDistanceRef = useRef<number>(0);
  const isHoveredRef = useRef<boolean>(false);
  const [renderRotation, setRenderRotation] = useState(0);
  const [entered, setEntered] = useState(intro !== 'rise');

  useEffect(() => {
    if (intro !== 'rise') return;
    const t = window.setTimeout(() => setEntered(true), 40);
    return () => window.clearTimeout(t);
  }, [intro]);

  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      if (!isDraggingRef.current) {
        if (targetRotationRef.current !== null) {
          const diff = targetRotationRef.current - rotationRef.current;
          rotationRef.current += diff * Math.min(1, dt * 8);
          if (Math.abs(diff) < 0.08) {
            rotationRef.current = targetRotationRef.current;
            targetRotationRef.current = null;
          }
        } else {
          if (Math.abs(velocityRef.current) > 0.05) {
            rotationRef.current += velocityRef.current * dt;
            const decay = Math.pow(0.06 + (1 - momentum) * 0.25, dt * 3);
            velocityRef.current *= decay;
            if (snap && Math.abs(velocityRef.current) < 4) {
              velocityRef.current = 0;
              const nearest = Math.round(rotationRef.current / stepAngle) * stepAngle;
              targetRotationRef.current = nearest;
            }
          } else if (autoplay === 'drift' && !(pauseOnHover && isHoveredRef.current)) {
            const dir = direction === 'left' ? -1 : 1;
            rotationRef.current += dir * speed * dt;
          }
        }
      }

      setRenderRotation(rotationRef.current);
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [autoplay, direction, momentum, pauseOnHover, snap, speed, stepAngle]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggable) return;
    isDraggingRef.current = true;
    targetRotationRef.current = null;
    velocityRef.current = 0;
    lastXRef.current = e.clientX;
    dragDistanceRef.current = 0;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return;
    const dx = e.clientX - lastXRef.current;
    lastXRef.current = e.clientX;
    dragDistanceRef.current += Math.abs(dx);
    const deltaDeg = dx * 0.32;
    rotationRef.current += deltaDeg;
    velocityRef.current = deltaDeg * 38;
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if not captured
    }
    if (snap && Math.abs(velocityRef.current) < 12) {
      targetRotationRef.current = Math.round(rotationRef.current / stepAngle) * stepAngle;
    }
  };

  const focusCard = (idx: number) => {
    if (!focusOnClick || dragDistanceRef.current > 8) return;
    const baseAngle = idx * stepAngle;
    const current = rotationRef.current;
    const diff = normalizeDeg(-baseAngle - normalizeDeg(current));
    targetRotationRef.current = current + diff;
    velocityRef.current = 0;
  };

  return (
    <div
      className="relative w-full h-full flex items-center justify-center overflow-hidden select-none touch-pan-y"
      style={{
        perspective: `${perspective}px`,
        cursor: draggable ? 'grab' : 'default',
      }}
      onMouseEnter={() => {
        isHoveredRef.current = true;
      }}
      onMouseLeave={() => {
        isHoveredRef.current = false;
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      <div
        className="relative transition-all duration-700 ease-out"
        style={{
          width: `${cardWidth}px`,
          height: `${cardHeight}px`,
          transformStyle: 'preserve-3d',
          opacity: entered ? 1 : 0,
          transform: `translateY(${entered ? 0 : 28}px) rotateX(${tilt}deg)`,
        }}
      >
        {items.map((item, idx) => {
          const itemAngle = idx * stepAngle + renderRotation;
          const relDeg = normalizeDeg(itemAngle);
          const rad = (relDeg * Math.PI) / 180;
          const depthRatio = (1 - Math.cos(rad)) / 2; // 0 = frontmost, 1 = backmost
          const opacity = Math.max(0.18, 1 - depthRatio * depthFade);
          const shadeAlpha = depthRatio * innerShade * 0.72;
          const parallaxShift = Math.sin(rad) * parallax * 28;
          const zIndex = Math.round((1 - depthRatio) * 100);

          const cardTransform =
            preset === 'cylinder'
              ? `rotateY(${itemAngle}deg) translateZ(${radius}px)`
              : `translateX(${Math.sin(rad) * radius}px) translateZ(${Math.cos(rad) * radius - radius}px) rotateY(${relDeg * 0.35}deg)`;

          return (
            <div
              key={`${item.alt}-${idx}`}
              onClick={() => focusCard(idx)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  focusCard(idx);
                }
              }}
              aria-label={item.title || item.alt}
              className="absolute inset-0 overflow-hidden shadow-xl border border-white/25 transition-shadow hover:border-emerald-300/80"
              style={{
                borderRadius: `${cornerRadius}px`,
                transform: cardTransform,
                opacity,
                zIndex,
                backfaceVisibility: 'hidden',
                background: item.gradient || 'linear-gradient(135deg, #0b3b31 0%, #008069 100%)',
              }}
            >
              {item.src ? (
                <img
                  src={item.src}
                  alt={item.alt}
                  draggable={false}
                  className="w-full h-full object-cover pointer-events-none"
                  style={{
                    transform: `scale(1.12) translateX(${parallaxShift}px)`,
                  }}
                />
              ) : (
                <div
                  className="w-full h-full flex flex-col items-center justify-center p-5 text-white text-center"
                  style={{
                    transform: `translateX(${parallaxShift * 0.45}px)`,
                  }}
                >
                  {item.icon && (
                    <div className="w-12 h-12 rounded-2xl bg-white/15 backdrop-blur-md border border-white/25 flex items-center justify-center mb-3 shadow-inner">
                      {item.icon}
                    </div>
                  )}
                  {item.badge && (
                    <span className="px-2.5 py-0.5 rounded-full bg-white/15 border border-white/20 text-[10px] font-semibold uppercase tracking-wider mb-2">
                      {item.badge}
                    </span>
                  )}
                  {item.title && (
                    <p className="text-base font-bold tracking-tight">{item.title}</p>
                  )}
                  {item.subtitle && (
                    <p className="text-xs text-white/80 mt-1 leading-snug">{item.subtitle}</p>
                  )}
                </div>
              )}

              {/* Inner depth shading */}
              {shadeAlpha > 0.01 && (
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    backgroundColor: fadeColor,
                    opacity: shadeAlpha,
                  }}
                />
              )}

              {/* Optional bottom caption overlay for image cards */}
              {captions && item.src && (item.title || item.subtitle) && (
                <div className="absolute inset-x-0 bottom-0 p-3.5 bg-gradient-to-t from-black/85 via-black/45 to-transparent text-white">
                  {item.title && <p className="text-xs font-bold truncate">{item.title}</p>}
                  {item.subtitle && (
                    <p className="text-[11px] text-white/80 truncate">{item.subtitle}</p>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default CircularCarousel;
