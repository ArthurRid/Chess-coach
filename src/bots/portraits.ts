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
}

const S = { light: '#f6d7bf', fair: '#efc6a6', tan: '#d9a17a', olive: '#c98f62', brown: '#a66a45', deep: '#7a4a30' };

/** Portrait traits per bot id (Ladder's steps share one portrait). */
export const LOOKS: Record<string, Look> = {
  pip: { skin: S.light, hair: 'curly', hairC: '#c9773e', shirt: '#e0b44c', collar: 'v', mouth: 'grin', blush: 1 },
  benny: { skin: S.tan, hair: 'quiff', hairC: '#3a2417', shirt: '#8c4a8a', collar: 'v', mouth: 'smirk', brow: 2 },
  rosa: { skin: S.olive, hair: 'bun', hairC: '#2b1d18', shirt: '#4e6a8c', collar: 'turtle', mouth: 'flat', glasses: '#2b1d18' },
  marguerite: { skin: S.fair, hair: 'side', hairC: '#a8352e', shirt: '#2f4c5e', collar: 'shirt', mouth: 'grin', scarf: '#CFA86A' },
  ladder: { skin: S.brown, hair: 'short', hairC: '#1e1512', shirt: '#5d7a4a', collar: 'jacket', mouth: 'smile' },
};

/** SVG markup of a bot's portrait. */
export function botPortrait(id: string): string {
  if (id === 'machine') return machineSvg();
  return portraitSvg(LOOKS[id.startsWith('ladder') ? 'ladder' : id] ?? LOOKS.ladder);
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
 // head
 let head=`<ellipse cx="32.5" cy="45" rx="3.6" ry="5.2" fill="${sd}"/><ellipse cx="67.5" cy="45" rx="3.6" ry="5.2" fill="${sd}"/>`;
 head+=`<path d="M33 40 Q33 21 50 21 Q67 21 67 40 Q67 58 50 66 Q33 58 33 40 Z" fill="${s}"/>`;
 head+=`<path d="M50 66 Q60 61 65 50 Q63 60 50 66 Z" fill="${sd}" opacity=".5"/>`;
 // face
 const ey=43+(o.eyeY||0);
 let face='';
 if(o.blush) face+=`<ellipse cx="39" cy="52" rx="3.5" ry="2" fill="#e0837a" opacity=".45"/><ellipse cx="61" cy="52" rx="3.5" ry="2" fill="#e0837a" opacity=".45"/>`;
 const brow=o.brow||0;
 face+=`<path d="M37 ${37-brow} Q41.5 ${34.5-brow} 46 ${36.5}" stroke="${hd}" stroke-width="2.2" fill="none" stroke-linecap="round"/><path d="M54 36.5 Q58.5 ${34.5-brow} 63 ${37-brow}" stroke="${hd}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`;
 for(const x of [41.5,58.5]){face+=`<ellipse cx="${x}" cy="${ey}" rx="3.6" ry="${o.sleepy?1.8:2.8}" fill="#fbf7ef"/><circle cx="${x+0.4}" cy="${ey+0.2}" r="${o.sleepy?1.5:2}" fill="${o.eyeC||'#3b2b22'}"/><circle cx="${x+1}" cy="${ey-0.6}" r=".6" fill="#fff"/>`; if(o.sleepy) face+=`<path d="M${x-3.8} ${ey-0.6} Q${x} ${ey-2.6} ${x+3.8} ${ey-0.6}" stroke="${sd}" stroke-width="1.4" fill="${s}"/>`;}
 face+=`<path d="M50 44 Q46.5 51.5 49 53 Q51 53.6 52.5 52.6" stroke="${sd}" stroke-width="1.6" fill="none" stroke-linecap="round"/>`;
 const m=o.mouth||'smile';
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
 return `<svg viewBox="14 11 72 72" xmlns="http://www.w3.org/2000/svg">${back}${body}${head}${face}${front}</svg>`;
}
export function machineSvg(): string {return `<svg viewBox="14 11 72 72" xmlns="http://www.w3.org/2000/svg"><rect x="20" y="16" width="60" height="62" rx="14" fill="#2a2621" stroke="#CFA86A" stroke-width="2"/><circle cx="38" cy="44" r="6" fill="#CFA86A"/><circle cx="62" cy="44" r="6" fill="#CFA86A"/><rect x="36" y="60" width="28" height="4" rx="2" fill="#CFA86A" opacity=".6"/><path d="M50 16 L50 6" stroke="#CFA86A" stroke-width="2"/><circle cx="50" cy="5" r="3" fill="#CFA86A"/><path d="M14 101 Q16 84 34 80 L66 80 Q84 84 86 101Z" fill="#2a2621"/></svg>`;}
