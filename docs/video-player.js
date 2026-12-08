import {trackPlatformBadge} from './track-platform.js';
import {tr} from './language.js';
const sdk = new Map();

function loadPlayer(provider) {
  const youtube=provider==='YouTube';
  const player=()=>youtube ? window.YT?.Player : window.Vimeo?.Player;
  if (player()) return Promise.resolve(player());
  if (!sdk.has(provider)) {
    const load=new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      const finish=()=>{
        clearTimeout(timeout);
        if (player()) resolve(player());
        else { script.remove(); reject(new Error('Lecteur indisponible')); }
      };
      const timeout=setTimeout(finish,10000);
      if (youtube) window.onYouTubeIframeAPIReady=finish;
      else script.onload=finish;
      script.onerror=finish;
      script.src=youtube ? 'https://www.youtube.com/iframe_api' : 'https://player.vimeo.com/api/player.js';
      document.head.append(script);
    }).catch(error=>{ sdk.delete(provider); throw error; });
    sdk.set(provider,load);
  }
  return sdk.get(provider);
}

export function videoPopup(dialog,send,esc,{separate=false,listening=false}={}) {
  let active,closing;
  const message=text=>{ dialog.querySelector('[role="status"]').textContent=text; };
  function dispose() {
    const session=active;
    active=undefined;
    session?.destroy?.();
    if (separate) dialog.hidden=true;
    else dialog.close();
    dialog.replaceChildren();
  }
  async function close() {
    if (!active) return;
    const session=active;
    closing=session.playbackId;
    const position=session.readPosition?.() ?? session.position;
    dispose();
    try {
      await session.reports;
      await send('video-status',{status:'closed',playbackId:session.playbackId,position});
      if (separate) window.close();
    } finally {
      if (closing===session.playbackId) closing=undefined;
    }
  }
  dialog.addEventListener('cancel',event=>{
    event.preventDefault();
    close();
  });

  if (separate && !listening) window.addEventListener('pagehide',()=>{
    if (!active) return;
    const {playbackId,readPosition,position}=active;
    send('video-status',{status:'closed',playbackId,position:readPosition?.() ?? position});
  });

  function open(track,playbackId,position) {
    const {provider,id,hash}=track.video;
    const youtube=provider==='YouTube';
    const session={playbackId,position,shouldPause:false,reports:Promise.resolve()};
    active=session;
    const report=(status,details={})=>{
      if (active!==session) return;
      if (Number.isFinite(details.position)) session.position=details.position;
      session.reports=session.reports.then(()=>{
        if (active===session) return send('video-status',{status,playbackId,...details});
      });
    };
    dialog.innerHTML=`
      ${listening?'':`<header class="video-popup-header">
        <div><p class="muted">${trackPlatformBadge(track)}${provider}</p><h2 id="video-title">${esc(track.title)}</h2></div>
        <button type="button" class="ghost" data-video-close>${tr('Fermer et mettre en pause')}</button>
      </header>`}
      <div class="video-frame"></div>
      <p class="video-status" role="status"></p>
      ${listening?'':`<footer class="video-popup-footer">
        <a href="${esc(track.url)}" target="_blank" rel="noopener noreferrer">${tr('Ouvrir sur')} ${provider}</a>
        <button type="button" class="ghost" data-video-next>${tr('Titre suivant')}</button>
      </footer>`}`;
    const closeButton=dialog.querySelector('[data-video-close]');
    if (closeButton) closeButton.onclick=close;
    const nextButton=dialog.querySelector('[data-video-next]');
    if (nextButton) nextButton.onclick=async event=>{
      const button=event.currentTarget;
      button.disabled=true;
      try {
        if (!await send('next',{})) message(tr('Impossible de passer au titre suivant. Réessayez.'));
      } finally { button.disabled=false; }
    };

    const frame=document.createElement('iframe');
    const source=new URL(youtube?'https://www.youtube-nocookie.com/embed/'+id:'https://player.vimeo.com/video/'+id);
    source.searchParams.set('autoplay','1');
    if (youtube) {
      source.searchParams.set('enablejsapi','1');
      source.searchParams.set('origin',location.origin);
      source.searchParams.set('playsinline','1');
      if (position>=1) source.searchParams.set('start',Math.floor(position));
    } else {
      if (hash) source.searchParams.set('h',hash);
      if (position>=1) source.hash='t='+Math.floor(position)+'s';
    }
    frame.title=tr('Lecteur')+' '+provider;
    frame.allow='autoplay; encrypted-media; picture-in-picture; fullscreen';
    frame.allowFullscreen=true;
    frame.referrerPolicy='strict-origin-when-cross-origin';
    frame.src=source.href;
    dialog.querySelector('.video-frame').append(frame);
    if (separate) dialog.hidden=false;
    else dialog.showModal();
    const unavailable=()=>{
      if (active===session) message(tr('La vidéo peut être indisponible ici. Essayez le lien')+' '+provider+'.');
    };
    loadPlayer(provider).then(Player=>{
      if (active!==session) return;
      if (youtube) {
        const player=new Player(frame,{events:{
          onReady:({target})=>{
            session.readPosition=()=>target.getCurrentTime();
            session.pause=()=>target.pauseVideo();
            session.resume=()=>target.playVideo();
            if (session.shouldPause) session.pause();
          },
          onStateChange:({data,target})=>{
            const status=({0:'ended',1:'playing',2:'paused'})[data];
            if (!status || active!==session || (status==='paused' && session.shouldPause)) return;
            message('');
            const details={position:target.getCurrentTime(),duration:target.getDuration()};
            if (status==='playing') {
              const video=target.getVideoData?.();
              details.title=video?.title;
              details.artist=video?.author;
            }
            report(status,details);
          },
          onAutoplayBlocked:()=>{
            if (active===session) message(tr('Cliquez sur Lecture dans la vidéo pour la lancer.'));
          },
          onError:unavailable
        }});
        session.destroy=()=>player.destroy?.();
      } else {
        const player=new Player(frame);
        for (const [event,status] of [['playing','playing'],['pause','paused'],['ended','ended']]) {
          player.on(event,({seconds,duration})=>{
            if (active!==session) return;
            message('');
            report(status,{position:seconds,duration});
          });
        }
        player.on('timeupdate',({seconds})=>{ session.position=seconds; });
        player.on('error',unavailable);
        player.ready().catch(unavailable);
      }
    }).catch(()=>{
      if (active===session) message(tr('Le suivi de lecture est indisponible. Les commandes de la vidéo restent accessibles.'));
    });
  }

  const sync=state=>{
    const track=state?.current;
    if (active && (!state?.owner || !track?.video || state.playbackId!==active.playbackId)) dispose();
    if (state?.owner && track?.video) {
      if (!active && state.playing && closing!==state.playbackId) open(track,state.playbackId,state.position);
      else if (active) {
        const heading=dialog.querySelector('#video-title');
        if (heading && heading.textContent!==track.title) heading.textContent=track.title;
        if (separate && active.shouldPause!==!state.playing) {
          active.shouldPause=!state.playing;
          if (active.shouldPause) active.pause?.();
          else active.resume?.();
        }
      }
    }
  };
  sync.position=()=>active?.readPosition?.() ?? active?.position;
  return sync;
}
