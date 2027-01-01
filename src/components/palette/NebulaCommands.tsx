import { fuzzyRank } from "@/lib/search/fuzzy";
import type { TabId } from "@/components/layout/Navigation";
import { CommandGroup } from "@/components/ui/command";
import { Sparkles } from "lucide-react";
import { useNebulaSearchIndex } from "@/hooks/useHarness";
import { savedPrompts, useSavedPrompts } from "@/lib/harness/savedPrompts";
import { harness, selectActiveChat } from "@/lib/harness/store";
import { searchChats } from "@/lib/harness/chatSearch";
import { ResultGroup, ResultItem } from "@/components/palette/parts";

type NebulaIndex = ReturnType<typeof useNebulaSearchIndex>;

export function NebulaResults({ index, query, onNavigate }: { index: NebulaIndex; query: string; onNavigate: (tab: TabId) => void }) {
  const matchedChats = searchChats(index.chats, index.messagesOf, query);
  const matchedProjects = query ? fuzzyRank(query, index.projects, (p) => `${p.name} ${p.path}`).slice(0, 3) : [];
  const projectName = (id: string) => index.projects.find((p) => p.id === id)?.name ?? "Project";
  const openChat = (chatId: string) => {
    harness.setActiveChat(chatId);
    onNavigate("nebula");
  };
  const openProject = (projectId: string) => {
    const latest = index.chats.filter((c) => c.projectId === projectId).sort((a, b) => b.updatedAt - a.updatedAt)[0];
    if (latest) openChat(latest.id);
    else onNavigate("nebula");
  };
  return (
    <>
      {matchedChats.length > 0 && (
        <ResultGroup heading="Nebula Chats">
          {matchedChats.map(({ chat, snippet }) => (
            <ResultItem key={chat.id} value={`nebula-chat-${chat.id}`} onSelect={() => openChat(chat.id)} icon={Sparkles} title={chat.title} detail={snippet ?? projectName(chat.projectId)} />
          ))}
        </ResultGroup>
      )}
      {matchedProjects.length > 0 && (
        <CommandGroup heading="Nebula Projects">
          {matchedProjects.map((p) => (
            <ResultItem key={p.id} value={`nebula-project-${p.id} ${p.name} ${p.path}`} onSelect={() => openProject(p.id)} icon={Sparkles} title={p.name} detail={p.path} />
          ))}
        </CommandGroup>
      )}
    </>
  );
}

/** Saved prompts for the active Nebula project. */
export function PromptCommands({ onNavigate }: { onNavigate: (tab: TabId) => void }) {
  useSavedPrompts();
  const activeProjectId = selectActiveChat(harness.getState())?.projectId;
  const projectPrompts = activeProjectId ? savedPrompts.forProject(activeProjectId) : [];
  if (projectPrompts.length === 0) return null;
  const insert = (body: string) => {
    savedPrompts.queueInsert(body);
    onNavigate("nebula");
  };
  return (
    <ResultGroup heading="Nebula Prompts">
      {projectPrompts.map((p) => (
        <ResultItem key={p.id} value={`nebula-prompt-${p.id} ${p.title}`} onSelect={() => insert(p.body)} icon={Sparkles} title={p.title} detail={p.body} />
      ))}
    </ResultGroup>
  );
}
