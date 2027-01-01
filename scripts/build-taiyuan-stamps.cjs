// Original geometric artwork. Run from project root with node scripts/build-taiyuan-stamps.cjs
const sharp = require('sharp')
const dir = 'miniprogram/packageGuide/pages/taiyuan/'
const ink='#151310', paper='#fff9f0'
const star=(x,y,r)=>`<path transform="translate(${x} ${y}) scale(${r/20})" d="M0 -20 Q3 -3 18 0 Q3 3 0 20 Q-3 3 -18 0 Q-3 -3 0 -20"/>`
function face(x,y,s,look=0){
  return `<g transform="translate(${x} ${y}) scale(${s})">
  <path d="M-86 0 A86 78 0 0 1 86 0Z M-4 -69 C-61 -89 -35 -119 -10 -92 L0 -81 C12 -135 63 -111 14 -73Z"/>
  ${[-1,1].map(k=>`<ellipse fill="${paper}" cx="${k*28}" cy="-29" rx="29" ry="28"/>
  <ellipse cx="${k*15+look}" cy="-29" rx="11" ry="13"/>
  <ellipse stroke="${paper}" stroke-width="3" cx="${k*86}" cy="-5" rx="22" ry="17"/>`).join('')}
  </g>`
}
const line=d=>`<path d="${d}" stroke="currentColor" stroke-width="7" stroke-linecap="round" fill="none"/>`
function stamp(id,gold=false){
  const accent=gold?'url(#foil)':ink
  const rim=id==='fenhe'?'M200 21a179 179 0 1 1 0 358a179 179 0 1 1 0 -358':
    id==='lake'?'M33 337V191a167 167 0 0 1 334 0V337Q367 371 333 371H67Q33 371 33 337Z':
    'M138 57Q200 -11 262 57Q354 48 348 142Q416 200 348 258Q354 352 262 343Q200 411 138 343Q46 352 52 258Q-16 200 52 142Q46 48 138 57Z'
  const emblem={
    fenhe:`<circle cx="253" cy="116" r="42" fill="${accent}"/>${star(125,112,21)}
    ${face(165,234,.96,5)}
    <g color="${accent}">${line('M70 232H330 M91 256H199 M217 256H309 M120 279H164 M183 279H280')}</g>`,
    botanic:`<path d="M200 159Q110 158 117 91Q183 83 200 159M201 159Q191 72 283 80Q282 157 201 159"/>
    ${line('M99 247A101 101 0 0 1 301 247M146 247A54 101 0 0 1 254 247M89 247H311')}
    ${face(200,247,.68,-5)}${star(93,164,16)}${star(305,145,10)}`,
    lake:`<path d="M255 74A63 63 0 1 0 322 148A60 60 0 0 1 255 74"/>${star(136,119,22)}${star(300,104,15)}
    ${face(153,246,.87,6)}${line('M72 246H328M92 273q27 -14 54 0t54 0t54 0t54 0')}`
  }[id]
  return `<path d="${rim}" stroke="${accent}" stroke-width="12" fill="${paper}"/>
    <path d="${rim}" transform="translate(13 13) scale(.935)" stroke="${accent}" stroke-width="2" fill="none"/>
    ${emblem}<text x="200" y="321" text-anchor="middle" font-family="Arial" font-weight="bold" font-size="19" letter-spacing="3">TY · 0${['fenhe','botanic','lake'].indexOf(id)+1}</text>`
}
function save(name,body,w=400,h=400){
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${w*2}" height="${h*2}" viewBox="0 0 ${w} ${h}" fill="${ink}" color="${ink}"><defs><linearGradient id="foil" x2="1" y2=".4"><stop stop-color="#875421"/><stop offset=".45" stop-color="#efc66b"/><stop offset=".75" stop-color="#a16b1a"/><stop offset="1" stop-color="#eec572"/></linearGradient></defs>${body}</svg>`
  return sharp(Buffer.from(svg)).png({palette:true}).toFile(dir+name+'.png')
}
Promise.all(['fenhe','botanic','lake'].map(id=>save(id,stamp(id))).concat([
  save('gold',stamp('fenhe',true)),
  save('peek',face(115,116,1)+star(217,28,16),240,132),
  save('ticket',`<rect width="960" height="340" fill="${paper}"/>
  <path d="M0 212Q170 80 340 207T662 200T960 146V340H0Z" fill="#e8ded0"/>
  <circle cx="154" cy="110" r="60" fill="url(#foil)"/>
  ${line('M0 225H960M0 214Q122 206 243 106V219M243 106Q319 194 383 212M346 222a134 134 0 0 1 268 0M417 222a63 134 0 0 1 126 0')}
  <path d="M808 47A66 66 0 1 0 885 125A61 61 0 0 1 808 47"/>
  ${star(703,102,21)}${star(874,80,12)}
  ${face(200,224,.73,4)}${face(480,224,.94)}${face(760,224,.73,-4)}
  <text x="480" y="297" font-family="Arial" font-size="25" font-weight="bold" letter-spacing="7" text-anchor="middle">HEY MEIQIU  /  TAIYUAN  01</text>`,960,340)
])).then(()=>Promise.all(['fenhe','botanic','lake','gold'].map(id=>
  sharp(dir+id+'.png').resize(144).png({palette:true}).toFile('miniprogram/pages/profile/ty-'+id+'.png')
))).catch(e=>{console.error(e);process.exitCode=1})
