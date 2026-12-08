import {trackKey} from './playlists.js';

const permissionLevel={read:1,moderate:1.5,broadcast:2};

export function channelSourceAccess(model,channel,account) {
  if (!channel.privateSources || account.role==='admin') return true;
  const state=model.channelStates?.[channel.id];
  if (!state) return true;
  const sources=new Map();
  const referenced=[state.current,...(state.queue||[]),...(state.history||[]),...(state.pending||[]),
    ...(state.library||[]),...(state.preparedPlaylist?.tracks||[]),
    ...(state.bans||[]).flatMap(entry=>[entry.track,entry.sharedTrack])];
  for (const track of referenced) {
    if (!track?.sharedPlaylistId) continue;
    if (!sources.has(track.sharedPlaylistId)) sources.set(track.sharedPlaylistId,new Set());
    sources.get(track.sharedPlaylistId).add(trackKey(track));
  }
  if (!sources.size) return true;
  // Independent source rights only: granting the target channel must never
  // indirectly grant the right to its own sources.
  for (const [ownerId,studio] of [['admin',model.studio],...Object.entries(model.spaces || {})]) {
    const independent=new Set((studio.streamChannels||[]).filter(source=>source.id!==channel.id &&
      !source.privateSources && source.grants?.[account.id]==='broadcast').flatMap(source=>source.playlistIds));
    for (const list of studio.playlists||[]) {
      const expected=sources.get(list.id);
      if (!expected || !(ownerId===account.id || list.grants?.[account.id]==='broadcast' || independent.has(list.id))) continue;
      const available=new Set(list.tracks.map(trackKey));
      if ([...expected].every(key=>available.has(key))) sources.delete(list.id);
    }
    if (!sources.size) return true;
  }
  return false;
}


export function streamResources(model,studioId,user) {
  const studios=[['admin',model.studio],...Object.entries(model.spaces || {})];
  const channels=[];
  const playlists=new Map();
  for (const [ownerId,studio] of studios) {
    const own=ownerId===studioId;
    const ownerName=ownerId==='admin'?(model.ownerName || 'Zoé'):studio.ownerName;
    const associated=new Map();
    for (const channel of studio.streamChannels || []) {
      const permission=own || user.role==='admin' ? 2 : permissionLevel[channel.grants?.[user.id]] || 0;
      if (!permission || (!own && !channelSourceAccess(model,channel,user))) continue;
      channels.push({channel,ownerId,ownerName,permission,own});
      for (const id of channel.playlistIds) associated.set(id,Math.max(associated.get(id)||0,permission===2?2:1));
    }
    for (const list of studio.playlists) {
      const permission=own?2:Math.max(permissionLevel[list.grants?.[user.id]]||0,associated.get(list.id)||0);
      if (permission) playlists.set(list.id,{list,ownerId,ownerName,permission,own});
    }
  }
  return {channels,playlists};
}

export function relayPlaylist(resource) {
  if (!resource || resource.own) return resource?.list;
  const {list}=resource;
  return {...list,tracks:list.tracks.map(track=>({...track,sharedPlaylistId:list.id}))};
}

export function sharedTrackAccess(track,playlists,trackKey) {
  if (!track?.sharedPlaylistId) return true;
  const resource=playlists.get(track.sharedPlaylistId);
  return !!resource && resource.permission===2 && resource.list.tracks.some(item=>trackKey(item)===trackKey(track));
}
