import { memo, useEffect, useState } from "react";
import { FolderPlus, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GlideEffect } from "@/components/crystal/GlideEffect";
import ChatView from "@/components/nebula/ChatView";
import DiffReview from "@/components/nebula/DiffReview";
import NebulaCli from "@/components/nebula/NebulaCli";
import NebulaSetupCard from "@/components/nebula/NebulaSetupCard";
import NebulaToolbar from "@/components/nebula/NebulaToolbar";
import NewProjectDialog from "@/components/nebula/NewProjectDialog";
import ProjectSidebar from "@/components/nebula/ProjectSidebar";
import { startHarnessSession, useActiveChatLoader, useHarness } from "@/hooks/useHarness";
import { useShortcut } from "@/hooks/useShortcut";
import { isDesktop } from "@/lib/native/platform";
import { candidates } from "@/lib/harness/modelRouter";
import { harness, selectActiveChat, selectProjectTokens } from "@/lib/harness/store";

const DiffReviewPane = memo(DiffReview);
const NebulaCliPane = memo(NebulaCli);

const VIEW_KEY = "luna-nebula-view";
type NebulaView = "chat" | "cli" | "codex";

function readView(): NebulaView {
  try {
    const saved = localStorage.getItem(VIEW_KEY);
    return saved === "cli" || saved === "codex" ? saved : "chat";
  } catch {
    return "chat";
  }
}

export default function NebulaPage() {
  const desktop = isDesktop();
  const state = useHarness();
  const [newProject, setNewProject] = useState(false);
  const [view, setView] = useState(readView);
  const pickView = (next: NebulaView) => {
    setView(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      // Storage blocked: the view still applies for this visit.
    }
  };
  const chat = selectActiveChat(state);
  useActiveChatLoader(chat?.id ?? null);
  useShortcut("nebula.newChat", () => {
    const projectId = chat?.projectId ?? state.projects[0]?.id;
    if (projectId) harness.createChat(projectId);
  }, desktop);
  useShortcut("nebula.newProject", () => setNewProject(true), desktop);

  useEffect(() => {
    startHarnessSession();
  }, []);

  if (!desktop) {
    return (
      <div className="max-w-3xl space-y-4">
        <header className="flex items-center gap-3 px-1">
          <Sparkles className="h-6 w-6 text-primary" />
          <div>
            <h2 className="text-2xl font-bold tracking-tight">The Nebula</h2>
            <p className="text-sm text-muted-foreground">The coding agent runs on this computer, so it is only available in the desktop app.</p>
          </div>
        </header>
      </div>
    );
  }

  const project = chat ? state.projects.find((p) => p.id === chat.projectId) : null;
  const runtime = chat ? state.runtime[chat.id] : undefined;
  const ready = state.hydrated && state.env?.runtimeInstalled && state.config;

  return (
    <div className="flex h-[calc(100vh-7rem)] min-h-[20rem] flex-col gap-3 md:h-[calc(100vh-4rem)]">
      <header className="flex items-center gap-3 px-1">
        <Sparkles className="h-6 w-6 text-[var(--nebula-c)] drop-shadow-[0_0_8px_var(--nebula-c)]" />
        <div>
          <h2 className="text-foreground text-2xl font-bold tracking-tight">The Nebula</h2>
          <p className="text-sm text-white/55">A coding agent for your project folders</p>
        </div>
        <GlideEffect className="nebula-segmented ml-auto" role="group" aria-label="Nebula view">
          <button type="button" data-active={view === "chat" || undefined} aria-pressed={view === "chat"} onClick={() => pickView("chat")}>
            Chat
          </button>
          <button type="button" data-active={view === "cli" || undefined} aria-pressed={view === "cli"} onClick={() => pickView("cli")}>
            Claude CLI
          </button>
          <button type="button" data-active={view === "codex" || undefined} aria-pressed={view === "codex"} onClick={() => pickView("codex")}>
            Codex CLI
          </button>
        </GlideEffect>
      </header>

      {view !== "chat" ? (
        <NebulaCliPane key={view} cli={view === "codex" ? "codex" : "claude"} projects={state.projects} />
      ) : !ready ? (
        <NebulaSetupCard />
      ) : (
        <div className="flex min-h-0 flex-1 gap-3">
          <ProjectSidebar />
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            {chat && project ? (
              <>
                <NebulaToolbar
                  chat={chat}
                  messages={runtime?.messages ?? []}
                  projectPath={project.path}
                  projectName={project.name}
                  running={Boolean(runtime?.running)}
                  chatTokens={runtime?.tokens ?? {}}
                  projectTokens={selectProjectTokens(state, project.id)}
                  allTime={state.allTime}
                  context={runtime?.context ?? null}
                  claudeModel={state.config!.claudeModel}
                  mediumChain={candidates("medium", state.config!).map((c) => c.label).join(" → ")}
                />
                <DiffReviewPane key={project.path} cwd={project.path} chatTitle={chat.title} running={Boolean(runtime?.running)} />
                <ChatView chat={chat} messages={runtime?.messages ?? []} running={Boolean(runtime?.running)} stopping={Boolean(runtime?.stopping)} loaded={Boolean(runtime?.loaded)} banner={runtime?.banner ?? null} />
              </>
            ) : (
              <div className="nebula-panel flex flex-1 flex-col items-center justify-center gap-3 text-center">
                <p className="text-foreground text-xl font-semibold">{state.projects.length ? "Pick a chat" : "Start with a project"}</p>
                <p className="max-w-sm text-sm text-white/55">
                  {state.projects.length ? "Choose a chat on the left, or start a new one from a project." : "Point the agent at an existing folder or create a new one."}
                </p>
                {!state.projects.length && (
                  <Button onClick={() => setNewProject(true)}>
                    <FolderPlus className="mr-2 h-4 w-4" />
                    New project
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
      <NewProjectDialog open={newProject} onOpenChange={setNewProject} />
    </div>
  );
}
