const fs=require('fs');
const f='miniprogram/pages/event-detail/event-detail.wxml';
const c=fs.readFileSync(f,'utf8');
const stack=[];const VOID=new Set(['image','input','icon','progress','switch','slider','audio','video','camera']);
const re=/<\/?([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g;
let m;
while((m=re.exec(c))){
  const raw=m[0];const tag=m[1];const self=m[3]==='/';
  const line=c.slice(0,m.index).split(/\r?\n/).length;
  if(raw.startsWith('</')){
    const t=stack.length?stack[stack.length-1]:null;
    if(t===null){console.log(`第 ${line} 行 </${tag}> 多余闭合`);break;}
    if(t.tag!==tag){console.log(`第 ${line} 行: 期望 </${t.tag}>(开于L${t.line}) 实际 </${tag}>`);break;}
    stack.pop();
  } else if(!self && !VOID.has(tag)) stack.push({tag,line});
}
if(stack.length) console.log('未闭合:', stack.map(s=>`${s.tag}@L${s.line}`).join(', '));
