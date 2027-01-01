const sharp=require('sharp')
const dir='miniprogram/packageGuide/pages/taiyuan/'
const ids=['tianlong','museum','twin','jinci','fenhe','zhonglou','mengshan','laojunying','food','botanic','oldtown','lake','default','gold']
async function main(){
 const plate=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="112" height="112"><circle cx="56" cy="56" r="53" fill="#f66b4e"/><circle cx="56" cy="54" r="49" fill="#ffdf65"/><circle cx="56" cy="54" r="42" fill="#fff9eb"/></svg>')
 for(const id of ids){
  const original=await sharp(dir+'marker-'+id+'-pending.png').resize(78,78).png().toBuffer()
  await sharp(plate).composite([{input:original,left:17,top:15}]).png({palette:true,colours:128,dither:.3}).toFile(dir+'marker-'+id+'-pending-warm.png')
 }
}
main().catch(e=>{console.error(e);process.exitCode=1})
