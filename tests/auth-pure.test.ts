import { describe, expect, it } from "vitest";
import {
  cookieAccessBlocked,
  matchingMoodleSessionCookies,
  parsePastedSessionCookie,
  parseSessionContext,
  type MoodleSessionCookie,
} from "../src/auth.js";

describe("parsePastedSessionCookie", () => {
  it("parses a plain name=value pair", () => {
    const result = parsePastedSessionCookie("MoodleSession=abc123");
    expect(result).toEqual({ name: "MoodleSession", value: "abc123", source: "paste" });
  });

  it("parses a Cookie header with other cookies present", () => {
    const result = parsePastedSessionCookie("foo=bar; MoodleSessionXYZ=token99; baz=qux");
    expect(result).toEqual({ name: "MoodleSessionXYZ", value: "token99", source: "paste" });
  });

  it("treats a bare token (no equals sign) as the cookie value", () => {
    const result = parsePastedSessionCookie("baretoken");
    expect(result).not.toBeNull();
    expect(result?.value).toBe("baretoken");
  });

  it("returns null for input with no equals sign and embedded spaces", () => {
    const result = parsePastedSessionCookie("noequalssign with spaces");
    expect(result).toBeNull();
  });

  it("returns null for empty string", () => {
    expect(parsePastedSessionCookie("")).toBeNull();
  });

  it("returns null for whitespace-only string", () => {
    expect(parsePastedSessionCookie("   ")).toBeNull();
  });

  it("returns null for input containing = but no MoodleSession name", () => {
    // Has equals but no matching MoodleSession cookie name and contains spaces
    const result = parsePastedSessionCookie("foo=bar baz");
    expect(result).toBeNull();
  });
});

describe("matchingMoodleSessionCookies", () => {
  const baseUrl = "https://learn.example.com";

  function cookie(overrides: Partial<MoodleSessionCookie> & { value?: string }): MoodleSessionCookie {
    return {
      name: "MoodleSession",
      value: "v1",
      ...overrides,
    };
  }

  it("returns empty array when no cookies match the host", () => {
    const cookies = [cookie({ domain: "other.com" })];
    expect(matchingMoodleSessionCookies(cookies, baseUrl)).toHaveLength(0);
  });

  it("includes cookie with exact host domain", () => {
    const cookies = [cookie({ domain: "learn.example.com" })];
    const result = matchingMoodleSessionCookies(cookies, baseUrl);
    expect(result).toHaveLength(1);
  });

  it("includes cookie with parent-domain (dot-prefixed) domain", () => {
    const cookies = [cookie({ domain: ".example.com" })];
    const result = matchingMoodleSessionCookies(cookies, baseUrl);
    expect(result).toHaveLength(1);
  });

  it("ranks exact-host cookie before parent-domain cookie", () => {
    const exactHost = cookie({ domain: "learn.example.com", value: "exact" });
    const parentDomain = cookie({ domain: ".example.com", value: "parent" });
    const result = matchingMoodleSessionCookies([parentDomain, exactHost], baseUrl);
    expect(result[0]?.value).toBe("exact");
    expect(result[1]?.value).toBe("parent");
  });

  it("includes subdirectory-scoped cookie when base URL matches that subdirectory", () => {
    const subUrl = "https://example.com/moodle";
    const scoped = cookie({ domain: "example.com", path: "/moodle", value: "scoped" });
    const result = matchingMoodleSessionCookies([scoped], subUrl);
    expect(result).toHaveLength(1);
    expect(result[0]?.value).toBe("scoped");
  });

  it("excludes cookie scoped to a different subdirectory", () => {
    const subUrl = "https://example.com/moodle";
    const wrongPath = cookie({ domain: "example.com", path: "/other", value: "wrong" });
    const result = matchingMoodleSessionCookies([wrongPath], subUrl);
    expect(result).toHaveLength(0);
  });

  it("excludes cookies whose name does not start with MoodleSession", () => {
    const unrelated = { name: "PHPSESSID", value: "xyz", domain: "learn.example.com" };
    const result = matchingMoodleSessionCookies([unrelated], baseUrl);
    expect(result).toHaveLength(0);
  });

  it("excludes cookies with an empty value", () => {
    const empty = cookie({ domain: "learn.example.com", value: "" });
    const result = matchingMoodleSessionCookies([empty], baseUrl);
    expect(result).toHaveLength(0);
  });
});

