import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { CardFrame } from "@/components/cards/CardFrame";
import { useAppLoading } from "@/contexts/AppContext";
import { cn } from "@/lib/utils";
import { useOpenVault } from "./vaultView";

export function VaultFrame({ icon, actions, children }: { icon: LucideIcon; actions?: ReactNode; children: ReactNode }) {
  const loading = useAppLoading();
  const open = useOpenVault("money");
  return (
    <CardFrame icon={icon} loading={loading} actions={loading ? undefined : actions} onOpen={open}>
      {children}
    </CardFrame>
  );
}

export function Figure({ children, label, tone }: { children: ReactNode; label: ReactNode; tone?: string }) {
  return (
    <p className="flex items-baseline gap-2">
      <span data-private className={cn("truncate text-3xl font-bold leading-9 tabular-nums", tone)}>
        {children}
      </span>
      <span className="truncate text-sm text-muted-foreground">{label}</span>
    </p>
  );
}
