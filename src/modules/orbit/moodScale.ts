import { moodWord, type Mood, type MoodWord } from "@/lib/obsidian/dailyNote";

export const MOOD_COLORS = ["#653862", "#6f4588", "#7657af", "#786fca", "#7d89d9", "#85a2e6", "#92bbed", "#a7d2ee", "#cfe4ec", "#fef3de"];

export const moodColor = (mood: Mood) => MOOD_COLORS[mood - 1];

export const moodName = (mood: Mood, labels: Record<MoodWord, string>) => labels[moodWord(mood)];
