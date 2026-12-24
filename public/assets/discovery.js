"use strict";
const Discovery = (() => {
  const groups = [
    ["ディープスロート","deepthroat","deep throat","deep-throat","ディープ・スロート","sâu họng"],
    ["イラマチオ","irrumatio","イラマ"],
    ["寝取られ","ntr","netorare"],["不倫","affair","ngoại tình"],["誘惑","seduction","dụ dỗ","quyến rũ"],
    ["人妻","married woman","vợ người khác"],["熟女","mature","milf"],["女上司","female boss","sếp nữ","nữ cấp trên","女性上司","nữ trưởng phòng"],
    ["オフィス","office","văn phòng"],["出張","business trip","công tác","đi công tác"],["温泉","hot spring","suối nước nóng"],
    ["隣人","neighbor","hàng xóm"],["ドラマ","drama","cốt truyện"],["心理","psychological","tâm lý"],
    ["看護師","nurse","y tá"],["女教師","female teacher","cô giáo"],["再会","reunion","gặp lại"],
    ["恋愛","romance","tình cảm"],["媚薬","aphrodisiac"],["玩具","toy","toys","đồ chơi","大人のおもちゃ"],["バイブ","vibrator"],["ローター","rotor"],
    ["快感","pleasure"],["感度","sensitivity","sensitive"],["絶頂","climax"],["性感開発","sensual development"],
    ["年上女性","older woman"],["浮気","cheating"],["背徳","taboo"],["ストーリー重視","story","plot"],["興奮","arousal"]
  ];
  const fold = x => String(x||"").normalize("NFKC").toLowerCase().replace(/đ/g,"d")
    .normalize("NFD").replace(/[\u0300-\u036f]/g,"").normalize("NFC").replace(/[-・\s]+/g," ").trim();
  function tags(text){
    const s=fold(text);
    return groups.filter(g=>g.some(a=>/[ぁ-龯]/.test(a)?s.includes(fold(a)):
      (" "+s.replace(/[^a-z0-9]+/g," ")+" ").includes(" "+fold(a)+" ")));
  }
  function code(r){
    for(const field of [r.title,r.link,r.snippet]){
      const t=String(field||"").normalize("NFKC").toUpperCase();
      for(const m of t.matchAll(/(?:^|[^A-Z0-9])([A-Z]{2,8})[-_ ]?(\d{2,6})(?![A-Z0-9])/g)){
        if(!/^(DVD|HD|FHD|MP|AV|JAV|PART|VOL|PAGE|YEAR|HTTP|HTTPS|IMG|VIDEO|TOP|FULL|BEST|ID|JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)$/.test(m[1]))return m[1]+"-"+m[2];
      }
    }
    return "";
  }
  function clean(r){
    if(!r||typeof r.title!=="string"||!r.title.trim()||typeof r.link!=="string"||!/^https?:\/\/\S+$/i.test(r.link)||r.link.length>4096)return null;
    const out={link:r.link};
    if(typeof r.thumbnail==="string" && /^https?:\/\/\S+$/i.test(r.thumbnail) && r.thumbnail.length<=8192)out.thumbnail=r.thumbnail;
    for(const k of ["title","snippet","source","date"])out[k]=typeof r[k]==="string"?r[k].slice(0,k==="snippet"?900:300):"";
    const key=code({title:out.title});if(key)out.movieKey=key;
    for(const k of ["actor","maker","series","director","release","description","review"]){
      if(typeof r[k]==="string"&&r[k].trim())out[k]=r[k].trim().slice(0,k==="description"?5000:k==="review"?1400:120);
    }
    for(const k of ["tags","related"]){
      const list=typeof r[k]==="string"?r[k].split(/[,，;、|]/):r[k];
      if(Array.isArray(list))out[k]=list.filter(v=>typeof v==="string").map(v=>v.trim().slice(0,80)).filter(Boolean).slice(0,64);
    }
    return out;
  }
  function profile(r){
    const text=r.title+" "+(r.snippet||"");
    const actor=text.match(/(?:出演女優|出演者?|女優|actress|cast|diễn viên)\s*[:：]\s*([^|｜;,、。／/\n【】]{2,35})/i)?.[1]?.trim();
    const maker=text.match(/(?:メーカー|maker|studio|hãng)\s*[:：]\s*([^|｜;,、。／/\n【】]{2,35})/i)?.[1]?.trim();
    const words=fold(r.title.replace(/[a-z]{2,8}[-_ ]?\d{2,6}/ig,"")).match(/[a-z]{3,}|[一-龯]{2,6}|[ァ-ヶー]{3,}/g)||[];
    return {actor,maker,groups:tags(text),words:[...new Set(words.filter(w=>! /^(jav|movie|free|video|dvd|watch|online|the|with|from|full|sample|title|actress|studio|cast|maker|fanza|作品|品番|女優|出演|動画|無料|サンプル)$/.test(w)))].slice(0,10)};
  }
  function rank(r,ref){
    const p=profile(r), t=fold(r.title+" "+r.snippet);
    const hits=new Map();
    function hit(k,w){if(k)hits.set(k,Math.max(w,hits.get(k)||0));}
    if(ref.code&&ref.code===code(r))hit(ref.code,100);
    for(const g of ref.groups)if(p.groups.includes(g))hit(g[0],15);
    for(const k of [ref.actor,ref.maker])if(k&&t.includes(fold(k)))hit(k,7);
    for(const w of ref.words)if(t.includes(w)&&!ref.groups.some(g=>g.some(a=>fold(a)===w)))hit(w,2);
    return {score:[...hits.values()].reduce((a,b)=>a+b,0),why:[...hits.keys()].slice(0,5),actor:p.actor,maker:p.maker};
  }
  let db;
  async function access(mode,action){
    if(!db)db=await new Promise((resolve,reject)=>{
      const req=indexedDB.open("finder-catalog-v5",2);
      req.onblocked=()=>reject(Error("Đóng các tab Finder cũ rồi tải lại trang."));
      req.onupgradeneeded=e=>{
        const s=e.oldVersion?req.transaction.objectStore("items"):req.result.createObjectStore("items",{keyPath:"link"});
        s.createIndex("movieKey","movieKey");
        if(e.oldVersion){
          const cursor=s.openCursor();
          cursor.onsuccess=()=>{
            const c=cursor.result;if(!c)return;
            const movieKey=code({title:c.value.title});
            if(movieKey)c.update({...c.value,movieKey});
            c.continue();
          };
        }
      };
      req.onsuccess=()=>{req.result.onversionchange=()=>{req.result.close();db=null;};resolve(req.result);};
      req.onerror=()=>reject(req.error);
    });
    return new Promise((resolve,reject)=>{
      const tx=db.transaction("items",mode),req=action(tx.objectStore("items"));
      tx.oncomplete=()=>resolve(req?.result);
      tx.onabort=()=>reject(tx.error);
    });
  }
  return {fold,code,clean,profile,rank,tags,
    all:()=>access("readonly",s=>s.getAll()),
    count:()=>access("readonly",s=>s.count()),
    edit:r=>access("readwrite",s=>s.put(clean(r))),
    byCode:key=>access("readonly",s=>s.index("movieKey").getAll(key)),
    save:rows=>access("readwrite",s=>{
      const updates=new Map();
      for(const r of rows){const item=clean(r);if(item)updates.set(item.link,{...updates.get(item.link),...item});}
      for(const item of updates.values()){
        const q=s.get(item.link);
        q.onsuccess=()=>{
          const old=q.result;
          if(!old||old.movieKey!==item.movieKey){s.put(item);return;}
          const merged={...old,...item};
          for(const k of ["snippet","date","source"])if(!item[k]&&old[k])merged[k]=old[k];
          s.put(merged);
        };
      }
    }),
    clear:()=>access("readwrite",s=>s.clear())};
})();
