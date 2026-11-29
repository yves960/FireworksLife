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
