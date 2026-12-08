import {parseVideoLink} from './video.js';
import {parseSunoLink,audioLink} from './suno.js';
import {tracks as demoTracks} from './seed.js';

export function trackKey(track) {
  const song = track.url?.match(/^https?:\/\/(?:www\.)?suno\.com\/song\/([a-f\d-]{36})(?:[/?#]|$)/i);
  return song ? 'https://suno.com/song/'+song[1].toLowerCase() : parseVideoLink(track.url)?.url || track.url || (track.localFile ? 'easy-file:'+track.localFile : track.src);
}
export function uniqueTracks(tracks) {
  const unique = new Map();
  for (const track of tracks) {
    const id = trackKey(track);
    const previous = unique.get(id);
    if (!previous || (!previous.localFile && !previous.uploadId && (track.localFile || track.uploadId || (!previous.source && track.source)))) {
      unique.set(id,track);
    }
  }
  return [...unique.values()];
}
export const copyTrack = (track,id) => {
  const {playedAt, playId, streamerName, ...details} = track;
  return {...details,id};
};
export function playlistCopy(track,id) {
  const {playlist, ...details} = copyTrack(track,id);
  return details;
}
export const exportPlaylist = playlist => ({
  format:'suno-air-playlist',
  version:1,
  name:playlist.name,
  tracks:uniqueTracks(playlist.tracks).map(track=>track.localFile ? {localFile:track.localFile,title:track.title,artist:track.artist} : {url:track.url})
});

export const resonanceForgeFormat='resonance-forge-playlist';

export function validatePlaylist(value,fail) {
  if (!['suno-air-playlist',resonanceForgeFormat].includes(value?.format) || value.version!==1 ||
      typeof value.name!=='string' || !value.name.trim() || value.name.trim().length>80 ||
      !Array.isArray(value.tracks) || !value.tracks.length) {
    throw fail(400,'Le JSON doit contenir une playlist Zoé’s Sonic Rocket ou Resonance Forge avec au moins un titre.');
  }
  for (const track of value.tracks) {
    if (value.format===resonanceForgeFormat) {
      if (!parseVideoLink(track?.url) && !parseSunoLink(track?.url)) {
        throw fail(400,'La playlist contient un lien Suno, YouTube ou Vimeo invalide.');
      }
      continue;
    }
    if (track?.localFile && /^[a-f0-9-]{36}$/i.test(track.localFile)) continue;
    if (!track || (typeof track.url!=='string' && !demoTrack(track.demoId))) throw fail(400,'La playlist contient un titre invalide.');
    if (typeof track.url==='string' && !parseVideoLink(track.url) && !audioLink(track.url) && (!/^https:\/\/(?:www\.)?suno\.com\/(?:song|s)\//i.test(track.url) || track.url.length>250)) {
      throw fail(400,'La playlist contient un lien Suno, YouTube ou Vimeo invalide.');
    }
  }
}

export function demoTrack(id) {
  return typeof id==='string' && /^\d+$/.test(id) ? demoTracks[Number(id)] : undefined;
}
