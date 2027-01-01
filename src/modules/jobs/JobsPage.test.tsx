import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render as rtlRender, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ApiError } from "@/lib/data/apiRequest";
import { splitNote } from "@/lib/obsidian/frontmatter";

const vault = vi.hoisted(() => ({ files: new Map<string, string>(), state: "ok" as "ok" | "loading" | "missing" | "broken" }));
const skill = vi.hoisted(() => ({ files: null as null | Record<string, unknown> & { tracker: string }, asked: [] as string[], hold: null as Promise<void> | null, once: [] as unknown[] }));
const claude = vi.hoisted(() => ({ browser: "never" }));
vi.mock("@/lib/ai/ai", async (original) => ({ ...(await original<typeof import("@/lib/ai/ai")>()), fetchAiStatus: async () => ({ claude }) }));
const inbox = vi.hoisted(() => ({ items: undefined as object[] | undefined }));

vi.mock("@/components/links/Related", () => ({ RelatedList: ({ item }: { item: { id: string } }) => <section aria-label="Related">{item.id}</section> }));
vi.mock("@/components/MicButton", () => ({ MicButton: () => null }));
vi.mock("@/hooks/useMail", () => ({ useMailStatus: () => ({ data: undefined }), useMailDigest: () => ({ data: inbox.items && { items: inbox.items } }) }));
vi.mock("@/hooks/useVault", async (original) => {
  const real = await original<typeof import("@/hooks/useVault")>();
  const { buildNote } = await import("@/lib/obsidian/vaultCore");
  const { parseFrontmatter } = await import("@/lib/native/vaultNative");
  const { useQuery } = await import("@tanstack/react-query");
  const read = (path: string) => {
    const { data, content } = parseFrontmatter(vault.files.get(path)!);
    return buildNote(path, data, content, vault.files.get(path)!.length, 1);
  };
  const missing = () => new ApiError("Note not found", 404);
  return {
    ...real,
    useVaultNotes: () =>
      useQuery({
        queryKey: ["vault", "notes"],
        retry: false,
        queryFn: () => {
          if (vault.state === "loading") return new Promise<never>(() => undefined);
          if (vault.state === "missing") throw new ApiError("No vault", 503);
          if (vault.state === "broken") throw new Error("Disk error");
          return { notes: [...vault.files.keys()].map(read), allTags: [], total: 0 };
        },
      }),
    useVaultNote: (path: string) => useQuery({ queryKey: ["vault", "note", path], queryFn: () => read(path) }),
  };
});
vi.mock("@/lib/obsidian/noteFiles", async (original) => {
  const real = await original<typeof import("@/lib/obsidian/noteFiles")>();
  return {
    ...real,
    changeNote: async (path: string, change: (raw: string | null) => string) => {
      const before = vault.files.get(path) ?? null;
      const after = change(before);
      vault.files.set(path, after);
      return { path, before, after };
    },
  };
});
vi.mock("./noteBody", async (original) => ({
  ...(await original<typeof import("./noteBody")>()),
  createNote: async (folder: string, name: string, content: string) => {
    vault.files.set(`${folder}/${name}.md`, content);
    return `${folder}/${name}.md`;
  },
}));

vi.mock("./skill", async (original) => {
  const { ApiError } = await import("@/lib/data/apiRequest");
  const { patchRows } = await import("./tracker");
  return {
    ...(await original<typeof import("./skill")>()),
    readSkill: async () => {
      if (!skill.files) throw new ApiError("No folder", 404);
      return { ...skill.files };
    },
    useSkill: () => {
      const q = useQuery({ queryKey: ["job-skill"], retry: false, queryFn: async () => ({ ...skill.files }) as unknown as SkillFiles, enabled: !!skill.files });
      const client = useQueryClient();
      return { files: skill.files ? (q.data ?? null) : null, loading: q.isLoading, missing: !skill.files, error: null, refresh: () => client.invalidateQueries({ queryKey: ["job-skill"] }) };
    },
    changeTracker: async (_dir: string, patches: (text: string) => Map<number, object>) => {
      const before = skill.files!.tracker;
      skill.files!.tracker = patchRows(before, patches(before));
      return { before, after: skill.files!.tracker };
    },
    streamSkill: async (input: { text: string; once?: boolean }, onEvent: (e: object) => void) => {
      skill.asked.push(input.text);
      await skill.hold;
      skill.once.push(input.once);
      skill.files!.tracker += "2026-12-29,Fern,Dev,https://f.co/1,web,91,found,,,\n";
      onEvent({ type: "done", text: "Found one." });
    },
  };
});
vi.mock("@/modules/observatory/askChats", async (original) => ({ ...(await original<typeof import("@/modules/observatory/askChats")>()), listChats: async () => [], saveChat: async () => undefined }));

