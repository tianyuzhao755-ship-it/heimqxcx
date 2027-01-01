// Prepare the original illustrated assets for the mini program.
const sharp = require('sharp')
const path = require('path')
const source = path.resolve('design/taiyuan-stamp-sheet-v2.png')
const output = path.resolve('miniprogram/packageGuide/pages/taiyuan')
const profile = path.resolve('miniprogram/pages/profile')
const badges = [
  { id: 'fenhe', left: 65 },
  { id: 'botanic', left: 755 },
  { id: 'lake', left: 1445 }
]
const mask = Buffer.from('<svg width="650" height="650"><circle cx="325" cy="325" r="313" fill="white"/></svg>')
async function main() {
  for (const badge of badges) {
    const cutout = await sharp(source).extract({ left: badge.left, top: 39, width: 650, height: 650 })
      .composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer()
    const image = await sharp(cutout).resize(480, 480).png().toBuffer()
    await sharp(image).resize(400, 400).png({palette:true,colours:128,dither:0.35,effort:8}).toFile(path.join(output, badge.id + '-v2.png'))
    await sharp(image).resize(144).toFile(path.join(profile, 'ty-' + badge.id + '-v2.png'))
    if (badge.id === 'fenhe') {
      const ring = Buffer.from('<svg width="480" height="480"><circle cx="240" cy="240" r="228" fill="none" stroke="#d6a74d" stroke-width="12"/><circle cx="240" cy="240" r="218" fill="none" stroke="#f4d58a" stroke-width="3"/></svg>')
      const gold = await sharp(image).composite([{input:ring}]).png().toBuffer()
      await sharp(gold).resize(400, 400).png({palette:true,colours:128,dither:0.35,effort:8}).toFile(path.join(output, 'gold-v2.png'))
      await sharp(gold).resize(144).toFile(path.join(profile, 'ty-gold-v2.png'))
    }
  }
  await sharp('design/taiyuan-walk-illustration-v2.png').resize({ width: 1000 }).jpeg({quality:82, mozjpeg:true}).toFile(path.join(output,'walk-v2.jpg'))
}
main().catch(e => { console.error(e); process.exitCode = 1 })
