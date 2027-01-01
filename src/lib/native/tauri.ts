let core: Promise<typeof import("@tauri-apps/api/core")> | undefined;

const toError = (err: unknown) => (err instanceof Error ? err : new Error(String(err)));

export async function invoke<T>(cmd: string, args?: Record<string, unknown>, asError: (err: unknown) => Error = toError): Promise<T> {
  core ??= import("@tauri-apps/api/core");
  const { invoke: call } = await core;
  try {
    return await call<T>(cmd, args);
  } catch (err) {
    throw asError(err);
  }
}

/** The returned stop is safe to call before the listener has finished registering. */
export function listenTo<T>(event: string, cb: (payload: T) => void): () => void {
  let cancelled = false;
  let unlisten: (() => void) | undefined;
  import("@tauri-apps/api/event")
    .then(({ listen }) => listen<T>(event, ({ payload }) => cb(payload)))
    .then((fn) => {
      if (cancelled) fn();
      else unlisten = fn;
    });
  return () => {
    cancelled = true;
    unlisten?.();
  };
}
