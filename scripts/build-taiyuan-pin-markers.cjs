const sharp=require('sharp')
const path=require('node:path')
const base=path.join('miniprogram','packageGuide','pages','taiyuan')
const ids=['tianlong','museum','twin','jinci','fenhe','zhonglou','mengshan','laojunying','food','botanic','oldtown','lake','default','gold']
const circle=Buffer.from('<svg width="90" height="90"><circle cx="45" cy="45" r="44" fill="white"/></svg>')
const pin=Buffer.from('<svg width="120" height="148" viewBox="0 0 120 148"><path d="M60 145 C56 139 44 126 31 113 C15 99 8 82 8 63 C8 34 31 10 60 10 C89 10 112 34 112 63 C112 82 105 99 89 113 C76 126 64 139 60 145 Z" fill="#ffdb56" stroke="#bd952b" stroke-width="3"/><circle cx="60" cy="63" r="46" fill="#ffdf70" stroke="#cda635" stroke-width="2"/></svg>')
async function main(){
 for(const id of ids){for(const state of ['lit','pending']){
  const input=path.join(base,`marker-${id}-${state}.png`)
  const art=await sharp(input).resize(90,90,{fit:'cover'}).composite([{input:circle,blend:'dest-in'}]).png().toBuffer()
  await sharp(pin).composite([{input:art,left:15,top:18}]).png({palette:true,colours:128,dither:0.4}).toFile(path.join(base,`pin-${id}-${state}.png`))
 }}
}
main().catch(e=>{console.error(e);process.exitCode=1})
