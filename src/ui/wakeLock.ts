/**
 * Keeps the screen on during long work (engine analysis, recording a game).
 * Returns a function that releases the lock. Safe to call where unsupported.
 */
export async function keepScreenAwake(): Promise<() => void> {
  type WakeLockLike = { release(): Promise<void> };
  const nav = navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<WakeLockLike> } };
  if (!nav.wakeLock) return () => undefined;
  try {
    const lock = await nav.wakeLock.request('screen');
    return () => void lock.release().catch(() => undefined);
  } catch {
    return () => undefined;
  }
}
