import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AtSign, RefreshCw, Unplug } from "lucide-react";
import { toast } from "@/lib/app/toast";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { buttonVariants } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { useDisconnectMail } from "@/hooks/useMail";
import { PROVIDER_LABEL, type MailAccount } from "@/lib/mail/mail";
import { ConnectButtons, reconnect } from "./connect";
import { CourierFrame, useCourier } from "./courier";

export default function AccountsCard() {
  const courier = useCourier();
  const queryClient = useQueryClient();
  const disconnect = useDisconnectMail();
  const [pending, setPending] = useState<MailAccount | null>(null);

  const confirm = () => {
    if (!pending) return;
    const account = pending;
    setPending(null);
    disconnect.mutate(account.id, {
      onSuccess: () => toast.success(`Disconnected ${account.email}`),
      onError: (err) => toast.error("Could not disconnect the account", { description: err.message }),
    });
  };

  return (
    <CourierFrame icon={AtSign} courier={courier} needs="status">
      <div className="space-y-4">
        <ul className="space-y-2">
          {courier.accounts.map((a) => (
            <li key={a.id} className="flex items-center gap-3 text-sm">
              <span className="w-14 shrink-0 text-xs text-muted-foreground">{PROVIDER_LABEL[a.provider]}</span>
              <span data-private className="min-w-0 flex-1 truncate">{a.email}</span>
              <span className="flex shrink-0 items-center gap-1">
                <IconButton icon={RefreshCw} variant="ghost" small label="Reconnect" onClick={() => reconnect(a, queryClient)} />
                <IconButton icon={Unplug} variant="ghost" small label="Disconnect" onClick={() => setPending(a)} disabled={disconnect.isPending} />
              </span>
            </li>
          ))}
        </ul>
        {courier.status && <ConnectButtons status={courier.status} />}
      </div>
      <AlertDialog open={!!pending} onOpenChange={(open) => !open && setPending(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect {pending?.email}?</AlertDialogTitle>
            <AlertDialogDescription>The Courier stops reading this mailbox. Your email itself is not touched.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirm} className={buttonVariants({ variant: "destructive" })}>
              Disconnect
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </CourierFrame>
  );
}