import { appUi } from "@/lib/app/appUi";
import { cardLayouts } from "@/lib/cards/cardLayout";
import { makeCards, readTracker } from "./tracker";
import JobsPage from "./JobsPage";
import { voyageChat } from "./chatStore";
import type { SkillFiles } from "./skill";
import { _resetMailUpdates } from "./useMailUpdates";

const render = () =>
  rtlRender(
    <QueryClientProvider client={new QueryClient()}>
      <TooltipProvider>
        <JobsPage />
      </TooltipProvider>
    </QueryClientProvider>,
  );

beforeEach(() => {
  Element.prototype.scrollIntoView ??= () => undefined;
  localStorage.clear();
  cardLayouts._reset();
  skill.hold = null;
  vault.files.clear();
  vault.state = "ok";
  inbox.items = undefined;
  skill.files = null;
  skill.asked = [];
  skill.once = [];
  claude.browser = "never";
  voyageChat.start();
  voyageChat.setDraft("");
  voyageChat.detach();
  _resetMailUpdates();
});

describe("The Voyage, opened from elsewhere", () => {
  it("opens the application's note, and says when it is gone", async () => {
    vault.files.set("Jobs/fern.md", "---\ntype: job\ncompany: Fern\nrole: Dev\nstatus: applied\n---\n");
    render();
    await screen.findAllByText("Fern");
    act(() => appUi.setOpenItem({ kind: "job", id: "Jobs/fern.md", title: "Fern" }));
    expect(within(await screen.findByRole("dialog")).getByLabelText("Related")).toHaveTextContent("Jobs/fern.md");
    expect(appUi.getState().openItem).toBeNull();
  });

  it("shows a posting without a note on a hidden card and behind a search", async () => {
    skill.files = { dir: "C:/jobs", tracker: "date,company,role,url,source,score,status,notes,round,at\n2026-12-29,Moss,Dev,https://m.co/1,web,91,found,,,\n", profile: "" };
    cardLayouts._reset();
    render();
    await screen.findByText("The Voyage");
    act(() => cardLayouts.set("jobs", { ...cardLayouts.get("jobs"), hidden: ["applications"] }));
    const key = makeCards(readTracker(skill.files.tracker), [])[0].key;
    act(() => appUi.setOpenItem({ kind: "job", id: key, title: "Moss" }));
    await waitFor(() => expect(cardLayouts.get("jobs").hidden).not.toContain("applications"));
    expect(await screen.findByText("Moss")).toBeInTheDocument();
  });
});

