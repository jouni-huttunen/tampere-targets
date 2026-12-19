import { appliedText, isApplied, isWithdrawn } from '../lib/applied.js';

function Tick({ className }) {
  return (
    <svg className={className} viewBox="0 0 12 12" aria-hidden="true" focusable="false">
      <path d="M2 6.4 4.8 9 10 3.2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" />
    </svg>
  );
}

/** WITHDRAWN: a home applied to that has left Oikotie (FR-55). */
export function WithdrawnTag({ l }) {
  return isWithdrawn(l) ? <span className="tag tag-withdrawn" title="No longer on Oikotie">Withdrawn</span> : null;
}

/** APPLIED with its day, and WITHDRAWN. `short` leaves the year out. */
export default function AppliedTags({ l, short = false }) {
  if (!isApplied(l)) return null;
  return (
    <>
      <span className="tag tag-applied" title={short ? appliedText(l) : undefined}>
        <Tick className="tag-tick" />
        {appliedText(l, short)}
      </span>
      <WithdrawnTag l={l} />
    </>
  );
}

/** The step after the star, in the profile of a priority target: mark it as applied to, today. */
export function AppliedButton({ l, onToggle }) {
  const on = isApplied(l);
  return (
    <button
      type="button"
      className={`applied-btn ${on ? 'is-applied' : ''}`}
      aria-pressed={on}
      title={on ? 'Applied (click to take the mark off)' : 'Mark as applied, today'}
      onClick={onToggle}
    >
      <Tick className="applied-tick" />
      {on ? appliedText(l) : 'Mark as applied'}
    </button>
  );
}
