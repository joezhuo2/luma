import { Switch } from "@/components/ui/switch";
import { SkillUpdates } from "@/components/views/settings/SkillUpdates";
import { Row } from "@/components/views/settings/rows";
import { ProjectFolders } from "@/modules/posts/ProjectFolders";
import { InstagramName, ReelsFolder } from "@/modules/posts/reels/ReelSetup";
import { reelSettings, useReelSettings } from "@/modules/posts/reels/settings";
import { draftCount, MAX_DRAFTS, MAX_STUDY, studyCount, useDraftCount, useStudyCount } from "@/modules/posts/settings";
import { NumberInput } from "@/components/views/settings/inputs";

export function SignalSettings() {
  const drafts = useDraftCount();
  const studies = useStudyCount();
  const reels = useReelSettings();
  return (
    <>
      <Row title="Drafts at a time" description="How many posts or reel ideas the Draft button writes, up to 10.">
        <NumberInput value={drafts} min={1} max={MAX_DRAFTS} unit="posts" label="Drafts at a time" onCommit={draftCount.set} />
      </Row>
      <Row title="Posts per study" description="How many posts or reels the Study button looks for, up to 20. More take longer and use more of your plan.">
        <NumberInput value={studies} min={1} max={MAX_STUDY} unit="posts" label="Posts per study" onCommit={studyCount.set} />
      </Row>
      <Row title="Project folders" description="Run today may read the Markdown files in them, such as a changelog or results, and change nothing. For WSL, paste the \\wsl.localhost path.">
        <ProjectFolders />
      </Row>
      <Row title="Skills Claude follows" description="The writing and video skills from github.com/joezhuo2/skills. Update gets the newest ones and installs what is missing.">
        <SkillUpdates />
      </Row>
      <Row title="Reels folder" description="Every video in it becomes a card on the Instagram side, with its cover. Finished reels are saved there.">
        <ReelsFolder />
      </Row>
      <Row title="Instagram name" description="Sync reads the public page of this account: views, likes, comments and captions.">
        <InstagramName />
      </Row>
      <Row title="Let Claude film and render" description="Making a reel lets Claude run programs and change files on this computer without asking each time. It cannot post, push or open web pages while it does.">
        <Switch aria-label="Let Claude film and render" checked={reels.film} onCheckedChange={(film) => reelSettings.set({ film })} />
      </Row>
    </>
  );
}
