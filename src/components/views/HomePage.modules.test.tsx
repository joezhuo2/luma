import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import HomePage from "./HomePage";
import type { CardDef } from "@/components/cards/card";
import { INSTALLED_MODULES_KEY, installedModules } from "@/lib/settings/installedModules";
import type { TabId } from "@/modules/registry";

vi.mock("@/components/cards/CardControls", () => ({ CardControls: () => null }));
vi.mock("@/components/cards/PresetMenu", () => ({ PresetMenu: () => null }));
vi.mock("@/components/cards/CardGrid", () => ({
  CardGrid: ({ cards }: { cards: CardDef[] }) => (
    <div>{cards.map((card) => <div key={card.id} data-testid={card.id}>{card.label}</div>)}</div>
  ),
}));

vi.mock("./HomeSpaces", () => ({
  NebulaSpace: () => null,
  PortalSpace: () => null,
  ArcadeSpace: () => null,
}));

const mappings: [string, TabId][] = [
  ["clock", "orbit"],
  ["weather", "weather"],
  ["vault", "financials"],
  ["engine", "tasks"],
  ["horizon", "calendar"],
  ["mail", "mail"],
  ["ledger", "trades"],
  ["voyage", "jobs"],
  ["signal", "posts"],
  ["observatory", "observatory"],
  ["archive", "archive"],
  ["nebula", "nebula"],
  ["portal", "portal"],
  ["arcade", "fun"],
];

beforeEach(() => {
  localStorage.clear();
  installedModules._reset();
});

describe("HomePage modules", () => {
  it("shows every widget when all modules are installed", () => {
    render(<HomePage />);
    for (const [id] of mappings) expect(screen.getByTestId(id)).toBeInTheDocument();
    expect(screen.queryByTestId("terminal")).not.toBeInTheDocument();
  });

  it.each(mappings)("updates the %s widget when %s is uninstalled and reinstalled", (id, module) => {
    render(<HomePage />);

    act(() => installedModules.uninstall(module));
    expect(screen.queryByTestId(id)).not.toBeInTheDocument();
    for (const [otherId] of mappings) {
      if (otherId !== id) expect(screen.getByTestId(otherId)).toBeInTheDocument();
    }

    act(() => installedModules.install(module));
    expect(screen.getByTestId(id)).toBeInTheDocument();
  });

  it("hides modules already uninstalled in storage", () => {
    localStorage.setItem(INSTALLED_MODULES_KEY, JSON.stringify({ uninstalled: mappings.map(([, module]) => module) }));
    installedModules._reset();

    render(<HomePage />);
    for (const [id] of mappings) expect(screen.queryByTestId(id)).not.toBeInTheDocument();
  });
});
