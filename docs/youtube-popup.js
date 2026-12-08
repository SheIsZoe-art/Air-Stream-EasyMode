import {tr} from './language.js';
import {setThemeAccount,studioBrand} from './theme.js';
import {videoPopup} from './video-player.js';

const surface=document.querySelector('#youtube-player');
const idle=document.querySelector('.youtube-idle');
idle.textContent=tr('En attente d’une vidéo YouTube dans la régie.');
const escapeText=value=>{
  const span=document.createElement('span');
  span.textContent=value;
  return span.innerHTML.replace(/"/g,'&quot;');
};

if (window.opener && window.opener.location.origin===location.origin) {
  window.opener.dispatchEvent(new CustomEvent('air-youtube-ready',{detail:{
    popup:window,
    connect(send) {
      const sync=videoPopup(surface,send,escapeText,{separate:true});
      return state=>{
        if (state) setThemeAccount(state.user,state.demo);
        sync(state);
        idle.hidden=!surface.hidden;
        document.title=(surface.hidden?tr('Vidéo YouTube'):state.current.title)+' · '+studioBrand().name;
      };
    }
  }}));
}
