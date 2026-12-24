/**
 * The company someone typed, or "" when they only filled the box to get past
 * it. Without this, everyone who types "NA" lands in one company called "NA".
 */
export function companyName(typed: string | null | undefined): string {
  const name = (typed ?? "").trim();
  const bare = name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  return bare === "" || PLACEHOLDERS.has(bare) ? "" : name;
}

const PLACEHOLDERS = new Set(["na", "none", "no", "nil", "null", "nothing", "notapplicable", "nocompany", "x", "xx", "xxx"]);
