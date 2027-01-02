// Imports per-map wild encounters from <source folder>/pokemonencounters.rtf into
// client/public/data/encounters.json. Regenerate after editing the RTF:
//   textutil -convert txt -output /tmp/encounters.txt <source folder>/pokemonencounters.rtf
//   node tools/import-encounters.cjs   (run from repo root)
// Levels are placeholders by evolution stage (pending the rarity/level pass).
const fs=require("fs"),path=require("path");
const dexObj=JSON.parse(fs.readFileSync("client/public/data/dex.json","utf8"));
const dex=new Set(Object.keys(dexObj));
const mapNames=new Map();
for(const f of fs.readdirSync("client/public/maps")){ if(!f.endsWith(".json"))continue;
  try{const d=JSON.parse(fs.readFileSync("client/public/maps/"+f)); if(d.name) mapNames.set(d.name.toLowerCase().trim(), d.name);}catch(e){}
}
const norm=s=>s.toLowerCase().replace(/[^a-z0-9]/g,"");
const FIX={magikarpp:"magikarp",poliwirl:"poliwhirl",tentacruell:"tentacruel",dunspare:"dunsparce",polassand:"palossand",mudsbray:"mudbray",nihelgo:"nihilego",turtunator:"turtonator",watchhog:"watchog"};
function toKey(raw){ let k=norm(raw); k=FIX[k]||k; return dex.has(k)?k:null; }
const depthCache=new Map();
function evoDepth(key){ if(depthCache.has(key))return depthCache.get(key); let d=0,cur=key,g=0;
  while(g++<5){ const pv=dexObj[cur]&&dexObj[cur].prevo; if(!pv)break; cur=norm(pv); d++; } depthCache.set(key,d); return d; }
const isLegend=key=>((dexObj[key]&&dexObj[key].tags)||[]).some(x=>/legendary|mythical/i.test(x));
function levelFor(key){ const d=evoDepth(key); if(isLegend(key))return [40,50]; if(d>=2)return [30,42]; if(d===1)return [14,26]; return [3,10]; }

