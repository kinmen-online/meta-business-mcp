import { describe, expect, it } from "vitest";
import { registry } from "../src/actions";
import { canUse, runAction } from "../src/kit";
import { bearerRole, roleForEmail } from "../src/access";
import { ctxFor, fakeGraph } from "./helpers/fixtures";

const writes = registry.filter((a) => a.kind === "write");
const reads = registry.filter((a) => a.kind === "read" && !a.minRole);

describe("RBAC derived from action kind", () => {
  it.each(writes.map((a) => [a.name] as const))("viewer cannot call write action %s", async (name) => {
    const fetchFn = fakeGraph({});
    const result = await runAction(registry, name, {}, ctxFor("viewer", fetchFn, { ALLOW_WRITES: "true" }));
    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("viewer and editor can use every read action", () => {
    for (const action of reads) {
      expect(canUse("viewer", action)).toBe(true);
      expect(canUse("editor", action)).toBe(true);
    }
  });

  it("only admin can use admin actions", () => {
    const health = registry.find((a) => a.name === "meta_health")!;
    expect(canUse("viewer", health)).toBe(false);
    expect(canUse("editor", health)).toBe(false);
    expect(canUse("admin", health)).toBe(true);
  });

  it("forbidden is checked before input validation so callers learn nothing about inputs", async () => {
    const result = await runAction(registry, "meta_health", { junk: 1 }, ctxFor("viewer"));
    expect(result).toMatchObject({ ok: false, code: "forbidden" });
  });
});

describe("identity to role", () => {
  const env = {
    ADMIN_EMAILS: "owner@example.com",
    EDITOR_EMAILS: "Staff@Example.com",
    VIEWER_EMAILS: "consultant@example.com",
  };

  it("maps configured emails case-insensitively and denies unknown emails", () => {
    expect(roleForEmail("owner@example.com", env)).toBe("admin");
    expect(roleForEmail("staff@example.com", env)).toBe("editor");
    expect(roleForEmail("consultant@example.com", env)).toBe("viewer");
    expect(roleForEmail("unknown@example.com", env)).toBeNull();
  });

  it("bearer key defaults to viewer and only accepts known roles", () => {
    expect(bearerRole({})).toBe("viewer");
    expect(bearerRole({ MCP_API_KEY_ROLE: "admin" })).toBe("admin");
    expect(bearerRole({ MCP_API_KEY_ROLE: "root" })).toBe("viewer");
  });
});
