import yaml from "js-yaml";

export const note = (frontmatter: object, body = "") =>
  `---\n${yaml.dump(JSON.parse(JSON.stringify(frontmatter)), { lineWidth: -1 })}---\n${body}`;

const FRONTMATTER = /^---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/;

/** The frontmatter and the text after it. Throws on YAML it cannot parse. */
export function splitNote(raw: string): { data: Record<string, unknown>; body: string } {
  const text = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  const m = FRONTMATTER.exec(text);
  // CORE_SCHEMA keeps unquoted dates as strings so they are not rewritten as timestamps
  const data: unknown = (m && yaml.load(m[1] ?? "", { schema: yaml.CORE_SCHEMA })) ?? {};
  if (typeof data !== "object" || Array.isArray(data)) throw new Error("Frontmatter is not a mapping");
  return { data: data as Record<string, unknown>, body: m ? text.slice(m[0].length) : text };
}

// Rewrites only `fields`, keeping unknown keys and the body. Throws on YAML it cannot parse rather than replace it.
export function patchNote(raw: string, fields: object): string {
  const { data, body } = splitNote(raw);
  return note({ ...data, ...fields }, body);
}
