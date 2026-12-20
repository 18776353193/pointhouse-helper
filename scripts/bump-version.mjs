#!/usr/bin/env node
// 同步版本号：package.json + pointhouse.user.js 的 @version + CHANGELOG.md 顶部条目
// 用法：npm run bump -- 0.9.0
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const version = process.argv[2];

if (!version || !/^\d+\.\d+\.\d+$/.test(version)) {
  console.error("用法: npm run bump -- <x.y.z>");
  process.exit(1);
}

const pkgPath = path.join(root, "package.json");
const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
pkg.version = version;
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n");

const userId = "pointhouse.user.js";
const script = fs.readFileSync(path.join(root, userId), "utf8");
fs.writeFileSync(path.join(root, userId), script.replace(/(\/\/\s*@version\s+)\S+/, `$1${version}`));

const changelogPath = path.join(root, "CHANGELOG.md");
const today = new Date().toISOString().slice(0, 10);
const changelog = fs.readFileSync(changelogPath, "utf8");
if (!changelog.includes(`## ${version}`)) {
  const entry = `## ${version} - ${today}\n\n- TODO\n\n`;
  const marker = "## 0.8.0";
  const at = changelog.indexOf(marker);
  fs.writeFileSync(changelogPath, at >= 0 ? changelog.slice(0, at) + entry + changelog.slice(at) : changelog + "\n" + entry);
  console.log(`已插入 CHANGELOG 条目 ## ${version}，记得补写内容`);
}

console.log(`版本已更新为 ${version}（package.json + userscript 头）`);