describe("The Voyage", () => {
  it("shows loading, no vault and failed states", async () => {
    vault.state = "loading";
    const first = render();
    expect(screen.getByLabelText("Loading applications")).toBeInTheDocument();
    first.unmount();
    vault.state = "missing";
    const second = render();
    expect(await screen.findByText("Connect your vault")).toBeInTheDocument();
    second.unmount();
    vault.state = "broken";
    render();
    expect(await screen.findByRole("alert")).toHaveTextContent("Disk error");
  });

  it("says what to do when nothing is tracked, then adds an application", async () => {
    vault.files.set("career/note.md", "hello");
    render();
    expect(await screen.findByText("Track your first application")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add application" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Add application" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Enter the company");
    fireEvent.change(within(dialog).getByLabelText("Company"), { target: { value: "Acme" } });
    expect(localStorage.getItem("luna-jobs-form:new")).toContain("Acme");
    fireEvent.click(within(dialog).getByRole("button", { name: "Add application" }));
    expect(await screen.findByRole("region", { name: "Applications" })).toHaveTextContent("Acme");
    expect(vault.files.has("career/jobs/acme.md")).toBe(true);
    expect(localStorage.getItem("luna-jobs-form:new")).toBeNull();
  });

  it("logs a call as written when no AI is picked", async () => {
    vault.files.set("Jobs/acme.md", "---\ntype: job\ncompany: Acme\nstatus: talking\nmine: 1\n---\nKeep me\n");
    localStorage.setItem("luna-jobs-tab", JSON.stringify("interviews"));
    render();
    fireEvent.click(await screen.findByRole("button", { name: /^Acme/ }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("How it went"), { target: { value: "Good chat with Sam" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save as written" }));
    await waitFor(() => expect(vault.files.get("Jobs/acme.md")).toContain("Good chat with Sam"));
    const { data, body } = splitNote(vault.files.get("Jobs/acme.md")!);
    expect(data).toMatchObject({ mine: 1, company: "Acme" });
    expect(data.last_contact).toBeTruthy();
    expect(body).toContain("Keep me");
  });

  it("writes what the mail says by itself, once, and asks only when several roles fit", async () => {
    const mail = (id: string, company: string, jobStatus: string) => ({ id, company, jobStatus, category: "job", confident: true, from: company, fromAddress: "a@b.co", subject: `News from ${company}`, snippet: "", receivedAt: "2026-12-20T17:00:00.000Z", url: "" });
    const note = (company: string, role: string) => `---\ntype: job\ncompany: ${company}\nrole: ${role}\nstatus: applied\nlast_contact: 2026-12-10\n---\nKeep me\n`;
    vault.files.set("Jobs/acme.md", note("Acme", "Dev"));
    vault.files.set("Jobs/bolt-1.md", note("Bolt", "Analyst"));
    vault.files.set("Jobs/bolt-2.md", note("Bolt", "Engineer"));
    inbox.items = [mail("1", "Acme", "interview"), mail("2", "Newco", "applied"), mail("3", "Bolt", "rejected")];
    const first = render();
    await waitFor(() => expect(vault.files.get("Jobs/acme.md")).toContain("status: talking"));
    expect(vault.files.get("Jobs/acme.md")).toContain("Keep me");
    await waitFor(() => expect(vault.files.get("Jobs/newco.md")).toContain("News from Newco"));
    expect(await screen.findByText("Which role is this about?")).toBeInTheDocument();
    expect(vault.files.get("Jobs/bolt-1.md")).toContain("status: applied");
    await waitFor(() => expect(JSON.parse(localStorage.getItem("luna-jobs-dismissed")!)).toEqual(["1", "2"]));

    first.unmount();
    _resetMailUpdates();
    const before = new Map(vault.files);
    render();
    expect(await screen.findByText("Which role is this about?")).toBeInTheDocument();
    expect(vault.files).toEqual(before);
  });

  const TRACKER = "date,company,role,url,source,score,status,furthest_round,resume,notes\n2026-12-01,Acme,Dev,https://a.co/1,web,81,submitted,,,\n2026-12-02,Bolt,Analyst,https://b.co/2,web,77,prepared,,,Needs a phone number\n";
  const useTracker = () => {
    vault.files.set("career/note.md", "hello");
    skill.files = { dir: "C:/jobs", tracker: TRACKER, preferences: "", companies: "", profile: "# Me", resume: true };
  };

  it("adds a note for what was sent, and moves a prepared posting through the state popup", async () => {
    useTracker();
    localStorage.setItem("luna-jobs-tab", JSON.stringify("prepared"));
    render();
    await waitFor(() => expect(vault.files.get("career/jobs/acme-dev.md")).toContain("imported: applied"));
    expect(await screen.findByText("Needs a phone number")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Update state" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByLabelText("State"));
    fireEvent.click(await screen.findByRole("option", { name: "Applied" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save state" }));
    await waitFor(() => expect(skill.files!.tracker).toMatch(/Bolt,Analyst,https:\/\/b.co\/2,web,77,submitted,0/));
    await waitFor(() => expect(vault.files.has("career/jobs/bolt-analyst.md")).toBe(true));
  });

  it("moves a prepared posting when its mail arrives, in the note and in the tracker", async () => {
    useTracker();
    inbox.items = [{ id: "9", company: "Bolt", jobStatus: "applied", category: "job", confident: true, from: "Bolt", fromAddress: "a@b.co", subject: "Thanks for applying", snippet: "", receivedAt: "2026-12-20T17:00:00.000Z", url: "" }];
    render();
    await waitFor(() => expect(vault.files.get("career/jobs/bolt-analyst.md")).toContain("Thanks for applying"));
    await waitFor(() => expect(skill.files!.tracker).toContain("web,77,submitted"));
    expect([...vault.files.keys()].filter((p) => p.includes("bolt"))).toHaveLength(1);
  });

  it("runs a command in a new chat and links to the card it made", async () => {
    useTracker();
    render();
    await waitFor(() => expect(screen.getByRole("button", { name: "Search" })).toHaveAttribute("aria-disabled", "false"));
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(await screen.findByText("Found one.")).toBeInTheDocument();
    expect(skill.asked).toEqual(["/search"]);
    fireEvent.click(await screen.findByRole("button", { name: "Fern, Dev" }));
    expect(screen.getByRole("tab", { name: /Found/ })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(await screen.findByRole("button", { name: "Ask about this posting" }));
    fireEvent.click(screen.getByRole("button", { name: "Type the Tailor resume command" }));
    expect(screen.getByLabelText("Ask about your job hunt")).toHaveValue("/tailor ");
    fireEvent.click(screen.getByRole("button", { name: "Send to the chat" }));
    await waitFor(() => expect(skill.asked[1]).toMatch(/^\/tailor\n\nThe posting:\nFern, Dev \(score 91\)\nhttps:\/\/f.co\/1/));
  });

  it.each([["never", "Allow this time", true], ["never", "Not now", undefined], ["ask", null, undefined], ["always", null, undefined]] as const)("applies with the browser setting on %s, answer %s", async (browser, button, once) => {
    claude.browser = browser;
    useTracker();
    render();
    await waitFor(() => expect(screen.getByRole("button", { name: "Apply" })).toHaveAttribute("aria-disabled", "false"));
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    if (button) {
      expect(await screen.findByText("Apply needs the browser")).toBeInTheDocument();
      expect(skill.asked).toEqual([]);
      fireEvent.click(screen.getByRole("button", { name: button }));
    }
    expect(await screen.findByText("Found one.")).toBeInTheDocument();
    expect(skill.asked).toEqual(["/apply"]);
    expect(skill.once).toEqual([once]);
  });

  it("keeps a running search and the typed text while its card moves, shrinks and hides", async () => {
    skill.files = { dir: "C:/jobs", tracker: "date,company,role,url,source,score,status,furthest_round,resume,notes\n", preferences: "", companies: "", profile: "", resume: true };
    let finish = () => {};
    skill.hold = new Promise((resolve) => (finish = resolve));
    render();
    await waitFor(() => expect(screen.getByRole("button", { name: "Search" })).toHaveAttribute("aria-disabled", "false"));
    const before = skill.asked.length;
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    const box = await screen.findByLabelText("Ask about your job hunt");
    fireEvent.change(box, { target: { value: "half a thought" } });
    act(() => cardLayouts.place("jobs", { chat: { x: 1, y: 4, w: 1, h: 2 } }));
    expect(screen.getByLabelText("Ask about your job hunt")).toBe(box);
    act(() => cardLayouts.hide("jobs", "chat", {}));
    expect(voyageChat.running()).toBeTruthy();
    act(() => cardLayouts.show("jobs", "chat", {}));
    expect(screen.getByLabelText("Ask about your job hunt")).toHaveValue("half a thought");
    await act(async () => finish());
    expect(await screen.findByText("Found one.")).toBeInTheDocument();
    expect(skill.asked).toHaveLength(before + 1);
  });

  it("puts the cursor in a hidden chat that is asked for, and leaves a hidden list hidden when adding", async () => {
    vault.files.set("career/note.md", "hello");
    render();
    await screen.findByText("Track your first application");
    act(() => cardLayouts.hide("jobs", "chat", {}));
    act(() => voyageChat.attach("Acme, Dev"));
    await waitFor(() => expect(screen.getByLabelText("Ask about your job hunt")).toHaveFocus());
    act(() => cardLayouts.hide("jobs", "applications", {}));
    fireEvent.click(screen.getByRole("button", { name: "Add application" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Company"), { target: { value: "Acme" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add application" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect([...vault.files.values()].join()).toContain("Acme");
    expect(cardLayouts.get("jobs").hidden).toContain("applications");
  });

  it("opens the tab of a posting the tracker already holds when it is added by hand", async () => {
    skill.files = { dir: "C:/jobs", tracker: "date,company,role,url,source,score,status,furthest_round,resume,notes\n2026-12-01,Acme,Dev,,web,80,skipped,,,\n", preferences: "", companies: "", profile: "", resume: true };
    render();
    expect(await screen.findByRole("tab", { name: /^Skipped/ })).toHaveTextContent("Skipped1");
    fireEvent.click(screen.getByRole("button", { name: "Add application" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Company"), { target: { value: "Acme" } });
    fireEvent.change(within(dialog).getByLabelText("Role"), { target: { value: "Dev" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add application" }));
    await waitFor(() => expect(screen.getByRole("tab", { name: /^Skipped/ })).toHaveAttribute("aria-selected", "true"));
  });

  it("opens the tab of a posting the tracker holds as Found under Applied when it is added as applied", async () => {
    skill.files = { dir: "C:/jobs", tracker: "date,company,role,url,source,score,status,furthest_round,resume,notes\n2026-12-01,Acme,Dev,,web,80,found,,,\n", preferences: "", companies: "", profile: "", resume: true };
    render();
    expect(await screen.findByRole("tab", { name: /^Found/ })).toHaveTextContent("Found1");
    fireEvent.click(screen.getByRole("button", { name: "Add application" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Company"), { target: { value: "Acme" } });
    fireEvent.change(within(dialog).getByLabelText("Role"), { target: { value: "Dev" } });
    fireEvent.click(within(dialog).getByRole("combobox", { name: "Status" }));
    fireEvent.click(await screen.findByRole("option", { name: "Applied" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Add application" }));
    await waitFor(() => expect(screen.getByRole("tab", { name: /^Applied/ })).toHaveAttribute("aria-selected", "true"));
  });

  it("points to Settings while no job folder is known", async () => {
    vault.files.set("career/note.md", "hello");
    render();
    expect(await screen.findByText("Pick it in Settings, The Voyage")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send to the chat" })).toBeDisabled();
  });
});
