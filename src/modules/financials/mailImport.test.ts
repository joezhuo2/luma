import { beforeEach, describe, expect, it, vi } from "vitest";

const askAi = vi.fn();
vi.mock("@/lib/ai/ai", async (orig) => ({ ...(await orig<typeof import("@/lib/ai/ai")>()), askAi: (...a: unknown[]) => askAi(...a) }));

import { VAULT_SETTINGS_KEY } from "@/lib/settings/vaultSettings";
import { aiCategories, learnedRule } from "./mailImport";

describe("learnedRule", () => {
  const tx = { name: "e-Transfer to FRED XU", categoryId: "", sourceId: "mail:g:1" };

  it("learns a rule when an imported transaction is recategorised", () => {
    expect(learnedRule(tx, "food", [])).toEqual({ keyword: "e-Transfer to FRED XU", categoryId: "food" });
    expect(learnedRule(tx, "food", [{ id: "r1", keyword: "e-transfer to fred xu", categoryId: "rent" }])).toEqual({ id: "r1", keyword: "e-transfer to fred xu", categoryId: "food" });
  });

  it("skips hand-added transactions, unchanged categories and existing rules", () => {
    expect(learnedRule({ ...tx, sourceId: null }, "food", [])).toBeNull();
    expect(learnedRule({ ...tx, categoryId: "food" }, "food", [])).toBeNull();
    expect(learnedRule(tx, "", [])).toBeNull();
    expect(learnedRule(tx, "food", [{ id: "r1", keyword: "E-Transfer to FRED XU", categoryId: "food" }])).toBeNull();
  });
});

describe("aiCategories", () => {
  const categories = [{ id: "food", name: "Food" }, { id: "rent", name: "Rent" }];

  beforeEach(() => {
    askAi.mockReset();
    localStorage.removeItem(VAULT_SETTINGS_KEY);
  });

  it("does nothing while the Vault AI provider is None", async () => {
    expect((await aiCategories(["TIM HORTONS"], categories)).size).toBe(0);
    expect(askAi).not.toHaveBeenCalled();
  });

  it("keeps only known category ids from the reply", async () => {
    const { vaultSettings } = await import("@/lib/settings/vaultSettings");
    vaultSettings.setAiProvider("claude");
    askAi.mockResolvedValue('{"TIM HORTONS": "food", "LANDLORD": "bogus", "X": null}');
    const result = await aiCategories(["TIM HORTONS", "LANDLORD", "X"], categories);
    expect([...result]).toEqual([["TIM HORTONS", "food"]]);
    vaultSettings.setAiProvider("none");
  });

  it("falls back to no categories when the AI call fails", async () => {
    const { vaultSettings } = await import("@/lib/settings/vaultSettings");
    vaultSettings.setAiProvider("claude");
    askAi.mockRejectedValue(new Error("down"));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await aiCategories(["TIM HORTONS"], categories)).size).toBe(0);
    vaultSettings.setAiProvider("none");
  });
});
