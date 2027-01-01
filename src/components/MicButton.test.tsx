import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { VOICE_LABEL, type VoicePhase } from "@/lib/ai/voice";
import { MicButton } from "./MicButton";

const voice = vi.hoisted(() => ({ phase: "off", toggle: vi.fn(), cancel: vi.fn() }));
vi.mock("@/lib/ai/voice", async (original) => ({ ...(await original<typeof import("@/lib/ai/voice")>()), useVoice: () => voice }));

it.each<VoicePhase>(["starting", "listening", "writing"])("stops on a click while %s", (phase) => {
  voice.phase = phase;
  voice.toggle.mockClear();
  render(<MicButton onText={() => {}} />, { wrapper: TooltipProvider });
  fireEvent.click(screen.getByRole("button", { name: VOICE_LABEL[phase] }));
  expect(voice.toggle).toHaveBeenCalledOnce();
});