describe("cookieHostRank (via matchingMoodleSessionCookies)", () => {
  // cookieHostRank is private; observable through matchingMoodleSessionCookies.

  it("non-matching domain produces no match (rank is null)", () => {
    const c: MoodleSessionCookie = { name: "MoodleSession", value: "v", domain: "unrelated.io" };
    const result = matchingMoodleSessionCookies([c], "https://learn.example.com");
    expect(result).toHaveLength(0);
  });

  it("undefined domain is treated as a low-priority match (rank 2)", () => {
    const c: MoodleSessionCookie = { name: "MoodleSession", value: "v" };
    const result = matchingMoodleSessionCookies([c], "https://learn.example.com");
    expect(result).toHaveLength(1);
  });
});

describe("cookieAccessBlocked", () => {
  it("returns false for an empty warnings array", () => {
    expect(cookieAccessBlocked([])).toBe(false);
  });

  it("returns false for unrelated warning strings", () => {
    expect(cookieAccessBlocked(["some other warning"])).toBe(false);
  });

  it("returns true when a warning contains EPERM", () => {
    expect(cookieAccessBlocked(["EPERM: operation not permitted"])).toBe(true);
  });

  it("returns true when a warning contains EACCES", () => {
    expect(cookieAccessBlocked(["EACCES: permission denied, open ..."])).toBe(true);
  });

  it("returns true when a warning contains the sqlite-unavailable message", () => {
    expect(cookieAccessBlocked(["No such built-in module: node:sqlite"])).toBe(true);
  });

  it("returns true when only one of several warnings matches", () => {
    expect(cookieAccessBlocked(["harmless", "EPERM: something"])).toBe(true);
  });
});

describe("parseSessionContext", () => {
  it("extracts sesskey and userid from JSON-style attributes", () => {
    const html = `<script>{"sesskey":"abc123","userid":42}</script>`;
    const result = parseSessionContext(html);
    expect(result).toEqual({ sesskey: "abc123", userid: 42 });
  });

  it("extracts sesskey from a hidden input element (name before value)", () => {
    const html = `<input name="sesskey" value="key99"/>`;
    const result = parseSessionContext(html);
    expect(result?.sesskey).toBe("key99");
  });

  it("extracts sesskey from a hidden input element (value before name)", () => {
    const html = `<input value="key88" name="sesskey"/>`;
    const result = parseSessionContext(html);
    expect(result?.sesskey).toBe("key88");
  });

  it("extracts userid from data-userid attribute", () => {
    const html = `<script>{"sesskey":"s1"}</script><div data-userid="7"></div>`;
    const result = parseSessionContext(html);
    expect(result).toEqual({ sesskey: "s1", userid: 7 });
  });

  it("defaults userid to 0 when no userid is present", () => {
    const html = `<script>{"sesskey":"onlykey"}</script>`;
    const result = parseSessionContext(html);
    expect(result).toEqual({ sesskey: "onlykey", userid: 0 });
  });

  it("returns null when no sesskey is present", () => {
    const html = `<html><body>no session here</body></html>`;
    expect(parseSessionContext(html)).toBeNull();
  });

  it("returns null for empty string", () => {
    expect(parseSessionContext("")).toBeNull();
  });

  it("decodes HTML entities in sesskey", () => {
    const html = `<script>{"sesskey":"a&amp;b"}</script>`;
    const result = parseSessionContext(html);
    expect(result?.sesskey).toBe("a&b");
  });
});
