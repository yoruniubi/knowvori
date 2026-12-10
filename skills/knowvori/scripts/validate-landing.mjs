#!/usr/bin/env node
/**
 * knowvori · validate-landing.mjs
 *
 * 检查落地页 index.html：它是一个「在线预览入口」，坏掉的话，
 * 第一次来的人看到的就是一片空白或一堆打不开的卡片。
 *
 * 用法：
 *   node validate-landing.mjs [--repo <仓库根>]
 *
 * 退出码：0 = 无 error；1 = 有 error
 *
 * 设计原则同 validate-lesson.mjs：只报能确定的问题（error），
 * 拿不准的降级为 warn —— 假警报会训练人忽略真警报。
 */

import fs from 'node:fs';
import path from 'node:path';

const C = {
  red: (s) => `\x1b[31m${s}\x1b[0m`,
  green: (s) => `\x1b[32m${s}\x1b[0m`,
  yellow: (s) => `\x1b[33m${s}\x1b[0m`,
  dim: (s) => `\x1b[2m${s}\x1b[0m`,
  bold: (s) => `\x1b[1m${s}\x1b[0m`,
};

const args = process.argv.slice(2);
const repoArg = args.indexOf('--repo');
const ROOT = repoArg >= 0 && args[repoArg + 1]
  ? path.resolve(args[repoArg + 1])
  : path.resolve(process.cwd());

const LANDING = path.join(ROOT, 'index.html');

let pass = 0, warn = 0, fail = 0;
const ok = (msg) => { pass++; console.log(`  ${C.green('PASS')} ${msg}`); };
const wa = (msg) => { warn++; console.log(`  ${C.yellow('WARN')} ${msg}`); };
const no = (msg) => { fail++; console.log(`  ${C.red('FAIL')} ${msg}`); };

/** URL 解码后再判断文件是否存在 —— 中文文件名会被写成 %E6%95%B0… */
function refExists(ref) {
  const bare = decodeURIComponent(ref.split('#')[0].split('?')[0]);
  if (!bare) return true;
  return fs.existsSync(path.join(ROOT, bare));
}

function main() {
  console.log(C.bold('\nknowvori · 落地页检查\n'));

  if (!fs.existsSync(LANDING)) {
    no('找不到 index.html（落地页缺失，在线预览会 404）');
    return;
  }
  const html = fs.readFileSync(LANDING, 'utf8');
  ok(`index.html 存在（${(Buffer.byteLength(html) / 1024).toFixed(1)} KB）`);

  /* 1. 首屏必须放真的课程，不是截图 —— 这是落地页存在的理由 */
  const iframe = html.match(/<iframe[^>]*src="([^"]+)"[^>]*>/);
  if (!iframe) {
    no('首屏没有 iframe：落地页存在的意义就是能直接试，不能只有截图');
  } else if (!refExists(iframe[1])) {
    no(`首屏 iframe 指向的文件不存在：${iframe[1]}`);
  } else {
    ok(`首屏内嵌真实课程：${decodeURIComponent(iframe[1])}`);
  }

  /* 2. 所有本地链接都要能打开 */
  const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
    .map((m) => m[1])
    .filter((r) => !r.startsWith('#') && !r.startsWith('http') && !r.startsWith('mailto:'));
  const dead = [...new Set(refs)].filter((r) => !refExists(r));
  if (dead.length) {
    dead.forEach((d) => no(`死链：${d}`));
  } else {
    ok(`${new Set(refs).size} 个本地链接全部指向真实文件`);
  }

  /* 3. 课程卡片数量要和各课程目录对得上（少一张就是少一门课没人知道） */
  const cards = (html.match(/class="card"/g) || []).length;
  const exDir = path.join(ROOT, 'skills/knowvori/examples');
  if (fs.existsSync(exDir)) {
    const lessons = fs.readdirSync(exDir).filter((f) => f.endsWith('.html'));
    const routeDir = path.join(exDir, 'route-5days');
    const hasRoute = fs.existsSync(path.join(routeDir, 'route.html'));
    const expected = lessons.length + (hasRoute ? 1 : 0);
    if (cards === expected) {
      ok(`课程卡片 ${cards} 张，与 examples 下 ${expected} 份课程一致`);
    } else if (cards < expected) {
      wa(`课程卡片 ${cards} 张，examples 下有 ${expected} 份课程 —— 可能有课没被展示`);
    } else {
      no(`课程卡片 ${cards} 张，但只有 ${expected} 份课程 —— 有多余卡片指向不存在的课`);
    }
  }

  /* 4. 不能有外部资源：落地页也要能离线开（GitHub Pages 挂了也能本地看） */
  const ext = [...html.matchAll(/<(?:script|img|iframe|link)[^>]+(?:src|href)="(https?:\/\/[^"]+)"/g)]
    .map((m) => m[1])
    .filter((u) => !u.includes('img.shields.io'));
  if (ext.length) {
    wa(`有 ${ext.length} 处外部资源（离线打开会缺东西）：${ext.slice(0, 3).join(', ')}`);
  } else {
    ok('零外部资源，断网双击也能打开');
  }

  /* 5. 深色模式：落地页和课程是同一个品牌，得一起变 */
  if (!/prefers-color-scheme/.test(html)) {
    wa('没有 prefers-color-scheme：深色模式下会突然亮一下');
  } else {
    ok('跟随系统深色模式');
  }

  /* 6. 窄屏：首屏 iframe + 长命令行最容易把页面撑宽 */
  if (!/max-width:\s*\d+px/.test(html) || !/@media/.test(html)) {
    no('没有响应式规则：手机上会横向滚动');
  } else {
    ok('有响应式断点');
  }

  /* 7. 别用裸 1fr 做单列 —— minmax(auto,1fr) 会被 nowrap 内容撑破 */
  const badFr = html.match(/grid-template-columns:\s*1fr\s*[;}]/g);
  if (badFr) {
    no(`grid-template-columns:1fr 会把轨道撑到 min-content；单列请写 minmax(0,1fr)（${badFr.length} 处）`);
  } else {
    ok('单列网格都用了 minmax(0,1fr)，不会被长内容撑破');
  }

  /* 8. 得有回仓库的路。指向 GitHub 渲染页而非本地 README.md ——
        本地 .md 在 Pages 上只会被当成纯文本下载，等于把读者带进死胡同。 */
  const readme = /github\.com\/yoruniubi\/knowvori/.test(html);
  const localMd = /href="README(?:\.en)?\.md"/.test(html);
  if (localMd) {
    wa('指向本地 README.md：在 GitHub Pages 上会显示成原始 Markdown，建议改成 GitHub 页面链接');
  } else if (readme) {
    ok('有回 GitHub README 的入口');
  } else {
    wa('没有指向 README 的入口，读者看完不知道下一步去哪');
  }

  console.log(
    `\n${C.bold('结果')}  ${C.green(pass + ' pass')}  ${C.yellow(warn + ' warn')}  ${C.red(fail + ' fail')}\n`
  );
  process.exitCode = fail > 0 ? 1 : 0;
}

main();
