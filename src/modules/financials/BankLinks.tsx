import { useState } from "react";
import { Landmark, LogIn, Unplug } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { buttonVariants } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { useBankStatus, useConnectBank, useDisconnectBank } from "@/hooks/useBanks";

export function BankLinks() {
  const { data } = useBankStatus();
  const connect = useConnectBank();
  const disconnect = useDisconnectBank();
  const [leaving, setLeaving] = useState<{ id: string; institution: string } | null>(null);
  if (!data) return null;
  if (!data.configured && data.banks.length === 0) {
    return <p className="text-[11px] text-muted-foreground">To sync your banks, add your Plaid keys in Settings → Startup → Local API keys.</p>;
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">{data.banks.length > 0 ? "Connected banks" : "No banks connected"}</p>
        <IconButton icon={Landmark} label="Connect a bank" hint="Sign in through Plaid in your browser. Read-only: it cannot move money" disabled={connect.isPending} onClick={() => connect.mutate(undefined)} />
      </div>
      <ul className="space-y-1">
        {data.banks.map((b) => (
          <li key={b.id} className="flex items-center gap-2 text-sm">
            <span className="flex-1 truncate font-medium">{b.institution}</span>
            {b.needsLogin && (
              <>
                <span className="text-xs text-amber-300">Sign-in expired</span>
                <IconButton variant="ghost" small icon={LogIn} label={`Sign in to ${b.institution} again`} disabled={connect.isPending} onClick={() => connect.mutate(b.id)} />
              </>
            )}
            <IconButton variant="ghost" small icon={Unplug} label={`Disconnect ${b.institution}`} disabled={disconnect.isPending} onClick={() => setLeaving(b)} />
          </li>
        ))}
      </ul>
      <AlertDialog open={leaving !== null} onOpenChange={(open) => !open && setLeaving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect {leaving?.institution}?</AlertDialogTitle>
            <AlertDialogDescription>Luna loses access to this bank. Its accounts and transactions stay in The Vault.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className={buttonVariants({ variant: "destructive" })} onClick={() => leaving && disconnect.mutate(leaving.id)}>
              Disconnect
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
