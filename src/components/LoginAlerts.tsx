import { useEffect } from "react";
import type { TabId } from "@/components/layout/Navigation";
import { calendarEverConnected, useCalendarStatus } from "@/hooks/useGoogleCalendar";
import { useMailDigest, useMailStatus } from "@/hooks/useMail";
import { useNow } from "@/hooks/useOrbitReview";
import { announce } from "@/lib/app/announce";
import { useIsInstalled } from "@/lib/settings/installedModules";
import { mailWasConnected } from "@/lib/mail/mail";
import { useNotifySettings } from "@/lib/settings/notifySettings";
import { usesSidecar } from "@/lib/native/platform";
import { toLocalDateStr } from "@/lib/utils";

interface Login {
  id: string;
  account: string;
}

function Expired({ tab, page, logins, onOpen }: { tab: TabId; page: string; logins: Login[]; onOpen: (tab: TabId) => void }) {
  const now = useNow();
  useEffect(() => {
    const day = toLocalDateStr(now);
    announce(
      `login-${tab}`,
      logins.map((l) => ({ key: `login:${tab}:${l.id}:${day}`, title: `${l.account} is signed out`, body: `Its sign-in has expired. Press Reconnect in ${page}.` })),
      () => onOpen(tab),
    );
  }, [now, tab, page, logins, onOpen]);
  return null;
}

export default function LoginAlerts({ onOpen }: { onOpen: (tab: TabId) => void }) {
  const on = useNotifySettings().loginAlerts;
  const mailOn = useIsInstalled("mail") && on;
  const calendarOn = useIsInstalled("calendar") && on;
  const accounts = useMailStatus(mailOn && (!usesSidecar() || mailWasConnected())).data?.accounts ?? [];
  const errors = useMailDigest(mailOn ? accounts : []).data?.errors ?? [];
  const expired = useCalendarStatus(calendarOn && (!usesSidecar() || calendarEverConnected())).data?.expired ?? [];
  const mail = errors.filter((e) => e.expired && accounts.some((a) => a.id === e.accountId)).map((e) => ({ id: e.accountId, account: e.account }));
  return (
    <>
      {mailOn && mail.length > 0 && <Expired tab="mail" page="The Courier" logins={mail} onOpen={onOpen} />}
      {calendarOn && expired.length > 0 && <Expired tab="calendar" page="The Horizon" logins={expired.map((account) => ({ id: account, account }))} onOpen={onOpen} />}
    </>
  );
}
