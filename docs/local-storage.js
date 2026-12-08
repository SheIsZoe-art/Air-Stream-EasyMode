import {createLocalModel,runLocalEngine} from './local-engine.js';

let database, sequential=Promise.resolve(), revision=0, cachedModel, snapshot;
const mediaUrls=new Map();
const bName='air-stream-easymode-v1';
function openDb() {
  if (!database) {
    database=new Promise((resolve,reject)=>{
      const req=indexedDB.open(bName,1);
      req.onupgradeneeded=()=>{
        req.result.createObjectStore('studio');
        req.result.createObjectStore('audio');
      };
      req.onsuccess=()=>{req.result.onversionchange=()=>{req.result.close();database=null;};resolve(req.result);};
      req.onerror=()=>reject(req.error);
      req.onblocked=()=>reject(new Error('Fermez les autres onglets d’Air Stream pour ouvrir le stockage.'));
    }).catch(error=>{database=null;throw error;});
  }
  return database;
}
async function dbOp(store,key,value) {
  const db=await openDb();
  const tx=db.transaction(store,value===undefined?'readonly':'readwrite');
  const req=value===undefined?tx.objectStore(store).get(key):tx.objectStore(store).put(value,key);
  return new Promise((resolve,reject)=>{
    tx.oncomplete=()=>resolve(req.result);
    tx.onabort=()=>reject(tx.error || new Error('Stockage local indisponible.'));
  });
}
export async function storeAudioFile(file) {
  if (!(file instanceof Blob) || !file.size ||
    (!file.type.startsWith('audio/') && !/\.(?:mp3|wav|ogg|opus|m4a|aac|flac|aiff|webm)$/i.test(file.name))) {
    throw new Error('Format audio non reconnu.');
  }
  const url=URL.createObjectURL(file);
  const duration=await new Promise((resolve,reject)=>{
    const media=document.createElement('audio');
    const finish=(error,value)=>{
      clearTimeout(timer);
      media.onloadedmetadata=media.onerror=null;
      media.removeAttribute('src');
      media.load();
      URL.revokeObjectURL(url);
      if (error) reject(new Error(error));
      else resolve(value);
    };
    const timer=setTimeout(()=>finish('Ce fichier audio ne peut pas être ouvert.'),8000);
    media.preload='metadata';
    media.onerror=()=>finish('Ce fichier audio ne peut pas être lu par ce navigateur.');
    media.onloadedmetadata=()=>finish(null,Number.isFinite(media.duration)?media.duration:0);
    media.src=url;
  });
  const fileId=crypto.randomUUID();
  await dbOp('audio',fileId,file);
  let name=file.name.replace(/\.[^.]+$/,'');
  const split=name.indexOf(' - ');
  return {fileId,duration,title:(split>0?name.slice(split+3):name).trim().slice(0,100) || 'Titre audio',
    artist:split>0?name.slice(0,split).trim().slice(0,60):undefined};
}
async function prepareMedia(value) {
  if (!value || typeof value!=='object') return;
  if (value.localFile && value.src?.startsWith('easy-file:')) {
    if (!mediaUrls.has(value.localFile)) mediaUrls.set(value.localFile,
      dbOp('audio',value.localFile).then(blob=>blob?URL.createObjectURL(blob):null));
    const key=value.localFile, resource=mediaUrls.get(key);
    value.src=await resource;
    mediaUrls.delete(key);
    mediaUrls.set(key,resource);
    if(mediaUrls.size>6) {
      const oldest=mediaUrls.keys().next().value;
      mediaUrls.get(oldest).then(src=>{if(src) URL.revokeObjectURL(src);});
      mediaUrls.delete(oldest);
    }
  }
  await Promise.all(Object.values(value).filter(child=>child && typeof child==='object').map(prepareMedia));
}
async function run(path,data,{tab,channel}) {
  if (!cachedModel || navigator.locks) {
    cachedModel=(await dbOp('studio','main')) || createLocalModel();
    snapshot=JSON.stringify(cachedModel);
  }
  const model=structuredClone(cachedModel);
  const headers={'x-studio-tab':tab};
  if(channel) headers['x-stream-channel']=channel;
  if(data) headers['content-type']='application/json';
  const req=new Request(new URL('/api/'+path,location.origin),{headers,
    ...(data?{method:'POST',body:JSON.stringify(data)}:{})});
  const response=await runLocalEngine(req,model);
  if (!response.ok) return response;
  const serialized=JSON.stringify(model);
  if (serialized!==snapshot) {
    await dbOp('studio','main',model);
    cachedModel=model;
    snapshot=serialized;
  }
  const payload=await response.json();
  await Promise.all([prepareMedia(payload.current),prepareMedia(payload.track)]);
  return Response.json(payload,{headers:{'X-Studio-Revision':String(++revision)}});
}
export function easyRequest(path,data,opts) {
  const start=()=>navigator.locks
    ? navigator.locks.request(bName,()=>run(path,data,opts)) : run(path,data,opts);
  const job=sequential.then(start);
  sequential=job.catch(()=>{});
  return job;
}
