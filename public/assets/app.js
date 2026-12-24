(() => {
"use strict";
const $ = id => document.getElementById(id);
const DEFAULT_API = "https://jav-discovery-engine-api.onrender.com";
const KEYS = {api:"jf4_api_base",saved:"jf4_saved",history:"jf4_history",recent:"jf4_recent",imageCache:"jf43_image_cache"};
const read = (key, fallback=[]) => { try { return JSON.parse(localStorage.getItem(key) || JSON.stringify(fallback)); } catch { return fallback; } };
const state = {
  apiBase:(localStorage.getItem(KEYS.api)||localStorage.getItem("jde_api_base")||DEFAULT_API).replace(/\/+$/,""),
  tags:[], selected:new Set(), results:[], images:[], seenCodes:new Set(), seenLinks:new Set(),
  baseQuery:"", originalFilters:null, refreshBusy:false, searchBusy:false, refreshRound:0, layout:"visual",
  saved:read(KEYS.saved,read("jde_saved_candidates",[])), history:read(KEYS.history,[]), recent:read(KEYS.recent,[]),
  currentDetail:null, lastPrompt:""
};

const norm = s => String(s||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim();
const escapeHtml = s => String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const apiUrl = p => state.apiBase.replace(/\/+$/,"")+p;
function setStatus(msg,error=false){$("status").textContent=msg;$("status").classList.toggle("error",error);}
function setBackend(ok,text){["backendDot","topBackendDot"].forEach(id=>{$(id).className="pulse "+(ok===true?"online":ok===false?"offline":"");});$("backendLabel").textContent=text;$("topBackendText").textContent=text;}
async function requestJson(url,options={},timeout=95000){
 const c=new AbortController(),t=setTimeout(()=>c.abort(),timeout);
 try{const r=await fetch(url,{...options,signal:c.signal});const d=await r.json().catch(()=>({}));
 if(!r.ok)throw new Error(d.error||`HTTP ${r.status}`);return d;
 }catch(e){if(e.name==="AbortError")throw new Error("Quá thời gian chờ. Render có thể đang khởi động.");if(e instanceof TypeError)throw new Error("Không kết nối được backend. Kiểm tra URL / mạng / CORS.");throw e;}
 finally{clearTimeout(t);}
}
async function apiSearch(query,mode="web",sort="relevance",start=0){return requestJson(apiUrl("/api/search"),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({query,mode,sort,start})});}
function extractCode(r){return Discovery.code(r);}
function identity(r){const code=extractCode(r);return code?"code:"+code:"url:"+r.link.split("#")[0];}
function addTag(label,category="Từ khóa liên quan"){if(!label||state.tags.some(t=>norm(t.label)===norm(label)))return;state.tags.push({id:"t"+Math.random().toString(36).slice(2),label,category});}
function analyzeTags(){
 const raw=$("brief").value.trim();if(!raw){setStatus("Nhập mô tả trước khi phân tích tag.",true);return;}
 state.tags=[];state.selected.clear();const chunks=raw.split(/[+,;\n]+/).map(x=>x.trim()).filter(Boolean);
 chunks.forEach(x=>addTag(x,"Từ khóa gốc"));
 let matched=0;
 for(const group of Discovery.tags(raw)){
  matched++;addTag(group[0],"Tag tiếng Nhật");addTag(group[1],"Tag tiếng Anh");
 }
 state.tags.forEach(t=>{if(t.category==="Từ khóa gốc"||t.category==="Tag tiếng Nhật")state.selected.add(t.id);});
 renderTags();$("tagWorkspace").classList.remove("hidden");
 setStatus(`Đã tạo ${state.tags.length} tag bằng bộ quy tắc cục bộ (${matched} nhóm nhận diện). Đây chưa phải phân tích AI.`);
}
function renderTags(){
 const box=$("tagGroups");box.replaceChildren();[...new Set(state.tags.map(t=>t.category))].forEach(cat=>{
 const section=document.createElement("div");section.className="tag-category";const h=document.createElement("h4");h.textContent=cat;const cloud=document.createElement("div");cloud.className="tag-cloud";
 state.tags.filter(t=>t.category===cat).forEach(t=>{const b=document.createElement("button");b.className="tag"+(state.selected.has(t.id)?" active":"");b.textContent=t.label;b.type="button";b.onclick=()=>{state.selected.has(t.id)?state.selected.delete(t.id):state.selected.add(t.id);renderTags();};cloud.append(b);});
 section.append(h,cloud);box.append(section);
 });
 $("tagCount").textContent=`${state.selected.size} đã chọn`;
}
function persist(key,value){try{localStorage.setItem(key,JSON.stringify(value));}catch(e){dbError(e);}}
function selectedTags(){return state.tags.filter(t=>state.selected.has(t.id)).map(t=>t.label);}
function currentFilters(){return {brief:$("brief").value.trim(),actress:$("actress").value.trim(),maker:$("maker").value.trim(),mood:$("mood").value.trim(),year:$("year").value,priority:$("priority").value,preview:$("previewOnly").checked,tags:selectedTags()};}
function buildQuery(f,extra=[]){
 if(extractCode({title:f.brief})===f.brief.toUpperCase()&&f.brief&&!f.mood&&!f.actress&&!f.maker&&!f.tags.length&&!f.year)return f.brief;
 const p=[f.brief,...f.tags,f.actress,f.maker,f.mood,f.year,...extra];
 const priority={code:"品番 作品名 メーカー 発売日",actress:"女優 出演作品",maker:"メーカー シリーズ 品番",mood:"ジャンル シチュエーション 内容",balanced:"JAV 作品 品番 女優"};
 p.push(priority[f.priority]||priority.balanced);
 if(f.preview)p.push("ジャケット 画像 サンプル");
 return [...new Set(p.map(x=>String(x||"").trim()).filter(Boolean))].join(" ").slice(0,480);
}
function queryLink(query){return "https://www.google.com/search?q="+encodeURIComponent(query);}
let googleBridge,bridgeTimer;
function armBridge(){
 try{
  const id=crypto.randomUUID();
  googleBridge?.close();clearTimeout(bridgeTimer);
  const ch=googleBridge=new BroadcastChannel("finder63-"+id);
  const expire=()=>{ch.close();if(localStorage.getItem("finder63return")===id)localStorage.removeItem("finder63return");};
  bridgeTimer=setTimeout(expire,600000);
  ch.onmessage=e=>{
   if(typeof e.data!=="string"||e.data.length>350000||state.searchBusy)return;
   $("googleData").value=e.data;readImport();ch.postMessage("accepted");
   clearTimeout(bridgeTimer);setTimeout(expire,500);
  };
  localStorage.setItem("finder63return",id);
 }catch{}
}
function directGoogle(images){
 const f=currentFilters();
 const quote=t=>'"'+t.replace(/"/g," ")+'"';
 const parts=[f.brief,f.actress,f.maker,f.mood,...f.tags,...requiredTags().map(quote),f.year].filter(Boolean);
 if(!images&&(byExample||R.intent(f.brief).similar)&&R.intent(f.brief).code){const t=R.intent(f.brief);const x=[$("focus73").value,t.focus,f.mood,...requiredTags()].filter(Boolean).join(" ");parts[0]=D.tags(x).map(g=>g[0]).join(" ")||x||t.code;}
 if(!parts.length)return setStatus("Nhập mã hoặc mô tả để mở Google.",true);
 const query=[...new Set(parts),...avoidTags().map(t=>"-"+quote(t))].join(" ");
 if(!images)armBridge();
 const jp=(byExample?[]:D.tags(f.brief)).map(g=>g[0]).filter(t=>!query.includes(t));
 window.open(queryLink(images?query:[query,...jp.slice(0,3),JavImport.sites].join(" "))+(images?"&udm=2":""),"_blank","noopener,noreferrer");
}
function makePrompt(f){return ["Nghiên cứu metadata JAV theo mô tả sau:",`Mô tả: ${f.brief||"Không có"}`,`Tag: ${f.tags.join(", ")||"Không có"}`,`Diễn viên: ${f.actress||"Không giới hạn"}`,`Hãng / mã: ${f.maker||"Không giới hạn"}`,`Mood: ${f.mood||"Không giới hạn"}`,`Năm: ${f.year||"Không giới hạn"}`,"Tìm catalog Nhật và nguồn đáng tin cậy. Không tự tạo mã; phân biệt dữ kiện xác nhận với suy luận."].join("\n");}
function addHistory(query,filters){const item={query,filters,at:new Date().toISOString()};state.history=[item,...state.history.filter(x=>x.query!==query)].slice(0,100);persist(KEYS.history,state.history);renderCounts();}
function saveCandidate(r){
 const key=identity(r);if(state.saved.some(x=>x.identity===key||x.link===r.link))return false;
 state.saved.unshift({...r,identity:key,savedAt:new Date().toISOString()});state.saved=state.saved.slice(0,500);persist(KEYS.saved,state.saved);renderCounts();return true;
}
function renderCounts(){$("historyCount").textContent=state.history.length;$("savedCount").textContent=state.saved.length;$("recentCount").textContent=state.recent.length;}
const pending=new Map(), memory=new Map();
let observer, allowance=0, cacheSnapshot={};
function galleryFor(r){
 if($("localOnly").checked||active?.imported||active?.offline73)return [];
 const code=extractCode(r);
 const imgs=memory.get(code)||getCachedImages(code)||r.gallery;
 return imgs?.length?imgs:r.thumbnail?[{thumbnail:r.thumbnail,title:r.title,link:r.link}]:[];
}
function visualFor(r,index){
 const code=extractCode(r),imgs=galleryFor(r);
 if(!imgs.length){
  const label=active?.offline73?"HỒ SƠ":active?.imported?"GOOGLE JAV":$("localOnly").checked?"KHO MÁY":pending.has(code)?"ĐANG TẢI ẢNH…":memory.has(code)?"CHƯA TÌM THẤY ẢNH":code?"MỞ CHI TIẾT ĐỂ TẢI ẢNH":"CHƯA CÓ ẢNH";
  return `<div class="card-visual code-gallery-empty"><span>${label}<br>${escapeHtml(code||"")}</span></div>`;
 }
 return `<div class="code-gallery"><div class="code-gallery-track">${imgs.map((im,i)=>`<button class="code-gallery-item" type="button" data-image-index="${i}" aria-label="Mở ảnh ${i+1}"><img src="${escapeHtml(im.thumbnail||im.original)}" loading="${index<3&&!i?"eager":"lazy"}" fetchpriority="${index===0&&!i?"high":"auto"}" decoding="async" referrerpolicy="no-referrer" alt="${escapeHtml(im.title||code||"Preview")}"></button>`).join("")}</div><div class="code-gallery-foot"><span>${imgs.length} ảnh · ${escapeHtml(code||"Nguồn web")}</span><span>${imgs.length>1?"Vuốt ngang ↔":"Phóng to"}</span></div></div>`;
}
function cardHtml(r,index){
 const code=extractCode(r),visual=visualFor(r,index);
 return `<article class="result-card">${visual}<div class="card-body"><div class="card-topline"><span class="source-label">${escapeHtml(r.source||"Nguồn web")}</span><span class="confidence-label">${code?"Mã phát hiện · chưa xác minh":"Chưa xác định mã"}</span></div><h3 class="movie-card-title">${escapeHtml(r.title||"Không có tiêu đề")}</h3><p class="movie-snippet">${escapeHtml(r.snippet||"Nguồn không cung cấp mô tả.")}</p><div class="movie-meta">${code?`<span class="meta-chip code-chip">${escapeHtml(code)}</span>`:""}<span class="meta-chip">${escapeHtml(r.date||"Năm chưa xác định")}</span><span class="meta-chip">${escapeHtml(r.source||"Nguồn chưa xác định")}</span></div><div class="movie-meta"><span class="meta-chip unknown">Diễn viên · ${escapeHtml(r.actor||"chưa rõ")}</span><span class="meta-chip unknown">Hãng · ${escapeHtml(r.maker||"chưa rõ")}</span><span class="meta-chip unknown">${Number.isFinite(r.cos)?"AI "+r.cos.toFixed(3)+(r.roleBoost>0?" · trùng vai":r.roleBoost<0?" · khác vai":"")+" · ":""}${r.score||0} ${r.mode73?"điểm hồ sơ":"điểm từ khóa"} · ${escapeHtml(r.mode73?(r.why?.[0]||"gần nghĩa theo E5"):(r.why?.join(", ")||"chưa khớp từ khóa"))} · ${r.sources?.length||1} nguồn${r.local?" · kho máy":""}</span></div>${why73(r)}<div class="card-actions">${r.mode73?'<button data-skip73="'+escapeHtml(code)+'">Ẩn trong phiên</button>':''}<a href="${escapeHtml(queryLink(code||r.title))}" target="_blank" rel="noopener noreferrer">Google ↗</a><a href="${escapeHtml(queryLink(code||r.title))}&amp;udm=2" target="_blank" rel="noopener noreferrer">Google Ảnh ↗</a><a href="${escapeHtml(r.link||"#")}" target="_blank" rel="noopener noreferrer">Mở nguồn ↗</a><button data-detail="${escapeHtml(r.link||"")}">Chi tiết</button><button data-save="${escapeHtml(r.link||"")}">${state.saved.some(x=>x.link===r.link)?"✓ Đã lưu":"+ Lưu ứng viên"}</button><button data-related="${escapeHtml(r.link||"")}">Tìm tương tự</button></div></div></article>`;
}
function showPanel(){
 const panel=$("resultsPanel");
 panel.classList.toggle("imported",!!active?.imported);
 panel.classList.remove("hidden");
 if($("page-discover").classList.contains("active"))panel.scrollIntoView({block:"start"});
}
function renderResults(){
 observer?.disconnect();
 cacheSnapshot=readImageCache();
 const box=$("results");box.className=`movie-grid ${state.layout}`;box.innerHTML=state.results.length?state.results.map(cardHtml).join(""):'<div class="empty-state">Chưa có kết quả. Hãy tìm kiếm hoặc thử Smart Refresh.</div>';
 $("resultCount").textContent=`${state.results.length} kết quả trong phiên`;
 $("resultSummary").textContent=`${state.results.length} kết quả từ web hoặc kho máy. Mã phát hiện từ tiêu đề/snippet chưa được xác minh tại catalog.`;
 paint73();
 box.querySelectorAll("[data-detail]").forEach(b=>b.onclick=()=>{const r=state.results.find(x=>x.link===b.dataset.detail);if(r)openDetail(r);});
 box.querySelectorAll("[data-save]").forEach(b=>b.onclick=()=>{const r=state.results.find(x=>x.link===b.dataset.save);if(r&&saveCandidate(r)){b.textContent="✓ Đã lưu";setStatus("Đã lưu ứng viên vào thư viện trên thiết bị.");}else setStatus("Ứng viên này đã được lưu.",true);});
 box.querySelectorAll("[data-related]").forEach(b=>b.onclick=()=>{const r=state.results.find(x=>x.link===b.dataset.related);if(r)refreshFromResult(r);});
 Array.from(box.children).forEach((card,i)=>{
  const r=state.results[i];
  if(!r)return;
  bindPreview(card,r);
  if(!active?.plan73&&allowance&&$("autoPreview").checked&&!$("localOnly").checked&&extractCode(r)&&!galleryFor(r).length)observer?.observe(card);
 });
}
function bindPreview(card,r){
 const imgs=galleryFor(r);
 card.querySelectorAll("[data-image-index]").forEach(b=>{
  const im=imgs[Number(b.dataset.imageIndex)],img=b.querySelector("img");
  b.onclick=()=>showLightbox(im);
  img.onerror=()=>{
   if(im.original&&img.getAttribute("src")!==im.original){img.src=im.original;return;}
   const track=b.parentNode;
   b.remove();
   if(track&&!track.children.length)track.textContent="Ảnh lỗi · Mở Chi tiết";
  };
  if(img.complete&&!img.naturalWidth)img.onerror();
 });
}
function updatePreview(code){
 state.results.forEach((r,i)=>{
  if(extractCode(r)!==code)return;
  const card=$("results").children[i];
  if(!card)return;
  card.firstElementChild.outerHTML=visualFor(r,i);
  bindPreview(card,r);
 });
 if(state.currentDetail&&extractCode(state.currentDetail)===code)paintDetail(state.currentDetail);
}
function autoLoad(entries){
 for(const e of entries){
  if(!e.isIntersecting||!e.target.isConnected||!allowance||!$("autoPreview").checked||$("localOnly").checked)continue;
  const r=state.results[Array.from($("results").children).indexOf(e.target)];
  if(!r)continue;
  const code=extractCode(r);
  if(!code||pending.has(code)||memory.has(code)||galleryFor(r).length)continue;
  allowance--;
  fetchImages(code,0).catch(()=>{});
 }
}

const IMAGE_REJECT_TERMS = [
 "大人のおもちゃ","アダルトグッズ","ラブグッズ","セックスグッズ","性具","玩具","おもちゃ",
 "バイブレーター","バイブ","ローター","ディルド","ペニスバンド","コックリング","ラブドール",
 "adult toy","sex toy","sex toys","vibrator","vibrators","dildo","dildos","love doll","love dolls",
 "adult novelty","adult novelties","sex product","sex products","lingerie store","toy shop"
];
const IMAGE_FILM_TERMS = [
 "dvd","ジャケット","サンプル","サンプル画像","作品","出演","女優","メーカー","品番",
 "screenshot","sample","cover","movie","film","av"
];
function normalizedCode(value){return String(value||"").toUpperCase().replace(/[^A-Z0-9]/g,"");}
function imageText(image){return `${image.title||""} ${image.source||""} ${image.link||""} ${image.original||""}`.toLowerCase();}
function imageCodeConflict(code,image){
 const text=`${image.title||""} ${image.link||""} ${image.original||""}`;
 const found=[normalizedCode(extractCode({title:text}))].filter(Boolean);
 return found.some(x=>x!==normalizedCode(code));
}
function imageIsRejectedProduct(image){
 const t=imageText(image);
 return IMAGE_REJECT_TERMS.some(term=>t.includes(term.toLowerCase()));
}
function imageRelevanceScore(code,image){
 const title=String(image.title||"").toLowerCase();
 const link=String(image.link||"").toLowerCase();
 const source=String(image.source||"").toLowerCase();
 const c=String(code||"").toLowerCase();
 let score=0;
 if(normalizedCode(title).includes(normalizedCode(c)))score+=45;
 if(normalizedCode(link).includes(normalizedCode(c)))score+=25;
 if(source.includes(c))score+=10;
 if(IMAGE_FILM_TERMS.some(term=>title.includes(term)))score+=15;
 if(/dvd|catalog|catalogue|video|javlibrary|fanza|dmm|javbus|javdatabase/i.test(`${source} ${link}`))score+=10;
 if(imageIsRejectedProduct(image))score-=150;
 return score;
}
function uniqueImages(images,code){
 const seen=new Set();
 return (images||[]).filter(im=>{
  const src=im.thumbnail||im.original;if(!src||imageCodeConflict(code,im)||imageIsRejectedProduct(im))return false;
  const key=String(im.original||src).split("?")[0];if(seen.has(key))return false;seen.add(key);return true;
 }).map(im=>({...im,_relevance:imageRelevanceScore(code,im)}))
   .filter(im=>im._relevance>=0)
   .sort((a,b)=>b._relevance-a._relevance)
   .slice(0,12);
}
function readImageCache(){
 try{return JSON.parse(localStorage.getItem(KEYS.imageCache)||"{}");}catch{return {};}
}
function writeImageCache(code,images){
 const cache=readImageCache(),now=Date.now();
 cache[code]={at:now,images:(images||[]).slice(0,12)};
 const entries=Object.entries(cache).sort((a,b)=>(b[1]?.at||0)-(a[1]?.at||0)).slice(0,120);
 cacheSnapshot=Object.fromEntries(entries);
 try{localStorage.setItem(KEYS.imageCache,JSON.stringify(Object.fromEntries(entries)));}catch{}
}
function getCachedImages(code){
 const entry=cacheSnapshot[code];
 if(!entry||!Array.isArray(entry.images)||Date.now()-entry.at>7*24*60*60*1000)return null;
 return entry.images;
}
function imageQueryForCode(code,variant=0){
 const excluded='-おもちゃ -玩具 -バイブ -ローター -ディルド -性具 -アダルトグッズ -"adult toy" -vibrator -dildo -"sex toy"';
 return variant===0
  ? `"${code}" (ジャケット OR サンプル画像 OR DVD OR 作品) ${excluded}`
  : `"${code}" (スチール OR 作品画像 OR sample) ${excluded}`;
}
function fetchImages(code,variant){
 if(pending.has(code))return pending.get(code);
 const task=apiSearch(imageQueryForCode(code,variant),"images").then(data=>{
  const first=variant?(memory.get(code)||getCachedImages(code)||[]):[];
  const imgs=uniqueImages([...first,...(data.images||[])],code);
  memory.set(code,imgs);
  if(imgs.length)writeImageCache(code,imgs);
  return imgs;
 }).finally(()=>{pending.delete(code);updatePreview(code);});
 pending.set(code,task);
 updatePreview(code);
 return task;
}
function paintDetail(r){
 if(state.currentDetail!==r||$("localOnly").checked)return;
 const imgs=galleryFor(r),gallery=$("detailGallery"),old=$("detailContent").querySelector(".detail-cover");
 gallery.replaceChildren();
 if(!imgs.length){
  old.replaceWith(Object.assign(document.createElement("div"),{className:"detail-cover",textContent:pending.has(extractCode(r))?"Đang tìm ảnh…":"Chưa có ảnh"}));
  return;
 }
 function photo(im,fail){
  const img=new Image();
  img.referrerPolicy="no-referrer";img.alt=im.title||"Preview";
  img.onerror=()=>{
   if(im.original&&img.getAttribute("src")!==im.original)img.src=im.original;
   else fail();
  };
  img.src=im.thumbnail||im.original;
  return img;
 }
 const cover=photo(imgs[0],()=>cover.alt="Không tải được ảnh nguồn");
 cover.className="detail-cover";cover.onclick=()=>showLightbox(imgs[0]);old.replaceWith(cover);
 imgs.slice(0,8).forEach(im=>{
  const b=document.createElement("button");
  b.append(photo(im,()=>b.remove()));b.onclick=()=>showLightbox(im);gallery.append(b);
 });
}
const D=Discovery;
let active=null, pages=new Map(), previous=[];
const dbError=e=>{$("catalogCount").textContent="Kho cục bộ gặp lỗi · "+e.message;};
async function updateCount(){
 try{$("catalogCount").textContent=(await D.count())+" nguồn trên thiết bị";}catch(e){dbError(e);}
}
const R=Research;
let byExample=false;
function chooseMode(on){
 byExample=on;
 $("ref73").hidden=!on;
 $("classic73").setAttribute("aria-pressed",String(!on));
 $("similar73").setAttribute("aria-pressed",String(on));
 $("brief").placeholder=on?"Nhập mã phim mẫu":"Nhập mã, tên diễn viên hoặc mô tả…";
}
function resetSession73(){
 invalidate(true);closeDetail();previous=[];pages=new Map();active=null;state.results=[];allowance=0;
 $("googleData").value="";$("backList").hidden=true;renderResults();$("resultsPanel").classList.add("hidden");
}
function init73(){
 $("classic73").onclick=()=>chooseMode(false);
 $("similar73").onclick=()=>{chooseMode(true);$("brief").focus();};
 $("store73").onclick=async()=>{
  try{
   const rows=JavImport.parse($("googleData").value).accepted;
   if(!rows.length)throw Error("Không có nguồn đạt bộ lọc.");
   await D.save(rows);await updateCount();
   $("importNote").textContent="Đã lưu "+rows.length+" nguồn. Tìm trong kho để dùng chung với các lô trước.";
  }catch(e){$("importNote").textContent=e.message;}
 };
}
function why73(r){
 if(!r.mode73)return "";
 const list=r.why.map(x=>"<li>"+escapeHtml(x)+"</li>").join("");
 return '<details class="why73"><summary>Vì sao được gợi ý?</summary><ul>'+list+
 (Number.isFinite(r.cos)?"<li>Độ gần E5 · "+r.cos.toFixed(3)+"</li>":"")+
 '</ul><small>Điểm dùng để sắp xếp. Xem Chi tiết để đối chiếu nguồn.</small></details>';
}
function proof73(p){
 if(!p)return "";
 const e=escapeHtml;
 const fields=Object.keys(R.labels).filter(k=>p.fields[k].length);
 const html=fields.map(k=>'<li>'+R.labels[k]+' · '+e(p.fields[k].join(" / "))+(p.conflicts.includes(k)?' <span class="warn73">Nguồn ghi khác nhau</span>':'')+'</li>').join("");
 return '<section class="proof73"><b>'+e(p.code)+'</b> · '+p.docs.length+' nguồn · '+p.hosts.length+' tên miền<ul>'+html+
 (p.tags.length?'<li>Tag nhận diện · '+e(p.tags.join(", "))+'</li>':'')+
 (p.related.length?'<li>Mã liên quan đã nhập · '+e(p.related.join(", "))+'</li>':'')+'</ul>'+
 (p.reviews.length?'<b>Nhận xét · '+p.reviews.length+'</b>'+p.reviews.map(d=>'<p>'+e(d.review)+(d.notes.length?'<br><small>'+e(d.notes.join(' · '))+'</small>':'')+' <a rel="noopener noreferrer" target="_blank" href="'+e(d.r.link)+'">'+e(d.host)+' ↗</a></p>').join("")+'<small>Ý kiến trích từ dữ liệu nguồn. Nhắc đến một tag không chứng minh nội dung phim.</small>':'<small>Chưa có nhận xét được ghi rõ.</small>')+
 p.docs.map(d=>'<details><summary>'+e(d.host)+' · Đối chiếu</summary><p>'+e(d.r.title)+'</p><ul>'+
 fields.filter(k=>d.f[k]).map(k=>'<li>'+R.labels[k]+' · '+e(d.f[k])+'</li>').join("")+
 (d.tags.length?'<li>Tag · '+e(d.tags.join(", "))+'</li>':'')+'</ul><p>'+e(d.r.description||d.r.snippet)+'</p><a target="_blank" rel="noopener noreferrer" href="'+e(d.r.link)+'">Mở nguồn ↗</a></details>').join("")+'</section>';
}
async function detail73(row){
 const slot=document.createElement("div");
 $("detailContent").querySelector(".detail-head").after(slot);
 const code=extractCode(row);if(!code)return;
 const profile=active?.db73?.get(code);
 const rows=profile?profile.docs.map(d=>d.r):active?.imported||await D.byCode(code).catch(()=>[]);
 if(state.currentDetail!==row)return;
 const p=profile||R.catalog(rows.some(x=>x.link===row.link)?rows:[...rows,row]).get(code);
 slot.innerHTML=proof73(p);
 if(!p||active?.imported)return;
 const src=p.docs.find(d=>d.r.link===row.link)?.r||p.docs[0].r;
 const form=document.createElement("details");
 form.className="proof73";
 const labels={actor:"Diễn viên",maker:"Hãng",series:"Series",director:"Đạo diễn",tags:"Tag (cách nhau bằng dấu phẩy)",related:"Mã phim liên quan",description:"Mô tả bổ sung",review:"Nhận xét theo nguồn"};
 form.innerHTML='<summary>Bổ sung hồ sơ · '+escapeHtml(R.host(src))+'</summary><p>Chỉ ghi thông tin của nguồn đang mở. Lưu vào kho máy rồi tìm lại để cập nhật xếp hạng.</p>';
 const inputs={};
 for(const [key,name] of Object.entries(labels)){
  const label=document.createElement("label");label.textContent=name;
  const input=document.createElement(["review","description"].includes(key)?"textarea":"input");
  input.name=key;input.maxLength=key==="description"?5000:key==="review"?1400:["tags","related"].includes(key)?1500:120;
  input.value=Array.isArray(src[key])?src[key].join(", "):src[key]||"";
  inputs[key]=input;label.append(input);form.append(label);
 }
 const save=document.createElement("button"),note=document.createElement("small");
 save.className="btn btn-quiet";save.textContent="Lưu bổ sung";form.append(save,note);slot.append(form);
 save.onclick=async()=>{
  save.disabled=true;
  try{
   const updated={...src};
   for(const [k,el] of Object.entries(inputs))updated[k]=["tags","related"].includes(k)?R.words(el.value):el.value.trim();
   await D.edit(updated);await updateCount();
   if(!slot.isConnected)return;
   const fresh=R.catalog(await D.byCode(code)).get(code);
   if(fresh){
    row.actor=fresh.fields.actor.join(", ");row.maker=fresh.fields.maker.join(" / ");
    active?.db73?.set(code,fresh);
    slot.querySelector("section.proof73").outerHTML=proof73(fresh);
    Object.assign(src,updated);
   }
   note.textContent=" Đã lưu. Tìm lại để cập nhật thứ tự.";
  }catch(e){note.textContent=e.message;}finally{save.disabled=false;}
 };
}
function paint73(){
 const box=$("trace73");if(!box?.nodeType)return;
 const s=active?.plan73?active:null;
 $("resultsPanel").classList.toggle("research73",!!s);
 $("resultsPanel").classList.toggle("imported",!!active?.imported);
 box.hidden=!s;
 $("refresh").hidden=!!s?.offline73;
 const less=$("less73");less.hidden=true;less.replaceChildren();
 if(!s){box.replaceChildren?.();$("rank73").textContent="";return;}
 if(!state.results.length&&$("results").querySelector(".empty-state"))$("results").querySelector(".empty-state").textContent="Chưa có mã đủ phù hợp. Thêm nguồn hoặc thử bớt tag bắt buộc.";
 const o=s.plan73,p=s.db73?.get(o.root),e=escapeHtml;
 const shown=new Set(state.results.map(extractCode));
 const weak=s.pool73.filter(r=>!shown.has(extractCode(r))&&!o.skip.has(extractCode(r))&&!r.score&&s.sessionLinks?.has(r.link));
 if(weak.length){
  less.hidden=false;
  const summary=document.createElement("summary");
  summary.textContent="Chưa đủ dữ liệu để xếp hạng · "+weak.length+" mã";
  less.append(summary);
  const description=document.createElement("p");description.textContent="Các mã qua lọc nguồn nhưng chưa có bằng chứng giống mẫu. Hiện tối đa 20 mã để kiểm tra.";less.append(description);
  for(const item of weak.slice(0,20)){
   const a=document.createElement("a");a.target="_blank";a.rel="noopener noreferrer";
   a.href=item.link;a.textContent=item.title+" ↗";less.append(a);
  }
 }
 const profileNames=s.db73?.get(o.pivot)?.fields?.[o.field];
 const summary=root=>root?.tags.slice(0,5).join(" · ");
 const hints=[o.focus,profileNames?.join(", "), o.required.length?"Bắt buộc · "+o.required.join(", "):"",o.avoid.length?"Loại · "+o.avoid.join(", "):"",o.ignoreActor?"Bỏ qua diễn viên":"",o.ignoreMaker?"Bỏ qua hãng":""].filter(Boolean);
 box.innerHTML='<b>Mẫu '+e(o.root)+'</b>'+(o.root!==o.pivot?' → '+e(o.pivot):'')+' · '+(p?p.docs.length+" nguồn":"Chưa có hồ sơ mẫu")+
 '<br><small>'+e(hints.join(" · ")||summary(p)||"Thêm đặc điểm ở ô ưu tiên nếu thiếu dữ liệu.")+'</small>'+
 '<details><summary>Hồ sơ và các hướng tìm · '+s.calls+' lượt web</summary>'+
 proof73(p)+'<ul>'+s.paths.map(x=>'<li>'+e(x.label)+' · '+e(x.q)+' <a href="'+e(queryLink(x.q))+'" target="_blank" rel="noopener noreferrer">Google ↗</a></li>').join("")+'</ul>'+
 '<small>'+e(s.logs.join(" · "))+'</small><ul>'+[...(s.stats?.rejected||[])].map(([reason,n])=>'<li>'+e(reason)+' · '+n+'</li>').join("")+'</ul></details>'+
 (o.skip.size?'<button type="button" class="btn btn-quiet" id="undo73">Hiện lại '+o.skip.size+' mục ẩn</button>':'');
 if($("undo73"))$("undo73").onclick=()=>{if(!state.searchBusy){o.skip.clear();redraw73(s);}};
 box.querySelector("details").open=s.expanded||false;
 box.querySelector("details").ontoggle=ev=>{s.expanded=ev.target.open;};
 $("resultsPanel").querySelector(".refresh-title b").textContent="Smart Refresh";
 $("resultSummary").textContent=state.results.length+" gợi ý · Mẫu "+o.root+" · "+s.calls+" lượt web trong nhánh này";
 document.querySelectorAll("#results [data-skip73]").forEach(b=>b.onclick=()=>{
  if(state.searchBusy||s!==active)return;
  o.skip.add(b.dataset.skip73);
  state.results=state.results.filter(r=>extractCode(r)!==b.dataset.skip73);
  if(original)original=original.filter(r=>extractCode(r)!==b.dataset.skip73);
  renderResults();
 });
}
function redraw73(s){
 invalidate();state.results=s.pool73.filter(r=>r.score&&!s.plan73.skip.has(extractCode(r))).slice(0,100);
 renderResults();
 if($("useAI").checked)rerank(s,s.pool73);
}
function options73(code,actorField,follow){
 const f=currentFilters(),t=R.intent(f.brief),manual=byExample||t.similar;
 const opts=follow?{...active.plan73,skip:new Set(active.plan73.skip)}:{
  root:code,skip:new Set(),ignoreActor:t.ignoreActor,ignoreMaker:t.ignoreMaker,
  focus:[byExample?$("focus73").value.trim():"",manual||!t.code?t.focus:"",f.mood,...f.tags].filter(Boolean).join(" ").trim(),
  required:R.uniq([...requiredTags(),...t.must]),avoid:R.uniq([...avoidTags(),...t.avoid]),
  actor:t.ignoreActor?"":f.actress,maker:t.ignoreMaker||D.code({title:f.maker})?"":f.maker,year:f.year
 };
 opts.pivot=code;opts.field=actorField;
 opts.twoHop=$("hop73").checked;
 return opts;
}
function normalize73(rows,stats){
 const valid=[];
 for(const raw of rows){
  const row=D.clean(raw);
  const match=row?JavImport.validate(row):"Dữ liệu thiếu tên hoặc link";
  if(stats)stats.total++;
  if(typeof match==="string"){
   if(stats)stats.rejected.set(match,1+(stats.rejected.get(match)||0));
   continue;
  }
  const key=D.code(match);
  if(!key)continue;
  if(stats)stats.ok++;
  valid.push({...row,title:row.movieKey===key?row.title:match.title,movieKey:key,snippet:match.snippet,link:match.link});
 }
 return valid;
}
async function start73(code,row,field,repeat=false,sourceBatch=null){
 if(state.searchBusy)return;
 const prior=active;
 const imported=sourceBatch||(row||repeat?prior?.imported:null);
 const opts=repeat?prior.plan73:options73(code,field,!!row&&!!prior?.plan73);
 if(row&&!prior?.plan73&&prior?.ref?.code&&prior.ref.code===code&&!byExample)opts.focus=[$("focus73").value.trim(),currentFilters().mood,...selectedTags()].join(" ").trim();
 if(row&&prior&&!repeat){
  previous.push({active:prior,pages,results:state.results});if(previous.length>8)previous.shift();
 }else if(!repeat){previous=[];state.lastPrompt=makePrompt(currentFilters());}
 if(!repeat)pages=new Map();
 const s=repeat?prior:{plan73:opts,imported,ref:{},required:opts.required,avoid:opts.avoid,
  label:"Tương tự "+opts.root,paths:[],logs:[],calls:0,used:new Map(),pool73:[]};
 const budget=imported||$("localOnly").checked?0:Number($("max73").value);
 s.offline73=budget===0;
 state.searchBusy=true;invalidate();active=s;allowance=0;
 $("sortMode").value="relevance";$("rank73").textContent="";
 $("backList").hidden=!previous.length;
 const locks=["search","refresh","backList","clearAllData","wipeDB","importClear","store73"];
 locks.forEach(k=>$(k).disabled=true);
 $("searchText").textContent="Đang tìm…";
 navigate("discover");showPanel();
 if(!repeat){state.results=[];renderResults();}
 $("refreshStatus").textContent="Đang đối chiếu mã và nguồn…";
 const pulled=[];
 s.sessionLinks??=new Set();
 const stats={total:0,ok:0,rejected:new Map()};s.stats=stats;
 s.logs=[];
 try{
  const local=imported||await D.all().catch(e=>{dbError(e);return [];});
  const raw=normalize73(local,imported||!budget?stats:null);
  if(row&&!row.mode73&&!raw.some(r=>r.link===row.link))raw.push(...normalize73([row]));
  if(imported)for(const row of raw)s.sessionLinks.add(row.link);
  let used=0;
  const fetchPath=async path=>{
   const start=s.used.get(path.q)||0;
   if(start>90||used>=budget)return;
   used++;s.calls++;
   $("refreshStatus").textContent="Đang tìm · "+path.label+" · "+used+"/"+budget;
   try{
    const res=await apiSearch(path.q,"web","relevance",start);
    const rows=normalize73(res.results||[],stats);
    for(const row of rows)s.sessionLinks.add(row.link);
    pulled.push(...rows);s.used.set(path.q,start+10);
    s.logs.push(path.label+" ["+path.q+"] "+rows.length+"/"+(res.results||[]).length);
   }catch(e){s.logs.push(path.label+" lỗi · "+e.message);}
  };
  const update=()=>{
   s.db73=R.catalog([...raw,...pulled]);
   const root=s.db73.get(opts.root),pivot=s.db73.get(opts.pivot);
   s.semantic=[opts.focus,...opts.required,opts.focus?root?.vector.slice(0,130):root?.vector,pivot!==root?pivot?.vector.slice(0,150):""].filter(Boolean).join(" · ");
   s.paths=R.plans(root,opts,pivot);
   if(opts.field&&pivot?.fields[opts.field]?.length){
    const value=pivot.fields[opts.field][0];
    s.paths.unshift({label:R.labels[opts.field],q:value+" 作品 品番"});
   }
   s.pool73=R.rank(s.db73,opts);
   state.results=s.pool73.filter(r=>r.score).slice(0,100);
   renderResults();
  };
  update();
  if(!s.db73.has(opts.root)&&budget&&!s.used.has(opts.root)&&!(budget===1&&(opts.focus||opts.required.length))){
   await fetchPath({label:"Hồ sơ "+opts.root,q:opts.root});update();
  }
  const branch=R.labels[opts.field]||$("branch73").value;
  const order=s.paths.slice().sort((a,b)=>Number(b.label===branch)-Number(a.label===branch)||(s.used.get(a.q)||0)-(s.used.get(b.q)||0));
  const jobs=order.filter((p,i)=>order.findIndex(x=>x.q===p.q)===i&&(s.used.get(p.q)||0)<=90).slice(0,budget-used);
  if(jobs.length){
   await Promise.all(jobs.map(fetchPath));update();
  }
  if(pulled.length){
   try{await D.save(pulled);await updateCount();}catch(e){s.logs.push("Lỗi lưu · "+e.message);}
  }
  const error=s.logs.filter(x=>x.includes("lỗi")).at(-1);
  const dropped=[...stats.rejected].sort((a,b)=>b[1]-a[1]);
  const reason=stats.total&&dropped.length&&!stats.ok?" · "+dropped[0][0]:"";
  const msg=(imported?"Lô đã dán":budget?used+" truy vấn web lần này":"Chỉ kho máy")+" · "+s.db73.size+" mã khả dụng · "+stats.ok+"/"+stats.total+" nguồn qua lọc"+reason+
    (!state.results.length&&!error&&budget&&used&&stats.total===0?" · Web không trả dữ liệu. Thử Google JAV.":"")+
    (!s.db73.has(opts.root)?" · Thiếu hồ sơ "+opts.root+". Kiểm tra mã hoặc thêm mô tả.":"")+
    (error?" · "+error:"");
  $("refreshStatus").textContent=msg;setStatus(msg,!!error);
  if($("useAI").checked)rerank(s,s.pool73);
 }catch(e){$("refreshStatus").textContent="Không thể so sánh · "+e.message;setStatus(e.message,true);}
 finally{locks.forEach(k=>$(k).disabled=false);state.searchBusy=false;$("searchText").textContent="Tìm";}
}

function catalogControls(){
 updateCount();
 $("exportDB").onclick=async()=>{
  try{
   const blob=new Blob([JSON.stringify({finder:5,items:await D.all()})],{type:"application/json"});
   const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="finder-catalog.json";a.click();
   setTimeout(()=>URL.revokeObjectURL(a.href),3000);
  }catch(e){dbError(e);}
 };
 $("importDB").onchange=async e=>{
  const file=e.target.files[0];e.target.value="";if(!file)return;
  try{
   if(file.size>32*1024*1024)throw Error("Tệp vượt 32 MiB");
   const data=JSON.parse(await file.text());
   if(data.finder!==5||!Array.isArray(data.items)||!data.items.every(D.clean))throw Error("Tệp Finder không hợp lệ");
   await D.save(data.items);await updateCount();
  }catch(e){dbError(e);}
 };
 $("wipeDB").onclick=async()=>{if(confirm("Xóa kho metadata trên thiết bị này?"))try{await clearVectors();await D.clear();resetSession73();await updateCount();}catch(e){dbError(e);}};
 $("backList").onclick=()=>{
  if(state.searchBusy||!previous.length)return;
  invalidate();aiStatus("Đã khôi phục danh sách trước.");const snapshot=previous.pop();active=snapshot.active;allowance=0;$("rank73").textContent="";pages=snapshot.pages;state.results=snapshot.results;
  $("refreshStatus").textContent=active.label;renderResults();$("backList").hidden=!previous.length;
 };
}
function requiredTags(){
 return [...new Set($("mustTags").value.split(/[,，;]+/).map(s=>s.trim()).filter(Boolean))];
}
function matchesRequirements(r,required){
 const text=r.title+" "+(r.snippet||"");
 const groups=D.tags(text);
 return required.every(word=>{
  const g=D.tags(word).find(group=>group.some(x=>D.fold(x)===D.fold(word)));
  return g?groups.includes(g):D.fold(text).includes(D.fold(word));
 });
}
function reference(f){
 const title=[f.brief,f.mood,...f.tags,f.actress,f.maker].join(" ");
 const profile=D.profile({title});if(!profile.groups.length&&!profile.words.length&&f.brief)profile.words.push(D.fold(f.brief));
 return {...profile,code:extractCode({title}),actor:f.actress,maker:f.maker};
}
function terms(ref){
 return [...new Set([...ref.groups.map(g=>g[0]),ref.actor,ref.maker,...ref.words].filter(Boolean))];
}
function buildPlans(f,ref){
 const main=buildQuery(f);
 const jp=ref.groups.map(g=>g[0]);
 const alternative=[...jp,f.actress,f.maker,f.year,"作品 品番"].filter(Boolean).join(" ");
 return [...new Set([main,...(jp.length&&!ref.code?[alternative]:[])])];
}
let worker, generation=0, timer, original;
function aiStatus(text){if($("rank73")&&active?.plan73)$("rank73").textContent=text;$("aiStatus").textContent=text;$("aiStatus").hidden=!$("useAI").checked&&!text.includes("chưa chạy");}
function invalidate(stop=false){
 clearTimeout(timer);generation++;original=null;
 if(stop){worker?.terminate();worker=null;}
 else worker?.postMessage({id:generation});
}
function disableAI(message){
 const backup=original;
 invalidate(true);
 $("useAI").checked=false;
 if(backup){state.results=backup;renderResults();if(active?.imported)$("refreshStatus").textContent=active.label+" · Chưa xếp hạng AI";}
 aiStatus(message);
}
function avoidTags(){
 return [...new Set($("avoidTags").value.split(/[,，;]+/).map(x=>x.trim()).filter(Boolean))];
}
async function modelInfo(){
 const model=$("modelChoice").value;
 const label=$("modelState");
 try{
  const cache=await caches.open("transformers-cache");
  const keys=await cache.keys();
  const file=keys.some(r=>r.url.includes("/multilingual-e5-"+model+"/")&&r.url.endsWith("/onnx/model_quantized.onnx"));
  const kept=await navigator.storage?.persisted?.();
  if(model===$("modelChoice").value)label.textContent=(file?"Đã lưu tệp model trên trình duyệt":"Chưa thấy tệp model. Có thể cần tải lần đầu")+(kept?" · Đã cấp lưu lâu dài":" · Trình duyệt có thể dọn dữ liệu");
 }catch{label.textContent="Không kiểm tra được bộ nhớ đệm. Có thể phải tải lại.";}
}
function displayImport(scope){
 invalidate();allowance=0;closeDetail();active=scope;
 $("resultsPanel").classList.remove("hidden");
 $("sortMode").value="relevance";
 state.results=aggregate(scope.imported,scope);
 $("refreshStatus").textContent=scope.label+" · "+state.results.length+" mục trước khi xếp hạng · Không gọi SerpAPI";
 renderResults();
 setStatus("Chỉ dùng lô đã dán. Nguồn và mã là dấu hiệu nhận diện, chưa xác minh nội dung.");
 showPanel();
 if($("useAI").checked)rerank(scope,scope.imported);
 else aiStatus("Đang lọc theo mã, nguồn và từ khóa. Bật E5 rồi bấm Lọc lại để xếp hạng AI.");
}
function readImport(){
 if(state.searchBusy)return $("importNote").textContent="Đợi lượt tìm hiện tại kết thúc rồi bấm Lọc lại.";
 const f=currentFilters(),required=requiredTags();
 try{
  const {accepted,reasons,total}=JavImport.parse($("googleData").value);
  const ref=reference(f);
  const query=[f.brief,f.mood,f.actress,f.maker,...f.tags,...required].filter(Boolean).join(" ");
  const tally=[...reasons].map(([why,n])=>why+" ("+n+")").join(" · ");
  $("importNote").textContent="Qua lọc nguồn JAV "+accepted.length+"/"+total+". "+tally;
  previous=[];pages=new Map();$("backList").hidden=true;
  const intent=R.intent(f.brief);
  if(intent.code&&(byExample||intent.similar)){
   active={imported:accepted}; start73(intent.code,null,null,false,accepted);return;
  }
  const scope={ref,required,avoid:avoidTags(),semantic:query,imported:accepted,queries:[],label:"Google · Lô JAV riêng"};
  displayImport(scope);
  if(!accepted.length)$("refreshStatus").textContent=$("importNote").textContent;
  if(!accepted.length)$("importNote").textContent+=" Kiểm tra tiêu đề, mã và URL đầy đủ. Danh sách trống nếu không đủ bằng chứng.";
  else if(!query)$("importNote").textContent+=" Nhập mô tả ở trên rồi bấm Lọc lại để AI so độ phù hợp.";
  else if(ref.code)$("importNote").textContent+=" Đang khớp mã chính xác. Bấm Tìm tương tự để AI so với các mục trong lô.";
 }catch(e){$("importNote").textContent="Không nhập được. "+e.message+" Danh sách cũ giữ nguyên.";}
}
function initImport(){
 $("importGo").onclick=readImport;
 $("googleData").addEventListener("paste",e=>{
  const data=e.clipboardData&&JavImport.clipboardText(e.clipboardData);
  if(!data)return;
  e.preventDefault();$("googleData").value=data;readImport();
 });
 $("importClear").onclick=()=>{
  $("googleData").value="";$("importNote").textContent="";
  if(active?.imported){
   closeDetail();invalidate();previous=[];$("backList").hidden=true;
   active=null;state.results=[];renderResults();$("resultsPanel").classList.add("hidden");
   setStatus("Đã bỏ lô vừa dán.");aiStatus("");
  }
 };
 $("copyCollector").onclick=async()=>{
  try{await navigator.clipboard.writeText(JavImport.bookmark);$("importNote").textContent="Đã chép mã dấu trang. Dán vào ô URL của dấu trang mới.";}
  catch{prompt("Chép toàn bộ mã này vào URL dấu trang",JavImport.bookmark);}
 };
}

function aiInit(){
 $("modelChoice").value=localStorage.getItem("jf61model")==="base"?"base":"small";
 if(["48","192","512"].includes(localStorage.getItem("jf61depth")))$("depth").value=localStorage.getItem("jf61depth");
 $("depth").onchange=()=>{localStorage.setItem("jf61depth",$("depth").value);aiStatus("Độ sâu mới áp dụng từ lần tìm tiếp theo.");};
 $("modelChoice").onchange=()=>{
  disableAI("Đã đổi model. Bật AI và tìm lại khi sẵn sàng.");
  localStorage.setItem("jf61model",$("modelChoice").value);modelInfo();
 };
 $("keepModel").onclick=async()=>{
  try{const ok=await navigator.storage.persist();aiStatus(ok?"Đã cấp quyền giữ dữ liệu trang.":"Trình duyệt chưa cấp quyền. Vẫn có thể dùng bộ nhớ đệm.");}
  catch{aiStatus("Trình duyệt không hỗ trợ xin giữ dữ liệu.");}
  modelInfo();
 };
 modelInfo();
 $("useAI").checked=false;
 $("useAI").onchange=()=>{
  if(!$("useAI").checked)return disableAI("Đã tắt AI. Dùng điểm từ khóa.");
  aiStatus("Sẵn sàng cho lần tìm tiếp theo.");
 };
}
async function clearVectors(){
 disableAI("Đã tắt AI.");
 for(const name of ["finder-e5-v1","finder-e5-base-v1"])await new Promise((resolve,reject)=>{
  const r=indexedDB.deleteDatabase(name);
  r.onsuccess=resolve;r.onerror=()=>reject(r.error);
  r.onblocked=()=>reject(Error("Hãy đóng các tab Finder khác rồi thử lại."));
 });
}
function describe(r){
 return [r.title,r.snippet].filter(Boolean).join(" ").replace(/\b[a-z]{2,8}[-_]?\d{2,6}\b/ig," ").replace(/\s+/g," ").trim().slice(0,420);
}
// A small tie-breaker for explicit subjects. Avoid guessing from mere mentions.
function explicitSubject(text){
 const roles=[
  ["vo|wife","妻|奥さん"],["chong|husband","夫|旦那"],
  ["sep nu|nu cap tren|female boss","女性上司|女上司"],
  ["nhan vien|cap duoi|subordinate|employee","部下|社員"],
  ["y ta|nurse","看護師"],["bac si|doctor","医師|医者"],
  ["benh nhan|patient","患者"],["giao vien|teacher","教師|先生"]
 ];
 const t=D.fold(text);
 for(const [vi,ja] of roles){
  if(new RegExp("^(?:(?:nguoi|the|a) )?(?:"+vi+") (?:phat hien|nhan ra|moi|tim|giup|gap|goi|chu dong|cham soc|discovers|helps|invites|calls|visits)\\b").test(t)||
     new RegExp("^(?:"+ja+")(?:が|は)").test(t))return ja;
 }
 return "";
}
function rerank(scope,rows){
 if(!$("useAI").checked)return;
 if(!scope.semantic||scope.ref.code||scope.field||$("sortMode").value==="newest"){
  aiStatus("Giữ cách tìm gốc cho mã, diễn viên, hãng hoặc Google newest.");return;
 }
 const pool=scope.plan73?rows.filter(r=>!scope.plan73.skip.has(extractCode(r))):aggregate(rows,scope,true);
 // Reserve space for candidates missed by exact word matching.
 const cap=Number($("depth").value)||192;
 const candidates=pool.filter(r=>r.score>0).slice(0,Math.floor(cap*2/3));
 candidates.push(...pool.filter(r=>!r.score).slice(0,Math.ceil(cap/3)));
 const selected=new Set(candidates);
 for(const r of pool){
  if(candidates.length>=cap)break;
  if(!selected.has(r))candidates.push(r);
 }
 if(!candidates.length){aiStatus("Không có ứng viên phù hợp bộ lọc.");return;}
 const id=generation;
 const fail=()=>{if(id===generation)disableAI("AI chưa chạy được. Đã giữ kết quả từ khóa. Kiểm tra mạng và bật lại để thử.");};
 function progress(text){
  aiStatus(text);clearTimeout(timer);timer=setTimeout(fail,180000);
 }
 try{
  worker??=new Worker(new URL("./assets/semantic-worker.js?v=61&model="+$("modelChoice").value,document.baseURI),{type:"module"});
  worker.onerror=fail;
  worker.onmessage=({data})=>{
   if(id!==generation||data.id!==id)return;
   if(data.status)return progress(data.status);
   if(data.error||data.scores?.length!==candidates.length)return fail();
   clearTimeout(timer);
   modelInfo();
   const scored=candidates.map((r,i)=>({...r,cos:data.scores[i]})).filter(r=>!scope.plan73?.skip.has(extractCode(r)));
   const best=Math.max(...data.scores);
   // Heuristic thresholds, not confidence probabilities.
   const extra=scored.filter(r=>!r.score&&r.cos>=(scope.imported?Math.max(.79,best-.02):Math.max(.78,best-.045)))
    .sort((a,b)=>b.cos-a.cos).slice(0,6);
   const all=new Map(state.results.filter(r=>!scope.imported||r.score).map(r=>[identity(r),r]));
   for(const r of scored)if(all.has(identity(r))||extra.includes(r))all.set(identity(r),r);
   original=state.results;
   // Use a relative margin so weak tag overlap cannot dominate a close paraphrase.
   const floor=Math.max(.65,best-.15);
   const subject=explicitSubject(scope.semantic);
   for(const r of scored){
    const candidate=subject&&explicitSubject(describe(r));
    r.roleBoost=candidate?(candidate===subject ? .08 : -.08):0;
   }
   const points=r=>scope.plan73?
     .58*r.score/(r.score+22)+.42*Math.max(0,Math.min(1,((r.cos??floor)-floor)/Math.max(.05,best-floor))):
     (r.roleBoost||0)+.28*r.score/(r.score+15)+.72*Math.max(0,Math.min(1,((r.cos??floor)-floor)/Math.max(.05,best-floor)));
   state.results=[...all.values()].sort((a,b)=>(scope.plan73?(b.focusHits||0)-(a.focusHits||0):0)||points(b)-points(a));
   renderResults();
   if(scope.imported&&!scope.plan73)$("refreshStatus").textContent=scope.label+" · "+state.results.length+" kết quả sau AI · Không gọi SerpAPI";
   aiStatus("Đã so "+scored.length+" mục · "+data.hits+" vector có sẵn"+(data.saved?"":" · Không lưu được bộ nhớ đệm")+" · "+state.results.length+" kết quả");
  };
  progress("Đang chuẩn bị AI trên máy…");
  worker.postMessage({id,query:scope.semantic.slice(0,scope.plan73?760:420),docs:candidates.map(r=>r.textAI||describe(r))});
 }catch{fail();}
}

function aggregate(rows,scope,semantic=false){
 const byKey=new Map();
 for(const r of rows){
  if(!D.clean(r)||!matchesRequirements(r,scope.required)||scope.avoid?.some(t=>matchesRequirements(r,[t]))||identity(r)===scope.exclude||r.link===scope.link)continue;
  const key=identity(r),match=D.rank(r,scope.ref);
  if(scope.imported&&scope.ref.code&&extractCode(r)!==scope.ref.code)continue;
  if(scope.field&&!match.why.includes(scope.ref[scope.field]))continue;
  if(scope.similar&&((!semantic&&!match.score)||!extractCode(r)))continue;
  if(!semantic&&r.local&&!match.score&&!scope.required.length)continue;
  if(r.local&&scope.ref.code&&extractCode(r)!==scope.ref.code)continue;
  const old=byKey.get(key);
  const links=[...new Set([...(old?.sources||[]),...(r.sources||[]),r.link])];
  const best=old&&old.score>=match.score?old:{...r,...match};
  const textAI=semantic?[...new Set([old?.textAI||describe(old||{}),describe(r)].filter(Boolean))].join(" ").slice(0,420):undefined;
  byKey.set(key,{...best,cos:undefined,roleBoost:0,textAI,thumbnail:best.thumbnail||old?.thumbnail||r.thumbnail,sources:links});
 }
 const list=[...byKey.values()];
 if(scope.similar||$("sortMode").value!=="newest")list.sort((a,b)=>b.score-a.score);
 return list;
}
async function load(scope,plans,append=false){
 if(state.searchBusy)return;
 invalidate();if($("useAI").checked)aiStatus("Đang lấy ứng viên…");
 state.searchBusy=true;allowance=3;
 if($("searchText"))$("searchText").textContent="Đang tìm…";
 for(const id of ["refresh","search","backList","clearAllData","wipeDB"])$(id).disabled=true;
 $("resultsPanel").classList.remove("hidden");
 setStatus("Đang đối chiếu metadata…");$("refreshStatus").textContent=scope.label;
 try{
  const localOnly=$("localOnly").checked;
  const requests=localOnly?[]:plans;
  const base=append?state.results.slice():[];
  let cached=[],received=[],localRows=[];
  const show=()=>{
   state.results=aggregate([...base,...received,...cached],scope);
   renderResults();
  };
  const jobs=requests.map(async p=>{
   const data=await apiSearch(p.query,"web",scope.similar?"relevance":$("sortMode").value,p.start);
   received.push(...(data.results||[]).filter(D.clean));
   if(received.length)show();
   return data;
  });
  const settled=Promise.allSettled(jobs);
  if(!append){
   state.results=[];renderResults();
   if($("searchText")){
    $("results").innerHTML='<div class="empty-state" role="status">Đang tìm kết quả…</div>';
    $("refreshStatus").textContent=localOnly?"Đang tìm trong kho máy…":"Đang tìm trên web và trong kho máy…";
    showPanel();
   }
   const local=await D.all().catch(e=>{dbError(e);return [];});
   localRows=local.map(r=>({...r,local:true}));
   cached=aggregate(localRows,scope).slice(0,80);
   if(cached.length)show();
  }
  const responses=await settled;
  const web=[];
  responses.forEach((res,i)=>{
   if(res.status!=="fulfilled")return;
   const p=requests[i];pages.set(p.query,p.start+10);
   web.push(...(res.value.results||[]).filter(D.clean));
  });
  const before=base.length;
  const finalRows=aggregate([...base,...web,...cached],scope);
  if(!finalRows.length||append||finalRows.some((r,i)=>r.link!==state.results[i]?.link||r.thumbnail!==state.results[i]?.thumbnail)||finalRows.length!==state.results.length){
   state.results=finalRows;
   renderResults();
  }
  if(web.length)try{await D.save(web);await updateCount();}catch(e){dbError(e);}
  const errors=responses.filter(x=>x.status==="rejected");
  const msg=scope.label+" · "+(append?"Thêm "+(state.results.length-before):state.results.length)+" kết quả"+(localOnly?" · Chỉ kho máy":"")+
   (errors.length?" · "+errors.length+" truy vấn lỗi. "+errors[0].reason.message:"");
  $("refreshStatus").textContent=msg;setStatus(msg,!!errors.length);
  if($("useAI").checked)rerank(scope,[...base,...web,...localRows]);
 }finally{
  state.searchBusy=false;
  if($("searchText"))$("searchText").textContent="Tìm";
  if(!active?.plan73&&allowance&&$("autoPreview").checked&&!$("localOnly").checked)
   Array.from($("results").children).forEach(card=>observer?.observe(card));
  for(const id of ["refresh","search","backList","clearAllData","wipeDB"])$(id).disabled=false;
 }
}
function plansFor(queries){
 return [...new Set(queries.filter(Boolean).map(q=>q.slice(0,480)))].map(query=>({query,start:pages.get(query)||0})).filter(p=>p.start<=90);
}
async function runSearch(){
 if(state.searchBusy)return;
 const f=currentFilters();
 const required=requiredTags();f.tags.push(...required);
 if(!f.brief&&!f.tags.length&&!f.actress&&!f.maker&&!f.mood){$("brief").focus();$("brief").placeholder="Nhập mã, tag hoặc mô tả để tìm";return setStatus("Nhập mã, tag hoặc mô tả.",true);}
 const intent=R.intent(f.brief);
 if(byExample||intent.similar){
  if(!intent.code){$("brief").focus();return setStatus("Nhập một mã mẫu để tìm tương tự.",true);}
  return start73(intent.code);
 }
 const ref=reference(f),queries=buildPlans(f,ref);
 previous=[];$("backList").hidden=true;pages=new Map();
 state.originalFilters=f;state.baseQuery=queries[0];state.lastPrompt=makePrompt(f);
 if(!$("localOnly").checked)addHistory(queries[0],f);
 active={ref,avoid:avoidTags(),semantic:[f.brief,f.mood,...f.tags].filter(Boolean).join(" "),queries,required,label:"Tìm metadata"};
 await load(active,plansFor(queries));
}
async function smartRefresh(){
 if(!active||state.searchBusy)return;
 if(active.plan73){
  if(active.imported||$("localOnly").checked||!Number($("max73").value))return $("refreshStatus").textContent="Đã xét kho hiện có. Thêm nguồn hoặc chọn tìm web để mở rộng.";
  return start73(active.plan73.pivot,null,null,true);
 }
 if(active.imported)return setStatus("Lô riêng chỉ dùng dữ liệu đã dán. Mở Google JAV để lấy lô mới.");
 if($("localOnly").checked)return setStatus("Bỏ chọn Chỉ tìm trong kho để lấy thêm kết quả web.",true);
 const ref=active.ref,main=active.queries[0],mood=terms(ref).slice(0,4).join(" ");
 const options={
  expanded:active.queries,
  source:[main+" site:javlibrary.com",main+" site:av-wiki.net"],
  actress:ref.actor?[ref.actor+" 出演作品 品番"]:[],
  maker:ref.maker&&!extractCode({title:ref.maker})?[ref.maker+" メーカー 作品一覧"]:[],
  mood:mood?[mood+" ジャンル 作品",mood+" JAV"]:[]};
 const plans=plansFor(options[$("refreshStrategy").value]);
 if(!plans.length)return $("refreshStatus").textContent="Thiếu thông tin hoặc đã hết trang. Chọn chiến lược khác.";
 await load(active,plans,true);
}
async function refreshFromResult(r,field){
 if(state.searchBusy)return;
 const id=extractCode(r);
 if(field&&!r[field]&&!active?.db73?.get(id)?.fields?.[field]?.length){$("refreshStatus").textContent="Nguồn chưa ghi rõ "+R.labels[field].toLowerCase()+". Hãy bổ sung hồ sơ.";return;}
 if(!id){$("refreshStatus").textContent="Nguồn này chưa có mã phim rõ ràng.";return;}
 return start73(id,r,field);
}

async function openDetail(r){
 state.currentDetail=r;state.recent=[{...r,viewedAt:new Date().toISOString()},...state.recent.filter(x=>x.link!==r.link)].slice(0,100);persist(KEYS.recent,state.recent);renderCounts();
 $("detailContent").innerHTML=`<div class="detail-head"><div class="eyebrow">SOURCE DETAIL · UNVERIFIED METADATA</div><h2 id="detailTitle">${escapeHtml(r.title||"Không có tiêu đề")}</h2><p>${escapeHtml(r.source||"Nguồn chưa xác định")} · ${escapeHtml(r.date||"Ngày chưa xác định")}</p></div><div class="detail-layout"><div><div class="detail-cover" style="display:grid;place-items:center;color:#70819b;font-size:12px">Đang tìm ảnh preview…</div><div class="detail-section"><h3>Gallery / screenshots</h3><div class="gallery" id="detailGallery"></div></div></div><div><div class="detail-fields"><div class="detail-field"><small>Mã phát hiện</small><b>${escapeHtml(extractCode(r)||"Chưa xác định")}</b></div><div class="detail-field"><small>Năm</small><b>${escapeHtml(r.date||"Chưa xác định")}</b></div><div class="detail-field"><small>Diễn viên</small><b>${escapeHtml(r.actor||"Chưa rõ")}</b></div><div class="detail-field"><small>Hãng</small><b>${escapeHtml(r.maker||"Chưa rõ")}</b></div><div class="detail-field"><small>Điểm phù hợp</small><b>${Number.isFinite(r.cos)?"AI "+r.cos.toFixed(3)+(r.roleBoost>0?" · trùng vai":r.roleBoost<0?" · khác vai":"")+" · ":""}${r.score||0} ${r.mode73?"điểm hồ sơ":"điểm từ khóa"} · ${escapeHtml(r.why?.join(", ")||"chưa khớp")}</b></div><div class="detail-field"><small>Trạng thái</small><b>Nguồn web — cần xác minh</b></div></div><div class="detail-section"><h3>Mô tả nguồn</h3><p class="movie-snippet">${escapeHtml(r.snippet||"Nguồn không cung cấp mô tả.")}</p><a class="btn btn-quiet" href="${escapeHtml(r.link||"#")}" target="_blank" rel="noopener noreferrer">Mở trang nguồn ↗</a></div><div class="detail-section"><h3>Khám phá tiếp</h3><div class="detail-related"><button id="detailSimilar">Tìm phim tương tự</button><button id="detailActor">Ưu tiên diễn viên</button><button id="detailMaker">Ưu tiên hãng</button></div></div></div></div>`;
 for(const url of (r.sources||[]).filter(u=>u!==r.link&&/^https?:\/\//i.test(u))){
  const a=document.createElement("a");a.href=url;a.textContent="Nguồn khác ↗";a.target="_blank";a.rel="noopener noreferrer";a.className="btn btn-quiet";
  $("detailContent").querySelector("a").parentNode.append(a);
 }
 detail73(r).catch(dbError);
 $("detailModal").classList.remove("hidden");
 $("detailSimilar").onclick=()=>{closeDetail();refreshFromResult(r);};
 $("detailActor").onclick=()=>{closeDetail();refreshFromResult(r,"actor");};
 $("detailMaker").onclick=()=>{closeDetail();refreshFromResult(r,"maker");};
 if(active?.imported){$("detailContent").querySelector(".detail-cover").textContent="Lô JAV · Không tải ảnh tự động";$("detailGallery").textContent="Dùng Google Ảnh trên thẻ kết quả.";return;}
 if($("localOnly").checked||active?.offline73){$("detailContent").querySelector(".detail-cover").textContent="Kho máy";$("detailGallery").textContent="Đang tìm trong kho máy. Bỏ chọn để tải ảnh web.";return;}
 paintDetail(r);
 const code=extractCode(r);
 if(!code)return;
 try{
  let imgs=memory.get(code)||getCachedImages(code);
  if(pending.has(code))imgs=await pending.get(code);
  else if(!imgs)imgs=await fetchImages(code,0);
  if(state.currentDetail===r&&!$("localOnly").checked&&imgs.length<2&&!expanded.has(code)){
   expanded.add(code);
   try{await fetchImages(code,1);}catch(e){expanded.delete(code);throw e;}
  }
 }catch(e){
  if(state.currentDetail===r)$("detailGallery").append("Không tải được thêm ảnh. "+e.message);
 }
}
const expanded=new Set();
function closeDetail(){state.currentDetail=null;$("detailModal").classList.add("hidden");}
function showLightbox(item){const img=$("lightboxImage");img.onerror=()=>{if(item.thumbnail&&img.src!==item.thumbnail)img.src=item.thumbnail;};img.src=item.original||item.thumbnail||"";$("lightboxCaption").textContent=item.title||item.source||"";$("lightboxSource").href=item.link||item.original||"#";$("lightbox").classList.remove("hidden");}
function closeLightbox(){$("lightbox").classList.add("hidden");$("lightboxImage").src="";}
function exportCsv(){
 if(!state.saved.length){setStatus("Chưa có ứng viên để xuất CSV.",true);return;}
 const cols=["title","snippet","source","date","link","savedAt","identity"];
 const q=v=>'"'+String(v??"").replace(/"/g,'""').replace(/\r?\n/g," ")+'"';
 const csv="\uFEFF"+[cols.join(","),...state.saved.map(x=>cols.map(k=>q(x[k])).join(","))].join("\r\n");
 const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="jav-finder-library.csv";a.click();URL.revokeObjectURL(url);
}
function renderLibrary(){
 renderCounts();
 const render=(id,items,type)=>{const box=$(id);box.replaceChildren();if(!items.length){box.innerHTML='<div class="empty-state">Chưa có dữ liệu.</div>';return;}
 items.forEach((item,i)=>{const row=document.createElement("div");row.className="library-item";const main=document.createElement("div");main.className="library-item-main";const b=document.createElement("b");b.textContent=type==="history"?item.query:item.title||"Không có tiêu đề";const sm=document.createElement("small");sm.textContent=type==="history"?new Date(item.at).toLocaleString():(item.source||"Nguồn chưa xác định")+" · "+(item.date||"Ngày chưa xác định");main.append(b,sm);const actions=document.createElement("div");actions.className="library-actions";
 const open=document.createElement("button");open.textContent=type==="history"?"Tìm lại":"Chi tiết";open.onclick=()=>{if(type==="history"){resetForm();$("brief").value=item.filters?.brief||item.query;$("actress").value="";$("maker").value="";$("mood").value="";$("year").value="";navigate("discover");runSearch();}else openDetail(item);};
 actions.append(open);
 if(type!=="history"){const a=document.createElement("a");a.href=item.link||"#";a.target="_blank";a.rel="noopener noreferrer";a.textContent="Mở nguồn";actions.append(a);}
 const del=document.createElement("button");del.textContent="Xóa";del.onclick=()=>{if(type==="history"){state.history.splice(i,1);persist(KEYS.history,state.history);}else if(type==="saved"){state.saved.splice(i,1);persist(KEYS.saved,state.saved);}else{state.recent.splice(i,1);persist(KEYS.recent,state.recent);}renderLibrary();};actions.append(del);row.append(main,actions);box.append(row);});
 };
 render("historyList",state.history,"history");render("savedList",state.saved,"saved");render("recentList",state.recent,"recent");
}
function navigate(view){
 document.querySelectorAll(".page").forEach(p=>p.classList.toggle("active",p.id===`page-${view}`));
 document.querySelectorAll(".nav-item[data-view]").forEach(b=>b.classList.toggle("active",b.dataset.view===view));
 $("pageCrumb").textContent=({discover:"Khám phá",history:"Lịch sử tìm kiếm",saved:"Đã lưu",recent:"Gần đây",settings:"Cài đặt"})[view]||view;
 $("sidebar").classList.remove("open");if(["history","saved","recent"].includes(view))renderLibrary();
}
async function checkBackend(){
 try{const d=await requestJson(apiUrl("/api/health"),{},30000);const ok=!!d.ok&&!!d.providerConfigured;setBackend(ok,ok?"Backend · SerpAPI sẵn sàng": "Backend hoạt động · thiếu SERPAPI_KEY");$("settingsStatus").textContent=ok?"Backend và SerpAPI đã sẵn sàng.":"Backend hoạt động nhưng chưa có SERPAPI_KEY.";return d;}
 catch(e){setBackend(false,"Backend không kết nối");$("settingsStatus").textContent=e.message;throw e;}
}
function resetForm(){chooseMode(false);$("focus73").value="";["brief","actress","maker","mood","customTag","mustTags","avoidTags"].forEach(id=>$(id).value="");["year"].forEach(id=>$(id).value="");$("previewOnly").checked=false;$("priority").value="balanced";state.tags=[];state.selected.clear();$("tagWorkspace").classList.add("hidden");setStatus("Đã đặt lại biểu mẫu.");}
function init(){
 aiInit();initImport();init73();$("aiStatus").hidden=true;
 $("navShade")?.addEventListener("click",()=>$("sidebar").classList.remove("open"));
 document.addEventListener("keydown",e=>{
  if(e.key==="Escape")$("sidebar").classList.remove("open");
  if(e.key==="Enter"&&!e.isComposing&&!e.shiftKey&&!e.repeat&&["brief","actress","maker","mood","mustTags","avoidTags","focus73"].includes(e.target.id)){
   e.preventDefault();$("search").click();
  }
 });
 $("directWeb").onclick=()=>directGoogle(false);
 $("directImages").onclick=()=>directGoogle(true);
 if("IntersectionObserver" in window)observer=new IntersectionObserver(autoLoad,{rootMargin:"120px"});
 $("autoPreview").checked=localStorage.getItem("jf51_auto")==="1";
 $("autoPreview").onchange=()=>{localStorage.setItem("jf51_auto",$("autoPreview").checked?"1":"0");renderResults();};
 $("localOnly").onchange=()=>{closeDetail();renderResults();};
 catalogControls();
 $("apiBase").value=state.apiBase;
 document.querySelectorAll("[data-view]").forEach(b=>b.addEventListener("click",()=>navigate(b.dataset.view)));
 $("topSettings").onclick=()=>navigate("settings");$("mobileMenu").onclick=()=>$("sidebar").classList.toggle("open");
 $("analyze").onclick=analyzeTags;$("addTag").onclick=()=>{const v=$("customTag").value.trim();if(v){addTag(v,"Tag tự thêm");const t=state.tags.find(x=>norm(x.label)===norm(v));state.selected.add(t.id);$("customTag").value="";$("tagWorkspace").classList.remove("hidden");renderTags();}};
 $("search").onclick=()=>{
  if(state.searchBusy)return;
  if(document.activeElement instanceof HTMLElement)document.activeElement.blur();
  runSearch().catch(e=>setStatus("Không tìm được. "+e.message,true));
 };$("reset").onclick=resetForm;$("refresh").onclick=smartRefresh;
 $("copyPrompt").onclick=async()=>{if(!state.lastPrompt){setStatus("Hãy tìm kiếm trước.",true);return;}try{await navigator.clipboard.writeText(state.lastPrompt);setStatus("Đã copy research prompt.");}catch{setStatus("Không thể truy cập clipboard.",true);}};
 document.querySelectorAll("[data-layout]").forEach(b=>b.onclick=()=>{state.layout=b.dataset.layout;document.querySelectorAll("[data-layout]").forEach(x=>x.classList.toggle("active",x===b));renderResults();});
 $("saveApi").onclick=async()=>{const v=$("apiBase").value.trim().replace(/\/+$/,"");if(!/^https?:\/\//i.test(v)){ $("settingsStatus").textContent="URL phải bắt đầu bằng http:// hoặc https://";return;}state.apiBase=v;localStorage.setItem(KEYS.api,v);try{await checkBackend();}catch{}};
 $("exportCsv").onclick=exportCsv;$("clearHistory").onclick=()=>{if(confirm("Xóa toàn bộ lịch sử tìm kiếm?")){state.history=[];persist(KEYS.history,state.history);renderLibrary();}};
 $("clearRecent").onclick=()=>{if(confirm("Xóa toàn bộ danh sách vừa xem?")){state.recent=[];persist(KEYS.recent,state.recent);renderLibrary();}};
 $("clearAllData").onclick=async()=>{if(confirm("Xóa kho metadata, lịch sử, gần đây và danh sách đã lưu trên thiết bị này?")){try{await clearVectors();await D.clear();resetSession73();await updateCount();}catch(e){dbError(e);return;}memory.clear();expanded.clear();cacheSnapshot={};Object.values(KEYS).forEach(k=>localStorage.removeItem(k));state.saved=[];state.history=[];state.recent=[];renderLibrary();setStatus("Đã xóa dữ liệu Finder trên thiết bị.");}};
 $("closeDetail").onclick=closeDetail;$("detailModal").querySelector("[data-close]").onclick=closeDetail;$("closeLightbox").onclick=closeLightbox;$("lightbox").onclick=e=>{if(e.target===$("lightbox"))closeLightbox();};document.addEventListener("keydown",e=>{if(e.key==="Escape"){closeDetail();closeLightbox();}});
 renderCounts();renderLibrary();checkBackend().catch(()=>{});setStatus("Tìm dùng SerpAPI. Chọn kho máy để tìm miễn phí.");
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});else init();
})();