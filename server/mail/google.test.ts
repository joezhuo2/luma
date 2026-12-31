import type { OAuth2Client } from "google-auth-library";
import { describe, expect, it, vi } from "vitest";
import { bodyText, htmlToText, listGmail } from "./google";

describe("listGmail", () => {
  it("follows every page of results and skips messages already cached", async () => {
    const request = vi.fn(async ({ url }: { url: string }) => {
      const { pathname, searchParams } = new URL(url);
      if (pathname.endsWith("/messages")) {
        return searchParams.get("pageToken") === "p2"
          ? { data: { messages: [{ id: "c" }] } }
          : { data: { messages: [{ id: "a" }, { id: "b" }], nextPageToken: "p2" } };
      }
      const id = pathname.split("/").pop()!;
      return { data: { id, internalDate: "1762992000000", payload: { headers: [{ name: "Subject", value: id }] } } };
    });

    const messages = await listGmail({ request } as unknown as OAuth2Client, "me@gmail.com", 0, new Set(["b"]));

    expect(messages.map((m) => m.messageId)).toEqual(["a", "c"]);
  });
});

describe("htmlToText", () => {
  it("drops styles and tags, and stays quick on broken HTML", () => {
    expect(htmlToText("<style>a{}</style><STYLE>b{}</style><p>Hi</p>5 < 6 &amp; ok")).toBe(" Hi\n5 < 6 & ok");
    const started = performance.now();
    for (const part of ["<style>", "<style></script>", "<", "<br", "<head", "</style"]) htmlToText(part.repeat(60_000));
    bodyText({ mimeType: "text/plain", body: { data: Buffer.from("<".repeat(240_000)).toString("base64url") } });
    expect(performance.now() - started).toBeLessThan(2000);
  });
});
