import { useEffect, useRef } from "react";
import { useMailDigest, useMailStatus, useRefreshMailDigest } from "@/hooks/useMail";
import { mailWasConnected, type MailItem } from "@/lib/mail/mail";
import { useMailAutoFetchMinutes } from "@/lib/settings/mailAutoFetchSettings";
import { deliver } from "@/lib/app/notifications";
import { usesSidecar } from "@/lib/native/platform";
import { newMailAlert } from "./newMailAlert";

const withIds = (seen: ReadonlySet<string> | null, items: MailItem[]) => new Set([...(seen ?? []), ...items.map((i) => i.id)]);

export default function MailAutoFetch() {
  const minutes = useMailAutoFetchMinutes();
  const on = minutes > 0;
  const accounts = useMailStatus(on && (!usesSidecar() || mailWasConnected())).data?.accounts;
  const digest = useMailDigest(on ? accounts : []).data;
  const { mutateAsync } = useRefreshMailDigest(accounts);
  const refresh = useRef(mutateAsync);
  refresh.current = mutateAsync;
  const seen = useRef<ReadonlySet<string> | null>(null);
  const busy = useRef(false);
  const connected = on && (accounts?.length ?? 0) > 0;

  useEffect(() => {
    if (digest) seen.current = withIds(seen.current, digest.items);
  }, [digest]);

  useEffect(() => {
    if (!connected) return;
    const id = window.setInterval(() => {
      if (busy.current) return;
      busy.current = true;
      const before = seen.current;
      refresh
        .current()
        .then((next) => {
          const alert = newMailAlert(before, next.items);
          seen.current = withIds(seen.current, next.items);
          if (alert) deliver([alert]);
        })
        .catch(() => undefined)
        .finally(() => {
          busy.current = false;
        });
    }, minutes * 60_000);
    return () => window.clearInterval(id);
  }, [connected, minutes]);

  return null;
}
