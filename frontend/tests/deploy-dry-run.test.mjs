// 蔚 2026-11-29 P3-2'：dry-run 三场景 EXIT=0 契约——月度巡检可无 owner login/CLI 排练。
// 联动 P3-1'：run() 的 netlify 调用全覆盖 stub 后，exists/missing 主场景不再真跑
// netlify CLI 炸 Authentication（11-29 验真实录：exists=1/missing=1/list-fail=0）。
// PATH 收净到无 CLI 口径——证明「无凭证机器可排练」的本体。
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SCRIPT = join(ROOT, "scripts", "deploy-ready.mjs");

test("dry-run 三场景 EXIT=0 契约（exists/missing/list-fail，无 CLI 净 PATH）", () => {
  for (const scenario of ["exists", "missing", "list-fail"]) {
    const result = spawnSync(process.execPath, [SCRIPT], {
      encoding: "utf8",
      env: { ...process.env, DEPLOY_DRY_RUN: "1", DEPLOY_DRY_SCENARIO: scenario, PATH: "/usr/bin:/bin" },
      timeout: 30_000,
    });
    const output = `${result.stdout || ""}\n${result.stderr || ""}`;
    const tail = output.split("\n").slice(-5).join("\n");
    assert.equal(result.status, 0, `[${scenario}] EXIT=${result.status}——主场景链路中断\n${tail}`);
    assert.ok(output.includes("预演完成"), `[${scenario}] 结尾应为「预演完成」——预演未真部署不报全绿`);
    assert.ok(!output.includes("🎉"), `[${scenario}] 预演路径不得出现全绿🎉话术`);
  }
});


test("verify-live 探活 FAIL 形态——两项显式 SKIP + rss 404 环境分色（蔚 2026-12-11 N2/N3 契约锁）", async () => {
  // 合成服：首页 404（探活 FAIL）+ 无 rss——探针应输出两项 SKIP 与 rss [预演环境]
  const { createServer } = await import("node:http");
  const server = createServer((req, res) => {
    if (req.url === "/" || req.url === "/rss.xml") {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("not found");
      return;
    }
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("not found");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  // 蔚 2026-12-11 N2/N3 锁设计修正：异步 spawn（非 spawnSync）——同步 spawn 冻结
  // 父进程事件循环，同进程托管的合成服永远无法响应子进程的 fetch（微实验实锤：
  // 8s SIGTERM 零输出——死锁是测试设计不是脚本缺陷）
  const { spawn } = await import("node:child_process");
  const { fileURLToPath } = await import("node:url");
  const { dirname, join } = await import("node:path");
  const script = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "verify-live.mjs");
  const child = spawn(process.execPath, [script], {
    env: { ...process.env, LIVE_BASE: `http://127.0.0.1:${port}`, PATH: "/usr/bin:/bin" },
  });
  let output = "";
  child.stdout.on("data", (d) => { output += String(d); });
  child.stderr.on("data", (d) => { output += String(d); });
  const killer = setTimeout(() => child.kill("SIGKILL"), 30_000);
  await new Promise((resolve) => child.on("close", resolve));
  clearTimeout(killer);
  server.close();
  // N2：两项 SKIP 在场（探活 FAIL 不再静默）
  assert.match(output, /－ 首页品牌词 —— 探活 FAIL（HTTP 404）未执行/, "第 2 项应 SKIP 并注明探活 FAIL");
  assert.match(output, /－ canonical\/og:url —— 探活 FAIL（HTTP 404）未执行/, "第 5 项应 SKIP 并注明探活 FAIL");
  // N3：rss 404 分支带 [预演环境] 分色
  assert.match(output, /✗ rss\.xml \[预演环境\] —— HTTP 404/, "rss 404 应环境分色");
}, 60_000);
