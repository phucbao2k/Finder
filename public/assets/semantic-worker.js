"use strict";
// One active job. A new request supersedes old work between inference batches.
const large=new URL(self.location.href).searchParams.get("model")==="base";
const MODEL="Xenova/multilingual-e5-"+(large?"base":"small");
const dimension=large?768:384;
let encoder, current, queued, busy=false;
const send=(id,status)=>{if(id===current)postMessage({id,status});};
async function init(){
 const {pipeline,env}=await import("https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/transformers.min.js");
 env.allowLocalModels=false;env.useBrowserCache=typeof caches!=="undefined";
 env.backends.onnx.wasm.numThreads=1;
 return pipeline("feature-extraction",MODEL,{device:"wasm",dtype:"q8",
  progress_callback:p=>{
   if(p.status==="progress"&&p.total>1000000)
    send(current,"Đang tải "+p.file+" · "+Math.round(p.loaded*100/p.total)+"%");
  }});
}
async function storage(){
 return new Promise((resolve,reject)=>{
  const r=indexedDB.open(large?"finder-e5-base-v1":"finder-e5-v1",1);
  r.onupgradeneeded=()=>r.result.createObjectStore("vec");
  r.onsuccess=()=>resolve(r.result);
  r.onerror=()=>reject(r.error);
 });
}
function transaction(db,mode,fn){
 return new Promise((resolve,reject)=>{
  const t=db.transaction("vec",mode);
  const result=fn(t.objectStore("vec"));
  t.oncomplete=()=>resolve(result.map(x=>x.result));
  t.onabort=()=>reject(t.error);
 });
}
async function key(text){
 const b=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(text));
 return Array.from(new Uint8Array(b),n=>n.toString(16).padStart(2,"0")).join("");
}
async function score({id,query,docs}){
 const texts=["query: "+query,...docs.map(s=>"passage: "+s)];
 const keys=await Promise.all(texts.map(key));
 const db=await storage().catch(()=>null);
 try{
  const vectors=db?await transaction(db,"readonly",s=>keys.map(k=>s.get(k))).catch(()=>[]):[];
  const missing=keys.map((_,i)=>i).filter(i=>vectors[i]?.length!==dimension);
  const hits=texts.length-missing.length;
  if(missing.length&&!encoder){
   send(id,"Đang mở mô hình E5…");
   encoder=await init();
  }
  let saved=!!db;
  if(db){
   const [size]=await transaction(db,"readonly",s=>[s.count()]).catch(()=>[0]);
   if(size+missing.length>5000)await transaction(db,"readwrite",s=>[s.clear()]).catch(()=>{});
  }
  for(let i=0;i<missing.length;i+=4){
   if(id!==current)return;
   const batch=missing.slice(i,i+4);
   send(id,"AI đang xử lý "+(i+1)+"/"+missing.length+" · Đã lưu sẵn "+hits);
   const output=await encoder(batch.map(j=>texts[j]),{pooling:"mean",normalize:true});
   batch.forEach((j,n)=>vectors[j]=output.data.slice(n*dimension,(n+1)*dimension));
   output.dispose?.();
   if(saved)await transaction(db,"readwrite",s=>batch.map(j=>s.put(vectors[j],keys[j]))).catch(()=>{saved=false;});
  }
  const scores=vectors.slice(1).map(v=>v.reduce((sum,x,j)=>sum+x*vectors[0][j],0));
  if(scores.length!==docs.length||!scores.every(Number.isFinite))throw Error("Invalid embedding");
  if(id===current)postMessage({id,scores,hits,saved});
 }finally{db?.close();}
}
onmessage=async({data})=>{
 current=data.id;queued=data.docs?data:null;
 if(busy)return;
 busy=true;
 try{
  while(queued){
   const task=queued;queued=null;
   try{await score(task);}catch(e){
    console.warn("Finder E5",e);
    if(task.id===current)postMessage({id:current,error:true});
   }
  }
 }finally{busy=false;}
};
