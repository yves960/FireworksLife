#!/usr/bin/env node
/**
 * verify-live —— 上线验收七项 checklist 脚本化（蔚 11-07 工单#2，AGENTS.md 口径）。
 *
 * 用法：LIVE_BASE=https://fireworkslife.netlify.app node scripts/verify-live.mjs
 * （本地预演：cd frontend && npx astro preview & LIVE_BASE=http://localhost:4321 …）
 * 七项：探活本域 / 首页含「鱼腹」/ rss 200+items≥12+本域（单行文件须正则计数）/
 *      sitemap 200 本域 / canonical+og:url 本域带尾斜杠 / 真 404 / 评论 API 无 clientId。
 * 退出码：0=全过；1=有 FAIL（SKIP 不计败——本地无 Netlify 函数属预期）。
 */
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const BASE = (process.env.LIVE_BASE || "https://fireworkslife.netlify.app").replace(/\/$/, "");
const DOMAIN = new URL(BASE).host;
// P3-1 修正：host 带端口（localhost:4399）——判本地环境要用 hostname（不带端口）
const HOSTNAME = new URL(BASE).hostname;
// 期望域与探活域解耦：本地预演时 LIVE_BASE=localhost 而产物 canonical 是构建域——
// SITE_EXPECTED 覆盖比较基准（默认同 BASE，线上直跑无需设置）
const EXPECT = (process.env.SITE_EXPECTED ?? BASE).replace(/\/$/, "");

// 蔚 2026-11-23 单1：本地预演 SITE_EXPECTED 断层——localhost 未设期望域时
// rss/canonical 两项必然环境性 FAIL（sitemap 防呆只护住了自己，误读陷阱挪了位置）。
// 修法 (c)：从页面 canonical 标签自动推导期望域，零配置预演即真比对；
// 推导失败回落修法 (a) 的醒目提示。
let expectOrigin = EXPECT;
if ((HOSTNAME === "localhost" || HOSTNAME === "127.0.0.1") && process.env.SITE_EXPECTED === undefined) {
  try {
    const probe = await fetch(`${BASE}/`);
    const html = await probe.text();
    const derived = html.match(/rel="canonical" href="([^"]+)"/)?.[1] ?? null;
    if (derived !== null) {
      expectOrigin = new URL(derived).origin.replace(/\/$/, "");
      console.log(`· 本地预演：期望域自动推导自页面 canonical → ${expectOrigin}（rss/canonical 按此比对）`);
    }
  } catch {
    /* 推导失败走下方提示 */
  }
  if (expectOrigin === EXPECT) {
    // 蔚 2026-12-11 N3：⚠ 文案与实际行为对齐——canonical 受 home 探活门控
    // （探活 FAIL 时 SKIP 非 FAIL），原「两项将环境性 FAIL」过度承诺
    console.log(`⚠ 本地预演未设 SITE_EXPECTED 且 canonical 推导失败——rss.xml 将环境性 FAIL（canonical 视首页可达性执行或 SKIP）。设 SITE_EXPECTED=<生产域> 可消除`);
  }
}
const EXPECT_FINAL = expectOrigin.replace(/\/$/, "");
// 蔚 2026-11-29 P3-3'：本地 + 无 SITE_EXPECTED + 推导未成——rss/canonical 的 FAIL
// 属预演环境（dev server 产物与生产 canonical 语义错位），非 build 回归
const LOCAL_UNDEIVED =
  (HOSTNAME === "localhost" || HOSTNAME === "127.0.0.1") &&
  process.env.SITE_EXPECTED === undefined &&
  expectOrigin === EXPECT;

const results = [];
let envFailCount = 0;
// 蔚 2026-12-05 P3-2''：计数与显示话术解耦——env 显式传参（此前 name.includes
// 耦合：重命名前缀即静默归零，分色退化回裸 ✗ 无告警）。前缀仍做显示，计数走 env
const record = (name, state, detail, env = false) => {
  results.push({ name, state, detail, env });
  if (state === "FAIL" && env) envFailCount += 1;
  console.log(`${state === "PASS" ? "✓" : state === "SKIP" ? "－" : "✗"} ${name}${detail ? ` —— ${detail}` : ""}`);
};

const fetchText = async (path) => {
  const resp = await fetch(`${BASE}${path}`, { redirect: "manual" });
  const text = await resp.text();
  return { resp, text };
};

