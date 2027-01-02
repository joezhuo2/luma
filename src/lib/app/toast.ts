import { toast as inLuna, type ExternalToast } from "sonner";
import { showOutside } from "@/lib/app/outside";
import { isDesktop } from "@/lib/native/platform";
import { isQuiet, notifySettings } from "@/lib/settings/notifySettings";

export type { ExternalToast };

type Message = Parameters<typeof inLuna>[0];
type Show = (message: Message, options?: ExternalToast) => string | number;

let made = 0;

const isText = (v: unknown): v is string => typeof v === "string" && !!v.trim();

/** Only Luna can draw a button or a picture, and Do Not Disturb holds Windows notifications back. */
function goesOutside(message: Message, { action, cancel, description, onDismiss, onAutoClose }: ExternalToast) {
  const settings = notifySettings.getState();
  return isDesktop() && settings.show === "windows" && !isQuiet(settings, new Date()) && !action && !cancel && !onDismiss && !onAutoClose && isText(message) && (!description || isText(description));
}

const through =
  (show: () => Show): Show =>
  (...args) => {
    const [message, options = {}] = args;
    if (!goesOutside(message, options)) return show()(...args);
    const id = options.id ?? `outside-${(made += 1)}`;
    if (options.id !== undefined) inLuna.dismiss(id);
    void showOutside(message as string, options.description as string | undefined).then((shown) => shown || show()(message, { ...options, id }));
    return id;
  };

/** Use this for every message: it follows the "Show notifications in" setting. */
export const toast = Object.assign(
  through(() => inLuna),
  {
    success: through(() => inLuna.success),
    error: through(() => inLuna.error),
    warning: through(() => inLuna.warning),
    info: through(() => inLuna.info),
    loading: ((...args) => inLuna.loading(...args)) as Show,
    dismiss: (id?: string | number) => inLuna.dismiss(id),
  },
);
