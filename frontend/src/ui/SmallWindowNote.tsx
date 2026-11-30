import { useEffect, useState } from 'react';

/** Supported from 900 × 600 up; below that, one small note (responsive request). Follows the window as it is resized. */
export const MIN_WIDTH = 900;
export const MIN_HEIGHT = 600;
const small = (): boolean => window.innerWidth < MIN_WIDTH || window.innerHeight < MIN_HEIGHT;

export function SmallWindowNote() {
  const [shown, setShown] = useState(small);
  useEffect(() => {
    const onResize = (): void => setShown(small());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return shown ? (
    <p className="small-window-note" role="status">
      Best on a larger window.
    </p>
  ) : null;
}
