/** The kit's own close mark, so it needs no icon library. */
export const X = ({ size = 14 }: { size?: number }) => (
  <svg aria-hidden viewBox="0 0 16 16" width={size} height={size}>
    <path d="M3.5 3.5l9 9M12.500 3.500l-9 9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
)
