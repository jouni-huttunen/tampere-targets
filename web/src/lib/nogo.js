// No-go targets (FR-56): the opposite of a priority star. A home the user found unappealing stays
// on the map and in the list, struck out and dimmed. Kept like the stars: card ids in this
// browser's localStorage only. A home is a priority target or a no-go, never both.
import { loadShortlist, saveShortlist } from './shortlist.js';

export const NOGO_KEY = 'tcb.nogo.v1';

export const loadNogo = (storage) => loadShortlist(storage, NOGO_KEY);
export const saveNogo = (set, storage) => saveShortlist(set, storage, NOGO_KEY);

/** The Set without id; the same Set when id is not in it. */
export function without(set, id) {
  if (!set.has(id)) return set;
  const next = new Set(set);
  next.delete(id);
  return next;
}

/** The marks that show: on a home in the app (`activeIds`) that is not starred (the star wins). */
export const liveNogo = (nogo, activeIds, saved) => new Set([...nogo].filter((id) => activeIds?.has(id) && !saved.has(id)));
