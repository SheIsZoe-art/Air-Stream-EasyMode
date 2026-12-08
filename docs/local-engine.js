import {validatePalette} from './theme-options.js';
import {streamResources,relayPlaylist,sharedTrackAccess,channelSourceAccess} from './stream-channels.js';
import {artistIdentity,banReasons} from './ban-reasons.js';
import {avatarColor} from './profile-avatar.js';
import {initial} from './seed.js';
import {copyTrack,demoTrack,exportPlaylist,playlistCopy,trackKey,uniqueTracks,validatePlaylist,resonanceForgeFormat} from './playlists.js';
import {findSunoArtwork,parseSunoLink,resolveSuno,sunoArtworkCandidates,sunoEmbedUrl} from './suno.js';
import {parseVideoLink,resolveVideo} from './video.js';

const hex=bytes=>Array.from(bytes,byte=>byte.toString(16).padStart(2,'0')).join('');
const key=()=>hex(crypto.getRandomValues(new Uint8Array(24)));
const roles={admin:3,streamer:2,moderator:1,member:0,listener:-1};
const demo=false;
const sessionTtl=24*60*60*1000;
// Sessions created before live renewal stored only their original expiry.
const sessionStart=session=>session.startedAt ?? session.until-sessionTtl;
const fail = (status,message) => Object.assign(new Error(message),{status});
const position = s => s.position + (s.playing && !s.current?.video ? (Date.now() - s.started) / 1000 : 0);
function closeBroadcast(s, at = Date.now()) {
  const active=s.broadcastHistory?.at(-1);
  if (active && active.endedAt==null) {
    active.endedAt=Math.max(active.startedAt,Math.min(at,s.holder?.until ?? at));
  }
}
function confirmBroadcast(s,relay,at) {
  if (!relay) return;
  const history=s.broadcastHistory ??= [];
  const active=history.at(-1);
  if (active && active.endedAt==null && active.streamerId===relay.id) return;
  closeBroadcast(s,at);
  history.push({startedAt:at,endedAt:null,streamerId:relay.id,streamerName:relay.name});
}
function pause(s, at = position(s)) {
  closeBroadcast(s);
  s.reloadCheckpoint=null;
  s.position = Math.max(0,Math.min(at,s.current?.duration || 0));
  s.playing = false;
}
function expire(s) {
  if (s.holder && s.holder.until < Date.now()) {
    if (s.playing) pause(s, s.current?.video ? s.position : s.position + (s.holder.until - s.started)/1000);
    s.holder = null;
  }
}
function claimRelay(s,sid,tab) {
  s.reloadCheckpoint=null;
  if (!s.holder && tab) s.holder = {sid,tab,until:Date.now()+12000};
  if (!s.holder) throw fail(400,'L’onglet de lecture est indisponible.');
}
function resume(s,sid,tab) {
  claimRelay(s,sid,tab);
  if (!s.playing) {
    s.playing = true;
    s.started = Date.now();
  }
}
function setCurrent(s,track) {
  s.reloadCheckpoint=null;
  s.current = track ? {playlist:null,...track} : null;
  s.previousFrom = null;
  s.videoPositionAt = null;
  s.position = 0;
  s.started = Date.now();
  s.playbackId = track ? key() : null;
  s.playing = !!track && !track.embed && s.playing;
  if (!s.playing) closeBroadcast(s);
}
function recordPlay(s,relay,trackBroadcast) {
  if (!s.current || !s.playbackId) return false;
  const playedAt=Date.now();
  if (trackBroadcast) confirmBroadcast(s,relay,playedAt);
  if (s.recordedId === s.playbackId) return false;
  const id = trackKey(s.current);
  const old = s.playStats[id];
  s.playStats[id] = {count:(old?.count || 0)+1,lastPlayed:playedAt};
  s.history.unshift({...s.current,playlist:s.current.playlist ?? null,playId:s.playbackId,playedAt,...(relay?{streamerName:relay.name}:{})});
  s.recordedId = s.playbackId;
  s.failedPlaybackKeys=[];
  return true;
}
const queuePlayable = track => !!(track?.video || track?.localFile || track?.source || track?.src || sunoEmbedUrl(track));
function requireQueueAudio(tracks) {
  const missing=tracks.filter(track=>!queuePlayable(track));
  if (!missing.length) return;
  const names=missing.slice(0,3).map(track=>track.title).join(', ');
  const tail=missing.length>3 ? '…' : '';
  throw fail(422,`Fichier audio manquant : ${names}${tail}. Associez un fichier audio aux titres en préécoute dans la file de préparation ou retirez-les.`);
}
const libraryList = s => ({id:'library',name:'Bibliothèque',tracks:s.library});
function banMatches(entry,track) {
  return entry.scope==='artist' ? entry.identity===artistIdentity(track.artist) : entry.identity===trackKey(track);
}
const currentBan=(s,track)=>s.bans.find(entry=>!entry.revokedAt && banMatches(entry,track));
const isBanned=(s,track)=>!!currentBan(s,track);
function requirePlayable(s,track) {
  const ban=currentBan(s,track);
  if (ban) throw fail(409,ban.scope==='artist'?'Cet artiste est banni du studio.':'Ce titre est banni du studio.');
}
function activeList(s) {
  const list=(s.activePlaylist==='prepared' && s.preparedPlaylist) ||
    s.playlists.find(item=>item.id===s.activePlaylist) || s.sharedActivePlaylist || libraryList(s);
  const held=new Set(s.playlistHeld);
  return {...list,tracks:list.tracks.filter(track=>!held.has(trackKey(track)) && !isBanned(s,track))};
}
const fromPlaylist = (track,list) => ({...track,playlist:{id:list.id,name:list.name}});
function followingTrack(list,current) {
  if (!list.tracks.length) return null;
  const index=list.tracks.findIndex(track=>trackKey(track)===trackKey(current || {}));
  return fromPlaylist(list.tracks[(index+1)%list.tracks.length],list);
}
function upcomingTracks(s) {
  const tracks=s.queue.slice(0,5);
  if (!s.radio || tracks.length===5) return tracks;
  const list=activeList(s);
  let current=tracks.at(-1) || s.current;
  while (tracks.length<5 && (current=followingTrack(list,current))) tracks.push(current);
  return tracks;
}
function takeQueuedTrack(s) {
  const index=s.shuffle ? Math.floor(Math.random()*s.queue.length) : 0;
  return s.queue.splice(index,1)[0];
}
function refillRepeatQueue(s,skipped=new Set()) {
  if (s.repeat!=='list' || s.queue.length) return;
  const played=s.history.filter(track=>track.playedAt>=(s.repeatSince ?? 0) && !isBanned(s,track) && !skipped.has(trackKey(track)));
  s.queue=uniqueTracks(played.reverse()).map(track=>copyTrack(track,key()));
}
function catalog(s) {
  // Channel snapshots get their linked playlists from the owning studio on demand.
  const playlistTracks=(s.playlists ?? []).flatMap(list=>list.tracks);
  return [s.current,...s.queue,...s.library,...s.history,...(s.suggestionCatalog||[]),...playlistTracks].filter(Boolean);
}
function resonanceForgeTrack(entry) {
  const {url:videoUrl,...video}=parseVideoLink(entry.url) || {};
  const provider=video.provider || 'Suno';
  return {
    url:videoUrl || parseSunoLink(entry.url),
    title:clean(entry.title,100) || provider,
    artist:clean(entry.artistName,60) || clean(entry.artistHandle,60) || provider,
    duration:Number.isFinite(entry.length) && entry.length>0 ? entry.length : 0,
    genre:provider,
    art:'purple',
    ...(videoUrl?{video}:{}),
    ...(video.provider==='YouTube'?{artwork:`https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`}:{})
  };
}
async function importPlaylist(s,value,user) {
  validatePlaylist(value,fail);
  const external=value.format===resonanceForgeFormat;
  if (!external && value.tracks.some(entry=>entry.demoId && !entry.url)) throw fail(422,'Les titres de démonstration doivent être remplacés par leurs liens d’origine.');
  const known = new Map();
  for (const track of catalog(s)) {
    if (track.sharedPlaylistId) continue;
    const id = trackKey(track);
    if (!known.has(id) || track.uploadId) known.set(id,track);
  }
  if (external) {
    const tracks=value.tracks.map(resonanceForgeTrack).map(track=>{
      const existing=known.get(trackKey(track));
      return playlistCopy(existing?.source || existing?.uploadId || existing?.video ? existing : track,key());
    });
    return {id:key(),name:value.name.trim(),tracks:uniqueTracks(tracks)};
  }
  const tracks = [];
  for (let offset=0;offset<value.tracks.length;offset+=4) {
    const batch = value.tracks.slice(offset,offset+4).map(async entry=>{
      if (entry.localFile) {
        const local=[...known.values()].find(track=>track.localFile===entry.localFile);
        if (!local) throw fail(422,'Ce fichier audio n’existe pas dans ce navigateur.');
        return playlistCopy(local,key());
      }
      const demo = demoTrack(entry.demoId);
      const id = typeof entry.url==='string' ? trackKey(entry) : demo.src;
      if (!known.has(id)) known.set(id,entry.url ? trackFrom(entry,user) : demo);
      return playlistCopy(await known.get(id),key());
    });
    tracks.push(...await Promise.all(batch));
  }
  return {id:key(),name:value.name.trim(),tracks:uniqueTracks(tracks)};
}
function requireRole(user,min) {
  if (roles[user.role] < roles[min]) throw fail(403,'Votre rôle ne permet pas cette action.');
}
function clean(value,len) { return typeof value === 'string' ? value.trim().slice(0,len) : ''; }
const publicAccount = account => account;
const trackView = (s,track) => {
  if (!track) return track;
  const stat = s.playStats[trackKey(track)];
  const banned=isBanned(s,track);
  const artistBanned=!!track.artist && s.bans.some(entry=>!entry.revokedAt && entry.scope==='artist' && banMatches(entry,track));
  if (track.localFile || !track.url) return {...track,trackKey:trackKey(track),stat,banned,artistBanned};
  const {source, uploadId, artwork, licensed, mediaType, ...details} = track;
  const publicTrack = {...details,trackKey:trackKey(track),stat,banned,artistBanned,artwork};
  if (track.video) {
    const thumbnail=track.video.provider==='YouTube' ? artwork : artwork && publicTrack.artwork;
    return {...publicTrack,artwork:thumbnail};
  }
  const embed=sunoEmbedUrl(track);
  if (embed) { publicTrack.embed=embed; delete publicTrack.playbackUnavailable; }
  // Use only supplied artwork.
  const artworkUrl=sunoArtworkCandidates(track.url,artwork)[0];
  if (artworkUrl) {
    publicTrack.artworkFallback=publicTrack.artwork;
    publicTrack.artwork=artworkUrl;
  }
  if (source) return {...publicTrack,src:source};
  return publicTrack;
};
function channelTrackView(studio,track,channel) {
  const result=trackView(studio,track);
  if (result && channel) for (const field of ['src','artwork','artworkFallback']) {
    if (result[field]?.startsWith('/api/')) result[field]+='?channel='+encodeURIComponent(channel);
  }
  return result;
}

