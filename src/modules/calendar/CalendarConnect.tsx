import { Skeleton } from "@/components/ui/skeleton";
import { isDesktop } from "@/lib/native/platform";
import { AlertTriangle, CalendarDays } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { SetupKeysButton } from "@/components/SetupKeysButton";
import { Button } from "@/components/ui/button";
import { useConnectCalendar } from "@/hooks/useGoogleCalendar";

export function ConnectPanel({
  configured,
  message,
  expired,
  isLoading,
}: {
  configured: boolean;
  expired: boolean;
  message?: string;
  isLoading: boolean;
}) {
  const connect = useConnectCalendar();
  const queryClient = useQueryClient();

  if (isLoading) {
    return (
      <div className="glass-card p-6 space-y-3">
        <Skeleton className="w-1/3 h-4" />
        <Skeleton className="w-2/3 h-3" />
      </div>
    );
  }

  return (
    <div className="glass-card p-8 text-center space-y-4">
      <AlertTriangle className="w-8 h-8 text-destructive mx-auto" />
      <div className="space-y-1">
        <p className="text-sm font-semibold">
          {configured
            ? expired
              ? "Google Calendar is signed out"
              : "Google Calendar is not connected"
            : "Google Calendar is not configured"}
        </p>
        {message && (configured || !isDesktop()) && (
          <p className="text-xs text-muted-foreground max-w-md mx-auto">
            {message}
          </p>
        )}
      </div>

      {configured ? (
        <div className="space-y-2">
          <Button
            size="sm"
            type="button"
            onClick={() => connect.mutate()}
          >
            <CalendarDays className="w-4 h-4" />
            {expired ? "Reconnect" : "Connect"} Google Calendar
          </Button>
          {connect.error && (
            <p role="alert" className="text-xs text-destructive">
              {connect.error.message || "Could not start Google sign-in."}
            </p>
          )}
          {connect.isSuccess && (
            <p role="status" className="text-xs text-muted-foreground">
              Finish signing in in your browser. Your calendar appears here afterwards.
            </p>
          )}
        </div>
      ) : isDesktop() ? (
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">Add your Google client ID and secret to connect it.</p>
          <SetupKeysButton onSaved={() => void queryClient.invalidateQueries({ queryKey: ["gcal"] })} />
        </div>
      ) : (
        <p className="text-xs text-muted-foreground max-w-md mx-auto leading-relaxed">
          Set <code>GOOGLE_CLIENT_ID</code> and{" "}
          <code>GOOGLE_CLIENT_SECRET</code> in <code>.env.local</code>, then
          restart the dev server. See <code>.env.example</code> for the full
          list of keys.
        </p>
      )}
    </div>
  );
}
