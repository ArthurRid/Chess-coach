/**
 * The bots' portraits: original flat illustrations drawn for this app (no outside artwork), built as SVG
 * from a few traits so new bots only need a new entry in LOOKS.
 */
export interface Look {
  skin: string;
  hair: 'short' | 'side' | 'quiff' | 'long' | 'bun' | 'curly' | 'afro' | 'bald' | 'beanie' | 'cap';
  hairC?: string;
  hatC?: string;
  shirt: string;
  collar: 'v' | 'turtle' | 'shirt' | 'jacket';
  mouth?: 'smile' | 'grin' | 'smirk' | 'flat' | 'o';
  blush?: number;
  brow?: number;
  sleepy?: number;
  eyeY?: number;
  eyeC?: string;
  beard?: number;
  moustache?: number;
  glasses?: string;
  scarf?: string;
  fringe?: 'loose' | 'short' | 'full';
  tie?: string;
  fieldCap?: boolean;
  expression?: 'wired' | 'spaced' | 'smug' | 'heated' | 'peaceful' | 'confident';
}

const S = { light: '#f6d7bf', fair: '#efc6a6', tan: '#d9a17a', olive: '#c98f62', brown: '#a66a45', deep: '#7a4a30' };

export const LOOKS: Record<string, Look> = {
  pip: { expression: 'wired', skin: S.fair, hair: 'short', fringe: 'loose', hairC: '#996038', shirt: '#d8c29a', collar: 'shirt', blush: 1 },
  'ladder-600': { expression: 'spaced', skin: S.light, hair: 'curly', fringe: 'short', hairC: '#c57741', shirt: '#ae4a40', collar: 'shirt', blush: 1 },
  benny: { expression: 'smug', skin: S.light, hair: 'long', hairC: '#d9ac68', shirt: '#363237', collar: 'v', eyeC: '#686333', mouth: 'smirk', blush: 1 },
  rosa: { expression: 'heated', skin: S.fair, hair: 'short', hairC: '#4d3023', fieldCap: true, shirt: '#727b51', collar: 'turtle', blush: 1 },
  'ladder-1200': { expression: 'peaceful', skin: S.fair, hair: 'curly', fringe: 'full', hairC: '#70452e', shirt: '#90938e', collar: 'turtle', mouth: 'grin' },
  'ladder-2400': { expression: 'confident', skin: S.fair, hair: 'side', hairC: '#70452e', shirt: '#364664', collar: 'shirt', mouth: 'smirk', tie: '#963e3b' },
  ladder: { skin: S.brown, hair: 'short', hairC: '#1e1512', shirt: '#5d7a4a', collar: 'jacket', mouth: 'smile' },
};

/** SVG markup of a bot's portrait. */
export function botPortrait(id: string): string {
  if (id === 'machine') return machineSvg();
  if (id === 'marguerite') return aceSvg();
  return portraitSvg(LOOKS[id] ?? LOOKS.ladder);
}

