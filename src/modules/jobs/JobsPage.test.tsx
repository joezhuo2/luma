import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render as rtlRender, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ApiError } from "@/lib/apiRequest";
import { splitNote } from "@/lib/frontmatter";

const vault = vi.hoisted(() => ({ files: new Map<string, string>(), state: "ok" as "ok" | "loading" | "missing" | "broken" }));
const inbox = vi.hoisted(() => ({ items: undefined as object[] | undefined }));

vi.mock("@/components/MicButton", () => ({ MicButton: () => null }));
vi.mock("@/hooks/useMail", () => ({ useMailStatus: () => ({ data: undefined }), useMailDigest: () => ({ data: inbox.items && { items: inbox.items } }) }));
vi.mock("@/hooks/useVault", async (original) => {
  const real = await original<typeof import("@/hooks/useVault")>();
  const { buildNote } = await import("@/lib/vaultCore");
  const { parseFrontmatter } = await import("@/lib/vaultNative");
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
vi.mock("@/lib/noteFiles", async (original) => {
  const real = await original<typeof import("@/lib/noteFiles")>();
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

import JobsPage from "./JobsPage";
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
  localStorage.clear();
  vault.files.clear();
  vault.state = "ok";
  inbox.items = undefined;
  _resetMailUpdates();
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
    expect(localStorage.getItem("luma-jobs-form:new")).toContain("Acme");
    fireEvent.click(within(dialog).getByRole("button", { name: "Add application" }));
    expect(await screen.findByRole("region", { name: "Applications" })).toHaveTextContent("Acme");
    expect(vault.files.has("career/jobs/acme.md")).toBe(true);
    expect(localStorage.getItem("luma-jobs-form:new")).toBeNull();
  });

  it("logs a call as written when no AI is picked", async () => {
    vault.files.set("Jobs/acme.md", "---\ntype: job\ncompany: Acme\nstatus: talking\nmine: 1\n---\nKeep me\n");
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
    await waitFor(() => expect(JSON.parse(localStorage.getItem("luma-jobs-dismissed")!)).toEqual(["1", "2"]));

    first.unmount();
    _resetMailUpdates();
    const before = new Map(vault.files);
    render();
    expect(await screen.findByText("Which role is this about?")).toBeInTheDocument();
    expect(vault.files).toEqual(before);
  });
});
