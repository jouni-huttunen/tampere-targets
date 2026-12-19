function NogoIcon({ className }) {
  return (
    <svg className={className} viewBox="0 0 12 12" aria-hidden="true" focusable="false">
      <circle cx="6" cy="6" r="4" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M1.4 10.6 10.6 1.4" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

/** NO-GO on a list row or photo card (FR-56). */
export function NogoTag() {
  return (
    <span className="tag tag-nogo">
      <NogoIcon className="tag-tick" />
      No-go
    </span>
  );
}

/** Beside the star in the profile: mark the home as a no-go, or take the mark off. */
export function NogoButton({ on, onToggle }) {
  return (
    <button
      type="button"
      className={`nogo-btn ${on ? 'is-nogo' : ''}`}
      aria-pressed={on}
      title={on ? 'No-go (click to take the mark off)' : 'Mark as no-go: struck out on the map, dimmed in the list'}
      onClick={onToggle}
    >
      <NogoIcon className="applied-tick" />
      {on ? 'No-go' : 'Mark as no-go'}
    </button>
  );
}
