import { describe, expect, it } from "vitest";
import { handleRequest } from "../src/mcp";
import { env } from "./helpers/fixtures";

// Meta 切 Live 與 App Review 都要公開的隱私權政策與資料刪除說明網址；
// 每個自架的人部署後就有自己的這兩頁，不用另外架網站。
const get = (path: string, extra: Record<string, string> = {}) =>
  handleRequest(new Request(`https://w.example${path}`), { ...env, MCP_API_KEY: "", ...extra });

describe("public privacy and data deletion pages (for Meta app settings)", () => {
  it("serves /privacy without any key, as HTML, saying what is stored and what is not", async () => {
    const res = await get("/privacy");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    const html = await res.text();
    for (const s of ["audit", "webhook", "message text", "/data-deletion"]) expect(html).toContain(s);
  });

  // 讀留言與私訊的工具會把內容回給營運者接上的 AI 助理，政策要寫出來，不能說資料都留在 Cloudflare。
  it("discloses that tool results go to the AI assistant the operator connects", async () => {
    const html = await (await get("/privacy")).text();
    expect(html).toContain("AI assistant");
    expect(html).not.toContain("is not sold or shared with third parties");
  });

  it("serves /data-deletion with how to ask for deletion", async () => {
    const res = await get("/data-deletion");
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("delete");
  });

  it("shows the operator contact when set, escaped", async () => {
    const html = await (await get("/privacy", { PRIVACY_CONTACT: "<b>owner@example.com</b>" })).text();
    expect(html).toContain("&lt;b&gt;owner@example.com&lt;/b&gt;");
    expect(html).not.toContain("<b>owner@example.com</b>");
  });

  it("without a contact, tells the reader to use the Page instead of showing a blank", async () => {
    const html = await (await get("/data-deletion")).text();
    expect(html).toContain("Facebook Page");
  });

  it("does not leak configuration such as IDs or the Graph version", async () => {
    const html = await (await get("/privacy")).text();
    expect(html).not.toContain(env.FACEBOOK_PAGE_ID!);
    expect(html).not.toContain(env.INSTAGRAM_USER_ID!);
  });
});
