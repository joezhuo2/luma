import ObservatoryFolderInput, {
  ObservatoryAiModel,
  ObservatoryAiProvider,
  ObservatoryAiThresholdSlider,
  ObservatoryChatCapInput,
  ObservatoryChatStoreSelect,
  ObservatoryDailyGoalInput,
  ObservatoryDeepSkyFolders,
  ObservatoryFlagSwitch,
  ObservatoryIdleInput,
  ObservatoryKeywordSortSwitch,
  ObservatoryNewPerDayInput,
  ObservatoryReminderTime,
  ObservatoryRetentionSlider,
} from "@/modules/observatory/ObservatorySettingsSection";
import { Row } from "@/components/views/settings/rows";

export function ObservatorySettings() {
  return (
    <>
      <Row title="Vault folder" description="The folder in your vault where topics are kept.">
        <ObservatoryFolderInput />
      </Row>
      <Row title="FSRS target retention" description="How likely you should be to remember a card when it comes due. Higher means more frequent reviews. Default 90%.">
        <ObservatoryRetentionSlider />
      </Row>
      <Row title="New cards per day per topic" description="How many questions you have not seen before each topic adds to the review queue per day. Default 10.">
        <ObservatoryNewPerDayInput />
      </Row>
      <Row title="Daily goal" description="Observations (a subtopic summary and its questions) to finish each day for the goal ring. Days roll over at 4 AM. Default 3.">
        <ObservatoryDailyGoalInput />
      </Row>
      <Row title="AI provider" description="Which AI the Observatory's AI features use. While None, they stay off and nothing is ever sent anywhere. Default None.">
        <ObservatoryAiProvider />
      </Row>
      <Row title="AI model" description="Blank uses the provider's default model from the AI section.">
        <ObservatoryAiModel />
      </Row>
      <Row title="Sort PDFs with AI" description="Ask the AI which topic a dropped PDF belongs to when the keywords cannot tell. Needs a provider. Default off.">
        <ObservatoryFlagSwitch flag="aiSort" label="Sort PDFs with AI" needsAi />
      </Row>
      <Row title="AI confidence threshold" description="How sure the AI must be before a PDF is filed without asking. Below it, the drop asks where it goes. Default 75%.">
        <ObservatoryAiThresholdSlider />
      </Row>
      <Row title="Draft subtopics and questions with AI" description="Suggest subtopic summaries and practice questions for you to review. Needs a provider. Default off.">
        <ObservatoryFlagSwitch flag="aiDraft" label="Draft subtopics and questions with AI" needsAi />
      </Row>
      <Row title="Read slides and unclear pages with AI" description="Send slide decks and pages the local reader cannot make out to the AI. Needs a provider. Default off.">
        <ObservatoryFlagSwitch flag="aiExtract" label="Read slides and unclear pages with AI" needsAi />
      </Row>
      <Row title="Ask the AI as soon as I box a region" description="In the reader, dragging a box over a page sends it to the AI at once. While off, the AI panel waits for your question. Needs a provider. Default off.">
        <ObservatoryFlagSwitch flag="aiCaptureAsk" label="Ask the AI as soon as I box a region" needsAi />
      </Row>
      <Row title="Ask about every topic" description="A full-page chat opened from the Observatory home that answers from all your topics. Each question sends a map of your files, short extracts from the pages that match the AI's searches, then the text or images of the pages it picks. Needs a provider. Default off.">
        <ObservatoryFlagSwitch flag="aiAskAll" label="Ask about every topic" needsAi />
      </Row>
      <Row title="Ask about a topic" description="An AI tab on each topic that answers from its PDFs and subtopic notes. Each question sends a map of them, short extracts from the pages that match the AI's searches, then the text or images of the pages it picks. Needs a provider. Default off.">
        <ObservatoryFlagSwitch flag="aiAskCourse" label="Ask about a topic" needsAi />
      </Row>
      <Row title="Keep a topic map" description="While it answers, the AI writes a short overview of each file it read to _map.md in the topic's folder. Later chats read that first instead of searching everything again. Needs a provider. Default on.">
        <ObservatoryFlagSwitch flag="aiTopicMap" label="Keep a topic map" needsAi />
      </Row>
      <Row title="Save AI chats in" description="Where the AI tab keeps its chats. Your Obsidian vault needs a connected vault. Default: the vault when one is connected, else app storage. Chats already saved stay where they are.">
        <ObservatoryChatStoreSelect />
      </Row>
      <Row title="Ask about the open PDF" description="In the reader, type a question without boxing a region and the AI answers from the open PDF. Each question sends a map of its chapters and page headings, then the text or images of the few pages the AI picks. Needs a provider. Default off.">
        <ObservatoryFlagSwitch flag="aiAskResource" label="Ask about the open PDF" needsAi />
      </Row>
      <Row title="Deep Sky: suggest from my projects" description="Suggest things to learn from the projects in the folders below. Needs a provider. Default off.">
        <ObservatoryFlagSwitch flag="deepSkyProjects" label="Deep Sky: suggest from my projects" needsAi />
      </Row>
      <Row title="Saved AI chats" description="How many reader chats are kept and reopened with their PDF, counted across every topic. The oldest go first, sooner if their images are large. Default 5.">
        <ObservatoryChatCapInput />
      </Row>
      <Row title="Deep Sky project folders" description="Vault folders to look at, separated by commas.">
        <ObservatoryDeepSkyFolders />
      </Row>
      <Row title="Deep Sky: random ideas" description="Suggest random topics worth exploring. Needs a provider. Default off.">
        <ObservatoryFlagSwitch flag="deepSkyRandom" label="Deep Sky: random ideas" needsAi />
      </Row>
      <Row title="Deep Sky on Home" description="Fill the Home widget with Deep Sky cards after the topic cards. Needs a provider. Default off.">
        <ObservatoryFlagSwitch flag="deepSkyFillHome" label="Deep Sky cards fill the Home widget" needsAi />
      </Row>
      <Row title="Sort PDFs by keywords" description="File a dropped PDF straight into the topic whose code or keywords it mentions. When off, every drop asks where it goes. Default on.">
        <ObservatoryKeywordSortSwitch />
      </Row>
      <Row title="Auto start focus: open a subtopic" description="Start the Pomodoro on a subtopic when you open it in the priority map. Default on.">
        <ObservatoryFlagSwitch flag="focusOnTopic" label="Auto start focus when opening a subtopic" />
      </Row>
      <Row title="Auto start focus: open a resource" description="Start the Pomodoro when you open a PDF in the reader. Default on.">
        <ObservatoryFlagSwitch flag="focusOnResource" label="Auto start focus when opening a resource" />
      </Row>
      <Row title="Auto start focus: first answer" description="Start the Pomodoro when you answer the first question of a review. Default on.">
        <ObservatoryFlagSwitch flag="focusOnAnswer" label="Auto start focus on the first answer" />
      </Row>
      <Row title="Ask before starting focus" description={'Show "Start focus on …?" first. When off, focus starts at once with an Undo toast. Default on.'}>
        <ObservatoryFlagSwitch flag="focusAsk" label="Ask before starting focus" />
      </Row>
      <Row title="Auto stop focus" description="Pause focus the Observatory started when you leave, close what started it, or stop studying. A Pomodoro you started yourself is never touched. Default on.">
        <ObservatoryFlagSwitch flag="focusAutoStop" label="Auto stop focus" />
      </Row>
      <Row title="Idle timeout" description="Minutes without study activity before auto stop pauses focus. Default 5.">
        <ObservatoryIdleInput />
      </Row>
      <Row title="Review reminder" description="A notification when cards are due, once a day at the time below. Follows Do Not Disturb. Default off.">
        <ObservatoryFlagSwitch flag="reminder" label="Review reminder" />
      </Row>
      <Row title="Reminder time" description="When the review reminder fires. Default 7:00 PM.">
        <ObservatoryReminderTime />
      </Row>
    </>
  );
}
