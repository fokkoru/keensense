import { useState } from 'preact/hooks';

export function useSpinning(durationMs = 2000): [boolean, () => void] {
  const [spinning, setSpinning] = useState(false);
  function trigger() {
    setSpinning(true);
    setTimeout(() => setSpinning(false), durationMs);
  }
  return [spinning, trigger];
}
