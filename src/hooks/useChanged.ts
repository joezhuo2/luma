import { useState } from "react";

export function useChanged(values: unknown): boolean {
  const now = JSON.stringify(values);
  const [initial] = useState(now);
  return now !== initial;
}
