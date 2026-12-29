export function Star({ filled }: { filled: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <path
        d="M12 3.2l2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 17l-5.4 3 1.1-6.1-4.5-4.3 6.1-.8z"
        fill={filled ? 'var(--star)' : 'none'} stroke={filled ? 'var(--star)' : 'currentColor'} strokeWidth="1.8" strokeLinejoin="round"
      />
    </svg>
  );
}
