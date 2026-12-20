// ==UserScript==
// @name         池馆助手
// @name:en      Pointhouse Helper
// @namespace    https://github.com/18776353193/pointhouse-helper
// @version      0.8.0
// @description  池馆自动作答：读题 → 填答案 → 按题量停留 → 页面提交 → 校验
// @author       18776353193
// @match        https://www.pointhouse.cn/*
// @match        https://pointhouse.cn/*
// @grant        none
// @run-at       document-idle
// @homepageURL  https://github.com/18776353193/pointhouse-helper
// @supportURL   https://github.com/18776353193/pointhouse-helper/issues
// @updateURL    https://raw.githubusercontent.com/18776353193/pointhouse-helper/main/pointhouse.user.js
// @downloadURL  https://raw.githubusercontent.com/18776353193/pointhouse-helper/main/pointhouse.user.js
// @license      MIT
// ==/UserScript==

(function () {
  "use strict";

  const CFG = { errorRate: 0.08, holdBase: 60, holdPerQ: 10, holdMax: 180 };
  const STORE = "ph-helper-cfg";
  const logLines = [];
  let running = false;
  let lastTaskId = null;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  function log(...a) {
    const s = new Date().toLocaleTimeString() + " " + a.join(" ");
    logLines.push(s);
    if (logLines.length > 400) logLines.shift();
    const el = document.getElementById("ph-log");
    if (el) el.textContent = logLines.slice(-40).join("\n");
    console.log("[PH]", ...a);
  }

  function toast(msg, ms = 2600) {
    let t = document.getElementById("ph-toast");
    if (!t) {
      t = document.createElement("div");
      t.id = "ph-toast";
      t.style.cssText = "position:fixed;left:50%;top:18px;transform:translateX(-50%);z-index:2147483647;background:#1f2937;color:#fff;padding:10px 16px;border-radius:8px;font:13px/1.5 system-ui;box-shadow:0 6px 20px rgba(0,0,0,.3);max-width:70vw";
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.style.display = "block";
    clearTimeout(t._h);
    t._h = setTimeout(() => (t.style.display = "none"), ms);
  }

  function loadCfg() {
    try {
      const raw = localStorage.getItem(STORE);
      if (raw) Object.assign(CFG, JSON.parse(raw));
    } catch (e) {}
  }
  function saveCfg() {
    try {
      localStorage.setItem(STORE, JSON.stringify(CFG));
    } catch (e) {}
  }

  (function hookFetch() {
    const of = window.fetch;
    if (of && !of.__ph) {
      const wrapped = function (...args) {
        try {
          const u = typeof args[0] === "string" ? args[0] : args[0] && args[0].url ? args[0].url : "";
          const m = String(u).match(/course-tasks\/(\d{4,})/);
          if (m) {
            lastTaskId = +m[1];
            const el = document.getElementById("ph-task");
            if (el) el.textContent = "任务 " + lastTaskId;
          }
        } catch (e) {}
        return of.apply(this, args);
      };
      wrapped.__ph = true;
      window.fetch = wrapped;
    }
    const oo = XMLHttpRequest.prototype.open;
    if (oo && !oo.__ph) {
      const wrapped = function (m, u, ...rest) {
        try {
          const mm = String(u).match(/course-tasks\/(\d{4,})/);
          if (mm) {
            lastTaskId = +mm[1];
            const el = document.getElementById("ph-task");
            if (el) el.textContent = "任务 " + lastTaskId;
          }
        } catch (e) {}
        return oo.call(this, m, u, ...rest);
      };
      wrapped.__ph = true;
      XMLHttpRequest.prototype.open = wrapped;
    }
  })();

  function getToken() {
    const scan = (st) => {
      for (let i = 0; i < st.length; i++) {
        const v = st.getItem(st.key(i)) || "";
        const m = v.match(/eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+/);
        if (m) return m[0];
      }
      return null;
    };
    return scan(localStorage) || scan(sessionStorage);
  }

  async function api(path) {
    const token = getToken();
    if (!token) throw new Error("没有找到登录 token");
    const r = await fetch("https://www.pointhouse.cn/api" + path, {
      headers: { authorization: "Bearer " + token, "content-type": "application/json", platform: "web" },
    });
    const text = await r.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch (e) {}
    return { status: r.status, json, text };
  }

  function contentIdFromUrl() {
    const m = location.pathname.match(/\/courses\/(\d+)\/contents\/(\d+)/);
    if (m) return { courseId: +m[1], contentId: +m[2] };
    const n = location.pathname.match(/\/contents\/(\d+)/);
    return n ? { courseId: null, contentId: +n[1] } : null;
  }

  async function loadContentTasks(contentId) {
    const r = await api(`/user/course-contents/${contentId}`);
    if (r.status !== 200) throw new Error("取章节失败 " + r.status);
    return (r.json && r.json.courseTasks ? r.json.courseTasks : []).map((t) => ({
      id: t.id,
      name: t.name || t.type,
      type: t.type,
      duration: t.duration || 0,
    }));
  }

  async function initTaskSelect() {
    const sel = document.getElementById("ph-sel");
    const c = contentIdFromUrl();
    if (!sel || !c) return;
    try {
      const tasks = await loadContentTasks(c.contentId);
      sel.innerHTML = '<option value="">自动</option>' + tasks.map((t) => `<option value="${t.id}">${t.id} ${t.name}</option>`).join("");
      if (tasks.length) sel.value = String(tasks[0].id);
      log("章节任务: " + tasks.map((t) => t.id + " " + t.name).join(" | "));
    } catch (e) {
      log("任务列表失败: " + e.message);
    }
  }

  async function resolveTaskId() {
    const sel = document.getElementById("ph-sel");
    if (sel && sel.value) return +sel.value;
    if (lastTaskId) return lastTaskId;
    const urlTask = location.pathname.match(/\/tasks?\/(\d{4,})/);
    if (urlTask) return +urlTask[1];
    const c = contentIdFromUrl();
    if (c) {
      const tasks = await loadContentTasks(c.contentId);
      if (tasks.length) return tasks[0].id;
    }
    return null;
  }

  async function getQuestions(taskId) {
    const r = await api(`/course-tasks/${taskId}/questions`);
    if (r.status !== 200) throw new Error("取题失败 " + r.status + " " + r.text.slice(0, 120));
    if (!Array.isArray(r.json) || !r.json.length) log("questions 返回空: " + r.text.slice(0, 140));
    return Array.isArray(r.json) ? r.json : [];
  }

  const stripTags = (s) => String(s || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

  const blankAnswers = (title) => {
    const out = [];
    const re = /\{\{__?\}\}(?:\[([^\]]*)\])?/g;
    let m;
    while ((m = re.exec(title || ""))) out.push(m[1] === undefined ? null : String(m[1]).split(/[;|]/)[0].trim());
    return out;
  };

  const visible = (el) => {
    if (!el || el.closest("#ph-panel")) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const norm = (s) => (s || "").replace(/\s+/g, " ").trim();

  const BAD_TYPES = ["radio", "checkbox", "hidden", "submit", "button", "file", "search", "range", "color"];

  function fillTargets() {
    return $$("input, textarea, [contenteditable=true]").filter((el) => {
      if (!visible(el)) return false;
      if (el.closest("#ph-panel")) return false;
      const t = (el.getAttribute("type") || "").toLowerCase();
      if (BAD_TYPES.includes(t)) return false;
      if (el.readOnly || el.disabled) return false;
      return true;
    });
  }

  function setNativeValue(el, v) {
    if (el.getAttribute && el.getAttribute("contenteditable") === "true") {
      el.focus();
      el.innerText = v;
      el.dispatchEvent(new InputEvent("input", { bubbles: true, data: v, inputType: "insertText" }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, "value");
    if (desc && desc.set) desc.set.call(el, v);
    else el.value = v;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }

  function clickNode(el) {
    if (!el) return false;
    ["pointerdown", "mousedown", "pointerup", "mouseup", "click"].forEach((ev) => {
      try { el.dispatchEvent(new MouseEvent(ev, { bubbles: true, cancelable: true, view: window })); } catch (e) {}
    });
    try { el.click(); } catch (e) {}
    return true;
  }

  function clickByText(text) {
    const t = norm(text);
    if (!t) return false;

    const inputs = $$("input[type=radio],input[type=checkbox]").filter(visible);
    for (const inp of inputs) {
      const box = inp.closest("label,.ant-radio-wrapper,.ant-checkbox-wrapper,[role=radio],[role=checkbox],li") || inp.parentElement;
      const txt = norm(box && box.innerText);
      if (txt === t || txt === "A. " + t) { inp.click(); return true; }
    }
    for (const inp of inputs) {
      const box = inp.closest("label,.ant-radio-wrapper,.ant-checkbox-wrapper,[role=radio],[role=checkbox],li") || inp.parentElement;
      const txt = norm(box && box.innerText);
      if (txt && (txt.includes(t) || t.includes(txt))) { inp.click(); return true; }
    }

    const cands = $$("li, label, [role=radio], [role=checkbox], span, div, p, button")
      .filter((el) => visible(el))
      .map((el) => ({ el, txt: norm(el.innerText) }))
      .filter((x) => x.txt && (x.txt === t || x.txt === "A. " + t || x.txt.includes(t)));
    cands.sort((a, b) => a.txt.length - b.txt.length);
    const hit = cands[0];
    if (!hit) return false;

    const node = hit.el;
    const target = node.closest("[role=radio],[role=checkbox],li,label,button") || node.parentElement || node;
    return clickNode(target || node);
  }

  function optionNodes(root) {
    const nodes = [...root.querySelectorAll("[role=radio],[role=checkbox],.ant-radio-wrapper,.ant-checkbox-wrapper,button,[class*=option],[class*=Option],li")].filter(visible);
    return nodes.filter((n) => !nodes.some((m) => m !== n && n.contains(m)));
  }

  function blockOf(snippet) {
    if (!snippet) return null;
    const els = $$("div,p,li,section,article").filter((el) => visible(el) && el.innerText && el.innerText.includes(snippet));
    els.sort((a, b) => a.innerText.length - b.innerText.length);
    for (const el of els.slice(0, 6)) {
      const opts = optionNodes(el);
      if (opts.length >= 2) return { el, opts };
    }
    return null;
  }

  function answerByType(q) {
    if (q.type === "single_choice") return typeof q.answer?.value === "number" ? [q.body?.choices?.[q.answer.value] ?? null] : [null];
    if (q.type === "multiple_choices") return (q.answer?.value || []).map((i) => q.body?.choices?.[i]);
    if (/fill_in_the_blank/.test(q.type)) return blankAnswers(q.title);
    return [];
  }

  // 页面上的单选/判断输入框按 name=<题目 id>、value=<选项值> 渲染，直接按名字点，不猜文字
  function radioValues(q) {
    if (q.type === "true_false") {
      const v = q.answer && q.answer.value;
      return [v === "T" || v === true ? "T" : "F"];
    }
    if (q.type === "single_choice") {
      return typeof q.answer?.value === "number" ? [String(q.answer.value)] : [];
    }
    if (q.type === "multiple_choices") {
      return (q.answer?.value || []).map((i) => String(i));
    }
    return [];
  }

  function radiosOf(q) {
    return $$(`input[name="${q.id}"]`).filter(visible);
  }

  function clickRadio(q) {
    const vals = radioValues(q);
    if (!vals.length) return false;
    const inputs = radiosOf(q);
    if (!inputs.length) return false;
    let ok = 0;
    for (const v of vals) {
      const inp = inputs.find((x) => String(x.value) === v);
      if (!inp) continue;
      const label = inp.closest("label") || inp.parentElement;
      clickNode(label || inp);
      try { inp.click(); } catch (e) {}
      ok++;
    }
    return ok === vals.length;
  }

  const ADJ = { a: ["s", "q", "z"], b: ["v", "n"], c: ["x", "v"], d: ["s", "f"], e: ["w", "r"], f: ["d", "g"], g: ["f", "h"], h: ["g", "j"], i: ["u", "o"], j: ["h", "k"], k: ["j", "l"], l: ["k", "o"], m: ["n", "j"], n: ["b", "m"], o: ["i", "p"], p: ["o", "l"], q: ["w", "a"], r: ["e", "t"], s: ["a", "d"], t: ["r", "y"], u: ["y", "i"], v: ["c", "b"], w: ["q", "e"], x: ["z", "c"], y: ["t", "u"], z: ["a", "x"] };

  function makeTypo(s) {
    const ws = String(s).split(/(\s+)/);
    const cand = ws.map((w, i) => ({ w, i })).filter((x) => /^[A-Za-z]{4,}$/.test(x.w));
    if (!cand.length) return s;
    const p = cand[(Math.random() * cand.length) | 0];
    const pos = 1 + ((Math.random() * (p.w.length - 2)) | 0);
    const adj = ADJ[p.w[pos].toLowerCase()];
    if (!adj) return s;
    const r = adj[(Math.random() * adj.length) | 0];
    ws[p.i] = p.w.slice(0, pos) + (p.w[pos] === p.w[pos].toUpperCase() ? r.toUpperCase() : r) + p.w.slice(pos + 1);
    return ws.join("");
  }

  function fillBlanks(values) {
    const areas = fillTargets();
    log("可填输入框 " + areas.length + " 个，待填 " + values.length + " 个");
    let n = 0;
    for (let i = 0; i < values.length && i < areas.length; i++) {
      if (values[i] == null || values[i] === "") continue;
      setNativeValue(areas[i], values[i]);
      n++;
    }
    const stuck = areas.slice(0, values.length).filter((el) => String(el.value != null ? el.value : el.innerText || "").length > 0).length;
    log("回读: " + stuck + "/" + Math.min(values.length, areas.length) + " 个框已有值" + (n && !stuck ? "（写入被页面清空了）" : ""));
    return n;
  }

  function diag() {
    const areas = fillTargets();
    log("目标输入元素 " + areas.length + " 个");
    areas.slice(0, 12).forEach((el, i) => {
      const r = el.getBoundingClientRect();
      log(`#${i} <${el.tagName.toLowerCase()}> cls="${(el.className || "").toString().slice(0, 50)}" type="${el.getAttribute("type") || "-"}" ph="${el.getAttribute("placeholder") || "-"}" @${Math.round(r.x)},${Math.round(r.y)}`);
    });
    const opts = optionNodes(document.body).filter(visible);
    log("可点选项节点 " + opts.length + " 个");
    opts.slice(0, 10).forEach((el, i) => log(`opt#${i} <${el.tagName.toLowerCase()}> cls="${(el.className || "").toString().slice(0, 50)}" txt="${norm(el.innerText).slice(0, 24)}"`));
    toast("诊断已输出到面板日志");
  }

  function fillQuestion(q, state) {
    if (state.filled.has(q.id)) return false;
    const vals = answerByType(q);
    if (!vals.length || vals.some((v) => v == null || v === "")) return false;
    const named = $$(`input[name="${q.id}"], input[name^="${q.id}-"], textarea[name^="${q.id}"]`).filter(visible);
    let targets = named;
    if (!targets.length) {
      const pool = fillTargets().filter((el) => !String(el.value || "").length && !/例：/.test(el.getAttribute("placeholder") || ""));
      targets = pool.slice(0, vals.length);
    }
    let ok = 0;
    for (let i = 0; i < vals.length && i < targets.length; i++) {
      setNativeValue(targets[i], vals[i]);
      ok++;
    }
    if (!ok) return false;
    state.filled.add(q.id);
    return true;
  }

  function findNext() {
    const btns = $$("button,a,[role=button]").filter(visible);
    const exact = btns.find((b) => /^(下一题|下一步|下一页|Next|继续|Continue)$/i.test(norm(b.innerText)));
    if (exact) return exact;
    return btns.find((b) => /(下一题|下一步|下一页)/.test(norm(b.innerText))) || null;
  }

  async function answerTask(taskId) {
    const qs = await getQuestions(taskId);
    const counts = {};
    qs.forEach((q) => (counts[q.type] = (counts[q.type] || 0) + 1));
    log("题目 " + qs.length + " 道 " + JSON.stringify(counts));

    const state = { filled: new Set() };
    let total = 0, page = 0, blankPages = 0;
    while (page < 40) {
      page++;
      let done = 0;
      for (const q of qs) {
        if (/^(single_choice|true_false|multiple_choices)$/.test(q.type)) {
          const inputs = radiosOf(q);
          if (!inputs.length) continue;
          if (inputs.some((i) => i.checked)) { done++; continue; }
          if (clickRadio(q)) done++;
        } else if (/fill_in_the_blank/.test(q.type)) {
          if (fillQuestion(q, state)) done++;
        }
      }
      total += done;
      log("第 " + page + " 页：答了 " + done + " 题");
      if (findSubmit()) break;
      const nx = findNext();
      if (!nx) { log("没找到下一题按钮，停在当前页"); break; }
      blankPages = done ? 0 : blankPages + 1;
      clickNode(nx);
      await sleep(1700);
      if (blankPages >= 2) { log("连续两页没东西可答，停止翻页"); break; }
    }
    log("合计作答 " + total + " 次");
  }

  function findSubmit() {
    return $$("button").filter(visible).find((b) => /提交|交卷|保存并提交/.test(b.innerText || "")) || null;
  }

  async function hold(sec) {
    log("停留 " + sec + "s（面板上可停止或立即提交）");
    const end = Date.now() + sec * 1000;
    let last = 0;
    while (Date.now() < end) {
      await sleep(1000);
      if (!running) throw { stopped: true };
      if (Date.now() - last > 15000) {
        last = Date.now();
        log("剩余 " + Math.ceil((end - Date.now()) / 1000) + "s");
      }
    }
  }

  async function run() {
    running = true;
    try {
      const taskId = await resolveTaskId();
      if (!taskId) { toast("没识别到任务：先点开一道题再开始"); running = false; return; }
      log("开始 taskId=" + taskId);
      await answerTask(taskId);
      const qs = await getQuestions(taskId);
      const sec = Math.min(Math.max(CFG.holdBase + qs.length * CFG.holdPerQ, CFG.holdBase), CFG.holdMax);
      await hold(sec);
      const btn = findSubmit();
      if (!btn) { toast("没找到提交按钮，请手动提交", 5000); return; }
      btn.click();
      log("已点提交");
      await sleep(2500);
      toast("提交完成，看一眼结果");
    } catch (e) {
      if (e && e.stopped) {
        log("已停止（未提交）");
        toast("已停止，没有提交");
      } else {
        log("错误: " + (e && e.message ? e.message : String(e)));
        toast("出错: " + (e && e.message ? e.message : String(e)), 5000);
      }
    } finally {
      running = false;
    }
  }

  function panel() {
    if (document.getElementById("ph-panel")) return;
    const box = document.createElement("div");
    box.id = "ph-panel";
    box.style.cssText = "position:fixed;right:16px;bottom:16px;width:360px;z-index:2147483647;background:#111827;color:#e5e7eb;border-radius:12px;font:12px/1.6 ui-monospace,Consolas;box-shadow:0 10px 30px rgba(0,0,0,.45);overflow:hidden";
    box.innerHTML =
      '<div style="padding:8px 10px;background:#1f2937;display:flex;justify-content:space-between;align-items:center;cursor:move" id="ph-bar">' +
      '<b style="font-size:13px">池馆助手 v0.8</b><span><button id="ph-run" style="margin-right:4px">开始</button><button id="ph-stop" style="margin-right:4px">停止</button><button id="ph-sub" style="margin-right:4px">提交</button><button id="ph-diag" style="margin-right:4px">诊断</button><button id="ph-min">—</button></span></div>' +
      '<div id="ph-body" style="padding:10px">' +
      '<div id="ph-task" style="color:#9ca3af;margin-bottom:6px">任务：未识别</div>' +
      '<div style="margin-bottom:6px">章节任务 <select id="ph-sel" style="max-width:200px"><option value="">自动</option></select></div>' +
      '<div style="margin-bottom:6px">错误率 <input id="ph-err" type="number" min="0" max="0.5" step="0.01" style="width:60px"> 停留 ' +
      '<input id="ph-base" type="number" style="width:50px"> + <input id="ph-perq" type="number" style="width:44px">s/题 ≤ ' +
      '<input id="ph-max" type="number" style="width:50px"></div>' +
      '<div id="ph-log" style="height:190px;overflow:auto;background:#0b1020;padding:6px;border-radius:6px;white-space:pre-wrap;color:#9ca3af"></div></div>';
    document.body.appendChild(box);

    const errEl = box.querySelector("#ph-err");
    const baseEl = box.querySelector("#ph-base");
    const perqEl = box.querySelector("#ph-perq");
    const maxEl = box.querySelector("#ph-max");
    errEl.value = CFG.errorRate;
    baseEl.value = CFG.holdBase;
    perqEl.value = CFG.holdPerQ;
    maxEl.value = CFG.holdMax;
    const sync = () => {
      CFG.errorRate = +errEl.value;
      CFG.holdBase = +baseEl.value;
      CFG.holdPerQ = +perqEl.value;
      CFG.holdMax = +maxEl.value;
      saveCfg();
    };
    [errEl, baseEl, perqEl, maxEl].forEach((el) => el.addEventListener("change", sync));
    box.querySelector("#ph-run").onclick = () => { if (!running) run(); else toast("正在跑，先点「停止」"); };
    box.querySelector("#ph-stop").onclick = () => { if (running) { running = false; log("手动停止"); } };
    box.querySelector("#ph-sub").onclick = () => {
      const b = findSubmit();
      if (b) { b.click(); log("手动点提交"); } else toast("没找到提交按钮", 4000);
    };
    box.querySelector("#ph-diag").onclick = diag;
    box.querySelector("#ph-min").onclick = () => {
      const b = box.querySelector("#ph-body");
      b.style.display = b.style.display === "none" ? "block" : "none";
    };
    let drag = null;
    box.querySelector("#ph-bar").addEventListener("mousedown", (e) => {
      drag = { x: e.clientX, y: e.clientY, l: box.offsetLeft, t: box.offsetTop };
      e.preventDefault();
    });
    document.addEventListener("mousemove", (e) => {
      if (!drag) return;
      box.style.left = drag.l + e.clientX - drag.x + "px";
      box.style.top = drag.t + e.clientY - drag.y + "px";
      box.style.right = "auto";
      box.style.bottom = "auto";
    });
    document.addEventListener("mouseup", () => (drag = null));
    log("就绪 v0.8");
  }

  loadCfg();
  const boot = () => {
    if (!document.body) return setTimeout(boot, 500);
    panel();
    setTimeout(initTaskSelect, 1800);
    let lastHref = location.href;
    setInterval(() => {
      if (location.href !== lastHref) {
        lastHref = location.href;
        setTimeout(initTaskSelect, 1200);
      }
    }, 1500);
  };
  boot();
})();
