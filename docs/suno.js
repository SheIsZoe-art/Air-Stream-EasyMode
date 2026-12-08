const canonical = /^\/song\/([a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})\/?$/i;
const embedded=/^\/embed\/([a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})\/?$/i;
const shorten = /^\/s\/[\w-]{1,100}\/?$/;
const audioPath = /\.(?:mp3|wav|ogg|opus|m4a|aac|flac|aiff|webm)$/i;
export function parseSunoLink(value) {
  try {
    const url=new URL(value);
    if(url.protocol==='https:' && ['suno.com','www.suno.com'].includes(url.host) &&
       !url.username && !url.password) {
      const match=url.pathname.match(embedded);
      if (match) return new URL('/song/'+match[1].toLowerCase(),'https://suno.com').href;
      if (canonical.test(url.pathname)||shorten.test(url.pathname)) return new URL(url.pathname,'https://suno.com').href;
    }
  } catch {}
  return null;
}
export function sunoEmbedUrl(track) {
  if (!track || track.localFile || track.src || track.source || track.video) return null;
  const url=parseSunoLink(track.url);
  const match=url && new URL(url).pathname.match(canonical);
  return match ? 'https://suno.com/embed/'+match[1].toLowerCase() : null;
}
export function audioLink(value) {
  try {
    const url=new URL(value);
    return url.protocol==='https:' && !url.username && !url.password && audioPath.test(url.pathname) ? url.href : null;
  } catch {return null;}
}
export function sunoArtworkCandidates(url,artwork) {
  return artwork ? [artwork] : [];
}
export async function findSunoArtwork() {}
export async function resolveSuno(value) {
  const direct=audioLink(value);
  if(direct) {
    const url=new URL(direct);
    let name=url.pathname.split('/').at(-1);
    try { name=decodeURIComponent(name); } catch {}
    return {url:direct,source:direct,title:name.replace(audioPath,''),artist:url.hostname,genre:'Audio'};
  }
  let url=parseSunoLink(value);
  if (!url) throw Object.assign(new Error('Ajoutez un lien Suno, YouTube, Vimeo ou un lien HTTPS vers un fichier audio.'),{status:400});
  if (shorten.test(new URL(url).pathname)) {
    try {
      const res=await fetch(url,{credentials:'omit',signal:AbortSignal.timeout(3000)});
      const redirected=res.ok && parseSunoLink(res.url);
      if (redirected) url=redirected;
    } catch {}
  }
  const id=new URL(url).pathname.match(canonical)?.[1];
  if (!id) throw Object.assign(new Error('Ouvrez ce lien de partage dans Suno et collez l’adresse suno.com/song/… affichée, ou importez le fichier audio.'),{status:422});
  return {url,title:'Titre Suno · '+id.slice(0,8),artist:'Suno',genre:'Suno',embed:'https://suno.com/embed/'+id};
}
