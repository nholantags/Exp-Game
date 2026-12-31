import { TIME, WEATHER } from './config';
import { newGame, type State } from './sim';

export const encode = (s: State) => JSON.stringify(s);

/** Reads a saved stage. Returns null for anything damaged, finished or from another version. */
export function decode(text: string | null): State | null {
  if (!text) return null;
  try {
    const s = JSON.parse(text), fresh = newGame() as unknown as Record<string, unknown>;
    if (s?.version !== fresh.version || !(s.time in TIME) || !(s.weather in WEATHER) || !['deploy', 'fight'].includes(s.phase)) return null;
    for (const k in fresh) if (typeof s[k] !== typeof fresh[k] || Array.isArray(s[k]) !== Array.isArray(fresh[k])) return null;
    for (const k of ['units', 'walls', 'props']) if (s[k].length !== (fresh[k] as unknown[]).length) return null;
    return s;
  } catch {
    return null;
  }
}
