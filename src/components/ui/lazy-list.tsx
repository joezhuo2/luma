import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

const PAGE = 30;

export function LazyList({ rows, className }: { rows: ReactNode[]; className?: string }) {
  const [count, setCount] = useState(PAGE);
  const box = useRef<HTMLUListElement>(null);
  const sentinel = useRef<HTMLLIElement>(null);
  const more = count < rows.length && typeof IntersectionObserver !== "undefined";

  useEffect(() => {
    if (!more || !sentinel.current) return;
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setCount((c) => c + PAGE), { root: box.current, rootMargin: "120px" });
    observer.observe(sentinel.current);
    return () => observer.disconnect();
  }, [more, count]);

  const shown = typeof IntersectionObserver === "undefined" ? rows : rows.slice(0, count);
  return (
    <ul ref={box} className={cn("space-y-0.5 overflow-y-auto overscroll-auto scrollbar-thin", className)}>
      {shown}
      {more && <li ref={sentinel} aria-hidden className="h-px" />}
    </ul>
  );
}
