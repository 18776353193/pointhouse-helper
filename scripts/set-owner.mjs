#!/usr/bin/env node
// 一键替换仓库里的 OWNER 占位符（脚本头、README、LICENSE）
// 用法：npm run owner -- 你的GitHub用户名
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const owner = process.argv[2];

if (!owner || !/^[A-Za-z0-9-]+$/.test(owner)) {
  console.error("用法: npm run owner -- <GitHub用户名>");
  process.exit(1);
}

const targets = ["pointhouse.user.js", "README.md", "LICENSE"];
let n = 0;
for (const file of targets) {
  const p = path.join(root, file);
  const src = fs.readFileSync(p, "utf8");
  const out = src.split("OWNER").join(owner);
  if (out !== src) {
    fs.writeFileSync(p, out);
    n++;
  }
}
console.log(`已将 ${n} 个文件中的 OWNER 替换为 ${owner}`);
