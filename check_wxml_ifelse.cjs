/**
 * WXML 结构检查：标签配平 + wx:if / wx:elif / wx:else 邻接性
 *
 * wx:else 必须紧跟在同级的前一个 wx:if / wx:elif 之后；
 * 中间插入任何节点都会导致小程序编译期报错或分支失效。
 *
 * 用法：node check_wxml_ifelse.cjs
 */
const fs = require("fs");
const path = require("path");

const VOID = new Set([
  "image", "input", "icon", "progress", "switch", "slider", "audio",
  "video", "camera", "live-player", "live-pusher", "open-data", "import"
]);

/** 去掉注释，避免注释里的标签干扰配平判断 */
function stripComments(content) {
  return content.replace(/<!--[\s\S]*?-->/g, "");
}

const TAG_RE = /<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g;

/**
 * 解析出节点树（只关心标签名与 wx:if / wx:elif / wx:else 指令）
 */
function parse(content) {
  const root = { name: "#root", children: [], attrs: "" };
  const stack = [root];
  let m;
  TAG_RE.lastIndex = 0;
  while ((m = TAG_RE.exec(content))) {
    const closing = m[1] === "/";
    const name = m[2];
    const attrs = m[3] || "";
    const selfClose = m[4] === "/";
    if (closing) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const node = { name, attrs, children: [] };
    stack[stack.length - 1].children.push(node);
    if (!selfClose && !VOID.has(name)) stack.push(node);
  }
  return root;
}

/** 取指令类型 */
function directive(node) {
  const a = node.attrs;
  if (/\bwx:else\b/.test(a)) return "else";
  if (/\bwx:elif\b/.test(a)) return "elif";
  if (/\bwx:if\b/.test(a)) return "if";
  return "";
}

let problems = 0;
let files = 0;

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else if (entry.name.endsWith(".wxml")) out.push(p);
  }
  return out;
}

function check(file) {
  const raw = fs.readFileSync(file, "utf8");
  const content = stripComments(raw);

  /* ---- 1. 标签配平 ---- */
  const stack = [];
  let mismatch = null;
  TAG_RE.lastIndex = 0;
  let m;
  while ((m = TAG_RE.exec(content))) {
    const rawTag = m[0];
    const name = m[2];
    const selfClose = m[4] === "/";
    if (m[1] === "/") {
      const top = stack.pop();
      if (top !== name) {
        mismatch = `期望 </${top}> 实际 </${name}>`;
        break;
      }
    } else if (!selfClose && !VOID.has(name)) {
      stack.push(name);
    }
  }
  if (!mismatch && stack.length) mismatch = `未闭合: ${stack.join(",")}`;
  if (mismatch) {
    console.log(`❌ ${file} → ${mismatch}`);
    problems += 1;
    return;
  }

  /* ---- 2. wx:if / wx:elif / wx:else 邻接性 ---- */
  const tree = parse(content);
  let issue = null;

  (function inspect(node) {
    const kids = node.children;
    for (let i = 0; i < kids.length; i++) {
      const d = directive(kids[i]);
      if (d === "else" || d === "elif") {
        const prev = kids[i - 1];
        const prevD = prev ? directive(prev) : "";
        if (!prev || (prevD !== "if" && prevD !== "elif")) {
          issue = `wx:${d} 前一个同级节点不是 wx:if / wx:elif（实际：${prev ? prev.name : "无"}）`;
          break;
        }
      }
      if (!issue) inspect(kids[i]);
    }
  })(tree);

  if (issue) {
    console.log(`❌ ${file} → ${issue}`);
    problems += 1;
  }
}

for (const f of walk("miniprogram")) {
  files += 1;
  check(f);
}

console.log(
  problems
    ? `\n共 ${files} 个文件，${problems} 个有问题`
    : `✅ ${files} 个 WXML 文件：标签配平 + wx:if/else 邻接均正确`
);
process.exit(problems ? 1 : 0);