const txt=fs.readFileSync("/tmp/encounters.txt","utf8").split(/\r?\n/);
// A rarity line: a rarity keyword, an optional (method), then species. The RTF has TYPOS —
// missing colons ("Common Spearow"), semicolons ("Very Rare; Buizel"), malformed method parens
// ("(fishing:"), and a misspelling ("Uncommin") — so the separators are all optional/lenient.
// m[1]=tier m[2]=method m[3]=species.
const RAR=/^(Extremely Rare|Very Rare|Uncommon|Uncommin|Legendary|Common|Rare)\b\s*(?:\(([^):]*)[):]?)?\s*[:;]?\s*(.+)$/i;
const RTIER={common:"Common",uncommon:"Uncommon",uncommin:"Uncommon",rare:"Rare","very rare":"VeryRare","extremely rare":"ExtremelyRare"};
const METH=m=>{m=(m||"").toLowerCase(); if(/fish/.test(m))return"fish"; if(/surf/.test(m))return"surf"; return"grass";};
const trimmed=txt.map(l=>l.trim());
let sections=[],cur=null;
for(let i=0;i<trimmed.length;i++){ const line=trimmed[i]; if(!line)continue;
  if(RAR.test(line)){ if(cur)cur.lines.push(line); continue; }
  // Not a rarity line → it's a map HEADER if it ends with ":" OR the next non-blank line is a
  // rarity line. The RTF is inconsistent: some headers ("Mt Moon E1", "Ancient Cave R3", …) have
  // NO trailing colon. Header text = everything before the first ":" (drops trailing notes).
  let isHdr=line.endsWith(":");
  if(!isHdr) for(let j=i+1;j<trimmed.length;j++){ if(!trimmed[j])continue; isHdr=RAR.test(trimmed[j]); break; }
  if(isHdr){ const header=line.split(":")[0].trim(); if(header && !header.startsWith("(")){ cur={header,lines:[]}; sections.push(cur); } }
}
function matchMaps(header){
  // "Wild Pokemon Spawns(Fishing)" / "(Surfing)" follow Dragonspiral Tower 1F's land list: they are
  // THAT map's water lists. They were once read as a default for all water (wrong; fixed 2026-12-27).
  if(/^wild pokemon spawns/i.test(header)) return ["Dragonspiral Tower 1F"];
  let h=header.replace(/^Kanto Safari Zone$/i,"Safari Zone").replace(/Diglett Cave/gi,"Diglett's Cave").replace(/^Mewtwo's Lair$/i,"Mewtwo Raid Lobby");
  const parts=h.split(/\s*(?:,|&|\band\b|—|–|\bto\b|-)\s*/i).map(s=>s.trim()).filter(Boolean);
  const base=parts[0]||h; const prefix=base.replace(/\s*\S+$/,"").trim();
  const out=new Set();
  for(let i=0;i<parts.length;i++){
    const vars=new Set([parts[i]]); if(i>0&&prefix) vars.add(prefix+" "+parts[i]);
    for(const v of [...vars]) if(v.includes("(")){ vars.add(v.replace(/[()]/g,"")); vars.add(v.replace(/\s*\([^)]*\)/g,"").trim()); }
    // Floor-naming variants: the RTF writes "F1"/"F2" or a bare "1 & 2", while some game
    // maps use "1F"/"2F" (e.g. RTF "Ice Path F1" / "Dark Cave 1 & 2" -> game "Ice Path 1F"
    // / "Dark Cave 1F"/"2F"). Only ADD a variant — it matches solely if that map exists.
    for(const v of [...vars]){
      let m2;
      if((m2=v.match(/^(.*?)\s*F(\d+)$/i))) vars.add(`${m2[1]} ${m2[2]}F`); // "... F1" -> "... 1F"
      if((m2=v.match(/^(.*?)\s*(\d+)F$/i))) vars.add(`${m2[1]} F${m2[2]}`); // "... 1F" -> "... F1"
      if((m2=v.match(/^(.*?)\s+(\d+)$/)))   vars.add(`${m2[1]} ${m2[2]}F`); // "Dark Cave 1" -> "Dark Cave 1F"
    }
    for(const v of vars){ const lv=v.toLowerCase().trim(); if(!lv)continue;
      if(mapNames.has(lv)) out.add(mapNames.get(lv));
      for(const [k,real] of mapNames) if(k.startsWith(lv+" ")) out.add(real); // multi-floor / sub-areas
    }
  }
  return [...out];
}
const result={}; const unmatched=[]; const unknownSp=new Set();
function mergeTable(a,b){ a=a||{}; for(const m of Object.keys(b)) a[m]=(a[m]||[]).concat(b[m]); return a; }
for(const sec of sections){
  const slots={};
  const hMeth=/\(/.test(sec.header)?METH((sec.header.match(/\(([^)]+)\)/)||[])[1]):null;
  for(const l of sec.lines){ const m=RAR.exec(l); if(!m)continue;
    const rw=m[1].toLowerCase(); if(rw.startsWith("legend"))continue; // legendaries are a separate system
    const tier=RTIER[rw]; if(!tier)continue;
    let method=m[2]?METH(m[2]):(hMeth||"grass");
    let rhs=m[3].replace(/\bMr\.\s*Mime\b/gi,"mrmime").replace(/\bMr\.\s*Rime\b/gi,"mrrime");
    // Typo: the method written as a bare word before the colon ("Common Surfing: Wishiwashi").
    const mw=rhs.match(/^(fishing|surfing)\s*:\s*(.+)$/i); if(mw){ method=METH(mw[1]); rhs=mw[2]; }
    for(let pc of rhs.split(/[,.]/).map(x=>x.trim()).filter(Boolean)){
      let keys=[]; const k=toKey(pc); if(k)keys=[k];
      else if(/\s/.test(pc)){ const sp=pc.split(/\s+/).map(toKey); if(sp.every(Boolean))keys=sp; }
      if(!keys.length){ unknownSp.add(pc); continue; }
      for(const key of keys){ const [lo,hi]=levelFor(key); (slots[method]=slots[method]||[]).push({species:key,min:lo,max:hi,rarity:tier}); }
    }
  }
  if(!Object.keys(slots).length) continue;
  const maps=matchMaps(sec.header);
  if(!maps.length){ unmatched.push(sec.header); continue; }
  for(const real of maps) result[real]=mergeTable(result[real],slots);
}
for(const map of Object.keys(result)) for(const m of Object.keys(result[map])){
  const seen=new Set(); result[map][m]=result[map][m].filter(s=>{const k=s.species+s.rarity; return seen.has(k)?false:(seen.add(k),true);});
}
fs.writeFileSync("client/public/data/encounters.json", JSON.stringify(result));
console.log("maps:",Object.keys(result).length,"| sections:",sections.length);
console.log("unknown species:",[...unknownSp].join(" | ")||"NONE");
console.log("unmatched headers ("+unmatched.length+"):",unmatched.join(" | "));
