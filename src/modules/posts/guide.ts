import { hasOwnFolder, siteNote, type SignalFolders } from "./folders";
import { PLATFORM_LABEL } from "./model";
import { INSTAGRAM, type Site } from "./reels/model";

export const siteName = (site: Site) => (site === INSTAGRAM ? "Instagram" : PLATFORM_LABEL[site]);

export const notesOf = (folders: SignalFolders, sites: readonly Site[], name: Parameters<typeof siteNote>[2]) => [...new Set(sites.map((site) => siteNote(folders, site, name)))].join(" and ");

const notesFor = (folders: SignalFolders, site: Site) =>
  hasOwnFolder(folders, site)
    ? `- ${siteName(site)}: ${siteNote(folders, site, "guide")} first, and then the notes it names. Without it, read ${siteNote(folders, site, "rules")}, ${siteNote(folders, site, "findings")} and ${siteNote(folders, site, "lessons")}.`
    : `- ${siteName(site)}: ${siteNote(folders, site, "lessons")}, with its Rules section first, and the user's other notes on what works there.`;

export const guideRule = (folders: SignalFolders, sites: readonly Site[], canAsk = false) =>
  [
    "How to write. Before you write or change the text of any post, reel, comment or response, read the notes of its site, unless you read them earlier in this chat, and follow them:",
    sites.map((site) => notesFor(folders, site)).join("\n"),
    `Then load the writing skills with the Skill tool, when your skill list has them: the skill for writing as the user${sites.includes("linkedin") ? ", and for a LinkedIn post also the skill for writing LinkedIn posts" : ""}. Where a skill and the notes disagree, the notes win. Check every text against both before you save it. ${
      canAsk
        ? "Where they say to show hooks or to ask, do it in your message and wait for the answer. When the user already chose or wants it done at once, save the card."
        : "Nobody can answer now, so where they say to ask the user, to list other hooks or to end with a reminder, decide yourself."
    }`,
  ].join("\n\n");

export const keepRule = (folders: SignalFolders, sites: readonly Site[]) =>
  [
    "What should last goes into the notes in the same turn, not only into your message: a correction by the user, a rule they agree to, and what a study or a look back shows.",
    sites
      .map((site) =>
        hasOwnFolder(folders, site)
          ? `- ${siteName(site)}: rules in ${siteNote(folders, site, "rules")}, what the numbers show in ${siteNote(folders, site, "findings")}, lessons from other people's posts in ${siteNote(folders, site, "studied")}, and ideas and tests in ${siteNote(folders, site, "queue")}.`
          : `- ${siteName(site)}: rules in the Rules section of ${siteNote(folders, site, "lessons")}.`,
      )
      .join("\n"),
    "Change the line that is there instead of adding a second one that says the same, and keep its evidence and its date. Change a rule only when the user said so or agreed. Say in one line what you changed.",
  ].join("\n\n");
