/** 공통 로고. 링크와 주변 맥락은 화면별로 정한다. */
export function SnorklBrand({ inverse = false }: { inverse?: boolean }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-2 text-[26px] font-extrabold leading-none tracking-[-0.055em] ${inverse ? "text-white" : "text-ink"}`}
    >
      <svg aria-hidden="true" className="size-9" viewBox="0 0 40 40" fill="none">
        <rect x="1" y="1" width="38" height="38" rx="13" fill={inverse ? "#3981ff" : "#1964ed"} />
        <path d="M8 20c2-8 10-12 19-10-1 8-9 13-19 10Z" fill="#8ef4ed" />
        <path d="M32 20c-2 8-10 12-19 10 1-8 9-13 19-10Z" fill="white" />
        <circle cx="30" cy="13" r="2.5" fill="white" />
      </svg>
      Snorkl
    </span>
  );
}
