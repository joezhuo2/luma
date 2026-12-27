import { appUi } from "@/lib/appUi";
import { openTerminal } from "@/lib/terminalNative";
import { NativeVaultError, createNoteNative } from "@/lib/vaultNative";
import { writeNote } from "@/modules/taskbar/note";

export type FilesAction =
  | { type: "vault"; files: string[]; notes: { name: string; text: string }[] }
  | { type: "topics" }
  | { type: "file"; paths: string[]; topic: string }
  | { type: "terminal"; paths: string[] };

const INBOX = "Inbox/";
const MOST_NAMES = 100;

async function newNote(name: string, content: string): Promise<void> {
  for (let n = 1; n <= MOST_NAMES; n++) {
    try {
      await createNoteNative({ path: `${INBOX}${name}${n > 1 ? `-${n}` : ""}.md`, content, overwrite: false });
      return;
    } catch (err) {
      if (!(err instanceof NativeVaultError && err.code === "conflict")) throw err;
    }
  }
  throw new Error(`No free name for ${name} in the vault`);
}

export async function runFilesAction(action: FilesAction): Promise<unknown> {
  switch (action.type) {
    case "vault":
      for (const { name, text } of action.notes) await newNote(name, text);
      if (action.files.length) await writeNote({ file: "", tags: [], text: "", attachments: action.files });
      return null;
    case "topics":
      return (await import("@/modules/observatory/fromDisk")).listTopics();
    case "file":
      return (await import("@/modules/observatory/fromDisk")).fileFromDisk(action.paths[0], action.topic);
    case "terminal": {
      const { id } = await openTerminal(80, 24, action.paths[0]);
      appUi.setTerminalTarget(id);
      return null;
    }
  }
}