try {
  // 1) 探活
  const home = await fetchText("/");
  if (home.resp.status !== 200) {
    record("探活", "FAIL", `HTTP ${home.resp.status}（未部署或被劫持；206B+404=空置）`);
  } else {
    record("探活", "PASS", `HTTP 200 (${DOMAIN})`);
  }

  // 2) 首页含「鱼腹」
  if (home.resp.status === 200) {
    record("首页品牌词", home.text.includes("鱼腹") ? "PASS" : "FAIL", "「鱼腹」在首页 HTML");
  } else {
    // 蔚 2026-12-11 N2：探活 FAIL 静默降级修复——record 成 SKIP，读者知道
    // 未执行（此前「2 PASS / 3 FAIL」藏两项）
    record("首页品牌词", "SKIP", `探活 FAIL（HTTP ${home.resp.status}）未执行`);
  }

  // 3) RSS：200 + items≥12 + 本域（单行文件——用正则计数，别信行数）
  const rss = await fetchText("/rss.xml");
  if (rss.resp.status !== 200) {
    // 蔚 2026-12-11 N3：404 分支补环境分色——本地未推导时 rss 缺失属预演
    // 环境（dev/合成服无 rss 产物）；线上 404=真回归（构建产物缺失）
    record(LOCAL_UNDEIVED ? "rss.xml [预演环境]" : "rss.xml", "FAIL", `HTTP ${rss.resp.status}`, LOCAL_UNDEIVED);
  } else {
    const items = (rss.text.match(/<item>/g) || []).length;
    const linkOk = rss.text.includes(`<link>${EXPECT_FINAL}/</link>`) || rss.text.includes(EXPECT_FINAL);
    const rssPass = items >= 12 && linkOk;
    record(rssPass ? "rss.xml" : LOCAL_UNDEIVED ? "rss.xml [预演环境]" : "rss.xml", rssPass ? "PASS" : "FAIL", `items=${items}（≥12）${linkOk ? "" : "，channel.link 非本域"}`, !rssPass && LOCAL_UNDEIVED);
  }

  // 4) sitemap 本域（蔚 2026-11-16 P3-1：astro dev 不产 sitemap——本地 404 属环境
  // 伪影，输出提示而非裸 FAIL，防止把 dev 预演误读成回归）
  const sitemap = await fetchText("/sitemap-index.xml");
  if (sitemap.resp.status === 404 && (HOSTNAME === "localhost" || HOSTNAME === "127.0.0.1")) {
    // 蔚 2026-11-23 单2：本地 404 ≠ 无条件 SKIP——astro preview 也走 localhost，
    // 若 dist 真丢了产物，恰好该抓的回归会被 SKIP 掉。盘上有（dev 场景）才 SKIP；
    // 盘上没有 = build 回归，FAIL。
    const distSitemap = existsSync(join(dirname(fileURLToPath(import.meta.url)), "../dist/sitemap-index.xml"));
    if (distSitemap) {
      record("sitemap", "SKIP", "404 + 本地 + dist 盘上有产物：astro dev 不产 sitemap——预演请用 `npx astro preview`");
    } else {
      record("sitemap", "FAIL", "404 + 本地 + dist 盘上无 sitemap-index.xml——build 回归（产物缺失），非环境伪影");
    }
  } else {
  const expectHost = new URL(EXPECT_FINAL).host;
  record("sitemap", sitemap.resp.status === 200 && sitemap.text.includes(expectHost) ? "PASS" : "FAIL", `HTTP ${sitemap.resp.status}${sitemap.text.includes(expectHost) ? "" : "，非本域"}`);
  }

  // 5) canonical + og:url 本域带尾斜杠
  if (home.resp.status === 200) {
    const canonical = home.text.match(/rel="canonical" href="([^"]+)"/)?.[1] ?? null;
    const ogUrl = home.text.match(/property="og:url" content="([^"]+)"/)?.[1] ?? null;
    const ok = (u) => u !== null && u === `${EXPECT_FINAL}/`;
    const canonicalPass = ok(canonical) && ok(ogUrl);
    record(canonicalPass ? "canonical/og:url" : LOCAL_UNDEIVED ? "canonical/og:url [预演环境]" : "canonical/og:url", canonicalPass ? "PASS" : "FAIL", `canonical=${canonical} og:url=${ogUrl}（期望 ${EXPECT_FINAL}/）`, !canonicalPass && LOCAL_UNDEIVED);
  } else {
    // 蔚 2026-12-11 N2：探活 FAIL 显式 SKIP（同第 2 项）——七项不再静默降级五项
    record("canonical/og:url", "SKIP", `探活 FAIL（HTTP ${home.resp.status}）未执行`);
  }

  // 6) 随机不存在路径 → 真 404（防 SPA 兜底复活）
  const ghost = await fetch(`${BASE}/zzz-not-a-page-${Date.now()}`);
  record("真 404", ghost.status === 404 ? "PASS" : "FAIL", `HTTP ${ghost.status}（期望 404，200=有兜底）`);

  // 7) 评论 API 无 clientId（Netlify 函数；本地 dev 经 vite 代理有 mock——收编实测）
  // 蔚 2026-12-05 P3-3''：本地有 mock 时改打真实 mock 路径实测无 clientId，预演
  // 覆盖 6/7 → 7/7（此前这环只能人工 curl 验）
  // 蔚 2026-12-11 N1：参数契约对齐——真实函数/前端/mock 全用 slug（path 是
  // 死参数：函数 searchParams.get('slug') 缺即 400，netlify.toml 无 /api 路由
  // 生产首探必 404——原双候选退化单候选，SKIP 误诊「未部署」实为「参数错」）
  const api = await fetch(`${BASE}/api/engagement?slug=verify-probe`);
  if (api.status === 404) {
    // 双候选：站内代理路径（vite proxy 配置存在的环境）→ 直连 mock 服
    // （npm run mock，MOCK_PORT 默认 4322——mock 自挂 /.netlify/functions/ 拟真
    // 路径，参数是 slug）。实测无 clientId，预演覆盖 6/7 → 7/7（收编人工 curl 环）
    const mockPort = process.env.MOCK_PORT ?? "4322";
    const candidates = [
      { url: `${BASE}/.netlify/functions/engagement?slug=verify-probe`, src: "站内代理" },
      { url: `http://localhost:${mockPort}/.netlify/functions/engagement?slug=verify-probe`, src: `直连 mock :${mockPort}` },
    ];
    let mockHit = null;
    let lastFail = "候选不可达";
    for (const candidate of candidates) {
      try {
        const probe = await fetch(candidate.url);
        if (probe.status === 200) {
          mockHit = { body: await probe.text(), src: candidate.src };
          break;
        }
        lastFail = probe.status === 400 ? "400 参数错" : `HTTP ${probe.status}（无函数）`;
      } catch {
        lastFail = "连接拒绝（无 mock 服）";
      }
    }
    if (mockHit !== null) {
      record("评论 API 无 clientId(mock)", mockHit.body.includes("clientId") ? "FAIL" : "PASS", `HTTP 200（${mockHit.src} 实测）${mockHit.body.includes("clientId") ? "，泄漏 clientId" : ""}`);
    } else {
      // 蔚 2026-12-11 N1：SKIP 文案按候选失败原因分流——400 参数错 / 无函数 /
      // 连接拒绝不再混作「未部署」
      record("评论 API 无 clientId", "SKIP", `函数未部署（首探 ${api.status}；候选末态 ${lastFail}）——部署后复查`);
    }
  } else {
    const body = await api.text();
    record("评论 API 无 clientId", body.includes("clientId") ? "FAIL" : "PASS", `HTTP ${api.status}${body.includes("clientId") ? "，泄漏 clientId" : ""}`);
  }
} catch (error) {
  record("网络可达性", "FAIL", String(error.cause?.code ?? error.message));
}

// 蔚 2026-12-05 P3-2''：自洽断言——前缀出现次数必须等于 envFailCount，
// 否则显示与计数已漂移（分色退化的显式告警，不再静默）
const prefixCount = results.filter((r) => r.name.includes("[预演环境]") && r.state === "FAIL").length;
if (prefixCount !== envFailCount) {
  console.error(`[verify-live] 自洽断言失败：前缀计数 ${prefixCount} ≠ envFailCount ${envFailCount}——显示与计数漂移，修 record 调用的 env 参数`);
  process.exitCode = 1;
}
const fails = results.filter((r) => r.state === "FAIL").length;
const skips = results.filter((r) => r.state === "SKIP").length;
const envNote =
  envFailCount > 0
    ? `（其中 ${envFailCount} 条 [预演环境]——设 SITE_EXPECTED=<生产域> 或用 npx astro preview 预演可消除）`
    : "";
console.log(`\nverify-live：${results.length - fails - skips} PASS / ${fails} FAIL / ${skips} SKIP（base=${BASE}）${envNote}`);
process.exit(fails > 0 ? 1 : 0);
