const sharp=require('sharp')
const base='miniprogram/packageGuide/pages/taiyuan/'
const ids=['tianlong','museum','twin','jinci','fenhe','zhonglou','mengshan','laojunying','food','botanic','oldtown','lake','default','gold']
const original=id=>['fenhe','botanic','lake','gold'].includes(id)?id+'-v3.png':'map-'+id+'-v3.png'
async function main(){
 for(const id of ids){
  const input=base+original(id)
  await sharp(input).resize(96,96).png({palette:true,colours:128,dither:0.35}).toFile(base+'marker-'+id+'-lit.png')
  await sharp(input).resize(96,96).greyscale().modulate({brightness:1.2}).png({palette:true,colours:128,dither:0.35}).toFile(base+'marker-'+id+'-pending.png')
 }
}
main().catch(e=>{console.error(e);process.exitCode=1})
