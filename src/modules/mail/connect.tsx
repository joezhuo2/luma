import { useState } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { Mail } from "lucide-react";
import { toast } from "@/lib/app/toast";
import { SetupKeysButton } from "@/components/SetupKeysButton";
import { Button } from "@/components/ui/button";
import { PROVIDER_LABEL, startMailAuth, type MailAccount, type MailProvider, type MailStatus } from "@/lib/mail/mail";
import { isDesktop, openExternal } from "@/lib/native/platform";
import { errorText } from "@/lib/values";

const MISSING_ENV: Record<MailProvider, string[]> = {
  google: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"],
  microsoft: ["MICROSOFT_CLIENT_ID"],
};

const MISSING_KEYS: Record<MailProvider, string> = {
  google: "Gmail needs your Google client ID and secret.",
  microsoft: "Outlook needs a free Microsoft app ID.",
};

const CONNECTABLE = ["google", "microsoft"] as const;

async function startConnect(provider: MailProvider, queryClient: QueryClient) {
  const { url } = await startMailAuth(provider);
  await openExternal(url);
  window.addEventListener("focus", () => void queryClient.invalidateQueries({ queryKey: ["mail"] }), { once: true });
}

export function reconnect(account: MailAccount, queryClient: QueryClient) {
  startConnect(account.provider, queryClient)
    .then(() => toast("Finish signing in in your browser", { description: `Sign in as ${account.email}.` }))
    .catch((err) => toast.error("Could not start sign-in", { description: errorText(err) }));
}

export function ConnectButtons({ status }: { status: MailStatus }) {
  const [error, setError] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const missing = CONNECTABLE.filter((p) => !status.providers[p]?.configured);

  async function connect(provider: MailProvider) {
    setError(null);
    try {
      await startConnect(provider, queryClient);
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {CONNECTABLE.map((p) => (
          <Button key={p} size="sm" onClick={() => connect(p)} disabled={!status.providers[p]?.configured}>
            <Mail /> Connect {PROVIDER_LABEL[p]}
          </Button>
        ))}
      </div>
      {missing.length > 0 && isDesktop() && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">{missing.map((p) => MISSING_KEYS[p]).join(" ")}</p>
          <SetupKeysButton label="Enter keys" onSaved={() => void queryClient.invalidateQueries({ queryKey: ["mail"] })} />
        </div>
      )}
      {!isDesktop() &&
        missing.map((p) => (
          <p key={p} className="text-xs text-muted-foreground">
            {PROVIDER_LABEL[p]} needs {MISSING_ENV[p].map((v, i) => <span key={v}>{i > 0 && " and "}<code>{v}</code></span>)} in <code>.env.local</code>.
          </p>
        ))}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
