import { useSpatial } from '../context/SpatialContext.jsx';

export function HavenToast() {
  const { havenToast } = useSpatial();

  if (!havenToast) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="haven-toast"
      className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 glass rounded-full px-5 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-xl pointer-events-none max-w-[90vw] truncate"
    >
      {havenToast.message}
    </div>
  );
}
