import { explain, record, type Recording } from "./voice";

export type DictateOp = "start" | "stop" | "cancel";

let mic: Promise<Recording> | null = null;

const letGo = () => {
  const old = mic;
  mic = null;
  void old?.then((r) => r.cancel(), () => undefined);
};

export async function dictate(op: DictateOp): Promise<string> {
  try {
    if (op !== "stop") letGo();
    if (op === "cancel") return "";
    if (op === "start") {
      mic = record();
      await mic;
      return "";
    }
    const current = mic;
    mic = null;
    if (!current) return "";
    const recording = await current;
    recording.stop();
    return await recording.text;
  } catch (err) {
    if (op === "start") mic = null;
    throw new Error(explain(err));
  }
}
