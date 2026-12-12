/** The half-filled circle. */
export function Mark() {
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
      <circle cx="11" cy="11" r="9.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M11 1.5a9.5 9.5 0 0 1 0 19z" fill="currentColor" />
    </svg>
  );
}

export function Brand({ label }: { label: string }) {
  return (
    <a className="brand" href="/" aria-label={label}>
      <Mark />
      Halfnod
    </a>
  );
}
