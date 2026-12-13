import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

export type Hit = { file: string; line: number; rule: string; match: string };

// 開發 repo 才有的案例材料與協作紀錄；公開版不帶。
export const PUBLIC_EXCLUDE = [
  "TUTORIAL-DRAFT.md",
  "CLAUDE.md",
  "docs/claude-code-collaboration.md",
  "release/denylist.local.txt",
  // 真實帳號測試紀錄、官方對照數字與 lead 過程紀錄：含案例名稱與真實數字，教學文章另外改寫成通用版。
  "docs/test-log.md",
  "docs/parity-results.md",
  "docs/process-lead.md",
];

export function isExcluded(file: string): boolean {
  return PUBLIC_EXCLUDE.includes(file);
}

// 測試假 ID 用重複數字或 179 開頭加一串 0，真實 Graph ID 不會長這樣。
function isFixtureId(id: string): boolean {
  return /^(\d)\1+$/.test(id) || /^1790{6,}\d{1,3}$/.test(id);
}

const RULES: { rule: string; re: RegExp; allow?: (m: string) => boolean }[] = [
  { rule: "graph_id", re: /\b\d{14,20}\b/g, allow: isFixtureId },
  { rule: "meta_token", re: /\bEAA[A-Za-z0-9]{30,}/g },
  { rule: "local_path", re: /(?:\/Users\/|\/home\/)[A-Za-z0-9._-]+|[A-Za-z]:\\Users\\[A-Za-z0-9._-]+/g },
  {
    rule: "secret_assignment",
    re: /\b[A-Z][A-Z0-9_]*(?:TOKEN|SECRET|KEY)\s*[=:]\s*["']?[A-Za-z0-9_.-]{16,}/g,
    allow: (m) => /replace|example|your|placeholder|test-|fake|x{6,}/i.test(m),
  },
  { rule: "email", re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, allow: (m) => /@example\.(com|org|net)$/i.test(m) },
];

export function scanText(file: string, text: string, denylist: string[]): Hit[] {
  const hits: Hit[] = [];
  const terms = denylist.map((t) => t.trim()).filter(Boolean);
  text.split("\n").forEach((content, i) => {
    for (const { rule, re, allow } of RULES) {
      for (const m of content.matchAll(re)) {
        if (!allow?.(m[0])) hits.push({ file, line: i + 1, rule, match: m[0] });
      }
    }
    const lower = content.toLowerCase();
    for (const term of terms) {
      const at = lower.indexOf(term.toLowerCase());
      if (at >= 0) hits.push({ file, line: i + 1, rule: "denylist", match: content.slice(at, at + term.length) });
    }
  });
  return hits;
}

// 這些檔名就算內容看起來乾淨也不能出現在公開版：本機設定、Wrangler 狀態、真實快照、資料庫匯出。
export function forbiddenFiles(files: string[]): string[] {
  return files.filter(
    (f) =>
      /(^|\/)\.dev\.vars(\.(?!example$)[^/]+)?$/.test(f) ||
      /(^|\/)\.env(\.[^/]+)?$/.test(f) ||
      /(^|\/)\.wrangler\//.test(f) ||
      (/official-snapshot[^/]*\.json$/.test(f) && !f.endsWith(".example.json")) ||
      /\.(sqlite|sqlite3|db)$/.test(f),
  );
}

// 報告會進終端機和 CI log；印出完整命中值等於把要擋的東西再洩漏一次。
export function formatHit(h: Hit): string {
  const m = h.match;
  const preview = m.length >= 10 ? `${m.slice(0, 4)}…${m.slice(-2)} ` : "";
  return `${h.file}:${h.line} ${h.rule} ${preview}<redacted:${m.length}>`;
}

export function rewriteDeployUrl(markdown: string, repo: string): string {
  if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(repo)) throw new Error(`--repo must be owner/name, got "${repo}"`);
  return markdown.replace(
    /(deploy\.workers\.cloudflare\.com\/\?url=)https:\/\/github\.com\/[^)\s]+/g,
    `$1https://github.com/${repo}`,
  );
}

function trackedFiles(root: string): string[] {
  return execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean);
}

function walk(dir: string, root = dir): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (name === "node_modules" || name === ".git") return [];
    return statSync(full).isDirectory() ? walk(full, root) : [relative(root, full)];
  });
}

function readDenylist(root: string): string[] {
  const p = join(root, "release/denylist.local.txt");
  return existsSync(p) ? readFileSync(p, "utf8").split("\n").filter((l) => l.trim() && !l.startsWith("#")) : [];
}

const SKIP_SCAN = new Set(["package-lock.json"]);
// 版權人姓名是刻意公開的，只有這裡可以出現 denylist 上的名字；其他規則照跑。
const DENYLIST_EXEMPT = new Set(["LICENSE"]);

export function scanTree(root: string, files: string[], denylist: string[]): Hit[] {
  return files
    .filter((f) => !SKIP_SCAN.has(f))
    .flatMap((f) => scanText(f, readFileSync(join(root, f), "utf8"), DENYLIST_EXEMPT.has(f) ? [] : denylist));
}

function main(argv: string[]): number {
  const root = process.cwd();
  const denylist = readDenylist(root);
  const out = argv[argv.indexOf("--export") + 1];
  let scanRoot = root;
  let files = trackedFiles(root).filter((f) => !isExcluded(f));
  if (argv.includes("--export")) {
    const repo = argv[argv.indexOf("--repo") + 1];
    if (!out || existsSync(out) || !argv.includes("--repo") || !repo) {
      console.error("usage: --export <new dir> --repo <owner/name of the public repo>");
      return 2;
    }
    for (const f of files) {
      mkdirSync(dirname(join(out, f)), { recursive: true });
      cpSync(join(root, f), join(out, f));
    }
    const readme = join(out, "README.md");
    writeFileSync(readme, rewriteDeployUrl(readFileSync(readme, "utf8"), repo));
    scanRoot = out;
    files = walk(out);
  }
  if (denylist.length === 0) console.warn("warning: release/denylist.local.txt is empty; only generic rules ran");
  const hits = [
    ...forbiddenFiles(files).map((file) => ({ file, line: 0, rule: "forbidden_file", match: file })),
    ...scanTree(scanRoot, files, denylist),
  ];
  for (const h of hits) console.log(formatHit(h));
  console.log(`${files.length} files scanned, ${hits.length} hits`);
  return hits.length ? 1 : 0;
}

if (import.meta.main) process.exit(main(process.argv.slice(2)));
