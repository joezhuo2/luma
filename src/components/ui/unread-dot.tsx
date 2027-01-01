import { AnimatePresence, m } from "framer-motion";
import { useAppActivity } from "@/lib/app/appActivity";

export function UnreadDot({ unread, label }: { unread: boolean; label: string }) {
  const { still } = useAppActivity();
  return (
    <AnimatePresence initial={false}>
      {unread && (
        <m.span
          role="img"
          aria-label={label}
          className="inline-block w-1.5 h-1.5 shrink-0 rounded-full bg-primary"
          initial={{ opacity: 0, scale: 0 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0 }}
          transition={{ duration: still ? 0 : 0.2, ease: "easeOut" }}
        />
      )}
    </AnimatePresence>
  );
}
