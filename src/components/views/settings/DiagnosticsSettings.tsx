import { toast } from "@/lib/app/toast";
import { Copy } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { Row } from "@/components/views/settings/rows";
import { buildDiagnosticsReport } from "@/lib/native/diagnostics";
import { errorText } from "@/lib/values";

function CopyDiagnosticsButton() {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(await buildDiagnosticsReport());
      toast.success("Diagnostics copied");
    } catch (err) {
      toast.error("Could not copy diagnostics", { description: errorText(err) });
      return false;
    }
  };

  return (
    <IconButton icon={Copy} label="Copy diagnostics" action={copy} />
  );
}

export function DiagnosticsSettings({ desktop }: { desktop: boolean }) {
  return (
    <>
      <Row
        title="Error report"
        description={
          desktop
            ? "Unhandled errors and failed saves are logged to diagnostics.log in the app's log folder, without the content of your tasks or transactions. Copies the latest entries with the app version, for a bug report."
            : "Unhandled errors and failed saves from this session, without the content of your tasks or transactions. Copies them with the app version, for a bug report."
        }
      >
        <CopyDiagnosticsButton />
      </Row>
    </>
  );
}
