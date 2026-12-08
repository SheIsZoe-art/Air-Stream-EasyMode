import {tr} from './language.js';

const platforms={suno:'Suno',youtube:'YouTube',vimeo:'Vimeo'};
const domains={
  'suno.com':'suno',
  'suno.ai':'suno',
  'youtube.com':'youtube',
  'youtu.be':'youtube',
  'youtube-nocookie.com':'youtube',
  'vimeo.com':'vimeo'
};
const esc=value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

export function trackPlatformBadge(track,layout='') {
  let link;
  let name;
  if (track?.url) {
    try {
      const url=new URL(track.url);
      const host=url.hostname.toLowerCase();
      const domain=Object.keys(domains).find(item=>host===item || host.endsWith('.'+item));
      if (domain && ['https:','http:'].includes(url.protocol)) {
        name=domains[domain];
        link=url.href;
      }
    } catch {}
  }
  name ??= track?.video?.provider?.toLowerCase();
  if (!Object.hasOwn(platforms,name)) return '';
  const label=platforms[name];
  const image=`<img src="./media/platform-${name}.png" alt="">`;
  const css=`track-platform ${layout}`;
  if (!link) return `<span class="${css}" role="img" aria-label="${label}" title="${label}">${image}</span>`;
  const title=esc(`${tr('Ouvrir sur')} ${label}`);
  return `<a class="${css}" href="${esc(link)}" target="_blank" rel="noopener noreferrer" aria-label="${title}" title="${title}">${image}</a>`;
}
