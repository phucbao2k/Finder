"use strict";
const JavImport=(()=>{
 const hosts=["javlibrary.com","javdatabase.com","av-wiki.net","javdb.com","dmm.co.jp","fanza.co.jp","mgstage.com","s1s1s1.com","moodyz.com","ideapocket.com","madonna-av.com","attackers.net","kawaiikawaii.jp","prestige-av.com","faleno.jp"];
 const sites="(site:javlibrary.com OR site:javdatabase.com OR site:av-wiki.net OR site:dmm.co.jp OR site:mgstage.com)";
 const junk=/アダルトグッズ|おもちゃ|電動玩具|フィギュア|オナホ|抱き枕|電子書籍|写真集|同人誌|商品レビュー|\b(?:sex toy|vibrator|dildo|figure|merchandise|anime|manga|blu[- ]ray player|headphones?|laptop|smartphone|javac?|javascript)\b|đồ chơi tình dục|tai nghe|điện thoại|linh kiện/iu;
 const noise=/^(?:JAV|DVD|AV|HD|FHD|BLURAY|VOL|NO|PART|PAGE|ID|JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC|USB|ISBN|LED|AMD|RTX|GTX|RX|CPU|RAM|SSD|HDD|SONY|TV|MODEL|MP|WIFI|CODE|DATE|YEAR|DURATION|MIN|TIME|MOVIE|VIDEO|RELEASE|STUDIO|TEST|SAMPLE|CAT|DOG)$/;
 function canonical(url){
  try{
   const u=new URL(url);
   if(!/^https?:$/.test(u.protocol)||u.username||u.password||u.port)return;
   const domain=hosts.find(h=>u.hostname===h||u.hostname.endsWith("."+h));
   if(!domain||u.pathname==="/"&&!u.search||/\/(?:search|list|genre|series|actresses|category|tags?|mono\/goods|books?|digital\/book)(?:[/.]|$)/i.test(u.pathname))return;
   if(domain==="dmm.co.jp"&&!/(?:detail|cid=|product\/|\/av\/)/i.test(u.href))return;
   u.hash="";return {domain,url:u.href};
  }catch{}
 }
 function codes(text){
  const list=new Set();
  for(const m of text.normalize("NFKC").toUpperCase().matchAll(/(?:^|[^A-Z0-9])([A-Z]{2,8})[-_‐‑–]?(\d{2,6})(?![A-Z0-9])/g)){
   if(!noise.test(m[1])&&!/^0+$/.test(m[2]))list.add(m[1]+"-"+m[2]);
  }
  return [...list];
 }
 function validate(row){
  const info=canonical(row?.link);
  if(!info)return "Nguồn ngoài danh sách hoặc thiếu URL chi tiết";
  const clean=Discovery.clean(row);
  if(!clean)return "Thiếu tiêu đề";
  const {title,snippet}=clean;
  if(junk.test(title+" "+snippet)||/\b(?:top \d+|ranking|compilation list)\b|作品一覧|人気ランキング/i.test(title))return "Có dấu hiệu sản phẩm hoặc trang tổng hợp";
  const path=info.url.split("?")[0].split("/").slice(3).join("/");
  const ids=codes(title);
  const pathIDs=codes(path);
  if(!ids.length&&pathIDs.length===1&&/^(?:movies?|v|product|works?)\//i.test(path)&&/^(?:javdatabase.com|javdb.com)$/.test(info.domain))ids.push(pathIDs[0]);
  if(ids.length!==1)return "Tiêu đề thiếu mã duy nhất";
  const code=ids[0];
  const same=id=>id===code||id.replace(/-0+(?=\d)/,"-")===code.replace(/-0+(?=\d)/,"-");
  const other=codes(snippet).some(id=>!same(id));
  const inPath=pathIDs;
  const cid=new URL(info.url).searchParams.get("cid");
  if(cid)inPath.push(...codes(cid));
  const safeSnippet=other?snippet.split(/(?:related(?: movies)?|similar titles|関連作品|おすすめ作品|作品一覧|cùng thể loại)\s*[:：]?/i)[0].trim():snippet;
  if(inPath.some(x=>!same(x))||codes(safeSnippet).some(id=>!same(id)))return "Có nhiều mã hoặc mã mâu thuẫn";
  const signal=/出演|女優|メーカー|品番|発売日|配信日|監督|作品紹介|映像時間|\b(?:jav|actress|actresses|performer|cast|studio|director|release date|japanese adult video)\b|diễn viên|ngày phát hành/iu.test(title+" "+snippet);
  const film=/javlibrary\.com|javdatabase\.com|javdb\.com/.test(info.domain)&&/\/(?:movies?\/|v\/|[^/]*\?v=|[^/]*\?v=)/i.test(info.url);
  const confirmedPath=inPath.some(same);
  if(!signal&&!film&&!confirmedPath)return "Chưa có dấu hiệu metadata phim";
  return {title:code+" · "+title.replace(/^[a-z]{2,8}[-_‐‑– ]?\d{2,6}\b\s*[-:·|]?\s*/i,""),link:info.url,snippet:safeSnippet,source:info.domain};
 }
 function parse(raw){
  const input=raw.trim();
  if(!input||input.length>350000)throw Error("Dán từ 1 đến 350.000 ký tự.");
  let rows=[];
  if(input[0]==="{"||input[0]==="["){
   const data=JSON.parse(input);
   rows=Array.isArray(data)?data:data.items;
   if(!Array.isArray(rows))throw Error("Cần danh sách tiêu đề, mô tả và link.");
  }else{
   for(const block of input.split(/\n\s*\n/)){
    const lines=block.trim().split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
    const links=block.match(/https?:\/\/[^\s<>"']+/gi)||[];
    const text=lines.map(l=>l.replace(/https?:\/\/\S+/gi,"").trim()).filter(Boolean);
    const index=text.findIndex(l=>codes(l).length);
    rows.push({link:links.length===1?links[0]:"",title:text[index]||text[0]||"",snippet:text.filter((_,i)=>i!==index).join(" ")});
   }
  }
  if(rows.length>512)throw Error("Tối đa 512 mục mỗi lần nhập.");
  const accepted=[],reasons=new Map(),seen=new Set();
  for(const row of rows){
   const r=validate(row);
   const why=typeof r==="string"?r:seen.has(r.link)?"Trùng URL":"";
   if(why)reasons.set(why,(reasons.get(why)||0)+1);
   else{seen.add(r.link);accepted.push(r);}
  }
  return {accepted,reasons,total:rows.length};
 }
 // Runs on the page the user has already opened, without fetching any page.
 function copyVisible(destination){
  if(!/^(www\.)?google\.(com|com\.vn|co\.jp|vn)$/.test(location.hostname)||location.pathname!=="/search")return alert("Mở trang kết quả Google Web trước.");
  const items=[],seen=new Set();
  for(const h of document.querySelectorAll("h3")){
   if(!h.getClientRects().length)continue;
   const a=h.closest("a[href]")||h.querySelector("a[href]");
   if(!a)continue;
   let u=new URL(a.href);
   if(u.origin===location.origin&&u.pathname==="/url"){
    const target=u.searchParams.get("q")||u.searchParams.get("url");
    if(!/^https?:\/\//.test(target||""))continue;
    u=new URL(target);
   }
   if(!/^https?:$/.test(u.protocol)||u.hostname===location.hostname||seen.has(u.href))continue;
   const box=h.closest(".MjjYud,.g,.tF2Cxc,[data-hveid]")||a.parentElement;
   const snippet=box?.querySelector(".VwiC3b,.IsZvec,[data-sncf],.yXK7lf")?.innerText||"";
   items.push({title:h.innerText.slice(0,300),link:u.href,snippet:snippet.slice(0,900)});
   seen.add(u.href);if(items.length>=50)break;
  }
  if(!items.length)return alert("Không đọc được tiêu đề. Hãy sao chép thủ công.");
  const text=JSON.stringify({items});
  const fallback=()=>prompt("Sao chép dữ liệu rồi dán vào Finder",text);
  function copy(){
   if(!navigator.clipboard)return fallback();
   navigator.clipboard.writeText(text).then(()=>alert("Đã chép "+items.length+" mục. Quay lại Finder và dán."),fallback);
  }
  const origin=new URL(destination).origin;
  let popup,timer;
  const receive=e=>{
   if(e.origin!==origin||!popup||e.source!==popup)return;
   if(e.data==="finderReady")popup.postMessage({type:"finderItems",items},origin);
   if(e.data==="finderDone"){clearTimeout(timer);removeEventListener("message",receive);}
  };
  addEventListener("message",receive);
  popup=window.open(destination+"#"+encodeURIComponent(location.origin),"_blank");
  if(!popup){removeEventListener("message",receive);return copy();}
  timer=setTimeout(()=>{removeEventListener("message",receive);copy();},10000);
 }
 function clipboardText(clip){
  const plain=clip.getData("text/plain"),html=clip.getData("text/html");
  if(!html||html.length>1500000||/^[\s]*[\[{]/.test(plain))return plain;
  // Template content stays inert. Never insert the clipboard DOM in the page.
  const temp=document.createElement("template");temp.innerHTML=html;
  const items=[];
  for(const a of temp.content.querySelectorAll("a[href]")){
   const title=(a.querySelector("h3")||a).textContent.trim();
   if(!title||!codes(title).length)continue;
   try{
    const u=new URL(a.getAttribute("href"),"https://www.google.com/");
    const link=/^(?:www[.])?google[.](?:com|com[.]vn|co[.]jp|vn)$/.test(u.hostname)&&u.pathname==="/url"?(u.searchParams.get("q")||u.searchParams.get("url")):u.href;
    const snippet=a.closest(".MjjYud,.g,.tF2Cxc")?.querySelector(".VwiC3b,.IsZvec,[data-sncf]")?.textContent||"";
    if(canonical(link))items.push({title:title.slice(0,300),link,snippet:snippet.slice(0,900)});
   }catch{}
  }
  return items.length?JSON.stringify({items}):plain;
 }
 return {validate,clipboardText,parse,sites,get bookmark(){return "javascript:("+copyVisible.toString().replace(/\n/g," ")+")("+JSON.stringify(new URL("./receive.html",document.baseURI).href)+")"}};
})();
