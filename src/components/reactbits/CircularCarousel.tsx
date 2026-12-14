import React, { useEffect, useMemo, useRef } from 'react';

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

  const containerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const mediaRefs = useRef<(HTMLDivElement | null)[]>([]);
  const shadeRefs = useRef<(HTMLDivElement | null)[]>([]);

  const rotationRef = useRef<number>(0);
  const velocityRef = useRef<number>(0);
  const targetRotationRef = useRef<number | null>(null);
  const isDraggingRef = useRef<boolean>(false);
  const lastXRef = useRef<number>(0);
  const dragDistanceRef = useRef<number>(0);
  const isHoveredRef = useRef<boolean>(false);
  const isVisibleRef = useRef<boolean>(true);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    if (intro === 'rise') {
      const id = window.requestAnimationFrame(() => {
        stage.style.opacity = '1';
        stage.style.transform = `translate3d(0, 0, 0) rotateX(${tilt}deg)`;
      });
      return () => window.cancelAnimationFrame(id);
    }
    stage.style.opacity = '1';
    stage.style.transform = `translate3d(0, 0, 0) rotateX(${tilt}deg)`;
  }, [intro, tilt]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        isVisibleRef.current = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.05 }
    );
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const applyTransforms = (rotation: number) => {
      for (let idx = 0; idx < count; idx++) {
        const cardEl = cardRefs.current[idx];
        if (!cardEl) continue;

        const itemAngle = idx * stepAngle + rotation;
        const relDeg = normalizeDeg(itemAngle);
        const rad = (relDeg * Math.PI) / 180;
        const depthRatio = (1 - Math.cos(rad)) * 0.5;
        const opacity = Math.max(0.18, 1 - depthRatio * depthFade);
        const shadeAlpha = depthRatio * innerShade * 0.72;
        const parallaxShift = Math.sin(rad) * parallax * 24;
        const zIndex = Math.round((1 - depthRatio) * 100);

        cardEl.style.transform =
          preset === 'cylinder'
            ? `rotateY(${itemAngle.toFixed(2)}deg) translateZ(${radius}px)`
            : `translateX(${(Math.sin(rad) * radius).toFixed(1)}px) translateZ(${(Math.cos(rad) * radius - radius).toFixed(1)}px) rotateY(${(relDeg * 0.35).toFixed(2)}deg)`;
        cardEl.style.opacity = opacity.toFixed(3);
        cardEl.style.zIndex = String(zIndex);

        const mediaEl = mediaRefs.current[idx];
        if (mediaEl) {
          mediaEl.style.transform = `translate3d(${parallaxShift.toFixed(1)}px, 0, 0)`;
        }
        const shadeEl = shadeRefs.current[idx];
        if (shadeEl) {
          shadeEl.style.opacity = shadeAlpha.toFixed(3);
        }
      }
    };

    applyTransforms(rotationRef.current);

    let rafId = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      if (!document.hidden && isVisibleRef.current) {
        let changed = false;

        if (!isDraggingRef.current) {
          if (targetRotationRef.current !== null) {
            const diff = targetRotationRef.current - rotationRef.current;
            rotationRef.current += diff * Math.min(1, dt * 8);
            changed = true;
            if (Math.abs(diff) < 0.08) {
              rotationRef.current = targetRotationRef.current;
              targetRotationRef.current = null;
            }
          } else if (Math.abs(velocityRef.current) > 0.05) {
            rotationRef.current += velocityRef.current * dt;
            const decay = Math.pow(0.06 + (1 - momentum) * 0.25, dt * 3);
            velocityRef.current *= decay;
            changed = true;
            if (snap && Math.abs(velocityRef.current) < 4) {
              velocityRef.current = 0;
              targetRotationRef.current =
                Math.round(rotationRef.current / stepAngle) * stepAngle;
            }
          } else if (autoplay === 'drift' && !(pauseOnHover && isHoveredRef.current)) {
            const dir = direction === 'left' ? -1 : 1;
            rotationRef.current += dir * speed * dt;
            changed = true;
          }
        } else {
          changed = true;
        }

        if (changed) {
          applyTransforms(rotationRef.current);
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [
    autoplay,
    count,
    depthFade,
    direction,
    innerShade,
    momentum,
    parallax,
    pauseOnHover,
    preset,
    radius,
    snap,
    speed,
    stepAngle,
  ]);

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
      ref={containerRef}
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
        ref={stageRef}
        className="relative transition-[opacity,transform] duration-500 ease-out will-change-transform"
        style={{
          width: `${cardWidth}px`,
          height: `${cardHeight}px`,
          transformStyle: 'preserve-3d',
          opacity: intro === 'rise' ? 0 : 1,
          transform: `translate3d(0, ${intro === 'rise' ? 24 : 0}px, 0) rotateX(${tilt}deg)`,
        }}
      >
        {items.map((item, idx) => (
          <div
            key={`${item.alt}-${idx}`}
            ref={(el) => {
              cardRefs.current[idx] = el;
            }}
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
            className="absolute inset-0 overflow-hidden shadow-lg border border-white/25 hover:border-emerald-300/80 will-change-[transform,opacity]"
            style={{
              borderRadius: `${cornerRadius}px`,
              backfaceVisibility: 'hidden',
              background: item.gradient || 'linear-gradient(135deg, #0b3b31 0%, #008069 100%)',
            }}
          >
            {item.src ? (
              <div
                ref={(el) => {
                  mediaRefs.current[idx] = el;
                }}
                className="w-full h-full scale-110 will-change-transform"
              >
                <img
                  src={item.src}
                  alt={item.alt}
                  draggable={false}
                  className="w-full h-full object-cover pointer-events-none"
                />
              </div>
            ) : (
              <div
                ref={(el) => {
                  mediaRefs.current[idx] = el;
                }}
                className="w-full h-full flex flex-col items-center justify-center p-5 text-white text-center will-change-transform"
              >
                {item.icon && (
                  <div className="w-12 h-12 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center mb-3">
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

            <div
              ref={(el) => {
                shadeRefs.current[idx] = el;
              }}
              className="absolute inset-0 pointer-events-none"
              style={{
                backgroundColor: fadeColor,
                opacity: 0,
              }}
            />

            {captions && item.src && (item.title || item.subtitle) && (
              <div className="absolute inset-x-0 bottom-0 p-3.5 bg-gradient-to-t from-black/85 via-black/45 to-transparent text-white">
                {item.title && <p className="text-xs font-bold truncate">{item.title}</p>}
                {item.subtitle && (
                  <p className="text-[11px] text-white/80 truncate">{item.subtitle}</p>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

export default CircularCarousel;
