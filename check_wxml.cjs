const fs=require('fs'),path=require('path');
const VOID=new Set(['image','input','icon','progress','switch','slider','audio','video','camera','live-player','live-pusher','open-data','import']);
function walk(d,out=[]){for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);if(e.isDirectory())walk(p,out);else if(e.name.endsWith('.wxml'))out.push(p);}return out;}
let bad=0;
for(const f of walk('miniprogram')){
  let c=fs.readFileSync(f,'utf8');
  c=c.replace(/<!--[\s\S]*?-->/g,'');   // 去掉注释
  const stack=[];let err=null;
  const re=/<\/?([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g;
  let m;
  while((m=re.exec(c))){
    const raw=m[0];const tag=m[1];const self=m[3]==='/';
    if(raw.startsWith('</')){
      const t=stack.pop();
      if(t!==tag){err=`期望 </${t}> 实际 </${tag}>`;break;}
    } else if(!self && !VOID.has(tag)) stack.push(tag);
  }
  if(!err && stack.length) err=`未闭合: ${stack.join(',')}`;
  if(err){console.log('❌ '+f+' -> '+err);bad++;}
}
console.log(bad?`\n共 ${bad} 个文件有问题`:'✅ 全部 WXML 标签配平正确');
