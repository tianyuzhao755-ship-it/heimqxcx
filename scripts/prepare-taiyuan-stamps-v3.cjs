// Crop the commissioned illustration sheet into individually transparent stamps.
const sharp=require('sharp')
const path=require('path')
const input='design/taiyuan-stamp-sheet-v3.png'
const output='miniprogram/packageGuide/pages/taiyuan'
const profile='miniprogram/pages/profile'
const ids=[
 ['fenhe','botanic','lake','jinci'],
 ['twin','museum','zhonglou','food'],
 ['tianlong','oldtown','mengshan','laojunying']
]
const centersX=[193,545,899,1252]
const centersY=[192,545,900]
const radii=[170,171,174]
async function main(){
 for(let row=0;row<3;row++){
  for(let col=0;col<4;col++){
   const id=ids[row][col],r=radii[row],size=r*2+8
   const left=centersX[col]-r-4,top=centersY[row]-r-4
   const mask=Buffer.from(`<svg width="${size}" height="${size}"><circle cx="${r+4}" cy="${r+4}" r="${r+2}" fill="white"/></svg>`)
   const crop=await sharp(input).extract({left,top,width:size,height:size}).composite([{input:mask,blend:'dest-in'}]).png().toBuffer()
   const image=await sharp(crop).resize(400,400).png({palette:true,colours:128,dither:.35,effort:8}).toBuffer()
   const classic=['fenhe','botanic','lake'].includes(id)
   await sharp(image).toFile(path.join(output,classic?id+'-v3.png':'map-'+id+'-v3.png'))
   if(classic)await sharp(image).resize(144).png({palette:true,colours:128}).toFile(path.join(profile,'ty-'+id+'-v3.png'))
   if(id==='fenhe'){
    const ring=Buffer.from('<svg width="400" height="400"><circle cx="200" cy="200" r="193" fill="none" stroke="#d5a637" stroke-width="10"/><circle cx="200" cy="200" r="183" fill="none" stroke="#fae395" stroke-width="3"/></svg>')
    const gold=await sharp(image).composite([{input:ring}]).png({palette:true,colours:128,dither:.35,effort:8}).toBuffer()
    await sharp(gold).toFile(path.join(output,'gold-v3.png'))
    await sharp(gold).resize(144).png({palette:true,colours:128}).toFile(path.join(profile,'ty-gold-v3.png'))
   }
  }
 }
 const generic=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">
 <circle cx="200" cy="200" r="190" fill="#fff8e9" stroke="#1e1e19" stroke-width="8"/>
 <circle cx="200" cy="200" r="174" fill="#f6d34e"/>
 <path d="M80 265a120 117 0 0 1 240 0z" fill="#171814"/>
 <ellipse cx="168" cy="166" rx="21" ry="37" transform="rotate(-48 168 166)" fill="#171814"/>
 <ellipse cx="208" cy="155" rx="21" ry="37" transform="rotate(34 208 155)" fill="#171814"/>
 <circle cx="163" cy="232" r="37" fill="#fff8e9"/><circle cx="235" cy="232" r="37" fill="#fff8e9"/>
 <ellipse cx="175" cy="233" rx="14" ry="17" fill="#171814"/><ellipse cx="247" cy="233" rx="14" ry="17" fill="#171814"/>
 <ellipse cx="83" cy="263" rx="28" ry="20" fill="#171814" stroke="#fff8e9" stroke-width="3"/>
 <ellipse cx="317" cy="263" rx="28" ry="20" fill="#171814" stroke="#fff8e9" stroke-width="3"/>
 <path d="M61 282h278" stroke="#171814" stroke-width="8" stroke-linecap="round"/>
 </svg>`)
 await sharp(generic).png({palette:true,colours:128}).toFile(path.join(output,'map-default-v3.png'))
}
main().catch(e=>{console.error(e);process.exitCode=1})
