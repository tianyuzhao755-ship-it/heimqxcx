const fs = require("fs");
const src = fs.readFileSync(process.argv[2], "utf8").replace(/<!--[\s\S]*?-->/g, "");
const stack = [];
const errs = [];
const VOID = ["input", "image", "br", "hr", "meta", "link", "icon", "wxs"];
const tagRe = /<\/?([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;
let m;
while ((m = tagRe.exec(src))) {
  const raw = m[0];
  const name = m[1];
  const line = src.slice(0, m.index).split("\n").length;
  if (raw.startsWith("</")) {
    const top = stack.pop();
    if (top !== name) errs.push("line " + line + ": expected </" + top + "> got </" + name + ">  >>> " + raw);
  } else if (!raw.endsWith("/>") && VOID.indexOf(name) === -1) {
    stack.push(name);
  }
}
if (stack.length) errs.push("unclosed: " + stack.join(" > "));
console.log(errs.length ? errs.join("\n") : "WXML TAGS BALANCED");
