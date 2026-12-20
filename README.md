# 池馆助手 · Pointhouse Helper

> 池馆（pointhouse.cn）课程任务的页面自动化用户脚本。自动读题、按题型作答、按题量停留、点页面上的提交按钮，并在提交前校验每道题是否真的选上。

![license](https://img.shields.io/badge/license-MIT-blue)
![version](https://img.shields.io/badge/version-0.8.0-green)
![platform](https://img.shields.io/badge/platform-Tampermonkey%20%7C%20Violentmonkey%20%7C%20ScriptCat-orange)

## 功能

- **自动识别章节任务**：从 `/courses/:courseId/contents/:contentId` 取当前章节的任务列表，也可在面板里手动选。
- **按题型作答**：
  - 单选 / 判断：按 `input[name="<题目id>"]` + `value="<选项下标或 T/F>"` 精确点击，不猜文字；
  - 多选：逐项点击；
  - 填空：从题干 `{{_}}[答案]` 里解析，按空位逐个写入，并触发 `input` / `change` 事件。
- **提交前校验**：每道题点完都会数点击次数，有题目点不上就**不提交**并提示，避免整张卷子 0 分。
- **停留计时**：`holdBase + 题数 × holdPerQ`，封顶 `holdMax`，默认 60s + 10s/题、最多 180s；可随时「停止」（停止不会提交）。
- **控制面板**：开始 / 停止 / 手动提交 / 诊断 / 折叠 / 拖拽，配置存 `localStorage`。

## 安装

1. 浏览器安装 [Tampermonkey](https://www.tampermonkey.net/)（Violentmonkey / ScriptCat 同样可用）。
2. 打开本仓库的 `pointhouse.user.js` 的 raw 地址，Tampermonkey 会弹出安装页：
   ```
   https://raw.githubusercontent.com/18776353193/pointhouse-helper/main/pointhouse.user.js
   ```
3. 登录 https://www.pointhouse.cn/ ，右下角出现「池馆助手」面板即安装成功。

> 发布到 GitHub 后，请把脚本头里的 `18776353193` 替换成你的 GitHub 用户名，`@updateURL` / `@downloadURL` 才能自动更新。
> 也可以直接下载 `pointhouse.user.js` 拖进 Tampermonkey 的「管理面板」。

## 使用

1. 打开一节课程内容页（URL 形如 `/courses/161/contents/8352`），等页面题目加载完。
2. 面板里确认「章节任务」下拉框选中的是这一节的题目任务（默认自动选第一个）。
3. 点「开始」：脚本会逐题作答 → 停留计时 → 点页面「提交」→ 读结果。
4. 每题只有一次提交机会，**建议第一次先拿一节不重要的内容试**。

## 工作原理

脚本只做两件事：读接口 + 点页面。

| 步骤 | 接口 / 动作 |
| --- | --- |
| 找登录态 | 从 `localStorage` / `sessionStorage` 里匹配 `eyJ...` 的 JWT，作为 `Authorization: Bearer` |
| 取章节任务 | `GET /api/user/course-contents/:contentId` → `courseTasks[]` |
| 取题 | `GET /api/course-tasks/:taskId/questions` |
| 答案解析 | `single_choice.answer.value` 是选项下标；`multiple_choices.answer.value` 是下标数组；填空从 `title` 的 `{{_}}[答案]` 取 |
| 提交 | 不调写接口，点页面上的「提交/交卷/保存并提交」按钮 |

## 配置

| 面板字段 | 默认 | 说明 |
| --- | --- | --- |
| 错误率 `errorRate` | 0.08 | 预留参数（当前版本未参与作答） |
| 停留基数 `holdBase` | 60 s | 每题量之外的固定停留 |
| 每题停留 `holdPerQ` | 10 s | 每道题增加的停留时间 |
| 停留上限 `holdMax` | 180 s | 单次提交前的最大停留 |

## 已知限制

- 提交按钮文案如果是「提交 / 交卷 / 保存并提交」以外的写法，需要改 `findSubmit()`。
- 题目 DOM 结构大改时，`radiosOf()` / `fillTargets()` 需要跟着改。
- 必须已登录；脚本不处理登录、验证码。
- 只在 Chromium 系浏览器 + 油猴环境测过。

## 开发

```bash
npm run check          # node --check pointhouse.user.js
npm run bump -- 0.9.0  # 同步 package.json 与脚本头 @version
git tag v0.9.0 && git push origin v0.9.0   # 触发 GitHub Release（见 .github/workflows/release.yml）
```

## 免责声明

本项目仅供个人学习与技术研究，使用者应自行承担使用风险，并遵守平台的服务条款与所在学校/机构的规定。作者不对使用后果负责。

## License

[MIT](./LICENSE)
