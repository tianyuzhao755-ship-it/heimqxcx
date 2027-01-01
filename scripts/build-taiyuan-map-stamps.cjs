// Create original, compact stamp artwork for the additional places.
const sharp=require('sharp')
const out='miniprogram/packageGuide/pages/taiyuan/'
const paths={
 jinci:'M58 145h140 M72 141v-39h112v39 M62 102h132l-17-16H79z M86 86V68h83v18 M75 68h105l-12-12H88z M113 141v-30h30v30 M65 158h124',
 tianlong:'M53 147l45-57 20 24 25-43 57 76z M73 147h115 M111 112q17-30 34 0v29h-34z M128 100v-9',
 museum:'M52 144h152 M66 138v-43h124v43 M58 95l70-28 70 28 M78 105h17v33H78z M119 105h17v33h-17z M160 105h17v33h-17z',
 twin:'M62 153h132 M79 149V70l13-16 13 16v79 M148 149V57l13-16 13 16v92 M74 83h36 M74 101h36 M74 120h36 M143 72h36 M143 91h36 M143 110h36 M143 129h36',
 zhonglou:'M55 151h146 M82 151v-45h92v45 M73 106h110l-12-14H85z M101 92V61h54v31 M94 61h68l-11-11h-46z M118 148v-23h20v23',
 food:'M67 102q5 53 61 53t61-53z M61 102h134 M79 77q8-12 16 0t16 0t16 0t16 0t16 0t16 0 M92 165h72 M96 87l-12-29 M112 88l-8-34',
 oldtown:'M52 153h152 M64 151V101h128v50 M76 101V84h104v17 M67 84h122l-15-14H82z M105 151v-18a23 23 0 0 1 46 0v18 M57 113h14 M185 113h14',
 mengshan:'M54 151l42-49 19 21 29-61 60 89z M94 151h75 M121 131a13 13 0 1 1 26 0 M134 118v-9',
 laojunying:'M67 105q5 49 61 49t61-49z M60 105h136 M83 82q12-19 24 0t24 0t24 0t24 0 M83 163h90 M162 97l23-39 M171 99l25-36',
 default:'M63 150h130 M75 150v-43h106v43 M66 107l62-38 62 38 M108 150v-25h40v25'
}
async function main(){
 for(const [id,d] of Object.entries(paths)){
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <circle cx="128" cy="128" r="116" fill="#fff8e9" stroke="#242620" stroke-width="7"/>
  <circle cx="128" cy="128" r="105" fill="none" stroke="#c58f45" stroke-width="3"/>
  <circle cx="183" cy="61" r="12" fill="#d17c3d"/>
  <path d="${d}" fill="none" stroke="#242620" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M82 182h92" stroke="#758a72" stroke-width="7" stroke-linecap="round"/>
  <circle cx="69" cy="182" r="4" fill="#758a72"/><circle cx="187" cy="182" r="4" fill="#758a72"/>
  </svg>`
  await sharp(Buffer.from(svg)).png().toFile(out+'map-'+id+'.png')
 }
}
main().catch(e=>{console.error(e);process.exitCode=1})
