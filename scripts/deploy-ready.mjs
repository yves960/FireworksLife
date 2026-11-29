#!/usr/bin/env node
/**
 * deploy-ready —— owner login 后的一键上线链（蔚 11-07 工单#3）。
 *
 * 串联：netlify status（登录检查）→ 建站/关联 fireworkslife → 首部署（--prod，
 * 走根目录 netlify.toml：cd frontend && build）→ frontend/scripts/verify-live 七项验收。
 * owner 唯一前置：终端跑一次 `netlify login`（30 秒）。本脚本任何一步失败即停，
 * 不半推半就。
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SITE_NAME = "fireworkslife";

// 蔚 2026-11-23 单3：dry-run 预演门——owner login 缺位期间也能端到端排练。
// DEPLOY_DRY_RUN=1 启用；DEPLOY_DRY_SCENARIO=exists|missing|list-fail 选场景
// （默认 exists）。argv 形状的坑一并入档：spawnSync 的 "sites:list" 是单个 argv。
const DRY_RUN = process.env.DEPLOY_DRY_RUN === "1";
const DRY_SCENARIO = process.env.DEPLOY_DRY_SCENARIO ?? "exists";
const netlifyStub = (args) => {
  console.log(`[dry-run] 将执行: netlify ${args.join(" ")}`);
  if (args[0] === "status") {
    console.log("[dry-run] 判定依据: 模拟已登录（无需 owner login / netlify CLI）");
    return { status: 0, stdout: "dry-run: logged in" };
  }
  if (args[0] === "sites:list") {
    if (DRY_SCENARIO === "list-fail") {
      console.log("[dry-run] 判定依据: 场景=list-fail → sites:list 模拟非零退出，回落试探式流程");
      return { status: 1, stdout: "" };
    }
    const sites = DRY_SCENARIO === "missing" ? [] : [{ name: SITE_NAME, ssl_url: `https://${SITE_NAME}.netlify.app` }];
    console.log(`[dry-run] 判定依据: 场景=${DRY_SCENARIO} → sites:list 返回 ${sites.length} 站（${SITE_NAME} ${sites.length ? "在列 → 关联分支" : "不在列 → 创建分支"}）`);
    return { status: 0, stdout: JSON.stringify(sites) };
  }
  console.log("[dry-run] 判定依据: 模拟成功（exit 0）——真实执行由 owner login 后的正式链接管");
  return { status: 0, stdout: "" };
};
const netlify = (args, opts = {}) =>
  DRY_RUN ? netlifyStub(args) : spawnSync("netlify", args, { encoding: "utf8", cwd: opts.cwd ?? ROOT });

const run = (title, command, args, opts = {}) => {
  console.log(`\n== ${title} ==\n$ ${command} ${args.join(" ")}`);
  // 蔚 2026-11-29 P3-1'：dry-run 时 netlify 命令一律走 stub——此前 link/sites:create
  // 经 run() 真 spawnSync 绕过 netlify() 包装，无凭证机器必炸 Authentication
  // required（exists/missing 主场景 EXIT=1 实测，唯一走通的兜底 create 恰好经包装）
  if (DRY_RUN && command === "netlify") {
    const stub = netlifyStub(args);
    if (stub.status !== 0) {
      console.error(`[deploy:ready] ✗ ${title} 失败（exit ${stub.status}）——链路终止`);
      process.exit(stub.status ?? 1);
    }
    return stub;
  }
  const result = spawnSync(command, args, { stdio: "inherit", cwd: opts.cwd ?? ROOT, env: process.env });
  if (result.status !== 0) {
    console.error(`[deploy:ready] ✗ ${title} 失败（exit ${result.status}）——链路终止，后续步骤未执行`);
    process.exit(result.status ?? 1);
  }
  return result;
};

// 0) 前置：netlify CLI 在不在（dry-run 跳过——预演不需要 CLI/login）
if (!DRY_RUN) {
  const which = spawnSync("which", ["netlify"], { encoding: "utf8" });
  if (which.status !== 0 || !which.stdout.trim()) {
    console.error("[deploy:ready] ✗ 未找到 netlify CLI——先 `npm install -g netlify-cli`，再 `netlify login`（owner 30 秒动作）");
    process.exit(1);
  }
}

// 1) 登录检查：status 未登录会非零退出
const status = netlify(["status"]);
if (status.status !== 0) {
  console.error("[deploy:ready] ✗ 未登录或未关联——owner 请先跑 `netlify login`（浏览器授权 30 秒），再重跑本命令");
  process.exit(1);
}
console.log("[deploy:ready] ✓ 已登录，开始建站/关联");

// 2) 存在性预判（蔚 2026-11-16 P2-1：原「先 create 失败再 link」试探式流程，owner
// 已建站未关联时两步失败输出混在一起难读——先 sites:list 判断再走明确分支）
const listed = netlify(["sites:list", "--json"]);
let siteExists = false;
if (listed.status === 0) {
  try {
    const sites = JSON.parse(listed.stdout);
    siteExists = Array.isArray(sites) && sites.some((s) => s?.name === SITE_NAME);
  } catch {
    console.log("[deploy:ready] · sites:list --json 解析失败，回落试探式流程");
  }
}
if (listed.status !== 0) {
  // list 不可用（网络/版本抖动）——保留旧兜底：先试建站，失败再关联
  const created = netlify(["sites:create", "--name", SITE_NAME]);
  if (created.status === 0) {
    console.log(`[deploy:ready] ✓ 站点 ${SITE_NAME}.netlify.app 已创建`);
  } else {
    run(`关联既有站点 ${SITE_NAME}`, "netlify", ["link", "--name", SITE_NAME]);
  }
} else if (siteExists) {
  console.log(`[deploy:ready] · sites:list 判定 ${SITE_NAME} 已存在 → 走关联分支`);
  run(`关联既有站点 ${SITE_NAME}`, "netlify", ["link", "--name", SITE_NAME]);
} else {
  run(`创建站点 ${SITE_NAME}`, "netlify", ["sites:create", "--name", SITE_NAME]);
}

// 3) 首部署（--prod；netlify.toml 在根目录，publish=frontend/dist）
if (DRY_RUN) {
  console.log("\n== 首部署 --prod ==\n[dry-run] 跳过真实部署——owner login 后正式链执行: netlify deploy --prod");
} else {
  run("首部署 --prod", "netlify", ["deploy", "--prod"]);
}

// 4) 七项验收（打线上）
const verify = join(ROOT, "frontend", "scripts", "verify-live.mjs");
if (!existsSync(verify)) {
  console.error("[deploy:ready] ✗ 找不到 frontend/scripts/verify-live.mjs");
  process.exit(1);
}
if (DRY_RUN) {
  console.log("[dry-run] 跳过线上七项验收——预演结束（四分支决策如上；正式链由 owner login 后接管）");
} else {
  run("上线七项验收 verify-live", process.execPath, [verify]);
}

if (DRY_RUN) {
  // 蔚 2026-11-29 P3-1'：预演未真部署/未跑线上验收——不报全绿
  console.log(`\n[deploy:ready] 预演完成（场景=${DRY_SCENARIO}）——决策轨迹如上；未执行真实部署与线上验收，全绿话术留正式链`);
} else {
  console.log(`\n[deploy:ready] 🎉 ${SITE_NAME}.netlify.app 上线全链完成（部署 + 验收全绿）`);
}
