// Homes the user has applied to (FR-55): the step after the priority star. Like the stars, the
// marks live only in this browser's localStorage, never in the data, so the hosted copy (open to
// anyone with its address) holds none of them. A mark shows only while its home is starred.
// Stored as { "<card id>": { day: "YYYY-MM-DD", home: <the list row when it was marked> } }: the
// row keeps the home visible after it has left Oikotie and the data. Every access is guarded:
// storage can be missing or blocked, and the app must work without it.
import { fmtDate } from './format.js';

export const APPLIED_KEY = 'tcb.applied.v1';

function defaultStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** A Map: card id → { day, home }. Entries that make no sense are dropped. */
export function parseApplied(text) {
  const out = new Map();
  try {
    for (const [key, mark] of Object.entries(JSON.parse(text ?? '{}') ?? {})) {
      const id = Number(key);
      if (!Number.isInteger(id) || id <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(mark?.day)) continue;
      out.set(id, { day: mark.day, home: mark.home?.card_id === id ? mark.home : null });
    }
  } catch {
    /* not ours or damaged: no marks */
  }
  return out;
}

export function loadApplied(storage = defaultStorage()) {
  try {
    return parseApplied(storage?.getItem(APPLIED_KEY));
  } catch {
    return new Map();
  }
}

export function saveApplied(marks, storage = defaultStorage()) {
  try {
    storage?.setItem(APPLIED_KEY, JSON.stringify(Object.fromEntries(marks)));
    return true;
  } catch {
    return false;
  }
}

/** Today in Helsinki, "YYYY-MM-DD". */
export const helsinkiToday = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Helsinki' }).format(now);

/** A new Map with the home marked as applied to on `day`, or with its mark taken off. */
export function toggledApplied(marks, home, day = helsinkiToday()) {
  const next = new Map(marks);
  if (!next.delete(home.card_id)) {
    const { applied_at, gone, ...row } = home;
    next.set(home.card_id, { day, home: row });
  }
  return next;
}

/** The marks that may show, those on starred homes, as one text: it changes only when they do. */
export const marksKey = (marks, saved) => [...marks].filter(([id]) => saved.has(id)).map(([id, m]) => `${id}:${m.day}`).join();

/**
 * The listings with `applied_at` on every starred home applied to (other rows keep their
 * identity), plus the ones no longer in the data, from their saved row: withdrawn and `gone`
 * (there are no details to load for them).
 */
export function withMarks(listings, marks, saved) {
  const show = new Map([...marks].filter(([id]) => saved.has(id)));
  if (show.size === 0) return listings;
  const out = listings.map((l) => {
    const mark = show.get(l.card_id);
    if (!mark) return l;
    show.delete(l.card_id);
    return { ...l, applied_at: mark.day };
  });
  for (const { day, home } of show.values()) if (home) out.push({ ...home, removed: true, gone: true, applied_at: day });
  return out;
}

export const isApplied = (l) => l?.applied_at != null;

/**
 * Whether a listing takes part in the app at all: shown, counted and filterable. Withdrawn ones
 * leave without notice (the user's choice), except a home applied to, which stays and says so.
 */
export const isListed = (l) => !l.removed || isApplied(l);

/** Applied to, but no longer on Oikotie. */
export const isWithdrawn = (l) => !!l?.removed && isApplied(l);

/** "Applied 19.12.2026" (short: "Applied 19.12."), or '' for a home not applied to. */
export function appliedText(l, short = false) {
  if (!isApplied(l)) return '';
  const day = fmtDate(l.applied_at);
  return `Applied ${short ? day.replace(/\d{4}$/, '') : day}`;
}
