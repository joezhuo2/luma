import { useContext, useEffect, useState, useRef } from "react";
import { Play, Pause, RotateCcw } from "lucide-react";
import { pomodoro } from "@/lib/pomodoro";
import { usePomodoro } from "@/hooks/usePomodoro";
import { useShortcut } from "@/hooks/useShortcut";
import { useTasks } from "@/contexts/AppContext";
import { appUi } from "@/lib/appUi";
import { topicPath } from "@/modules/observatory/model";
import { useObservatorySettings } from "@/modules/observatory/settings";
import { TopicNavigateContext, useObservatoryLinksEnabled, useTopicLinkIndex } from "@/modules/observatory/topicLinkIndex";
import PomodoroTask from "./PomodoroTask";
import { AmbientSoundSelect } from "./AmbientSound";

export default function PomodoroTimer() {
  // Timer state lives in a shared store so it survives leaving this page and
  // the desktop tray can start, pause, and reset it.
  const { workDuration, breakDuration, remaining: seconds, running, phase, task } = usePomodoro();
  const tasks = useTasks();
  const navigate = useContext(TopicNavigateContext);
  const { folder } = useObservatorySettings();
  const linksOn = useObservatoryLinksEnabled();
  const topicIndex = useTopicLinkIndex(linksOn);
  const wasRunning = useRef(running);

  // Starting focus on a task made by "Review task" opens that topic's review.
  useEffect(() => {
    const started = running && !wasRunning.current && phase === "focus";
    wasRunning.current = running;
    if (!started || !linksOn || !task || !navigate) return;
    const notePath = tasks.find((t) => t.id === task.id)?.notePath;
    const topic = topicIndex.tasks.get(task.id)?.find((t) => topicPath(folder, t.course, t.slug) === notePath);
    if (!topic) return;
    appUi.setObservatoryTarget({ code: topic.course, tab: "Topics", topic: topic.slug });
    navigate("observatory");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);
  const isBreak = phase === "break";
  const [editing, setEditing] = useState(false);
  const [editValue, setEditValue] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  useShortcut("engine.timerToggle", pomodoro.toggle);
  useShortcut("engine.timerReset", pomodoro.reset);

  const total = isBreak ? breakDuration : workDuration;
  const progress = (total - seconds) / total;
  const radius = 90;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - progress);

  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  const strokeColor = isBreak ? "hsl(160 84% 39%)" : "hsl(var(--primary))";

  const shownMinutes = String(mins);
  const handleTimeClick = () => {
    if (running) return;
    setEditValue(shownMinutes);
    setEditing(true);
    setTimeout(() => inputRef.current?.select(), 0);
  };

  const commitEdit = () => {
    const m = Number(editValue.trim());
    if (editValue.trim() !== shownMinutes && Number.isInteger(m) && m >= 1 && m <= 1439) pomodoro.setDuration(m * 60);
    setEditing(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") commitEdit();
    if (e.key === "Escape") setEditing(false);
  };

  return (
    <div className="glass-card p-5 flex flex-col items-center">
      <p className="text-xs text-muted-foreground uppercase tracking-widest mb-4">
        {isBreak ? "Break Time" : "Pomodoro"}
      </p>
      <div className="relative w-48 h-48">
        <svg className="w-full h-full -rotate-90" viewBox="0 0 200 200">
          <circle cx="100" cy="100" r={radius} fill="none" stroke="hsl(var(--muted))" strokeWidth="6" />
          <circle
            cx="100" cy="100" r={radius} fill="none"
            stroke={strokeColor} strokeWidth="6" strokeLinecap="round"
            strokeDasharray={circumference} strokeDashoffset={strokeDashoffset}
            className="transition-[stroke-dashoffset,stroke] duration-1000 ease-linear"
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          {editing ? (
            <input
              ref={inputRef}
              type="text"
              value={editValue}
              onChange={(e) => setEditValue(e.target.value)}
              onBlur={commitEdit}
              onKeyDown={handleKeyDown}
              className="w-28 text-center text-3xl font-bold tabular-nums bg-transparent border-b border-primary outline-none"
              inputMode="numeric"
              placeholder="min"
              maxLength={4}
            />
          ) : (
            <span
              className={`text-3xl font-bold tabular-nums ${!running ? "cursor-pointer hover:text-primary transition-colors" : ""}`}
              onClick={handleTimeClick}
              title={!running ? "Click to set minutes" : undefined}
            >
              {String(mins).padStart(2, "0")}:{String(secs).padStart(2, "0")}
            </span>
          )}
          <span className="text-[11px] text-muted-foreground mt-1">{isBreak ? "Relax" : "Focus"}</span>
        </div>
      </div>
      <div className="flex gap-3 mt-4">
        <button
          onClick={pomodoro.toggle}
          className="p-2.5 rounded-full bg-primary/15 hover:bg-primary/25 text-primary transition-colors"
        >
          {running ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
        </button>
        <button onClick={pomodoro.reset} aria-label={isBreak ? "Skip break" : "Reset"} className="p-2.5 rounded-full bg-secondary hover:bg-secondary/80 text-muted-foreground transition-colors">
          <RotateCcw className="w-4 h-4" />
        </button>
      </div>
      <AmbientSoundSelect />
      <PomodoroTask />
    </div>
  );
}
