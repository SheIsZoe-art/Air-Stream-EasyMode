import {tr,localized} from './language.js';
import {artistIdentity} from './ban-reasons.js';

const artistOrder=localized(Intl.Collator,{sensitivity:'base',numeric:true});

export function exploreCatalog(state,catalog,filters,{trackKey,dateKey,historyPlaylist,historyPlaylistName}) {
  const playlists=new Map([['library',{name:tr('Bibliothèque'),tracks:state.library}],...state.playlists.map(list=>[list.id,list])]);
  const artists=new Map();
  const tracks=new Map(catalog.map(track=>[trackKey(track),{track,passes:[],playlists:new Set()}]));
  for (const entry of tracks.values()) {
    const name=entry.track.artist?.trim() || tr('Artiste non renseigné');
    entry.artist=artistIdentity(name);
    artists.set(entry.artist,name);
  }
  for (const pass of state.history) {
    const playlist=historyPlaylist(pass);
    if (!playlists.has(playlist)) playlists.set(playlist,{name:historyPlaylistName(pass)});
    const found=tracks.get(trackKey(pass));
    if (!found) continue;
    found.passes.push({pass,playlist,date:dateKey(pass.playedAt)});
    found.playlists.add(playlist);
  }
  for (const [id,list] of playlists) {
    for (const track of list.tracks || []) tracks.get(trackKey(track))?.playlists.add(id);
  }

  const list=playlists.get(filters.playlist);
  const members=list?.tracks && new Set(list.tracks.map(trackKey));
  const results=[...tracks.entries()].filter(([id,entry])=>{
    if (filters.artist && entry.artist!==filters.artist) return false;
    if (filters.date) return entry.passes.some(pass=>pass.date===filters.date && (!list || pass.playlist===filters.playlist));
    if (!list) return true;
    return members ? members.has(id) : entry.playlists.has(filters.playlist);
  }).sort(([,a],[,b])=>newest(b)-newest(a) || artistOrder.compare(a.track.title,b.track.title));
  return {results,artists:[...artists].sort((a,b)=>artistOrder.compare(a[1],b[1])),playlists};
}

function newest(entry) {
  return entry.track.stat?.lastPlayed ?? entry.passes[0]?.pass.playedAt ?? 0;
}
