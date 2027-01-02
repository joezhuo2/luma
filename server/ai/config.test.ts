import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAiConfig, envSaved } from "./config";

let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "ai-config-"));
});

afterAll(async () => {
  await envSaved();
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe("ai config", () => {
  it("falls back to the defaults with an empty env", () => {
    expect(createAiConfig({}).status()).toEqual({
      claude: { configured: false, hasKey: false, subscription: false, browser: "never", browserApp: "chrome", vela: "", model: "claude-sonnet-5-6" },
      codex: { configured: true, model: "" },
      gemini: { configured: true, model: "" },
      nim: { configured: false, baseUrl: "https://integrate.api.nvidia.com/v1", model: "moonshotai/kimi-k3" },
      omniroute: { configured: true, hasKey: false, baseUrl: "http://localhost:20128/v1", model: "auto/coding" },
    });
  });

  it("seeds keys, URLs and models from env", () => {
    const ai = createAiConfig({
      ANTHROPIC_API_KEY: " sk-ant-1234567890 ",
      AI_CLAUDE_MODEL: "claude-opus-5-6",
      NVIDIA_API_KEY: "nvapi-1234567890",
      NVIDIA_BASE_URL: "https://nim.example/v1/",
      OMNIROUTE_MODEL: "auto/fast",
    });
    expect(ai.get("claude")).toMatchObject({ apiKey: "sk-ant-1234567890", model: "claude-opus-5-6" });
    expect(ai.status().nim).toEqual({ configured: true, baseUrl: "https://nim.example/v1", model: "moonshotai/kimi-k3" });
    expect(ai.status().omniroute.model).toBe("auto/fast");
    expect(ai.configured("claude")).toBe(true);
    expect(createAiConfig({}).configured("claude", "override-key")).toBe(true);
  });

  it.each([
    [{ claude: { apiKey: "sk-ant-x\nEVIL=1" } }],
    [{ nim: { baseUrl: "ftp://nim.example" } }],
    [{ nim: { baseUrl: "https://nim.example\nEVIL=1" } }],
    [{ nim: { model: "ok/model" }, omniroute: { model: "bad model" } }],
    [{ claude: "key" }],
    [{ claude: { subscription: "yes" } }],
  ])("rejects %j without applying anything", (patch) => {
    const ai = createAiConfig({});
    expect(() => ai.update(patch)).toThrow();
    expect(ai.status()).toEqual(createAiConfig({}).status());
  });

  it("applies a partial update, resets blanks to defaults and persists to .env.local", async () => {
    const ai = createAiConfig({}, dir);
    await ai.update({
      claude: { apiKey: "sk-ant-test-key-123", model: "claude-haiku-5-5" },
      omniroute: { baseUrl: "http://127.0.0.1:9000/v1/", model: "auto/coding" },
    });
    expect(ai.status().claude).toEqual({ configured: true, hasKey: true, subscription: false, browser: "never", browserApp: "chrome", vela: "", model: "claude-haiku-5-5" });
    expect(ai.status().omniroute.baseUrl).toBe("http://127.0.0.1:9000/v1");
    let env = await readFile(path.join(dir, ".env.local"), "utf-8");
    expect(env).toContain("ANTHROPIC_API_KEY=sk-ant-test-key-123");
    expect(env).toContain("OMNIROUTE_BASE_URL=http://127.0.0.1:9000/v1");

    await ai.update({ claude: { apiKey: null, model: "" }, omniroute: { baseUrl: "" } });
    expect(ai.status().claude).toEqual({ configured: false, hasKey: false, subscription: false, browser: "never", browserApp: "chrome", vela: "", model: "claude-sonnet-5-6" });
    expect(ai.status().omniroute.baseUrl).toBe("http://localhost:20128/v1");
    env = await readFile(path.join(dir, ".env.local"), "utf-8");
    expect(env).not.toContain("ANTHROPIC_API_KEY");
    expect(env).not.toContain("OMNIROUTE_BASE_URL");
  });

  it("remembers the Claude subscription and needs no key for it", async () => {
    const ai = createAiConfig({}, dir);
    await ai.update({ claude: { subscription: true } });
    expect(ai.status().claude).toMatchObject({ configured: true, hasKey: false, subscription: true });
    expect(await readFile(path.join(dir, ".env.local"), "utf-8")).toContain("AI_CLAUDE_SUBSCRIPTION=1");
    expect(createAiConfig({ AI_CLAUDE_SUBSCRIPTION: "1" }).configured("claude")).toBe(true);
    await ai.update({ claude: { browser: "ask" } });
    expect(ai.status().claude.browser).toBe("ask");
    expect(await readFile(path.join(dir, ".env.local"), "utf-8")).toContain("AI_CLAUDE_BROWSER=ask");
    expect(() => ai.update({ claude: { browser: "yes" } })).toThrow("browser must be one of");
    expect(createAiConfig({ AI_CLAUDE_BROWSER: "yes" }).status().claude.browser).toBe("never");
    await ai.update({ claude: { subscription: false } });
    expect(ai.configured("claude")).toBe(false);
    expect(await readFile(path.join(dir, ".env.local"), "utf-8")).not.toContain("AI_CLAUDE_SUBSCRIPTION");
  });
});
