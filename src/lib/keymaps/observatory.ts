import type { KeymapAction } from "@/lib/settings/keymap";

export const OBSERVATORY_KEYS: KeymapAction[] = [
  { id: "observatory.newCourse", category: "observatory", title: "New topic", defaultKey: "KeyN" },
  { id: "observatory.review", category: "observatory", title: "Start review", defaultKey: "KeyR" },
  { id: "observatory.back", category: "observatory", title: "Back", defaultKey: "Backspace" },
  { id: "observatory.forward", category: "observatory", title: "Forward to what you went back from", defaultKey: "ArrowRight" },
  { id: "observatory.cycleTab", category: "observatory", title: "Cycle Overview, Subtopics, Resources and Grades", defaultKey: "KeyV" },
  { id: "observatory.editCourse", category: "observatory", title: "Edit topic", defaultKey: "KeyE" },
  { id: "observatory.archiveCourse", category: "observatory", title: "Archive or unarchive topic", defaultKey: "KeyA" },
  { id: "observatory.deleteCourse", category: "observatory", title: "Delete topic", defaultKey: "Delete" },
  { id: "observatory.processAll", category: "observatory", title: "Process or reprocess all PDFs", defaultKey: "KeyP" },
  { id: "observatory.fullScreen", category: "observatory", title: "Full screen or exit full screen in the reader", defaultKey: "KeyF" },
  { id: "observatory.zoomIn", category: "observatory", title: "Zoom in in the reader", defaultKey: "Equal" },
  { id: "observatory.zoomOut", category: "observatory", title: "Zoom out in the reader", defaultKey: "Minus" },
  { id: "observatory.reveal", category: "observatory", title: "Reveal the answer or next step, or continue", defaultKey: "Space" },
  { id: "observatory.grade1", category: "observatory", title: "Grade Again", defaultKey: "Digit1" },
  { id: "observatory.grade2", category: "observatory", title: "Grade Hard", defaultKey: "Digit2" },
  { id: "observatory.grade3", category: "observatory", title: "Grade Good", defaultKey: "Digit3" },
  { id: "observatory.grade4", category: "observatory", title: "Grade Easy", defaultKey: "Digit4" },
];