const shade = (hex: string, f: number): string =>{const n=parseInt(hex.slice(1),16);let r=n>>16,g=n>>8&255,b=n&255;const m=(x: number)=>Math.max(0,Math.min(255,Math.round(f<1?x*f:x+(255-x)*(f-1))));return '#'+[m(r),m(g),m(b)].map(v=>v.toString(16).padStart(2,'0')).join('');};
export function portraitSvg(o: Look): string {
 const s=o.skin, sd=shade(s,0.82), h=o.hairC||'#2b2220', hd=shade(h,0.75), sh=o.shirt, shd=shade(sh,0.8);
 let back='',front='';
 // hair behind head
 if(o.hair==='long') back+=`<path d="M29 42 Q26 14 50 14 Q74 14 71 42 L74 78 Q62 76 58 62 L42 62 Q38 76 26 78 Z" fill="${h}"/>`;
 if(o.hair==='bun') back+=`<circle cx="50" cy="13" r="8" fill="${h}"/>`;
 if(o.hair==='curly'){for(const [x,y,r] of [[33,30,8],[40,21,8],[50,18,9],[60,21,8],[67,30,8],[31,40,6],[69,40,6]] as const) back+=`<circle cx="${x}" cy="${y}" r="${r}" fill="${h}"/>`;}
 if(o.hair==='afro'){back+=`<ellipse cx="50" cy="30" rx="25" ry="20" fill="${h}"/>`;}
 // shoulders + clothing
 let body=`<path d="M8 101 Q11 79 34 74 L66 74 Q89 79 92 101 Z" fill="${sh}"/>`;
 body+=`<path d="M43 60 L57 60 L58 76 Q50 81 42 76 Z" fill="${sd}"/>`;
 if(o.collar==='v') body+=`<path d="M40 74 L50 88 L60 74 Z" fill="${sd}"/><path d="M38 74 L50 89 L62 74" fill="none" stroke="${shd}" stroke-width="2"/>`;
 if(o.collar==='turtle') body+=`<path d="M40 70 Q50 76 60 70 L61 80 Q50 85 39 80 Z" fill="${shd}"/>`;
 if(o.collar==='shirt') body+=`<path d="M42 73 L50 84 L58 73 L63 77 L54 90 L50 85 L46 90 L37 77 Z" fill="#f2ece0"/><path d="M50 84 L50 101" stroke="${shd}" stroke-width="1.5"/>`;
 if(o.collar==='jacket') body+=`<path d="M8 101 Q11 79 34 74 L44 74 L50 101 Z" fill="${shd}"/><path d="M92 101 Q89 79 66 74 L56 74 L50 101 Z" fill="${shd}"/><path d="M44 74 L50 101 L56 74 Z" fill="#efe6d6"/>`;
 if(o.scarf) body+=`<path d="M36 72 Q50 82 64 72 L66 79 Q50 89 34 79 Z" fill="${o.scarf}"/>`;
 if(o.tie) body+=`<path fill="#fff9ee" d="M42 73L50 95L58 73L50 77Z"/><path fill="${o.tie}" d="M47 76H53L51.5 79L53 86H47L48.5 79Z"/>`;
 // head
 let head=`<ellipse cx="32.5" cy="45" rx="3.6" ry="5.2" fill="${sd}"/><ellipse cx="67.5" cy="45" rx="3.6" ry="5.2" fill="${sd}"/>`;
 head+=`<path d="M33 40 Q33 21 50 21 Q67 21 67 40 Q67 58 50 66 Q33 58 33 40 Z" fill="${s}"/>`;
 head+=`<path d="M50 66 Q60 61 65 50 Q63 60 50 66 Z" fill="${sd}" opacity=".5"/>`;
 // face
 const ey=43+(o.eyeY||0);
 let face='';
 if(o.blush) face+=`<ellipse cx="39" cy="52" rx="3.5" ry="2" fill="#e0837a" opacity=".45"/><ellipse cx="61" cy="52" rx="3.5" ry="2" fill="#e0837a" opacity=".45"/>`;
 const mood = o.expression;
 if (mood) {
   const brows = {
     wired: 'M36 36Q40 30 46 34M54 38Q59 34 64 37',
     spaced: 'M37 37L46 38M54 38L63 37',
     smug: 'M37 35Q41 30 46 35M54 38L63 37',
     heated: 'M37 35L46 39M54 39L63 35',
     peaceful: 'M37 37Q41 34 46 37M54 37Q59 34 63 37',
     confident: 'M37 36L46 38M54 38L63 36',
   };
   face += `<path d="${brows[mood]}" stroke="${hd}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`;
   for (const x of [41.5, 58.5]) {
     if (mood === 'peaceful') {
       face += `<path d="M${x-3.4} 44q3.4 -4 6.8 0" fill="none" stroke="${hd}" stroke-width="1.8" stroke-linecap="round"/>`;
       continue;
     }
     const wired = mood === 'wired';
     const spaced = mood === 'spaced';
     const radius = wired ? (x < 50 ? 4.9 : 3.6) : 3.8;
     const pupil = x + (mood === 'smug' ? 1.4 : spaced ? -0.8 : 0);
     face += `<ellipse cx="${x}" cy="43" rx="${radius}" ry="${wired ? radius : 2.9}" fill="${spaced ? '#f6aba2' : '#fbf7ef'}"/>
       <circle cx="${pupil}" cy="43.2" r="${wired ? 1.35 : 2}" fill="${o.eyeC || '#3b2b22'}"/>`;
     if (!wired) face += `<circle cx="${pupil+0.6}" cy="42.6" r=".6" fill="white"/>`;
     if (spaced || mood === 'confident' || mood === 'heated') {
       const y = spaced ? 43.4 : 41.8;
       const tilt = mood === 'heated' ? (x < 50 ? 2 : -2) : 0;
       face += `<path d="M${x-4} 40h8V${y+tilt/2}l-8 ${-tilt}Z" fill="${s}"/>
         <path d="M${x-4} ${y-tilt/2}l8 ${tilt}" stroke="${spaced ? '#b6755c' : hd}" stroke-width="1.2" stroke-linecap="round"/>`;
     }
   }
 } else {
 const brow=o.brow||0;
 face+=`<path d="M37 ${37-brow} Q41.5 ${34.5-brow} 46 ${36.5}" stroke="${hd}" stroke-width="2.2" fill="none" stroke-linecap="round"/><path d="M54 36.5 Q58.5 ${34.5-brow} 63 ${37-brow}" stroke="${hd}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`;
 for(const x of [41.5,58.5]){face+=`<ellipse cx="${x}" cy="${ey}" rx="3.6" ry="${o.sleepy?1.8:2.8}" fill="#fbf7ef"/><circle cx="${x+0.4}" cy="${ey+0.2}" r="${o.sleepy?1.5:2}" fill="${o.eyeC||'#3b2b22'}"/><circle cx="${x+1}" cy="${ey-0.6}" r=".6" fill="#fff"/>`; if(o.sleepy) face+=`<path d="M${x-3.8} ${ey-0.6} Q${x} ${ey-2.6} ${x+3.8} ${ey-0.6}" stroke="${sd}" stroke-width="1.4" fill="${s}"/>`;}
 }
 face+=`<path d="M50 44 Q46.5 51.5 49 53 Q51 53.6 52.5 52.6" stroke="${sd}" stroke-width="1.6" fill="none" stroke-linecap="round"/>`;
 const m=mood === 'wired' || mood === 'spaced' || mood === 'heated' ? mood : o.mouth || 'smile';
 if(m==='wired') face+=`<path fill="#75362d" d="M40 54Q48 58 60 54Q52 70 40 54"/><path fill="#fffaf0" d="M42 55.5Q50 58 58 55.5Q52 63 42 55.5"/>`;
 if(m==='spaced') face+=`<ellipse cx="51" cy="58" rx="3.3" ry="1.95" fill="#844639"/>`;
 if(m==='heated') face+=`<path fill="#843c30" d="M43 60Q50 49 57 60Z"/><path fill="#fff" d="M46 57Q50 54 54 57Z"/>`;
 if(m==='smile') face+=`<path d="M44 57 Q50 61.5 56 57" stroke="#7a3b33" stroke-width="1.8" fill="none" stroke-linecap="round"/>`;
 if(m==='grin') face+=`<path d="M43 56 Q50 64 57 56 Z" fill="#7a3b33"/><path d="M44.5 56.6 L55.5 56.6 Q50 58.6 44.5 56.6Z" fill="#fff"/>`;
 if(m==='smirk') face+=`<path d="M45 58 Q51 59.5 56 55.5" stroke="#7a3b33" stroke-width="1.8" fill="none" stroke-linecap="round"/>`;
 if(m==='flat') face+=`<path d="M45.5 58 L54.5 58" stroke="#7a3b33" stroke-width="1.8" stroke-linecap="round"/>`;
 if(m==='o') face+=`<ellipse cx="50" cy="58" rx="2.4" ry="2.8" fill="#7a3b33"/>`;
 if(o.beard) face+=`<path d="M33.5 44 Q34 64 50 71 Q66 64 66.5 44 Q63 55 57 56 Q50 53 43 56 Q37 55 33.5 44 Z" fill="${h}"/>`+(m==='grin'||m==='smile'?`<path d="M44.5 58 Q50 61.5 55.5 58" stroke="#f2ece0" stroke-width="1.6" fill="none" stroke-linecap="round"/>`:'');
 if(o.moustache) face+=`<path d="M42.5 55.5 Q46 52.5 50 54.5 Q54 52.5 57.5 55.5 Q54 56.5 50 55.6 Q46 56.5 42.5 55.5Z" fill="${h}"/>`;
 if(o.glasses) face+=`<g fill="none" stroke="${o.glasses}" stroke-width="1.6"><circle cx="41.5" cy="${ey}" r="5.4"/><circle cx="58.5" cy="${ey}" r="5.4"/><path d="M46.9 ${ey} Q50 ${ey-1.6} 53.1 ${ey}"/></g>`;
 // hair front
 const hs=o.hair;
 if(hs==='short') front+=`<path d="M32 42 Q29 17 50 16.5 Q71 17 68 42 Q66 31 60 27 Q50 31 39 28 Q34 33 32 42Z" fill="${h}"/>`;
 if(hs==='side') front+=`<path d="M32 43 Q28 16 52 16 Q72 18 68 40 Q64 27 56 26 Q44 33 34 31 Z" fill="${h}"/><path d="M56 26 Q50 30 42 30" stroke="${hd}" stroke-width="1.2" fill="none"/>`;
 if(hs==='quiff') front+=`<path d="M32 42 Q29 22 40 18 Q42 8 56 9 Q70 11 67 24 Q70 30 68 42 Q65 30 58 27 Q48 30 38 28 Q34 34 32 42Z" fill="${h}"/>`;
 if(hs==='long'||hs==='bun') front+=`<path d="M32 42 Q30 17 50 17 Q70 17 68 42 Q64 27 54 24 Q48 32 34 34 Z" fill="${h}"/>`;
 if(hs==='curly') front+=`<path d="M34 34 Q38 24 50 24 Q62 24 66 34 Q58 28 50 30 Q42 28 34 34Z" fill="${h}"/>`;
 if(hs==='afro') front+=`<path d="M34 35 Q40 26 50 27 Q60 26 66 35 Q60 31 50 32 Q40 31 34 35Z" fill="${h}"/>`;
 if(hs==='bald') front+=`<path d="M32.5 44 Q31 36 34 33 L35 44Z" fill="${h}"/><path d="M67.5 44 Q69 36 66 33 L65 44Z" fill="${h}"/><path d="M40 25 Q47 22 54 23" stroke="#fff" stroke-opacity=".25" stroke-width="2" fill="none"/>`;
 if(hs==='beanie') front+=`<path d="M31 38 Q30 12 50 12 Q70 12 69 38 Z" fill="${o.hatC||'#5d8fa6'}"/><rect x="29.5" y="32" width="41" height="8" rx="4" fill="${shade(o.hatC||'#5d8fa6',0.8)}"/>`+[36,42,48,54,60].map(x=>`<path d="M${x} 16 L${x} 32" stroke="${shade(o.hatC||'#5d8fa6',0.85)}" stroke-width="1.4"/>`).join('');
 if(hs==='cap') front+=`<path d="M32 36 Q32 16 50 16 Q68 16 68 36 Z" fill="${o.hatC||'#a8463c'}"/><path d="M60 33 Q76 31 82 36 Q72 38 62 37 Z" fill="${shade(o.hatC||'#a8463c',0.8)}"/><path d="M32 42 Q31 36 34 35 L36 42Z" fill="${h}"/>`;
 if(o.fringe) {
   const curls = {
     loose: [[35,27,5],[42,23,7],[49,27,6],[57,22,7],[65,27,5]],
     short: [[36,26,6],[45,22,6],[54,23,6],[63,25,6]],
     full: [[33,30,6],[39,24,7],[46,26,6],[54,23,7],[60,26,6],[67,29,6]],
   };
   front += curls[o.fringe].map(([x,y,r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${h}"/>`).join('');
 }
 if(o.fieldCap) front+=`<path fill="#838357" d="M30 31L32 20Q50 11 68 20L70 31Z"/>
   <path fill="#616441" d="M30 29Q50 24 70 29L74 34Q50 29 26 34Z"/>
   <path fill="none" stroke="#393e2d" stroke-width="1.5" d="M47 20L53 25M53 20L47 25"/>`;
 const tilt = mood === 'wired' ? -7 : mood === 'spaced' ? 7 : mood === 'smug' ? -4 : 0;
 const portrait = tilt ? `<g transform="rotate(${tilt} 50 54)">${head}${face}${front}</g>` : head+face+front;
 return `<svg viewBox="14 11 72 72" xmlns="http://www.w3.org/2000/svg">${back}${body}${portrait}</svg>`;
}
export function machineSvg(): string {return `<svg viewBox="14 11 72 72" xmlns="http://www.w3.org/2000/svg"><rect x="20" y="16" width="60" height="62" rx="14" fill="#2a2621" stroke="#CFA86A" stroke-width="2"/><circle cx="38" cy="44" r="6" fill="#CFA86A"/><circle cx="62" cy="44" r="6" fill="#CFA86A"/><rect x="36" y="60" width="28" height="4" rx="2" fill="#CFA86A" opacity=".6"/><path d="M50 16 L50 6" stroke="#CFA86A" stroke-width="2"/><circle cx="50" cy="5" r="3" fill="#CFA86A"/><path d="M14 101 Q16 84 34 80 L66 80 Q84 84 86 101Z" fill="#2a2621"/></svg>`;}

function aceSvg(): string {
  return `<svg viewBox="14 11 72 72" xmlns="http://www.w3.org/2000/svg">
    <path fill="#bd7e42" d="M22 86Q30 69 36 61H64Q70 69 78 86Z"/>
    <path fill="#d79c5a" d="M27 42Q27 18 50 18T73 42Q73 67 50 73Q27 67 27 42"/>
    <path fill="#453128" d="M36 22Q20 23 19 49Q30 51 36 22M64 22Q80 23 81 49Q70 51 64 22"/>
    <path fill="#50392c" d="M34 43Q34 29 45 34Q50 37 55 34Q66 29 66 43L63 57Q59 69 50 69T37 57Z"/>
    ${[41.5,58.5].map(x => `<ellipse cx="${x}" cy="43" rx="3.6" ry="2.8" fill="#fbf7ef"/><circle cx="${x}" cy="43" r="2.3" fill="#281d17"/><circle cx="${x+0.7}" cy="42.3" r=".6" fill="white"/>`).join('')}
    <ellipse cx="50" cy="54" rx="10" ry="7" fill="#382922"/>
    <path fill="#191411" d="M45 51Q50 49 55 51Q54 56 50 56T45 51"/>
    <path fill="#211814" d="M41 58Q50 61 59 58Q50 76 41 58"/>
    <path fill="#fbf7ef" d="M44 59Q50 61 56 59Q50 64 44 59"/>
    <path fill="#dd817c" d="M46 63Q50 62 54 63V66A4 4 0 0 1 46 66Z"/>
  </svg>`;
}
