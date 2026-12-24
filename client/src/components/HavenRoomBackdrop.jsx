import { useEffect, useRef } from 'react';
import { WORKSPACE_ASSETS, useSpatial } from '../context/SpatialContext.jsx';
import { useTheme } from '../context/ThemeContext.jsx';

export function WorkspaceBackdrop() {
  const { brightness, lightsOn } = useSpatial();
  const { resolvedTheme } = useTheme();
  const roomRef = useRef(null);

  useEffect(() => {
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return undefined;

    let targetX = 0;
    let targetY = 0;
    let sx = 0;
    let sy = 0;
    let rafId = 0;
    let lastClientX = -9999;
    let lastClientY = -9999;

    const applyRoom = (x, y) => {
      const el = roomRef.current;
      if (!el) return;
      el.style.setProperty('--room-sx', x.toFixed(4));
      el.style.setProperty('--room-sy', y.toFixed(4));
    };

    const tick = () => {
      rafId = 0;
      if (window.innerWidth <= 900) {
        sx = 0;
        sy = 0;
        applyRoom(0, 0);
        return;
      }

      const dx = targetX - sx;
      const dy = targetY - sy;

      if (Math.abs(dx) < 0.015 && Math.abs(dy) < 0.015) {
        sx = targetX;
        sy = targetY;
        applyRoom(sx, sy);
        return;
      }

      sx += dx * 0.12;
      sy += dy * 0.12;
      applyRoom(sx, sy);
      rafId = requestAnimationFrame(tick);
    };

    const onPointerMove = (e) => {
      if (window.innerWidth <= 900) return;
      const dist = Math.hypot(e.clientX - lastClientX, e.clientY - lastClientY);
      if (dist <= 24) return;
      lastClientX = e.clientX;
      lastClientY = e.clientY;

      const nx = (e.clientX / window.innerWidth - 0.5) * 2;
      const ny = (e.clientY / window.innerHeight - 0.5) * 2;
      targetX = nx;
      targetY = ny;

      if (!rafId) {
        rafId = requestAnimationFrame(tick);
      }
    };

    const onPointerLeave = () => {
      targetX = 0;
      targetY = 0;
      lastClientX = -9999;
      lastClientY = -9999;
      if (!rafId) {
        rafId = requestAnimationFrame(tick);
      }
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.documentElement.addEventListener('mouseleave', onPointerLeave, { passive: true });

    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      document.documentElement.removeEventListener('mouseleave', onPointerLeave);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, []);

  const sunOpacity = lightsOn ? Math.max(0.15, brightness / 100) : 0.1;
  const baseDimOpacity = lightsOn ? ((100 - brightness) / 100) * 0.45 : 0.42;
  const dimOpacity = Math.min(0.72, baseDimOpacity + (resolvedTheme === 'dark' ? 0.22 : 0.06));

  return (
    <div id="room" ref={roomRef} data-testid="workspace-backdrop" aria-hidden="true">
      {/* Bright Modern Workspace Photo (Desk, Laptop, Plants, Window Light) */}
      <img
        src={WORKSPACE_ASSETS.backdropImage}
        alt=""
        className="absolute inset-0 h-full w-full object-cover select-none"
      />

      {/* Base Dark Overlay for WCAG AA Glass & Text Contrast */}
      <div
        data-testid="workspace-dark-overlay"
        className="absolute inset-0"
        style={{ backgroundColor: 'rgba(0, 0, 0, 0.35)' }}
      />

      {/* Overlay 0: Base Dark Scrim for Glass & Text Legibility */}
      <div
        data-testid="room-base-scrim"
        className="absolute inset-0"
        style={{ backgroundColor: 'rgba(0, 0, 0, 0.35)' }}
      />

      {/* Overlay 1: Warm Window Sunlight Glow */}
      <div
        className="absolute inset-0 mix-blend-soft-light transition-opacity duration-1000"
        style={{
          opacity: sunOpacity,
          background:
            'radial-gradient(52% 60% at 72% 24%, rgba(255, 248, 224, 0.55), transparent 72%)',
        }}
      />

      {/* Overlay 2: Subtle Edge Vignette for Glass Legibility */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse at center, rgba(16, 20, 18, 0.08) 45%, rgba(16, 20, 18, 0.44) 100%)',
        }}
      />

      {/* Overlay 3: Real-time Ambient Brightness Dimmer */}
      <div
        id="room-dim"
        data-testid="room-dim-layer"
        className="absolute inset-0 transition-opacity duration-1000"
        style={{
          backgroundColor: '#141916',
          opacity: dimOpacity.toFixed(3),
        }}
      />
    </div>
  );
}

export const HavenRoomBackdrop = WorkspaceBackdrop;