async function trackFrom(b,user) {
  const video = parseVideoLink(b.url);
  const song = video ? await resolveVideo(video) : await resolveSuno(b.url);
  return {...song,id:key(),title:clean(song.title,100) || 'Morceau Suno',
    artist:clean(song.artist,60) || user.name,genre:clean(song.genre,30) || 'Suno',art:'purple'};
}
function assertNotPending(s,track) {
  const identity=trackKey(track);
  if (s.pending.some(item=>trackKey(item)===identity)) {
    throw fail(409,'Ce morceau est déjà dans la liste de modération.');
  }

}
function queuedIndex(s,track) {
  return s.queue.findIndex(item=>trackKey(item)===trackKey(track));
}
function prioritizeQueue(s,track,index=queuedIndex(s,track)) {
  if (index>=0) s.queue.splice(index,1);
  s.queue.unshift(track);
}
function approveTrack(s,track,prioritize) {
  s.playlistHeld=s.playlistHeld.filter(identity=>identity!==trackKey(track));
  if (!track.sharedPlaylistId) s.library=uniqueTracks([...s.library,track]);
  const index=queuedIndex(s,track);
  if (index<0) {
    if (prioritize) prioritizeQueue(s,track,index);
    else s.queue.push(track);
    return prioritize?'priority':'added';
  }
  const queued=s.queue[index];
  const preferred=uniqueTracks([queued,track])[0];
  const entry=preferred===queued ? queued : {...preferred,id:queued.id,playlist:queued.playlist};
  if (prioritize) prioritizeQueue(s,entry,index);
  else s.queue[index]=entry;
  return prioritize?'priority':'kept';
}
function playlistDestinations(s,ids=[]) {
  if (!Array.isArray(ids)) throw fail(400,'Sélection de canaux invalide.');
  const owned=new Map((s.streamChannels||[]).map(channel=>[channel.id,channel]));
  const channels=[...new Set(ids)].map(id=>owned.get(id));
  if (channels.some(channel=>!channel)) throw fail(404,'Canal de diffusion introuvable.');
  return channels;
}
function linkPlaylistToChannels(list,channels) {
  for (const channel of channels) {
    if (!channel.playlistIds.includes(list.id)) channel.playlistIds.push(list.id);
  }
}
function loadPlaylist(s,list) {
  if (list.id!=='prepared') delete s.preparedPlaylist;
  s.activePlaylist=list.id==='library'?null:list.id;
  s.playlistHeld=[];
  s.queue=[];
  const existing=new Map(s.pending.map((track,index)=>[trackKey(track),index]));
  const history=new Set(s.history.map(trackKey));
  let addedToReview=0;
  let alreadyInReview=0;
  for (const track of uniqueTracks(list.tracks)) {
    if (isBanned(s,track)) continue;
    const entry=fromPlaylist(copyTrack(track,key()),list);
    const identity=trackKey(track);
    if (!s.playStats[identity]?.count && !history.has(identity)) {
      s.queue.push(entry);
      continue;
    }
    s.playlistHeld.push(identity);
    const pendingIndex=existing.get(identity);
    if (pendingIndex===undefined) {
      s.pending.push(entry);
      addedToReview++;
    } else {
      const current=s.pending[pendingIndex];
      const preferred=uniqueTracks([current,entry])[0];
      s.pending[pendingIndex]={...preferred,id:current.id,playlist:entry.playlist};
      alreadyInReview++;
    }
  }
  return {queued:s.queue.length,addedToReview,alreadyInReview};
}
const sixHours = 6*60*60*1000;
function activeRecentResubmissions(s,now=Date.now()) {
  return Object.entries(s.recentResubmissions).filter(([,playedAt])=>playedAt>now-sixHours);
}
function submissionRules(s,track) {
  const identity=trackKey(track);
  const now=Date.now();
  const stat=s.playStats[identity];
  const playedAt=stat?.lastPlayed;
  return {mode:s.mode,now,recentAt:playedAt>now-sixHours && playedAt<=now ? playedAt : null,
    alreadyPlayed:!!stat?.count || !!playedAt || s.history.some(item=>trackKey(item)===identity)};
}
function acceptSubmission(s,track,rules=submissionRules(s,track)) {
  requirePlayable(s,track);
  assertNotPending(s,track);
  const {mode,now,recentAt,alreadyPlayed}=rules;
  s.recentResubmissions=Object.fromEntries(activeRecentResubmissions(s,now));
  const identity=trackKey(track);
  if (recentAt) s.recentResubmissions[identity]=recentAt;
  if (mode==='review') {
    s.pending.push(track);
    return 'review';
  }
  if (mode==='auto' && recentAt) return 'recent';
  s.library=uniqueTracks([...s.library,track]);
  if (mode==='playlist') return 'library';
  const index=queuedIndex(s,track);
  if (index<0) {
    s.queue.push(track);
    return 'queued';
  }
  if (mode==='auto' && !alreadyPlayed) {
    const queued=s.queue[index];
    const preferred=uniqueTracks([queued,track])[0];
    prioritizeQueue(s,preferred===queued?queued:{...preferred,id:queued.id,playlist:queued.playlist},index);
    return 'priority';
  }
  return 'alreadyQueued';
}
async function upgradeCurrent(s) {
  const track=s.current;
  if (!track?.url || track.video || track.uploadId || track.source || track.localFile) return;
  const originalUrl=track.url;
  const resolved=await resolveSuno(originalUrl);
  if (s.current!==track) throw fail(409,'Le titre programmé a changé. Relancez la lecture.');
  for (const item of [...catalog(s),...s.pending]) {
    if (item.url!==originalUrl || item.source || item.uploadId) continue;
    delete item.embed;
    delete item.playbackUnavailable;
    Object.assign(item,{...resolved,title:resolved.title||item.title,artist:resolved.artist||item.artist,artwork:resolved.artwork||item.artwork});
  }
}
async function advance(s,sid,tab,firstRadioTrack=null) {
  const skipped=new Set(s.failedPlaybackKeys||[]);
  let refilled=false;
  let radioRemaining=s.radio ? activeList(s).tracks.length : 0;
  while (true) {
    if (!s.queue.length && !refilled) {
      refillRepeatQueue(s,skipped);
      refilled=true;
    }
    const queued=takeQueuedTrack(s);
    const trackToPlay=queued || (radioRemaining-- > 0 ? firstRadioTrack || followingTrack(activeList(s),s.current) : null);
    if (!trackToPlay) break;
    if (!queued) firstRadioTrack=null;
    setCurrent(s,trackToPlay);
    const track=s.current;
    const identity=trackKey(track);
    if (skipped.has(identity)) continue;
    try {
      await upgradeCurrent(s);
      if (sunoEmbedUrl(track) && !isBanned(s,track)) return;
      if (queuePlayable(track) && !track.embed && !isBanned(s,track)) {
        resume(s,sid,tab);
        s.holder.until=Date.now()+12000;
        return;
      }
    } catch (error) {
      if (![400,422,502].includes(error.status)) throw error;
    }
    skipped.add(identity);
  }
  setCurrent(s,null);
}
async function finishTrack(s,sid,tab) {
  if (s.repeat==='one' && !isBanned(s,s.current)) {
    setCurrent(s,s.current);
    resume(s,sid,tab);
    s.holder.until=Date.now()+12000;
    return;
  }
  await advance(s,sid,tab);
}
async function body(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw fail(415,'Format JSON attendu.');
  let raw='',size=0;
  const decoder=new TextDecoder();
  for await (const chunk of req) {
    size+=chunk.byteLength;
    if (size>128000) throw fail(413,'Requête trop longue.');
    raw+=decoder.decode(chunk,{stream:true});
  }
  try { return JSON.parse(raw+decoder.decode()); } catch { throw fail(400,'Requête invalide.'); }
}
function emptyStudio() {
  return {...initial(),current:null,queue:[],pending:[],library:[]};
}
const responseHeaders={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin'};
function responseAdapter() {
  let status=200;
  let responseBody=null;
  const headers=new Headers(responseHeaders);
  return {
    result:()=>new Response(responseBody,{status,headers}),
    setHeader:(name,value)=>headers.set(name,value),
    writeHead(code,options={}) {
      status=code;
      for (const [name,value] of Object.entries(options)) headers.set(name,value);
    },
    end:data=>{responseBody=data??null;}
  };
}
async function requestAdapter(request) {
  const headers=Object.fromEntries(request.headers);
  return {headers,method:request.method,signal:request.signal,
    async *[Symbol.asyncIterator]() {
      if (!request.body) return;
      for await (const chunk of request.body) yield chunk;
    }};
}
async function handle(request,loaded,res) {
  const url=new URL(request.url);
  const req=await requestAdapter(request);
  const output=(value,status=200)=>{
    res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
    res.end(JSON.stringify(value));
  };
  const {studio}=loaded;
  const now=Date.now();
  const sid='local';
  const session=loaded.session ??= {id:sid,startedAt:now};
  const user={id:'admin',name:loaded.ownerName || 'Studio local',role:'admin',themeName:loaded.ownerThemeName,avatarColor:loaded.ownerAvatarColor};
  const adminUser=user, account=user, isOwner=true;
  const themes=loaded.themes || {};
  const themeCatalog=()=>Object.entries(themes).filter(([,item])=>item.palette).map(([id,item])=>({id,...item.palette,creator:null,canEdit:true,canDelete:true}));
  const sessions=new Map([[sid,{...session,user}]]);
  const checkName=value=>clean(value,50)||'Studio local';
  try {
    if (url.pathname==='/api/session') return output({user,hosted:false});
    if (url.pathname==='/api/themes' && req.method==='POST') {
      const input=await body(req);
      const entry=Object.hasOwn(themes,input.id)?themes[input.id]:null;
      let id=input.id;
      if (input.action==='delete') {
        if (!entry?.palette) throw fail(404,'Thème introuvable.');
        if (entry.owner!==user.id && user.role!=='admin') throw fail(403,'Vous ne pouvez pas supprimer ce thème.');
        delete entry.palette;
      } else if (input.action==='save') {
        const palette=validatePalette(input.palette);
        if (!palette) throw fail(400,'Thème invalide.');
        if (id && (!entry?.palette || entry.owner!==user.id)) throw fail(403,'Vous ne pouvez pas modifier ce thème.');
        id ||= 'custom-'+crypto.randomUUID();
        themes[id]={owner:user.id,palette};
      } else if (input.action==='import') {
        if (!Array.isArray(input.items) || input.items.length>50) throw fail(400,'Thème invalide.');
        for (const item of input.items) {
          if (!Array.isArray(item)) throw fail(400,'Thème invalide.');
          const [legacyId,data]=item;
          const palette=validatePalette(data);
          if (!/^custom-[a-f0-9-]{36}$/.test(legacyId) || !palette) throw fail(400,'Thème invalide.');
          if (!Object.hasOwn(themes,legacyId)) themes[legacyId]={owner:user.id,palette};
          if (themes[legacyId].owner!==user.id) throw fail(403,'Vous ne pouvez pas modifier ce thème.');
        }
      } else throw fail(400,'Action introuvable.');
      loaded.themes=themes;
      return output({themes:themeCatalog(),id});
    }
    const b=url.pathname==='/api/action' && req.method==='POST' ? await body(req) : null;
    const spaces=loaded.spaces ??= {};
    const validStudio=id=>id==='admin' || (typeof id==='string' && /^[a-f\d]{48}$/.test(id) &&
      (Object.hasOwn(spaces,id) || studio.users.some(account=>account.id===id)));
    if (b?.action==='switch-studio') {
      requireRole(user,'admin');
      if (!validStudio(b.id)) throw fail(404,'Espace utilisateur introuvable.');
      const previous=session.studioId==='admin' || !session.studioId ? studio : spaces[session.studioId];
      if (previous?.holder?.sid===sid) { pause(previous); previous.holder=null; }
      session.studioId=b.id;
      delete session.playlistDraft;
      delete session.playlistDraftId;
      delete session.playlistDraftChannel;
    }
    const studioId=user.role==='admin' && validStudio(session.studioId) ? session.studioId : user.id;
    const ownContext=studioId===user.id;
    const personal=studioId==='admin' ? studio : (spaces[studioId] ??= {
      ...emptyStudio(),mode:'playlist',ownerName:studio.users.find(account=>account.id===studioId)?.name
    });
    const resources=()=>streamResources(loaded,studioId,user);
    const available=resources();
    const canStartSimple=ownContext && roles[user.role]>=2;
    const draftTab=clean(req.headers['x-studio-tab'],70);
    const draftLinks=session.simpleDraftLinks || [];
    const simpleCatalog=({includeReadOnly=false}={})=>{
      const tracks=new Map();
      const ownChannels=(personal.streamChannels||[]).map(channel=>loaded.channelStates?.[channel.id]).filter(Boolean);
      const ownTracks=catalog(personal).concat(ownChannels.flatMap(channel=>catalog(channel).filter(track=>!isBanned(channel,track))));
      for (const track of uniqueTracks(ownTracks.filter(track=>!track.sharedPlaylistId && !isBanned(personal,track)))) {
        tracks.set(trackKey(track),track);
      }
      for (const resource of available.playlists.values()) {
        if (resource.own || (!includeReadOnly && resource.permission!==2)) continue;
        for (const track of relayPlaylist(resource).tracks) {
          const identity=trackKey(track);
          const readOnly=resource.permission!==2;
          const previous=tracks.get(identity);
          if ((!previous || (previous.readOnly && !readOnly)) && !isBanned(personal,track)) {
            tracks.set(identity,readOnly?{...track,readOnly}:track);
          }
        }
      }
      return tracks;
    };
    if (b && ['add-simple-draft-link','prepare-track-link'].includes(b.action)) {
      const draft=b.action==='add-simple-draft-link';
      const currentChannel=req.headers['x-stream-channel'];
      const resource=available.channels.find(item=>item.channel.id===currentChannel);
      if (!draftTab || (draft && !canStartSimple) || (!draft && (currentChannel ?
          !resource || resource.permission<1.5 || roles[user.role]<1 : !ownContext))) {
        throw fail(403,'Vous ne pouvez pas proposer de titre dans ce studio.');
      }
      const track=await trackFrom(b,user);
      requirePlayable(personal,track);
      const identity=trackKey(track);
      if (draft && simpleCatalog({includeReadOnly:true}).get(identity)?.readOnly) {
        throw fail(403,'Un titre sélectionné n’est plus disponible pour la diffusion.');
      }
      const existing=draftLinks.find(entry=>entry.tab===draftTab && trackKey(entry.track)===identity);
      if (!existing) session.simpleDraftLinks=[...draftLinks,{tab:draftTab,track}];
      return output({track:trackView(personal,existing?.track || track)});
    }

    if (b?.action==='attach-draft-audio') {
      const fileId=clean(b.fileId,36);
      if (!draftTab || !/^[a-f0-9-]{36}$/i.test(fileId) || !clean(b.title,100)) throw fail(400,'Fichier audio invalide.');
      const identity=clean(b.track,250);
      const original=draftLinks.find(entry=>entry.tab===draftTab && trackKey(entry.track)===identity)?.track
        || simpleCatalog().get(identity);
      if (!original || !parseSunoLink(original.url)) throw fail(404,'Titre Suno introuvable dans la file.');
      const title=original.title?.startsWith('Titre Suno ·') || !original.title ? clean(b.title,100) : original.title;
      const artist=original.artist==='Suno' ? clean(b.artist,60) || original.artist : original.artist;
      const track={...playlistCopy(original,key()),title,artist,localFile:fileId,src:'easy-file:'+fileId,
        duration:Number.isFinite(b.duration) && b.duration>0 ? b.duration : 0};
      delete track.embed;
      delete track.playbackUnavailable;
      delete track.source;
      session.simpleDraftLinks=[...draftLinks.filter(entry=>!(entry.tab===draftTab && trackKey(entry.track)===identity)),{tab:draftTab,track}];
      personal.library=uniqueTracks([...personal.library,track]);
      return output({track:trackView(personal,track)});
    }
    const simpleTracks=(ids,allowDraft=false)=>{
      if (!Array.isArray(ids) || !ids.length || ids.some(id=>typeof id!=='string')) {
        throw fail(400,'Sélectionnez au moins un titre.');
      }
      const catalog=simpleCatalog({includeReadOnly:allowDraft});
      const links=allowDraft ? new Map(draftLinks.filter(entry=>entry.tab===draftTab).map(({track})=>[trackKey(track),track])) : new Map();
      return [...new Set(ids)].map(id=>{
        const track=links.get(id) || catalog.get(id);
        if (!track || track.readOnly) throw fail(403,'Un titre sélectionné n’est plus disponible pour la diffusion.');
        requirePlayable(personal,track);
        return playlistCopy(track,key());
      });
    };
    if (url.pathname==='/api/simple-catalog' && req.method==='GET') {
      if (!canStartSimple) throw fail(403,'Préparez un stream depuis votre espace personnel.');
      return output({tracks:[...simpleCatalog({includeReadOnly:true}).values()].map(track=>trackView(personal,track))});
    }
    const liveRelay=({channel,ownerId})=>{
      const playback=loaded.channelStates?.[channel.id];
      if (!playback?.playing || !playback.current || !(playback.holder?.until>=now)) return null;
      const relay=sessions.get(playback.holder.sid)?.user;
      return relay && roles[relay.role]>=2 &&
        (relay.role==='admin' || relay.id===ownerId || (channel.grants?.[relay.id]==='broadcast' && channelSourceAccess(loaded,channel,relay))) ?
        playback.holder.sid : null;
    };
    if (url.pathname==='/api/channel-history' && req.method==='GET') {
      const resource=available.channels.find(item=>item.channel.id===url.searchParams.get('channel'));
      if (!resource) throw fail(403,'Vous n’avez plus accès à ce canal.');
      const {id,name}=resource.channel;
      const broadcast=loaded.channelStates?.[id];
      if (url.searchParams.get('view')==='tracks') {
        return output({id,name,tracks:(broadcast?.history || []).map(track=>channelTrackView(broadcast,track,id))});
      }
      const live=!!liveRelay(resource);
      const intervals=(broadcast?.broadcastHistory || []).map(({startedAt,endedAt,streamerName})=>({
        startedAt,endedAt:endedAt ?? Math.max(startedAt,Math.min(now,broadcast.holder?.until ?? startedAt)),
        streamerName,live:endedAt==null && live
      }));
      return output({id,name,intervals});
    }
    const media = url.pathname.match(/^\/api\/(audio|artwork)\/([a-f\d]+)$/);
    const previewRequest=url.pathname==='/api/preview';
    const previewMedia=media?.[1]==='audio' && url.searchParams.has('previewTab');
    const tab = clean(req.headers['x-studio-tab'],70);
    const requestedChannel=media ? url.searchParams.get('channel') : req.headers['x-stream-channel'];
    const findChannel=id=>available.channels.find(item=>item.channel.id===id);
    const starting=b?.action==='start-simple-stream';
    const switching=starting || b?.action==='select-stream-channel';
    const deleting=b?.action==='delete-stream-channel';
    const channelStates=loaded.channelStates ??= {};
    if (deleting) {
      const resource=findChannel(b.id);
      if (!resource) throw fail(404,'Canal de diffusion introuvable.');
      if (user.role!=='admin' && resource.ownerId!==user.id) {
        throw fail(403,'Seuls le créateur du canal et les administrateurs peuvent le supprimer.');
      }
      if (b.confirmed!==true) throw fail(400,'Confirmez la suppression du canal.');
      if (liveRelay(resource)) throw fail(409,'Arrêtez la diffusion avant de supprimer ce canal.');
      const channelOwner=resource.ownerId==='admin' ? studio : spaces[resource.ownerId];
      channelOwner.streamChannels=channelOwner.streamChannels.filter(channel=>channel.id!==b.id);
      delete channelStates[b.id];
      for (const active of sessions.values()) {
        if (active.channelPresence) active.channelPresence=active.channelPresence.filter(entry=>entry.channel!==b.id);
        if (active.playlistDraftChannel!==b.id) continue;
        delete active.playlistDraft;
        delete active.playlistDraftId;
        delete active.playlistDraftChannel;
      }
    }
    let createdChannel;
    if (starting) {
      if (!canStartSimple) throw fail(403,'Préparez un stream depuis votre espace personnel.');
      if (!tab || b.confirmed!==true) throw fail(400,'Confirmez le lancement du stream.');
      const channels=personal.streamChannels ??= [];
      const names=new Set(channels.map(channel=>channel.name.toLowerCase()));
      let name=clean(b.name,80);
      if (name && names.has(name.toLowerCase())) throw fail(409,'Ce nom est déjà utilisé.');
      if (!name) {
        let number=1;
        while (names.has('stream '+number)) number++;
        name='Stream '+number;
      }
      const queue=simpleTracks(b.tracks,true);
      requireQueueAudio(queue);
      createdChannel={id:key(),name,playlistIds:[],grants:{},simple:true,
        privateSources:queue.some(track=>track.sharedPlaylistId)};
      const broadcast={...emptyStudio(),channel:name,mode:'auto',radio:false,queue};
      await advance(broadcast,sid,tab);
      if (!broadcast.current) throw fail(422,'Aucun titre compatible dans ce set. Vérifiez le format des fichiers et l’accès aux liens audio.');
      if (draftLinks.length) session.simpleDraftLinks=draftLinks.filter(entry=>entry.tab!==draftTab);
      channels.push(createdChannel);
      channelStates[createdChannel.id]=broadcast;
    }
    const channelId=starting ? createdChannel.id : switching ? b.id :
      b?.action==='switch-studio' || (deleting && requestedChannel===b.id) ? null : requestedChannel;
    const scope=starting ? {channel:createdChannel,ownerId:studioId,permission:2,own:true} :
      deleting ? resources().channels.find(item=>item.channel.id===channelId) : findChannel(channelId);
    if (channelId && !scope && ((b && !deleting) || media || previewRequest)) throw fail(403,'Vous n’avez plus accès à ce canal.');
    if (switching && (requestedChannel || '')!==(channelId || '')) {
      const previous=requestedChannel
        ? (Object.hasOwn(channelStates,requestedChannel) ? channelStates[requestedChannel] : null)
        : personal;
      if (previous?.holder?.sid===sid && previous.holder.tab===tab) {
        if (b.preventPausingRelay===true && previous.playing) {
          throw fail(409,'Cet onglet diffuse déjà. Confirmez le changement de canal avant de le quitter.');
        }
        pause(previous); previous.holder=null;
      }
    }
    if (b?.action==='switch-studio' && requestedChannel) {
      const previous=Object.hasOwn(channelStates,requestedChannel) ? channelStates[requestedChannel] : null;
      if (previous?.holder?.sid===sid && previous.holder.tab===tab) { pause(previous); previous.holder=null; }
    }
    const s=scope ? (channelStates[scope.channel.id] ??= {
      ...emptyStudio(),channel:scope.channel.name,mode:'review'
    }) : personal;
    const canControl=true;
    const canCapturePlaylist=canControl && (!scope || scope.own);
    const draftVisible=()=>!scope || (canCapturePlaylist && session.playlistDraftChannel===scope.channel.id);
    const canModerate=true;
    const simple=!!scope?.channel.simple;
    if (simple && scope.channel.privateSources) {
      const relayResources=streamResources(loaded,scope.ownerId,{id:scope.ownerId,role:'streamer'});
      const allowed=track=>sharedTrackAccess(track,relayResources.playlists,trackKey);
      for (const field of ['queue','library','history','pending']) s[field]=s[field].filter(allowed);
      if (s.current && !allowed(s.current)) setCurrent(s,null);
    }
    const requireControl=()=>{ if (!canControl) throw fail(403,'Vous ne pouvez pas piloter ce canal.'); };
    const requireModeration=()=>{ if (!canModerate) throw fail(403,'Vous ne pouvez pas modérer ce canal.'); };
    const channelLists=scope ? scope.channel.playlistIds.map(id=>available.playlists.get(id)).filter(Boolean) : [];
    if (scope) {
      s.channel=scope.channel.name;
      Object.defineProperty(s,'playlists',{value:channelLists.map(({list})=>({...list,tracks:list.tracks.map(track=>({...track}))})),configurable:true,enumerable:false});
      const relay=sessions.get(s.holder?.sid)?.user;
      if (s.holder && (!relay || roles[relay.role]<2 ||
          (relay.role!=='admin' && relay.id!==scope.ownerId && (scope.channel.grants?.[relay.id]!=='broadcast' || !channelSourceAccess(loaded,scope.channel,relay))))) {
        pause(s); s.holder=null;
      }
    }
    if (simple && scope.own) {
      Object.defineProperty(s,'suggestionCatalog',{enumerable:false,configurable:true,value:[...simpleCatalog().values()]
        .filter(track=>!track.sharedPlaylistId).map(track=>({...track}))});
    }
    const resolveBroadcastPlaylist=id=>{
      const resource=available.playlists.get(id);
      const list=scope ? s.playlists.find(item=>item.id===id) : id==='library' ? libraryList(s) : relayPlaylist(resource);
      if (!list || (!scope && resource && resource.permission!==2)) throw fail(404,'Playlist introuvable.');
      return {list,resource};
    };
    const applyBroadcastPlaylist=({list,resource})=>{
      if (s.playing && s.holder?.until>=Date.now() && !owner()) {
        throw fail(403,'Seul l’onglet qui diffuse peut remplacer la file du direct.');
      }
      const playlistLoad=loadPlaylist(s,list);
      s.sharedActivePlaylist=resource && !resource.own ? list : null;
      return playlistLoad;
    };
    const resolveSelection=(selection,copy=false)=>{
      if (!Array.isArray(selection) || !selection.length) throw fail(400,'Aucun titre retenu.');
      const bySource=new Map();
      const tracks=selection.map(entry=>{
        if (!Array.isArray(entry) || entry.length!==2 || entry.some(value=>typeof value!=='string')) {
          throw fail(400,'Sélection invalide.');
        }
        const [source,id]=entry;
        if (!bySource.has(source)) {
          let list;
          if (source==='draft' && draftVisible()) list=session.playlistDraft;
          else if (source==='library') list=s.library;
          else {
            const resource=available.playlists.get(source);
            if (copy && !resource?.own) throw fail(403,'Les titres partagés restent dans leur playlist d’origine.');
            list=copy ? resource.list.tracks : resolveBroadcastPlaylist(source).list.tracks;
          }
          bySource.set(source,new Map((list||[]).map(track=>[track.id,track])));
        }
        const track=bySource.get(source).get(id);
        if (!track) throw fail(404,'Un élément sélectionné est introuvable.');
        if (copy && track.sharedPlaylistId) throw fail(403,'Les titres partagés restent dans leur playlist d’origine.');
        return track;
      });
      return uniqueTracks(tracks);
    };
    const isAllowed=track=>sharedTrackAccess(track,available.playlists,trackKey);
    if (!scope) for (const field of ['queue','pending','history','library']) s[field]=s[field].filter(isAllowed);
    if (session.playlistDraft) session.playlistDraft=session.playlistDraft.filter(isAllowed);
    if (!scope && s.current && !isAllowed(s.current)) setCurrent(s,null);
    const activeResource=available.playlists.get(s.activePlaylist);
    if (!scope && s.preparedPlaylist) s.preparedPlaylist.tracks=s.preparedPlaylist.tracks.filter(isAllowed);
    if (s.activePlaylist && s.activePlaylist!=='prepared' &&
        (scope ? !s.playlists.some(list=>list.id===s.activePlaylist) : !activeResource || activeResource.permission!==2)) {
      s.activePlaylist=null;
      s.radio=false;
    }
    Object.defineProperty(s,'sharedActivePlaylist',{value:activeResource?.permission===2 && !activeResource.own ? relayPlaylist(activeResource) : null,writable:true,configurable:true});
    const requirePreview=previewTab=>{
      if (!previewTab || (scope && !canModerate && !canControl)) throw fail(403,'Préécoute indisponible sur ce canal.');
      if ([studio,...Object.values(spaces),...Object.values(channelStates)].some(({holder})=>
        holder?.sid===sid && holder.tab===previewTab && holder.until>=Date.now())) {
        throw fail(409,'La préécoute est désactivée dans l’onglet qui diffuse.');
      }
    };
    const previewTrack=id=>{
      const shared=!scope?[...available.playlists.values()].filter(item=>!item.own && item.permission===2)
        .flatMap(item=>relayPlaylist(item).tracks):[];
      const tracks=[...catalog(s),...upcomingTracks(s),...(!scope?session.playlistDraft||[]:[]),...shared,
        ...(canModerate?[...s.pending,...s.bans.map(entry=>entry.track)]:[])];
      const track=tracks.find(item=>item?.id===id && (scope||isAllowed(item)));
      if (!track) throw fail(404,'Titre introuvable.');
      return track;
    };
    if (previewRequest && req.method==='GET') {
      requirePreview(tab);
      const track=previewTrack(url.searchParams.get('id'));
      const result=trackView(s,track);
      const params=new URLSearchParams();
      for (const field of ['artwork','artworkFallback']) {
        if (scope && result[field]?.startsWith('/api/')) result[field]+='?'+params;
      }
      if (track.url && !track.video && (!track.embed || track.source || track.uploadId)) {
        params.set('previewTab',tab);
        result.src=track.source;
      }
      const pending=s.pending.find(item=>trackKey(item)===trackKey(track));
      const ban=canModerate?currentBan(s,track):null;
      return output({track:result,pendingId:canModerate?pending?.id:null,
        ban:ban?{id:ban.id,scope:ban.scope}:null});
    }
    const handoff=['suspend-for-reload','resume-after-reload','replace-live-queue'].includes(b?.action);
    if (!handoff) expire(s);
    if (!handoff && s.holder && s.playing && s.current && !s.current.video && s.current.duration>0 && position(s) >= s.current.duration) {
      await finishTrack(s,s.holder.sid,s.holder.tab);
    }
    const owner = () => !!tab && s.holder?.sid === sid && s.holder.tab === tab;
    const relayUser = () => sessions.get(s.holder?.sid)?.user;
    const relayLocation = () => {
      if (!s.holder) return null;
      if (owner()) return 'current-tab';
      const holderUserId=relayUser()?.id;
      return holderUserId===user.id?'other-tab':holderUserId?'other-user':null;
    };
    const relayFields=()=>{
      const relay=relayUser();
      const canTakeRelay=!!(scope && canControl && !owner() && s.playing && s.current && relay &&
        s.holder?.until>=Date.now() && (s.current.video || (!s.current.embed && (s.current.src || s.current.source || s.current.uploadId))));
      return {owner:owner(),connected:!!s.holder,playing:s.playing,position:position(s),
        localVideoPosition:s.current?.video && s.videoPositionAt && s.playing ? s.position+(now-s.videoPositionAt)/1000:undefined,
        relayLocation:relayLocation(),relayName:relay?.name || null,relayColor:relay?.avatarColor || null,
        canTakeRelay,relayKey:canTakeRelay?(s.holder.controlKey ||= key()):null,
        // Legacy field name: marks a handoff for the former tab's notice. It does not gate transport actions.
        relayExclusive:!!s.holder?.exclusive,
        keepPreviousMonitor:!!(tab && s.playing && s.holder?.monitorFrom?.sid===sid &&
          s.holder.monitorFrom.tab===tab && s.holder.monitorFrom.until>=Date.now())};
    };
    const show=track=>channelTrackView(s,track,scope?.channel.id);
    const presenceTtl=75000;
    const updateChannelPresence=()=>{
      if (!tab) return;
      const activeTabs=session.channelPresence || [];
      const channel=scope?.channel.id;
      const current=activeTabs.find(entry=>entry.tab===tab);
      if (current?.channel===channel && (!current || now-current.seenAt<15000)) return;
      session.channelPresence=activeTabs.filter(entry=>entry.tab!==tab && now-entry.seenAt<presenceTtl).slice(-31);
      if (channel) session.channelPresence.push({tab,channel,seenAt:now});
    };
    const channelActivity=({channel,ownerId})=>{
      const participants=new Map();
      const relay=liveRelay({channel,ownerId});
      for (const active of sessions.values()) {
        const {id,name,avatarColor,role}=active.user;
        const permission=channel.grants?.[id];
        const ownsChannel=role==='admin' || id===ownerId;
        if (!ownsChannel && (!['read','moderate','broadcast'].includes(permission) || !channelSourceAccess(loaded,channel,active.user))) continue;
        const broadcasting=relay===active.id;
        if (broadcasting || active.channelPresence?.some(entry=>entry.channel===channel.id && now-entry.seenAt<presenceTtl)) {
          participants.set(id,{id,name,avatarColor});
        }
      }
      return {live:!!relay,participants:[...participants.values()]};
    };
    const view = () => {
      if (!b || switching || ['heartbeat','switch-studio'].includes(b.action)) updateChannelPresence();
      const {channels,playlists}=resources();
      return {
      user,themes:themeCatalog(),demo,hosted:true,sessionStartedAt:demo?null:sessionStart(session),current:show(s.current),queue:s.queue.map(show),pending:canModerate?s.pending.map(show):[],history:s.history.map(show),
      upcoming:upcomingTracks(s).map(show),
      bans:canModerate?s.bans.filter(entry=>scope || isAllowed(entry.sharedTrack || entry.track)).map(({track,sharedTrack,...event})=>({...event,track:show(track)})):[],
      recentResubmissionKeys:activeRecentResubmissions(s).map(([identity])=>identity),
      canCapturePlaylist,playlistDraft:draftVisible()?session.playlistDraft?.map(show) || null:null,playlistDraftId:draftVisible()?session.playlistDraftId:null,
      library:s.library.map(show),playlists:s.playlists.map(list=>({id:list.id,name:list.name,tracks:list.tracks.map(show)})),activePlaylist:s.activePlaylist,
      activePlaylistName:s.activePlaylist==='prepared'?s.preparedPlaylist?.name:null,
      showPlayCount:s.showPlayCount,showLastPlayed:s.showLastPlayed,playbackId:s.playbackId,recordedId:s.recordedId,mode:s.mode,radio:s.radio,shuffle:!!s.shuffle,repeat:s.repeat || 'off',channel:s.channel,
      ...relayFields(),canTakeRelay:false,
      studioId,ownContext,simpleStream:simple,simpleSuggestions:(s.suggestionCatalog||[]).map(show),activeStreamChannel:scope?.channel.id || null,canControl,canModerate,
      streamChannels:channels.map(({channel,ownerId,ownerName,permission,own})=>({
        live:channelActivity({channel,ownerId}).live,participants:[],access:[],
        id:channel.id,name:channel.name,playlistIds:channel.playlistIds.filter(id=>playlists.has(id)),
        ownerId,ownerName,hasSharedSources:own && !!channel.privateSources,permission:permission===2?'broadcast':permission>=1.5?'moderate':'read',
        canBroadcast:permission===2 && roles[user.role]>=2,canEdit:own,canDelete:user.role==='admin' || ownerId===user.id,grants:own?channel.grants:{}
      })),
      streamPlaylists:[...playlists.values()].map(({list,ownerId,ownerName,permission,own})=>({
        id:list.id,name:list.name,tracks:list.tracks.map(track=>trackView(personal,track)),ownerId,ownerName,
        canBroadcast:permission===2,canEdit:own,grants:own?list.grants||{}:{}
      })),
      sharingAccounts:[adminUser,...studio.users].filter(account=>account.id!==studioId).map(({id,name})=>({id,name})),
      studioAccounts:user.role==='admin' ? [...new Map([
        ...Object.entries(spaces).map(([id,space])=>[id,{id,name:space.ownerName||id}]),
        ...[adminUser,...studio.users].map(({id,name})=>[id,{id,name}])
      ]).values()] : [],
      registrationRequests:[],invitations:[],
      users:user.role==='admin'?[adminUser,...studio.users].map(({id,name,role,avatarColor})=>({id,name,role,avatarColor})):[]
      };
    };
    if (url.pathname === '/api/state' && req.method === 'GET') return output(view());
    if (url.pathname !== '/api/action' || req.method !== 'POST') throw fail(404,'Action introuvable.');
    if (b.action==='import-local-file') {
      if (!/^[a-f0-9-]{36}$/i.test(b.fileId||'') || !clean(b.title,100)) throw fail(400,'Fichier audio invalide.');
      const track={id:key(),title:clean(b.title,100),artist:clean(b.artist,60)||'Artiste inconnu',genre:'Fichier local',
        duration:Number.isFinite(b.duration) && b.duration>0 ? b.duration : 0,art:'purple',localFile:b.fileId,src:'easy-file:'+b.fileId};
      personal.library.push(track);
      if (scope && !simple) s.library.push(playlistCopy(track,key()));
      return output({imported:true});
    }
    if (b.action==='replace-live-queue') {
      requireControl();
      if (!canStartSimple || !scope || !owner() || !s.playing || !s.current || s.holder.until<Date.now()) {
        throw fail(403,'Seul l’onglet qui diffuse peut remplacer la file du direct.');
      }
      if (b.confirmed!==true || b.channelId!==scope.channel.id) {
        throw fail(409,'Confirmez le remplacement de la file sur le canal en cours.');
      }
      const tracks=simpleTracks(b.tracks,true).filter(track=>trackKey(track)!==trackKey(s.current));
      if (!tracks.length) throw fail(400,'Ajoutez un titre différent du morceau en cours de lecture.');
      for (const track of tracks) requirePlayable(s,track);
      requireQueueAudio(tracks);
      if (tracks.some(track=>track.sharedPlaylistId)) {
        if (!simple || !scope.own || Object.keys(scope.channel.grants||{}).length) {
          throw fail(403,'Les titres de playlists partagées ne peuvent remplacer la file que dans votre propre stream privé.');
        }
        scope.channel.privateSources=true;
      }
      const list={id:'prepared',name:'File préparée',tracks};
      s.preparedPlaylist=list;
      s.activePlaylist=list.id;
      s.playlistHeld=[];
      s.queue=tracks.map(track=>fromPlaylist(track,list));
      if (s.repeat==='list') s.repeatSince=Date.now();
      if (draftLinks.length) session.simpleDraftLinks=draftLinks.filter(entry=>entry.tab!==draftTab);
      return output({...view(),replacedLiveQueue:tracks.length});
    }
    if (b.action==='update-profile') {
      const name=checkName(b.name,user.id);
      const color=b.avatarColor===undefined?account.avatarColor:avatarColor(b.avatarColor);
      if (b.avatarColor!==undefined && !color) throw fail(400,'Choisissez une couleur d’avatar valide.');
      if (name!==account.name) {
        account.themeName ??= account.name;
        account.name=name;
        if (isOwner) {
          loaded.ownerName=name;
          loaded.ownerThemeName=account.themeName;
        } else if (spaces[user.id]) {
          spaces[user.id].ownerName=name;
        }
      }
      if (color) {
        account.avatarColor=color;
        if (isOwner) loaded.ownerAvatarColor=color;
      }
      for (const active of sessions.values()) {
        if (active.user.id===user.id) active.user=publicAccount(account);
      }
      Object.assign(user,publicAccount(account));
      return output(view());
    }
    if (b.action==='switch-studio') return output(view());
    if (starting) return output(view());
    if (['add-simple-tracks','save-simple-playlist','discard-simple-stream'].includes(b.action)) {
      if (!simple || !scope.own || !canStartSimple) throw fail(403,'Ce stream doit être modifié par son propriétaire.');
      requireControl();
      if (b.action==='discard-simple-stream') {
        if (b.id!==scope.channel.id) throw fail(409,'Le canal a changé. Réessayez.');
        pause(s);
        setCurrent(s,null);
        s.holder=null;
        s.queue=[];
        s.radio=false;
        s.repeat='off';
        return output(view());
      }
      if (b.action==='add-simple-tracks') {
        const queued=new Set([s.current,...s.queue].filter(Boolean).map(trackKey));
        const tracks=simpleTracks(b.tracks).filter(track=>!queued.has(trackKey(track)) && !isBanned(s,track));
        if (tracks.some(track=>track.sharedPlaylistId)) {
          if (Object.keys(scope.channel.grants||{}).length) throw fail(403,'Un titre partagé ne peut pas être ajouté à un canal partagé.');
          scope.channel.privateSources=true;
        }
        s.queue.push(...tracks);
        return output({...view(),addedTracks:tracks.length});
      }
      const name=clean(b.name,80);
      if (!name) throw fail(400,'Nommez la playlist.');
      if (personal.playlists.some(list=>list.name.toLowerCase()===name.toLowerCase())) throw fail(409,'Ce nom de playlist est déjà utilisé.');
      const tracks=uniqueTracks([...s.history].reverse().concat(s.current || [],s.queue));
      const retained=tracks.filter(track=>!track.sharedPlaylistId && !isBanned(s,track) && !isBanned(personal,track));
      if (!retained.length) throw fail(400,'Aucun titre à sauvegarder.');
      const list={id:key(),name,tracks:retained.map(track=>playlistCopy(track,key()))};
      const destination=b.destination ?? 'alone';
      const channels=personal.streamChannels ??= [];
      const destinations=[];
      if (destination==='existing') {
        destinations.push(...playlistDestinations(personal,[b.channelId]));
      } else if (destination==='new') {
        const channelName=clean(b.channelName,80);
        if (!channelName) throw fail(400,'Indiquez un nom.');
        if (channels.some(channel=>channel.name.toLowerCase()===channelName.toLowerCase())) throw fail(409,'Ce nom est déjà utilisé.');
        const channel={id:key(),name:channelName,playlistIds:[],grants:{}};
        channels.push(channel);
        destinations.push(channel);
      } else if (destination!=='alone') {
        throw fail(400,'Destination de playlist invalide.');
      }
      personal.playlists.push(list);
      linkPlaylistToChannels(list,destinations);
      return output({...view(),savedPlaylistId:list.id,skippedTracks:tracks.length-retained.length});
    }
    if (switching) {
      if (!b.playlistId) return output(view());
      requireControl();
      const playlistLoad=applyBroadcastPlaylist(resolveBroadcastPlaylist(b.playlistId));
      return output({...view(),playlistLoad});
    }
    if (deleting) return output({...view(),deletedChannelId:b.id});
    if (['stream-channel','stream-playlist','stream-share'].includes(b.action)) {
      if (b.action==='stream-share') throw fail(404,'Le partage est désactivé en mode local.');
      {
        const channel=b.action==='stream-channel';
        const list=channel ? (personal.streamChannels ??= []) : personal.playlists;
        const previous=b.id ? list.find(item=>item.id===b.id) : null;
        if (b.id && !previous) throw fail(404,'Élément privé introuvable.');
        if (!previous && !ownContext) throw fail(403,'Créez cet élément depuis votre espace personnel.');
        const name=clean(b.name,80);
        if (!name) throw fail(400,'Indiquez un nom.');
        const ids=b.entries;
        if (!Array.isArray(ids)) throw fail(400,'Sélection invalide.');
        if (list.some(item=>item!==previous && item.name.toLowerCase()===name.toLowerCase())) {
          throw fail(409,'Ce nom est déjà utilisé.');
        }
        const source=channel ? personal.playlists : [...(previous?.tracks||[]),...catalog(personal)].filter(track=>!track.sharedPlaylistId);
        const byId=new Map(source.map(item=>[item.id,item]));
        const selected=[...new Set(ids)].map(id=>byId.get(id));
        if (selected.some(item=>!item)) throw fail(404,'Un élément sélectionné est introuvable.');
        const destinations=channel ? [] : playlistDestinations(personal,b.channelIds);
        const item=previous || {id:key(),grants:{}};
        item.name=name;
        if (channel) item.playlistIds=selected.map(item=>item.id);
        else item.tracks=uniqueTracks(selected);
        if (!previous) list.push(item);
        if (!channel) linkPlaylistToChannels(item,destinations);
      }
      return output(view());
    }
    if (b.action==='add-track-selection') {
      const {tracks:ids,links:linkKeys,destination}=b;
      if (![ids,linkKeys].every(list=>Array.isArray(list) && list.every(id=>typeof id==='string')) ||
          ids.length+linkKeys.length===0 || !['submit','queue','priority','play'].includes(destination) ||
          (destination==='play' && ids.length+linkKeys.length!==1)) {
        throw fail(400,'Sélection invalide.');
      }
      if (ids.length || destination!=='submit') requireControl();
      if (linkKeys.length) {
        if (scope) requireModeration();
        else if (!ownContext) throw fail(403,'Ajoutez vos titres depuis votre espace personnel.');
      }
      if (b.simple && (!simple || !scope.own || !canStartSimple)) {
        throw fail(403,'Ce stream doit être modifié par son propriétaire.');
      }
      const scopedCatalog=new Map(catalog(s).filter(isAllowed).map(track=>[track.id,track]));
      const selected=ids.length && b.simple ? simpleTracks(ids) : ids.map(id=>{
        const track=scopedCatalog.get(id);
        if (!track) throw fail(404,'Titre introuvable.');
        return playlistCopy(track,key());
      });
      const prepared=new Map(draftLinks.filter(entry=>entry.tab===draftTab).map(entry=>[trackKey(entry.track),entry.track]));
      const links=linkKeys.map(id=>{
        const track=prepared.get(id);
        if (!track) throw fail(404,'Un élément sélectionné est introuvable.');
        return playlistCopy(track,key());
      });
      const selection=uniqueTracks([...selected,...links]);
      for (const track of selection) requirePlayable(s,track);
      if (simple && selected.some(track=>track.sharedPlaylistId)) {
        if (Object.keys(scope.channel.grants||{}).length) throw fail(403,'Un titre partagé ne peut pas être ajouté à un canal partagé.');
        scope.channel.privateSources=true;
      }
      const submitted=[];
      if (destination==='submit') {
        const picked=new Set(selected.map(trackKey));
        for (const track of selection) {
          if (picked.has(trackKey(track))) {
            if (trackKey(track)!==trackKey(s.current||{}) && queuedIndex(s,track)<0) {
              assertNotPending(s,track);
              approveTrack(s,track,false);
              submitted.push('queued');
            }
          } else {
            submitted.push(acceptSubmission(s,track));
          }
        }
      } else {
        const prioritize=destination!=='queue';
        if (destination==='play') claimRelay(s,sid,tab);
        for (const track of prioritize?[...selection].reverse():selection) {
          const identity=trackKey(track);
          if (s.current && trackKey(s.current)===identity && s.playing) continue;
          s.pending=s.pending.filter(item=>trackKey(item)!==identity);
          approveTrack(s,track,prioritize);
          submitted.push(prioritize?'submittedPriority':'queued');
        }
        if (destination==='play' && submitted.length) {
          s.failedPlaybackKeys=[];
          setCurrent(s,s.queue.shift());
          await upgradeCurrent(s);
          requirePlayable(s,s.current);
          if (!queuePlayable(s.current)) {
            throw fail(422,'Suno ne fournit pas de flux lisible pour ce titre.');
          }
          if (!sunoEmbedUrl(s.current)) resume(s,sid,tab);
          submitted[0]='played';
        }
      }
      if (linkKeys.length) {
        const consumed=new Set(linkKeys);
        session.simpleDraftLinks=draftLinks.filter(entry=>entry.tab!==draftTab || !consumed.has(trackKey(entry.track)));
      }
      return output({...view(),submissions:submitted});
    }
    if (b.action === 'submit') {
      if (scope) requireModeration();
      else if (!ownContext) throw fail(403,'Ajoutez vos titres depuis votre espace personnel.');
      const destination=b.destination ?? 'submit';
      if (!['submit','play','priority','queue'].includes(destination)) throw fail(400,'Destination de soumission invalide.');
      if (destination!=='submit') requireControl();
      let track=await trackFrom(b,user);
      if (destination==='submit') return output({...view(),submission:acceptSubmission(s,track)});

      const identity=trackKey(track);
      const pending=s.pending.find(item=>trackKey(item)===identity);
      if (pending) {
        const preferred=uniqueTracks([pending,track])[0];
        track={...preferred,id:pending.id,playlist:pending.playlist};
      }
      requirePlayable(s,track);
      if (destination==='play' && s.playing && s.current && trackKey(s.current)===identity) {
        return output({...view(),submission:'alreadyPlaying'});
      }
      if (destination==='play') claimRelay(s,sid,tab);
      if (pending) s.pending=s.pending.filter(item=>item!==pending);
      const status=approveTrack(s,track,destination!=='queue');
      if (destination!=='play') {
        return output({...view(),submission:status==='added'?'queued':status==='kept'?'alreadyQueued':'submittedPriority'});
      }
      s.failedPlaybackKeys=[];
      setCurrent(s,s.queue.shift());
      await upgradeCurrent(s);
      requirePlayable(s,s.current);
      if (!queuePlayable(s.current)) {
        throw fail(422,'Suno ne fournit pas de flux lisible pour ce titre.');
      }
      if (!sunoEmbedUrl(s.current)) resume(s,sid,tab);
      return output({...view(),submission:'played'});
    } else if (b.action==='validation-mode') {
      requireRole(user,'admin');
      if (!['review','auto'].includes(b.mode)) throw fail(400,'Mode de validation invalide.');
      s.mode=b.mode;
    } else if (['unban-all','delete-ban-history-entry','clear-ban-history'].includes(b.action)) {
      requireModeration();
      if (b.action==='unban-all') {
        const revokedAt=Date.now();
        for (const entry of s.bans) {
          if (entry.revokedAt) continue;
          entry.revokedAt=revokedAt;
          entry.revokedBy=user.name;
        }
      } else if (b.action==='clear-ban-history') {
        s.bans=s.bans.filter(entry=>!entry.revokedAt);
      } else {
        const index=s.bans.findIndex(entry=>entry.id===b.id && entry.revokedAt);
        if (index<0) throw fail(404,'Entrée de bannissement levé introuvable.');
        s.bans.splice(index,1);
      }
    } else if (['ban-track','ban-artist','unban-track'].includes(b.action)) {
      requireModeration();
      if (b.action==='unban-track') {
        const entry=s.bans.find(item=>item.id===b.id && !item.revokedAt);
        if (!entry) throw fail(404,'Bannissement introuvable.');
        entry.revokedAt=Date.now();
        entry.revokedBy=user.name;
      } else {
        const artistBan=b.action==='ban-artist';
        const source=[...s.pending,...catalog(s),...(session.playlistDraft||[])];
        const track=b.preview===true&&!artistBan ? previewTrack(b.id) :
          source.find(item=>artistBan ? artistIdentity(item.artist)===b.id : item.id===b.id);
        if (!track || (artistBan && !artistIdentity(track.artist))) {
          throw fail(404,artistBan?'Artiste introuvable.':'Titre introuvable.');
        }
        if (!Object.hasOwn(banReasons,b.reason)) throw fail(400,'Choisissez un motif de bannissement.');
        const identity=artistBan?artistIdentity(track.artist):trackKey(track);
        const entry={id:key(),scope:artistBan?'artist':'track',identity,reason:b.reason,bannedAt:Date.now(),bannedBy:user.name,
          ...(artistBan?{artist:track.artist,...(track.sharedPlaylistId?{sharedTrack:{sharedPlaylistId:track.sharedPlaylistId,url:track.url,src:track.src}}:{})}:{track:copyTrack(track,track.id)})};
        if (s.bans.some(old=>!old.revokedAt && (old.scope==='artist')===artistBan && old.identity===identity)) {
          throw fail(409,artistBan?'Cet artiste est banni du studio.':'Ce titre est banni du studio.');
        }
        const isCurrent=s.current && banMatches(entry,s.current);
        if (b.preview===true && isCurrent && s.playing) throw fail(409,'Ce titre est en cours de diffusion.');
        const relay=isCurrent && s.playing ? s.holder : null;
        const list=relay && s.radio ? activeList(s) : null;
        let radioTrack;
        if (list) {
          let cursor=s.current;
          for (let index=0;index<list.tracks.length;index++) {
            cursor=followingTrack(list,cursor);
            if (!banMatches(entry,cursor)) { radioTrack=cursor; break; }
          }
        }
        s.bans.unshift(entry);
        s.queue=s.queue.filter(item=>!banMatches(entry,item));
        s.pending=s.pending.filter(item=>!banMatches(entry,item));
        for (const item of source) {
          if (banMatches(entry,item)) delete s.recentResubmissions[trackKey(item)];
        }
        if (isCurrent) {
          pause(s);
          if (relay) {
            await advance(s,relay.sid,relay.tab,radioTrack);
          } else setCurrent(s,null);
        }
      }
    } else if (b.action==='approve-all') {
      requireModeration();
      let approved=0;
      for (const track of s.pending) {
        if (isBanned(s,track)) continue;
        approveTrack(s,track,false);
        approved++;
      }
      s.pending=[];
      return output({...view(),approved});
    } else if (['approve','approve-keep','reject'].includes(b.action)) {
      requireModeration();
      const index = s.pending.findIndex(t => t.id === b.id);
      if (index < 0) throw fail(404,'Proposition introuvable.');
      if (b.action!=='reject') requirePlayable(s,s.pending[index]);
      const [track] = s.pending.splice(index,1);
      if (b.action!=='reject') {
        const approval=approveTrack(s,track,b.action==='approve');
        
        return output({...view(),approval});
      }
    } else if (b.action==='import-playlist') {
      requireRole(user,'streamer');
      if (!ownContext) throw fail(403,'Importez vos playlists depuis votre espace personnel.');
      const destinations=playlistDestinations(personal,b.channelIds);
      const imported=await importPlaylist(personal,b.playlist,user);
      const name=imported.name;
      let suffix=2;
      while (personal.playlists.some(list=>list.name.toLowerCase()===imported.name.toLowerCase())) {
        imported.name=name.slice(0,74)+' ('+(suffix++)+')';
      }
      personal.playlists.push(imported);
      linkPlaylistToChannels(imported,destinations);
      return output({...view(),savedPlaylistId:imported.id});
    } else if (b.action==='settings') {
      if (!['review','auto','queue','playlist'].includes(b.mode) || !clean(b.channel,60)) throw fail(400,'Paramètres invalides.');
      s.mode=b.mode; s.radio=b.radio===true; s.channel=clean(b.channel,60);
      if (typeof b.showPlayCount==='boolean') s.showPlayCount=b.showPlayCount;
      if (typeof b.showLastPlayed==='boolean') s.showLastPlayed=b.showLastPlayed;
    } else {
      requireControl();
      switch (b.action) {
        case 'autoplay':
          if (typeof b.enabled!=='boolean') throw fail(400,'Mode Autoplay invalide.');
          s.radio=b.enabled;
          break;
        case 'shuffle':
          if (typeof b.enabled!=='boolean') throw fail(400,'Mode aléatoire invalide.');
          s.shuffle=b.enabled;
          break;
        case 'repeat':
          if (!['off','list','one'].includes(b.mode)) throw fail(400,'Mode de répétition invalide.');
          if (b.mode==='list' && s.repeat!=='list') s.repeatSince=demo ? 0 : sessionStart(session);
          s.repeat=b.mode;
          break;
        case 'suspend-for-reload':
          if (owner() && s.playbackId===b.playbackId) {
            const wasPlaying=s.playing;
            const wasExclusive=!!s.holder.exclusive;
            pause(s,wasPlaying && Number.isFinite(b.position) ? b.position : position(s));
            s.holder=null;
            if (wasPlaying) s.reloadCheckpoint={sid,tab,until:Date.now()+30000,exclusive:wasExclusive};
          }
          break;
        case 'resume-after-reload': {
          const checkpoint=s.holder || s.reloadCheckpoint;
          const sameRelay=checkpoint?.sid===sid && checkpoint.tab===b.previousTab;
          const wasPlaying=s.holder ? s.playing : !!s.reloadCheckpoint;
          if (!sameRelay || !wasPlaying || !tab || !s.current ||
              s.playbackId!==b.playbackId || isBanned(s,s.current) ||
              Date.now()>checkpoint.until+ (s.holder ? 30000 : 0)) {
            expire(s);
            break;
          }
          pause(s,Number.isFinite(b.position) ? b.position : position(s));
          s.holder={sid,tab,until:Date.now()+12000,exclusive:!!checkpoint.exclusive};
          resume(s,sid,tab);
          break;
        }
        case 'heartbeat':
          if (owner()) {
            if (s.holder.until-Date.now()<8000) s.holder.until = Date.now()+12000;
            if (s.playing && !s.current?.video && b.playbackId && b.playbackId===s.playbackId) {
              if (!s.current.duration && Number.isFinite(b.duration) && b.duration>0) s.current.duration=b.duration;
              recordPlay(s,relayUser(),!!scope);
            }
          }
          return output(view());
        case 'video-status': {
          if (!owner() || !s.current?.video || b.playbackId!==s.playbackId) return output(view());
          if (!['playing','paused','ended','closed'].includes(b.status)) throw fail(400,'État vidéo invalide.');
          s.holder.until=Date.now()+12000;
          if (b.status==='playing') {
            s.playing=true;
            s.videoPositionAt=now;
            const title=clean(b.title,100);
            const artist=clean(b.artist,60);
            const duration=Number.isFinite(b.duration) && b.duration>0 ? b.duration : s.current.duration;
            const identity=trackKey(s.current);
            for (const track of [s.current,...catalog(s),...s.pending,...(session.playlistDraft||[])]) {
              if (trackKey(track)!==identity) continue;
              if (title) track.title=title;
              if (artist) track.artist=artist;
              track.duration=duration;
            }
            if (isBanned(s,s.current)) {
              s.queue=s.queue.filter(track=>!isBanned(s,track));
              s.pending=s.pending.filter(track=>!isBanned(s,track));
              await advance(s,sid,tab);
              return output(view());
            }
            recordPlay(s,relayUser(),!!scope);
          }
          if (Number.isFinite(b.position)) s.position=Math.max(0,Math.min(b.position,s.current.duration||0));
          if (b.status==='closed' || b.status==='paused') pause(s);
          if (b.status==='ended') await finishTrack(s,sid,tab);
          break;
        }
        case 'play':
          s.failedPlaybackKeys=[];
          if (!s.current) {
            const list=activeList(s);
            refillRepeatQueue(s);
            setCurrent(s,takeQueuedTrack(s) || (s.radio && list.tracks.length ? fromPlaylist(list.tracks[0],list) : null));
          }
          if (!s.current) throw fail(400,'Ajoutez un titre à la file.');
          requirePlayable(s,s.current);
          await upgradeCurrent(s);
          if (!s.current) throw fail(409,'Le titre programmé a changé.');
          requirePlayable(s,s.current);
          s.playbackId ||= key();
          if (sunoEmbedUrl(s.current)) break;
          resume(s,sid,tab);
          break;
        case 'release':
          if (owner()) { pause(s); s.holder = null; }
          break;
        case 'pause':
          if (!b.playbackId) pause(s);
          else if (owner() && b.playbackId===s.playbackId) pause(s,Number.isFinite(b.position) ? b.position : position(s));
          break;
        case 'next':
          if (!tab && !s.holder) throw fail(400,'L’onglet de lecture est indisponible.');
          await advance(s,sid,tab);
          break;
        case 'audio-failed':
          if (owner() && s.playing && s.current && !s.current.video && b.playbackId===s.playbackId) {
            s.failedPlaybackKeys=[...new Set([...(s.failedPlaybackKeys||[]),trackKey(s.current)])];
            await advance(s,sid,tab);
          }
          break;
        case 'previous': {
          const from = s.previousFrom ? s.history.findIndex(track=>track.playId===s.previousFrom)+1 : 0;
          const previous = s.history.slice(from).find(track=>track.playId!==s.playbackId && !isBanned(s,track));
          if (previous) {
            if (s.current) s.queue.unshift(copyTrack(s.current,key()));
            setCurrent(s,copyTrack(previous,key()));
            s.previousFrom = previous.playId;
          } else {
            s.position=0; s.started=Date.now();
          }
          break;
        }
        case 'play-now': {
          s.failedPlaybackKeys=[];
          const preview=b.preview===true?previewTrack(b.id):null;
          if (preview) {
            const pending=s.pending.find(track=>trackKey(track)===trackKey(preview));
            const queued=s.queue.find(track=>trackKey(track)===trackKey(preview));
            b.scope=pending?'proposal':queued?'queue':'preview';
            b.id=pending?.id||queued?.id||preview.id;
          }
          const saved=s.playlists.find(list=>list.id===b.list);
          const available=['catalog','suggestion'].includes(b.scope) ? catalog(s) : null;
          const scopes = {queue:s.queue,history:s.history,library:s.library,saved:saved?.tracks,
            upcoming:b.scope==='upcoming' ? upcomingTracks(s).slice(s.queue.length) : null,
            catalog:available,suggestion:available,proposal:s.pending,preview:preview?[preview]:null};
          const list = Object.hasOwn(scopes,b.scope) ? scopes[b.scope] : null;
          const index = list?.findIndex(track=>(b.scope==='history' ? (track.playId || track.id) : track.id)===b.id) ?? -1;
          if (index<0) throw fail(404,'Titre introuvable.');
          const selected=list[index];
          requirePlayable(s,selected);
          if (b.scope==='suggestion' && s.pending.some(track=>trackKey(track)===trackKey(selected))) {
            throw fail(409,'Ce titre attend une validation dans la modération.');
          }
          claimRelay(s,sid,tab);
          let chosen;
          if (b.scope==='proposal') {
            s.pending.splice(index,1);
            approveTrack(s,selected,true);
            chosen=s.queue.shift();
          } else {
            const queued=b.scope==='queue' ? index : b.scope==='suggestion' ? queuedIndex(s,selected) : -1;
            chosen=queued>=0 ? s.queue.splice(queued,1)[0] : b.scope==='upcoming' ? copyTrack(selected,key()) : playlistCopy(selected,key());
          }
          if (b.scope==='saved') chosen=fromPlaylist(chosen,saved);
          if (b.scope==='library') chosen=fromPlaylist(chosen,libraryList(s));
          setCurrent(s,chosen);
          await upgradeCurrent(s);
          if (s.current && !s.current.embed) {
            requirePlayable(s,s.current);
            resume(s,sid,tab);
          }
          break;
        }
        case 'capture-playlist': {
          if (!canCapturePlaylist) throw fail(403,'Vous ne pouvez pas enregistrer la diffusion de ce canal.');
          const tracks=uniqueTracks([...s.history].reverse().concat(s.queue)
            .filter(track=>!track.sharedPlaylistId && !isBanned(s,track) && !isBanned(personal,track)));
          if (!tracks.length) throw fail(400,'Aucun titre à sauvegarder.');
          session.playlistDraft=tracks.map(track=>playlistCopy(track,key()));
          session.playlistDraftId=key();
          session.playlistDraftChannel=scope?.channel.id || null;
          break;
        }
        case 'save-playlist': {
          const fromDraft=b.source==='draft';
          const prepared=b.source==='selection';
          if (scope && (!scope.own || !ownContext || !prepared || !Array.isArray(b.selection) ||
              b.selection.some(entry=>entry?.[0]==='library'))) {
            throw fail(403,'Vous ne pouvez pas enregistrer cette sélection depuis ce canal.');
          }
          if (fromDraft && b.draftId!==session.playlistDraftId) throw fail(409,'La file chargée a changé. Rouvrez la fenêtre de sauvegarde.');
          const tracks=prepared ? resolveSelection(b.selection,true) : fromDraft ? session.playlistDraft : uniqueTracks(s.queue);
          if (!tracks?.length) throw fail(400,'Aucun titre à sauvegarder.');
          if (b.replaceId && !fromDraft && !prepared) throw fail(400,'Chargez la file actuelle avant de remplacer une playlist.');
          if (tracks.some(track=>track.sharedPlaylistId)) throw fail(403,'Les titres partagés restent dans leur playlist d’origine.');
          if (!b.replaceId && !ownContext) throw fail(403,'Créez vos playlists depuis votre espace personnel.');
          const destinations=playlistDestinations(personal,b.channelIds);
          const copies=tracks.map(track=>playlistCopy(track,key()));
          let list;
          if (b.replaceId) {
            list=personal.playlists.find(item=>item.id===b.replaceId);
            if (!list) throw fail(404,'Playlist introuvable.');
            list.tracks=copies;
          } else {
            const name=clean(b.name,80);
            if (!name) throw fail(400,'Nommez la playlist.');
            if (personal.playlists.some(item=>item.name.toLowerCase()===name.toLowerCase())) throw fail(409,'Ce nom de playlist est déjà utilisé.');
            list={id:key(),name,tracks:copies};
            personal.playlists.push(list);
          }
          
          linkPlaylistToChannels(list,destinations);
          return output({...view(),savedPlaylistId:list.id});
        }
        case 'load-playlist':
        case 'export-playlist': {
          if (b.selection!==undefined) {
            const tracks=resolveSelection(b.selection,b.action==='export-playlist');
            const list={id:'prepared',name:clean(b.name,80)||'Sélection de titres',tracks};
            if (b.action==='export-playlist') return output({playlist:exportPlaylist(list)});
            s.preparedPlaylist=list;
            const playlistLoad=applyBroadcastPlaylist({list});
            return output({...view(),playlistLoad});
          }
          const {list,resource}=resolveBroadcastPlaylist(b.id);
          if (b.action==='export-playlist') {
            if (resource && !resource.own) throw fail(403,'Cette playlist appartient à un autre compte.');
            return output({playlist:exportPlaylist(list)});
          }
          const playlistLoad=applyBroadcastPlaylist({list,resource});
          
          return output({...view(),playlistLoad});
        }
        case 'seek':
          if (!Number.isFinite(b.position) || !s.current || s.current.video) throw fail(400,'Position invalide.');
          s.reloadCheckpoint=null; s.position=Math.max(0,Math.min(b.position,s.current.duration)); s.started=Date.now(); break;
        case 'prioritize-catalog': {
          const track=b.preview===true?previewTrack(b.id):catalog(s).find(t=>t.id===b.id);
          if (!track) throw fail(404,'Titre introuvable.');
          requirePlayable(s,track);
          const identity=trackKey(track);
          if (s.pending.some(item=>trackKey(item)===identity)) {
            throw fail(409,'Ce titre attend une validation dans la modération.');
          }
          const index=queuedIndex(s,track);
          prioritizeQueue(s,index>=0?s.queue[index]:playlistCopy(track,key()),index);
          break;
        }
        case 'enqueue-catalog-tracks': {
          if (!Array.isArray(b.tracks) || !b.tracks.length || b.tracks.some(id=>typeof id!=='string')) {
            throw fail(400,'Sélectionnez au moins un titre.');
          }
          const eligible=new Map(catalog(s).filter(isAllowed).map(track=>[track.id,track]));
          const queued=new Set([s.current,...s.queue].filter(Boolean).map(trackKey));
          for (const id of b.tracks) {
            const track=eligible.get(id);
            if (!track) throw fail(404,'Titre introuvable.');
            const identity=trackKey(track);
            if (queued.has(identity)) continue;
            requirePlayable(s,track);
            assertNotPending(s,track);
            s.queue.push(playlistCopy(track,key()));
            queued.add(identity);
          }
          break;
        }
        case 'enqueue':
        case 'enqueue-catalog': {
          const list=b.action==='enqueue' ? s.library : catalog(s);
          const track=b.preview===true?previewTrack(b.id):list.find(t=>t.id===b.id);
          if (!track) throw fail(404,'Titre introuvable.');
          requirePlayable(s,track);
          if (b.preview===true) assertNotPending(s,track);
          if (b.action==='enqueue-catalog' && queuedIndex(s,track)>=0) {
            return output({...view(),alreadyQueued:true});
          }
          s.queue.push(playlistCopy(track,key()));
          break;
        }
        case 'move-upcoming': {
          const {from,to,fromId,toId}=b;
          if (!Number.isInteger(from) || !Number.isInteger(to) || from<0 || to<0) throw fail(400,'Position invalide.');
          const displayed=s.queue.length>=5 ? s.queue : upcomingTracks(s);
          if (!displayed[from] || !displayed[to] || displayed[from].id!==fromId || displayed[to].id!==toId) {
            throw fail(409,'La file a changé. Réessayez.');
          }
          if (from===to) break;
          const through=Math.max(from,to)+1;
          const planned=displayed.slice(s.queue.length,through).map(track=>copyTrack(track,key()));
          s.queue.push(...planned);
          const [track]=s.queue.splice(from,1);
          s.queue.splice(to,0,track);
          break;
        }
        case 'move':
        case 'remove': {
          const from = s.queue.findIndex(t=>t.id===b.id);
          if (from < 0) throw fail(404,'Titre introuvable.');
          const to = b.action==='move' ? (b.before ? s.queue.findIndex(t=>t.id===b.before) : s.queue.length) : -1;
          if (b.action==='move' && to < 0) throw fail(404,'Position introuvable.');
          const [track]=s.queue.splice(from,1);
          if (b.action==='move') s.queue.splice(to>from?to-1:to,0,track);
          break;
        }
        default: throw fail(404,'Action introuvable.');
      }
    }
    
    output(view());
  } finally {}
}

export function createLocalModel(){
  return {ownerName:'Studio local',studio:{...emptyStudio(),radio:false,mode:'auto',channel:'Studio local'},spaces:{},channelStates:{}};
}
export async function runLocalEngine(request,model) {
  try {
    const adapter=responseAdapter();
    await handle(request,model,adapter);
    return adapter.result();
  } catch(error) {
    if (!error.status) console.error(error);
    return Response.json({error:error.status?error.message:'Le studio a rencontré une erreur locale.'},{status:error.status||500,headers:responseHeaders});
  }
}
