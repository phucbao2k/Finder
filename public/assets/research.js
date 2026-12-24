"use strict";
const Research=(()=>{
 const D=Discovery, fold=D.fold;
 const labels={actor:"Diễn viên",maker:"Hãng",series:"Series",director:"Đạo diễn",release:"Ngày phát hành"};
 const fields=Object.keys(labels);
 const uniq=xs=>[...new Set(xs.filter(Boolean))];
 const words=x=>String(x||"").split(/[,，;、|]/).map(s=>s.trim()).filter(Boolean);
 const host=r=>{try{return new URL(r.link).hostname.replace(/^www\./,"");}catch{return "";}};
 const plain=r=>[r.title,r.snippet,r.description,...(r.tags||[])].filter(Boolean).join(" ");
 const alias=t=>D.tags(t).find(g=>g.some(x=>fold(x)===fold(t)))?.[0]||t;
 const strip=s=>String(s||"").replace(/\b[a-z]{2,8}[-_]?\d{2,6}\b/ig," ").replace(/\s+/g," ").trim();
 const intersects=(a,b)=>a.filter(x=>b.some(y=>fold(x)===fold(y)));
 function intent(text){
  const code=D.code({title:text});
  const similar=!!code&&/\b(?:giong|nhu|tuong tu|similar|like)\b|類似|似て/.test(fold(text));
  const ignoreActor=/khong (?:can|quan trong) (?:cung |trung )?dien vien|bat ky dien vien/.test(fold(text));
  const ignoreMaker=/khong can (?:cung |trung )?hang/.test(fold(text));
  const avoid=[],must=[];
  let focus=strip(text).replace(/không (?:cần|quan trọng) (?:cùng |trùng )?(?:diễn viên|hãng)|bất kỳ diễn viên/giu," ");
  focus=focus.replace(/(?:^|[,; ]+)(loại trừ|tránh|không có|bắt buộc|phải có)\s*:?\s*([^,;.!]+)/giu,(_,op,value)=>{
   const g=D.tags(value);
   (/bắt|phải/i.test(op)?must:avoid).push(...(g.length?g.map(t=>t[0]):[value.trim()]));return " ";
  }).replace(/tương tự|giống|như|tìm phim|tìm code|similar to|phim có|類似/giu," ").replace(/^[\s,.:;]+|[\s,.:;]+$/g,"").trim();
  return {code,similar,ignoreActor,ignoreMaker,focus,avoid,must};
 }
 function reviewSignals(text){
  const signals=[];
  for(const part of text.split(/[。.!?！？;\n]+/u)){
   const t=fold(part);
   if(!t.trim())continue;
   const negative=/khong tu nhien|thieu tu nhien|guong|gượng|不自然|わざとらし|棒読み|unnatural|wooden acting/.test(t);
   if(negative)signals.push("Diễn xuất bị chê gượng");
   else if(/tu nhien|自然な演技|演技が自然|natural acting/.test(t))signals.push("Khen diễn xuất tự nhiên");
   if(/noi dung nhat|cot truyen yeu|脚本が弱い|ストーリーが薄い|weak plot/.test(t))signals.push("Chê cốt truyện");
   else if(/cot truyen hay|ストーリーが良い|脚本が良|good plot/.test(t))signals.push("Khen cốt truyện");
   if(/cham qua|展開が遅い|too slow/.test(t))signals.push("Chê nhịp chậm");
  }
  return uniq(signals);
 }
 function evidence(raw){
  const r=D.clean(raw);if(!r)return null;
  const code=D.code({title:r.title});if(!code)return null;
  const text=plain(r);
  const p=D.profile(r);
  const attr=(re)=>text.match(re)?.[1]?.trim();
  const f={actor:r.actor||p.actor,maker:r.maker||p.maker,
   director:r.director||attr(/(?:監督|director|đạo diễn)\s*[:：]\s*([^|｜;,、。／/\n【】]{2,50})/i),
   series:r.series||attr(/(?:シリーズ|series|loạt phim)\s*[:：]\s*([^|｜;,、。／/\n【】]{2,50})/i),
   release:r.release||attr(/(?:配信日|発売日|release date|ngày phát hành)\s*[:：]\s*(\d{4}[年./-]\d{1,2}[月./-]\d{1,2}日?)/i)};
  const review=(r.review||(/レビュー|口コミ|感想|\breviews?\b/i.test(r.title)?r.snippet:"")||r.snippet.match(/(?:レビュー|感想|review|nhận xét)\s*[:：]\s*(.{3,500})/iu)?.[1]||"").slice(0,1400);
  const body=(review&&review===r.snippet?text.replace(review,""):text).replace(/(?:レビュー|感想|review|nhận xét)\s*[:：].*$/iu,"");
  const notes=reviewSignals(review);
  const tags=uniq([...D.tags(body).map(g=>g[0]),...(r.tags||[]).map(alias)]);
  const related=uniq((r.related||[]).map(title=>D.code({title}))).filter(x=>x!==code);
  return {code,r,body,f,tags,related,review,notes,reviewTags:D.tags(review.split(/[。.!?！？;\n]+/u).filter(s=>!/(?:khong co|khong thay|without|no |なし|ない|無い)/.test(fold(s))).join(" ")).map(g=>g[0]),host:host(r)};
 }
 function catalog(rows){
  const out=new Map(),byURL=new Map();
  for(const raw of rows){
   if(!raw?.link)continue;
   const prev=byURL.get(raw.link);
   byURL.set(raw.link,{...prev,...raw});
  }
  for(const raw of byURL.values()){
   const e=evidence(raw);if(!e)continue;
   if(!out.has(e.code))out.set(e.code,{code:e.code,docs:[]});
   out.get(e.code).docs.push(e);
  }
  for(const p of out.values()){
   const ds=p.docs;
   ds.sort((a,b)=>b.body.length-a.body.length);
   p.fields=Object.fromEntries(fields.map(k=>[k,uniq(ds.flatMap(e=>k==="actor"?words(e.f[k]):[e.f[k]]))]));
   p.tags=uniq(ds.flatMap(e=>e.tags));p.related=uniq(ds.flatMap(e=>e.related));
   p.reviews=ds.filter(e=>e.review);p.notes=uniq(p.reviews.flatMap(e=>e.notes));p.hosts=uniq(ds.map(e=>e.host));
   p.conflicts=fields.filter(k=>k!=="actor"&&new Set(p.fields[k].map(fold)).size>1);
   p.text=ds.map(e=>e.body).join(" | ");
   p.vector=uniq([...p.tags,...p.fields.series,...ds.slice(0,4).map(e=>strip(e.body).slice(0,185))]).join(" · ").slice(0,760);
  }
  return out;
 }
 function known(p,k){return p&&!p.conflicts.includes(k)?p.fields[k]:[];}
 function edge(a,b,opts){
  if(!a||!b||a===b)return [];
  const marks=[];
  if(a.related.includes(b.code)||b.related.includes(a.code))marks.push(["Liên kết trực tiếp",18]);
  for(const [k,w] of [["series",14],["director",7],["actor",5],["maker",3]]){
   if((k==="actor"&&opts.ignoreActor)||(k==="maker"&&opts.ignoreMaker))continue;
   const same=intersects(known(a,k),known(b,k));if(same.length)marks.push([labels[k]+" · "+same[0],w]);
  }
  const tags=a.tags.filter(t=>b.tags.includes(t));
  if(tags.length)marks.push(["Tag chung · "+tags.slice(0,4).join(", "),Math.min(18,6*tags.length)]);
  return marks;
 }
 const sum=edges=>edges.reduce((n,e)=>n+e[1],0);
 function matches(p,t){
  const tag=alias(t);
  if(p.tags.includes(tag))return true;
  if(D.tags(t).some(g=>g[0]===tag))return false;
  return fold(p.text).includes(fold(t));
 }
 function plans(seed,opts,pivot){
  const typed=uniq([...opts.required.map(alias),...D.tags(opts.focus).map(g=>g[0])]);
  const explicit=typed.length||opts.focus.trim();
  const input=explicit?typed:(seed?.tags||[]).slice(0,2);
  const main=uniq([...input.slice(0,4),...(!D.tags(opts.focus).length?[opts.focus]:[]),opts.actor,opts.maker,opts.year]);
  const fallback=strip(seed?.docs[0].r.title).slice(0,75);
  if(!main.length&&fallback)main.push(fallback);
  if(!main.length&&known(seed,"series")[0])main.push(known(seed,"series")[0]);
  const en=input.map(t=>D.tags(t)[0]?.[1]||t);
  const paths=[];
  function add(label,parts,tail){
   const phrase=uniq(parts).join(" ").trim();
   if(!phrase)return;
   const q=(phrase+" "+tail+" "+opts.avoid.map(t=>'-"'+alias(t).replace(/"/g,"")+'"').join(" ")).trim().slice(0,480);
   if(!paths.some(x=>x.q===q))paths.push({label,q});
  }
  if(explicit){
   const focused=uniq([...input.slice(0,2),...(!D.tags(opts.focus).length?[opts.focus]:[]),opts.actor,opts.maker]);
   add("Chủ đề",focused,"(site:javlibrary.com OR site:javdatabase.com/movies/ OR site:javdb.com/v/ OR site:dmm.co.jp)");
  }
  if(!explicit)add("Chủ đề",main,"作品 品番");
  add("Từ đồng nghĩa",en.length?en.slice(0,4):main,explicit?"JAV (site:javdatabase.com/movies/ OR site:javlibrary.com OR site:javdb.com/v/)":"JAV");
  if(explicit)add("Tìm mở rộng",main.slice(0,2),"JAV 品番");
  for(const k of ["series","director","actor","maker"]){
   if(k==="actor"&&opts.ignoreActor||k==="maker"&&opts.ignoreMaker)continue;
   const x=known(seed,k)[0];if(x)add(labels[k],[x,...input.slice(0,2)],"作品 品番");
  }
  if(pivot&&pivot!==seed)add("Mở rộng qua "+pivot.code,[...input.slice(0,2),...pivot.tags.slice(0,3),...known(pivot,"series")],"関連作品");
  add("Nhận xét",main.slice(0,3),"レビュー 感想 品番");
  if(opts.root)add("Đánh giá mã mẫu",[opts.root],"レビュー 口コミ");
  return paths;
 }
 function rank(db,opts){
  const root=db.get(opts.root),pivot=db.get(opts.pivot);
  const all=[...db.values()].filter(p=>p.code!==opts.root&&p.code!==opts.pivot&&
    !opts.skip.has(p.code)&&opts.required.every(t=>matches(p,t))&&!opts.avoid.some(t=>matches(p,t)));
  const direct=new Map(all.map(p=>[p,edge(root,p,opts)]));
  const anchors=all.filter(p=>sum(direct.get(p))>=12).sort((a,b)=>sum(direct.get(b))-sum(direct.get(a))).slice(0,12);
  const wanted=uniq([...opts.required.map(alias),...D.tags(opts.focus).map(g=>g[0])]);
  const results=[];
  for(const p of all){
   const reasons=direct.get(p).slice(),hits=wanted.filter(t=>matches(p,t));
   if(hits.length)reasons.push(["Ưu tiên · "+hits.join(", "),Math.round(32*hits.length/wanted.length)]);
   if(opts.focus&&fold(p.text).includes(fold(opts.focus)))reasons.push(["Đúng cụm mô tả",12]);
   for(const [k,v] of [["actor",opts.actor],["maker",opts.maker]]){
    if(v&&known(p,k).some(t=>fold(t).includes(fold(v))))reasons.push([labels[k]+" · "+v,14]);
   }
   if(opts.field&&!intersects(known(p,opts.field),known(pivot,opts.field)).length)continue;
   const links=[];
   if(opts.twoHop){
    for(const mid of anchors){
     if(mid===p)continue;
     const e=edge(mid,p,opts);
     if(sum(e)<12||!e.some(([label])=>!label.startsWith("Tag chung")))continue;
     links.push(mid.code);if(links.length===3)break;
    }
    if(links.length)reasons.push(["Qua "+links.join(", "),links.length*3]);
   }
   if(pivot&&pivot!==root){
    const affinity=sum(edge(pivot,p,opts));
    if(affinity&&reasons.length)reasons.push(["Gần "+pivot.code,Math.min(7,Math.ceil(affinity/3))]);
   }
   const refReview=uniq((root?.reviews||[]).flatMap(e=>e.reviewTags));
   const reviewTerms=uniq(p.reviews.flatMap(e=>e.reviewTags)).filter(t=>(wanted.length?wanted:[...(root?.tags||[]),...refReview]).includes(t));
   const requested=reviewSignals(opts.focus);
   if(!requested.length&&root?.notes.length&&!opts.focus)requested.push(...root.notes);
   if(/tu nhien/.test(fold(opts.focus))&&!requested.length)requested.push("Khen diễn xuất tự nhiên");
   const opinions=intersects(p.notes,requested);
   if(opinions.length)reasons.push(["Nhận xét · "+opinions.join(", "),8]);
   if(reviewTerms.length)reasons.push(["Nhận xét nhắc "+reviewTerms.join(", "),4]);
   if(reasons.length&&p.hosts.length>1)reasons.push([p.hosts.length+" tên miền",Math.min(4,p.hosts.length)]);
   const score=sum(reasons);
   const row=p.docs[0].r;
   results.push({...row,source:p.docs[0].host,date:known(p,"release")[0]||row.date,actor:p.fields.actor.join(", "),maker:p.fields.maker.join(" / "),sources:p.docs.map(d=>d.r.link),
    thumbnail:p.docs.find(d=>d.r.thumbnail)?.r.thumbnail,why:reasons.map(r=>r[0]),score,focusHits:hits.length,textAI:p.vector,via:links,mode73:true});
  }
  return results.sort((a,b)=>b.focusHits-a.focusHits||b.score-a.score||a.title.localeCompare(b.title));
 }
 return {intent,catalog,plans,rank,labels,strip,alias,host,words,uniq};
})();
