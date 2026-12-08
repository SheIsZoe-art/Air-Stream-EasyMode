const youtubeHosts = ['youtube.com','www.youtube.com','m.youtube.com','youtu.be','www.youtube-nocookie.com'];

export function parseVideoLink(value) {
  if (typeof value !== 'string' || value.length > 250) return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  const {hostname,pathname:path} = url;
  if (youtubeHosts.includes(hostname)) {
    const id = hostname==='youtu.be' ? path.slice(1) : path==='/watch' ? url.searchParams.get('v') :
      path.match(/^\/(?:shorts|embed|live)\/([\w-]+)\/?$/)?.[1];
    if (/^[\w-]{11}$/.test(id || '')) return {provider:'YouTube',id,url:'https://www.youtube.com/watch?v='+id};
  }
  const vimeo = (hostname==='vimeo.com'||hostname==='www.vimeo.com') ? path.match(/^\/(\d{1,15})(?:\/([a-f\d]{10}))?\/?$/i) :
    hostname==='player.vimeo.com' ? path.match(/^\/video\/(\d{1,15})\/?$/) : null;
  if (!vimeo) return null;
  const id=vimeo[1];
  const hash=vimeo[2] || url.searchParams.get('h');
  if (hash && !/^[a-f\d]{10}$/i.test(hash)) return null;
  return {provider:'Vimeo',id,hash:hash||undefined,url:'https://vimeo.com/'+id+(hash?'/'+hash:'')};
}

export async function resolveVideo({url,...video}) {
  const {provider,id}=video;
  const youtube=provider==='YouTube';
  const fallbackArtwork=youtube ? 'https://i.ytimg.com/vi/'+id+'/hqdefault.jpg' : undefined;
  const endpoint=youtube ? 'https://www.youtube-nocookie.com/oembed' : 'https://vimeo.com/api/oembed.json';
  let metadata;
  try {
    const response=await fetch(endpoint+'?format=json&url='+encodeURIComponent(url),{
      redirect:'error',signal:AbortSignal.timeout(3500)
    });
    if (response.ok) metadata=await response.json();
    else await response.body?.cancel();
  } catch { /* The official player remains available when oEmbed is unavailable. */ }
  const thumbnail=metadata?.thumbnail_url;
  const artwork=!youtube && /^https:\/\/i\.vimeocdn\.com\//i.test(thumbnail||'') ? thumbnail : fallbackArtwork;
  return {
    url,video,title:metadata?.title || provider+' · '+id,artist:metadata?.author_name || provider,
    genre:provider,artwork,duration:Number.isFinite(metadata?.duration) ? metadata.duration : 0
  };
}
