import { toast } from "@/lib/app/toast";
import { errorText } from "@/modules/observatory/errorText";
import { usesVela } from "@/lib/ai/ai";
import { openChrome } from "./routine";

export const showChrome = async () =>
  (await usesVela()) ? undefined : openChrome().then(
    (ready) => void (ready || toast.warning("Claude in Chrome did not answer", { description: "Check that the Claude extension is on and signed in. This goes on with your notes." })),
    (err: unknown) => void toast.error("Could not open Chrome", { description: errorText(err) }),
  );
