import {sunoEmbedUrl} from './suno.js';
import {easyRequest,storeAudioFile} from './local-storage.js';
import {helpPage} from './help.js';
import {studioBrandMarkup} from './studio-brand.js';
import {trackPlatformBadge} from './track-platform.js';
import {exploreCatalog} from './exploration.js';
import {locale, setLocale, tr, localized} from './language.js';
import {artistIdentity,banReasons} from './ban-reasons.js';
import {avatarColor,avatarForeground,defaultAvatarColor} from './profile-avatar.js';
import {videoPopup} from './video-player.js';
import {applyPalette, currentTheme, clearLegacyThemes, legacyThemes, setTheme, setThemeAccount, setThemeCatalog, themeRights, studioBrand, studioIcon, themeColorFields, themeColors, themeFonts, themeIcons, themeOptions, themePalette} from './theme.js';

const app = document.querySelector('#app');
const audio = document.querySelector('#audio');
const audioActivationSource='data:audio/wav;base64,UklGRnQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YVAAAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA==';
let activatingSimpleAudio=false;
const monitorAudio=document.querySelector('#monitor-audio');
const monitorPanel=document.querySelector('#monitor-video-panel');
const monitorClose=monitorPanel.querySelector('button');
let localMonitor=false, monitorPlayback, monitorPlayPending=false, relayMonitorBridge;
const dialog = document.querySelector('#dialog');
const portfolioBanDialog=document.querySelector('#portfolio-ban-dialog');
const queueDialog=document.querySelector('#queue-dialog');
queueDialog.addEventListener('close',()=>{
  if (!queueDialog.open && !dialog.open) app.querySelector('[data-action="expand-queue"]')?.focus({preventScroll:true});
});
const proposalsDialog=document.querySelector('#proposals-dialog');
const previewDialog=document.querySelector('#preview-dialog');
let previewRequestId=0;
previewDialog.addEventListener('close',()=>{
  if (previewDialog.open) return;
  previewRequestId++;
  previewDialog.querySelector('audio')?.pause();
  previewDialog.replaceChildren();
  syncLocalMonitor();
});
function closePreview() {
  if (!previewDialog.open) return;
  previewDialog.querySelector('audio')?.pause();
  previewDialog.querySelector('iframe')?.remove();
  previewDialog.close();
}
// Older browsers need the same backdrop behavior as closedby="any".
for (const modalDialog of document.querySelectorAll('dialog[closedby="any"]')) {
  if ('closedBy' in modalDialog) continue;
  let pressedBackdrop=false;
  const isBackdrop=event=>{
    if (event.target!==modalDialog) return false;
    const rect=modalDialog.getBoundingClientRect();
    return event.clientX<rect.left || event.clientX>=rect.right ||
      event.clientY<rect.top || event.clientY>=rect.bottom;
  };
  modalDialog.addEventListener('pointerdown',event=>{
    pressedBackdrop=event.isPrimary && event.button===0 && isBackdrop(event);
  });
  modalDialog.addEventListener('pointercancel',()=>{ pressedBackdrop=false; });
  modalDialog.addEventListener('click',event=>{
    const dismiss=pressedBackdrop && isBackdrop(event);
    pressedBackdrop=false;
    if (!dismiss || !modalDialog.open) return;
    if (modalDialog.requestClose) modalDialog.requestClose();
    else if (modalDialog.dispatchEvent(new Event('cancel',{cancelable:true}))) modalDialog.close();
  });
}
proposalsDialog.addEventListener('close',()=>{
  const trigger=app.querySelector(`[data-action="expand-proposals"][data-id="${proposalsDialog.dataset.kind}"]`);
  if (!dialog.open) trigger?.focus({preventScroll:true});
});
const studioShortcuts = new Map([
  ['queue',{dialog:queueDialog,open:()=>openQueueDialog()}],
  ['moderation',{dialog:proposalsDialog,open:()=>showProposals('moderation')}],
  ['history',{dialog:proposalsDialog,open:()=>showProposals('history')}],
  ['broadcast',{dialog:proposalsDialog,open:()=>showProposals('broadcast')}],
  ['recent',{dialog:proposalsDialog,open:()=>showProposals('recent')}],
  ['library',{dialog,open:()=>showArtistPortfolio('')}]
]);
const studioShortcutMarkup=(id,origin)=>view==='studio' && studioShortcuts.has(id)
  ? `data-studio-shortcut="${origin}-${id}" aria-haspopup="dialog"` : '';
for (const popup of new Set([...studioShortcuts.values()].map(entry=>entry.dialog))) {
  popup.addEventListener('close',()=>{
    if (popup.open || !popup.dataset.studioReturn) return;
    const origin=popup.dataset.studioReturn;
    delete popup.dataset.studioReturn;
    if (view!=='studio' || document.querySelector('dialog[open]')) return;
    const trigger=app.querySelector(`[data-studio-shortcut="${origin}"]`);
    (trigger?.getClientRects().length?trigger:app.querySelector('[data-mobile-menu]')||app.querySelector('.page-heading h1'))
      ?.focus({preventScroll:true});
  });
}
const toast = document.querySelector('#toast');
const relayNotice=document.querySelector('#relay-notice');
const relayNoticeMessage=document.querySelector('#relay-notice-message');
const relayNoticeClose=relayNotice.querySelector('button');
function dismissRelayNotice() {
  if (relayNotice.hidden) return;
  relayNotice.hidden=true;
  relayNoticeMessage.textContent='';
}
relayNoticeClose.addEventListener('click',()=>{
  dismissRelayNotice();
  app.querySelector('[data-action="take-live-relay-dialog"], [data-action="toggle-local-monitor"]')?.focus({preventScroll:true});
});
function showRelayNotice(next,keepSound=false) {
  const who=next.relayLocation==='other-tab'
    ? labText('La diffusion a repris dans un autre onglet.','The broadcast was taken over in another tab.')
    : next.relayName
      ? labText(`${next.relayName} a repris la diffusion.`,`${next.relayName} took over the broadcast.`)
      : labText('Quelqu’un a repris la diffusion.','Someone took over the broadcast.');
  relayNoticeClose.setAttribute('aria-label',labText('Fermer la notification','Dismiss notification'));
  relayNotice.hidden=false;
  relayNoticeMessage.textContent=who+' '+(keepSound
    ? labText('Cet onglet n’assure plus le relais. L’écoute locale reste activée dans cet onglet.',
      'This tab is no longer broadcasting. Local listening stays on in this tab.')
    : labText('Cet onglet n’assure plus le relais. Le son est coupé dans cet onglet.',
      'This tab is no longer broadcasting. Sound is off in this tab.'));
}
const tab = crypto.randomUUID();
const reloadKey='rocket-reload';
let reloadSnapshot;
try {
  if (performance.getEntriesByType('navigation')[0]?.type==='reload') {
    reloadSnapshot=JSON.parse(sessionStorage.getItem(reloadKey));
    if (Date.now()-(reloadSnapshot?.savedAt ?? 0)>30000) reloadSnapshot=null;
  }
  sessionStorage.removeItem(reloadKey);
} catch {}
let restoringPlayback, installPrompt;
let installedHere=false;
const installedApp=()=>installedHere || navigator.standalone===true || matchMedia('(display-mode: standalone)').matches;
window.addEventListener('beforeinstallprompt',event=>{
  event.preventDefault();
  installPrompt=event;
  if (state && view==='settings') render(true);
});
window.addEventListener('appinstalled',()=>{
  installPrompt=undefined;
  installedHere=true;
  if (state && view==='settings') render(true);
});
const roleName = {admin:'Administrateur',streamer:'Streamer',moderator:'Modérateur',member:'Membre',listener:'Auditeur (Listener)'};
const repeatLabels={off:'Répétition désactivée',list:'Lecture en boucle de la liste',one:'Lecture en boucle du titre'};
const modes = {review:'Validation manuelle',auto:'Validation automatique',queue:'Ajout à la file',playlist:'Ajout à la playlist'};
const labels = {simple:'Nouveau stream',studio:'Régie de diffusion',queue:'File d’attente',moderation:'Soumissions',banlist:'Banlist',library:'Playlist',history:'Historique',channels:'Stream Channel',portfolio:'Portfolio',exploration:'Exploration',access:'Droits d’accès',settings:'Paramètres',notice:'Notice de fonctionnement',guide:'Guide utilisateur'};
let streamingReturnView='studio';
let state, view = 'studio', dragId, stamp = 0, signature = '', toastTimer, revision = 0, actionCount = 0;
const streamChannelKey='rocket-stream-channel';
let streamChannelId=sessionStorage.getItem(streamChannelKey)||'';
let changingChannel=false;
const narrowSidebar=matchMedia('(max-width: 700px)');
const compactSidebarDefault=matchMedia('(max-width: 900px)');
let sidebarPreference=localStorage.getItem('air-sidebar-compact');
let mobileSidebarOpen=false;
const sidebarIsCompact=()=>!narrowSidebar.matches &&
  (sidebarPreference===null ? compactSidebarDefault.matches : sidebarPreference==='true');
narrowSidebar.addEventListener('change',()=>{
  mobileSidebarOpen=false;
  if (state) render(true);
});
compactSidebarDefault.addEventListener('change',()=>{ if (state) render(true); });
let muted = localStorage.getItem('air-muted') === 'true';
let volume = Number(localStorage.getItem('air-volume') ?? 75);
let audioId, audioPlayback, seeking = false, leaseUntil = 0, leaseExpired = false, refreshing = false;
let historyOpen = localStorage.getItem('air-history-open') === 'true';
const preferredDefault=localStorage.getItem('air-studio-cards')==='true'?'cards':'list';
const studioLayouts={list:['list','Liste'],cards:['layout-grid','Cartes'],preferred:['sliders-horizontal','Préférences enregistrées']};
const studioLayoutKey='air-studio-layout';
const storedStudioLayout=localStorage.getItem(studioLayoutKey);
let studioLayout=Object.hasOwn(studioLayouts,storedStudioLayout)?storedStudioLayout:'preferred';
const temporaryLayouts=new Map();
const frameLayouts={
  queue:'File d’attente',moderation:'Propositions',broadcast:'Propositions de diffusion',
  recent:'Déjà jouées il y a moins de 6 heures',played:'Titres déjà joués',
  history:'Historique',library:'Playlist',exploration:'Exploration',
  portfolio:'Fiches des artistes',portfolioTracks:'Chansons du Portfolio',addTracks:'Sélecteur Ajouter des titres',channelPlaylistTracks:'Sélecteur de titres des playlists',banlist:'Banlist',channels:'Canaux de diffusion',channelPlaylists:'Playlists des canaux'
};
const inheritedFrameLayouts={
  queuePage:'queue',studioModeration:'moderation',queuePopup:'queue',moderationPopup:'moderation',broadcastPopup:'broadcast',recentPopup:'recent',playedPopup:'played',
  simpleDraftQueue:'queue',simpleQueue:'queue',simpleQueuePopup:'queuePopup',simpleModerationPopup:'moderationPopup',
  simpleBroadcastPopup:'broadcastPopup',simplePlayedPopup:'playedPopup',simpleAddTracks:'addTracks',
  portfolioAll:'portfolioTracks',playlistMerge:'library'
};
for (const [id,parent] of Object.entries(inheritedFrameLayouts)) frameLayouts[id]=frameLayouts[parent];
Object.assign(frameLayouts,{
  simpleDraftQueue:'File de préparation',portfolioAll:'Toutes les chansons',playlistMerge:'Ajouter depuis une autre playlist'
});
const popupFrames=new Set(['queuePopup','moderationPopup','broadcastPopup','recentPopup','playedPopup',
  'simpleQueuePopup','simpleModerationPopup','simpleBroadcastPopup','simplePlayedPopup','portfolioTracks','portfolioAll',
  'playlistMerge','addTracks','simpleAddTracks','channelPlaylistTracks']);
const frameLayoutLabel=id=>tr(frameLayouts[id])+(popupFrames.has(id)?' · '+tr('Fenêtre flottante'):'');
const queueFrame=floating=>view==='simple'?(floating?'simpleQueuePopup':'simpleQueue'):(floating?'queuePopup':view==='queue'?'queuePage':'queue');
function proposalFrame(id,expanded) {
  if (!expanded) return id==='moderation' && view==='studio'?'studioModeration':id;
  if (view==='simple' && id!=='recent') return 'simple'+id[0].toUpperCase()+id.slice(1)+'Popup';
  return id+'Popup';
}
const cardSizes=[100,120,140,160,180,200];
const cardSizeKey=user=>`air-card-size-${user.id}`;
function cardSize(user) {
  const size=user ? Number(localStorage.getItem(cardSizeKey(user))) : 100;
  return cardSizes.includes(size)?size:100;
}
function applyCardSize(user) {
  const size=cardSize(user);
  document.documentElement.style.setProperty('--card-zoom',String(size/100));
  document.documentElement.toggleAttribute('data-card-enlarged',size>100);
}
const frameLayoutKey='air-frame-layout-';
function preferredFrameLayout(id) {
  const saved=Object.hasOwn(frameLayouts,id) && localStorage.getItem(frameLayoutKey+id);
  return saved==='cards' || saved==='list'?saved:
    inheritedFrameLayouts[id]?preferredFrameLayout(inheritedFrameLayouts[id]):preferredDefault;
}
function frameUsesCards(id) {
  return (temporaryLayouts.get(id) || (studioLayout==='preferred'?preferredFrameLayout(id):studioLayout))==='cards';
}
function applyStudioLayout(mode) {
  studioLayout=mode;
  localStorage.setItem(studioLayoutKey,mode);
  temporaryLayouts.clear();
}
function setFrameLayout(id,value) {
  if (!Object.hasOwn(frameLayouts,id)) return;
  if (value==='default') localStorage.removeItem(frameLayoutKey+id);
  else if (['list','cards'].includes(value)) localStorage.setItem(frameLayoutKey+id,value);
  else return;
  applyStudioLayout('preferred');
}
window.addEventListener('storage',event=>{
  if (event.storageArea!==localStorage || !event.key ||
      (event.key!==studioLayoutKey && !event.key.startsWith(frameLayoutKey))) return;
  if (event.key===studioLayoutKey) {
    studioLayout=Object.hasOwn(studioLayouts,event.newValue)?event.newValue:'preferred';
  }
  temporaryLayouts.clear();
  if (state) render(true);
});

const studioPanelDefaults={queue:true,moderation:false,broadcast:false,recent:false};
// Start the right-hand dock collapsed once for existing browsers as well as
// new ones. Explicit choices made after that remain saved.
const studioPanelKey=id=>id==='queue'?'air-studio-panel-queue':'air-studio-dock-panel-'+id;
const studioPanels=Object.fromEntries(Object.entries(studioPanelDefaults).map(([id,fallback])=>{
  const saved=localStorage.getItem(studioPanelKey(id));
  return [id,saved===null ? fallback : saved==='true'];
}));
const historyPassesOpen = new Set();
const historyDayOverrides = new Map();
let playlistChoice;
let playlistQuery='';
const playlistAdditions=new Map();
const playlistExcluded=new Set();
let playlistOrder=[];
let playlistDrag;
let clearedPlaylistDraftId;
const artistGrouping={
  exploration:localStorage.getItem('air-exploration-group-artists')==='true',
  broadcast:localStorage.getItem('air-broadcast-group-artists')==='true'
};
let queueQuery='';
let broadcastQuery='';
const broadcastArtistOpen=new Map();
const explorationArtistOpen=new Map();
let portfolioQuery='';
let portfolioSort='title', portfolioDirection=1;
const portfolioSortLabels={title:'Titre',count:'Nombre d’écoutes',last:'Dernière lecture'};
const banFilters={query:'',scope:'',status:''};
let simpleDraftTracks=[];
let audioAttachmentTarget=null;
const attachmentInput=document.createElement('input');
attachmentInput.type='file';
attachmentInput.accept='audio/*,.mp3,.wav,.flac,.m4a,.aac,.ogg,.opus,.aiff';
attachmentInput.hidden=true;
document.body.append(attachmentInput);
const previewOnlySuno=track=>/^https:\/\/(?:www\.)?suno\.com\/(?:song|s)\//i.test(track.url||'') && !track.src && !track.localFile && !track.video;
const missingDraftAudio=()=>simpleDraftTracks.filter(track=>previewOnlySuno(track) && !sunoEmbedUrl(track));
attachmentInput.addEventListener('change',async()=>{
  const file=attachmentInput.files[0];
  const target=audioAttachmentTarget;
  attachmentInput.value='';
  audioAttachmentTarget=null;
  if (!file || !target) return;
  try {
    const input=await storeAudioFile(file);
    const {track}=await request('action',{action:'attach-draft-audio',track:trackKey(target),...input});
    simpleDraftTracks=simpleDraftTracks.map(item=>trackKey(item)===trackKey(target)?track:item);
    render(true);
    notice(labText('Fichier audio associé au titre.','Audio file linked to the track.'));
  } catch (e) { notice(e.message); }
});

let preparingSimple=false;
const canStartSimple=()=>state.ownContext!==false && ['admin','streamer'].includes(state.user.role);
const simpleDraftVisible=()=>view==='simple' && (preparingSimple || !state.simpleStream);
const canReplaceLiveQueue=()=>!!(state?.activeStreamChannel && state?.owner && state.playing && state.current && canStartSimple());

function simpleStreamPage() {
  if (!simpleDraftVisible()) {
    const channel=readableChannel(state.activeStreamChannel);
    const suggestionsCount=rankedBroadcastSuggestions(catalogTracks(),state.history,Date.now()).length;
    const compactPanel=(kind,symbol,label,count)=>`<button type="button" class="ghost simple-panel-button" data-action="expand-proposals"
      data-id="${kind}" data-has-tracks="${count>0}" title="${esc(tr(label))}" aria-label="${esc(tr(label))} · ${count}" aria-haspopup="dialog">
      ${icon(symbol)}<span class="counter">${count}</span></button>`;
    return `<div class="simple-stream">
      <div class="simple-stream-toolbar actions">
        ${compactPanel('moderation','shield-check','Soumissions',state.pending.length)}
        ${compactPanel('broadcast','sparkles','Propositions de diffusion',suggestionsCount)}
        ${compactPanel('history','history','Titres déjà joués',new Set(state.history.map(trackKey)).size)}
        ${false?button('users-round',tr('Collaborateurs'),'share-stream-resource','mini',
          `data-kind="channel" data-id="${esc(channel.id)}" aria-haspopup="dialog"`):''}
        <div class="simple-session-actions">
          ${button('trash-2',tr('Tout jeter'),'discard-simple-stream-dialog','mini',
            `aria-haspopup="dialog" ${state.current || state.queue.length?'':'disabled'}`)}
          ${button('file-plus',tr('Préparer un autre stream'),'reset-simple-draft','mini')}
          ${button('save',tr('Sauvegarder le stream en playlist'),'save-simple-stream','mini','aria-haspopup="dialog"')}
        </div>
      </div>
      ${state.current?.src && (muted || volume===0)?`<div class="simple-draft-status panel">
        ${button('volume-2',tr('Réactiver le son local'),'restore-simple-sound','ghost')}
      </div>`:''}
      ${hero()}${queue()}
    </div>`;
  }
  const cards=frameUsesCards('simpleDraftQueue');
  const missing=missingDraftAudio().length;
  const attachLabel=labText('Associer un fichier audio','Attach an audio file');
  const rows=simpleDraftTracks.map((track,index)=>{
    const data=`data-id="${index}"`;
    const actions=`
      ${previewOnlySuno(track)?button('file-audio',attachLabel+' · '+track.title,'attach-draft-audio','mini',data):''}
      ${button('chevron-up',tr('Monter'),'simple-draft-up','mini',index?data:data+' disabled')}
      ${button('chevron-down',tr('Descendre'),'simple-draft-down','mini',index<simpleDraftTracks.length-1?data:data+' disabled')}
      ${button('x',tr('Retirer de la file'),'simple-draft-remove','mini',data)}
    `;
    return cards?studioTile(track,actions):`<li>${trackInfo(track,false)}<div class="actions">${actions}</div></li>`;
  }).join('');
  return `<div class="simple-stream">
    <div class="simple-stream-toolbar actions">
      ${button('play',tr('Lancer le stream'),'start-simple-stream','btn',rows?'':'disabled')}
      ${canReplaceLiveQueue()?button('list-music',labText('Remplacer la file du direct','Replace live queue'),
        'replace-live-queue-dialog','ghost',`aria-haspopup="dialog" ${rows?'':'disabled'}`):''}
      ${state.simpleStream?button('arrow-left',tr('Revenir au stream en cours'),'return-simple-stream','ghost'):''}
      <span class="tag">${tr('Validation automatique')}</span>
    </div>
    ${missing?`<p class="panel inner-panel" role="status">${labText(
      'Un lien Suno raccourci n’a pas été résolu. Ouvre-le et colle l’adresse suno.com/song/… ou associe un fichier audio.',
      'A short Suno link could not be resolved. Open it and paste the suno.com/song/… address, or attach an audio file.')}</p>`:
      `<div class="simple-draft-status panel">${icon('audio-lines')} <strong>${tr('Aucun titre en cours')}</strong></div>`}
    ${panel(tr('File de préparation'),'list-music',rows?(cards?studioCardGrid('simple-draft-cards','File de préparation',rows,'Aucun titre en attente.'):
      `<ol class="simple-draft-queue">${rows}</ol>`):
      `<p class="empty">${tr('Ajoutez des titres depuis votre bibliothèque pour démarrer.')}</p>`,
      `<div class="actions"><span class="counter">${titleCount(simpleDraftTracks.length)}</span>${frameLayoutButton('simpleDraftQueue')}</div>`)}
  </div>`;
}

async function openStreamTrackPicker() {
  const openingView=view;
  const draft=simpleDraftVisible();
  const mayPick=draft || operator();
  const mayLink=draft || canSubmit();
  if (!mayPick && !mayLink) return;
  const simplePicker=openingView==='simple' ||
    (state.simpleStream && canStartSimple() && readableChannel(state.activeStreamChannel)?.canEdit);
  const context=state.activeStreamChannel;
  const sessionUser=state.user.id;
  const stillHere=()=>view===openingView && sessionUser===state?.user.id && state.activeStreamChannel===context;
  const queued=new Set((draft?simpleDraftTracks:[state.current,...state.queue].filter(Boolean)).map(trackKey));
  let tracks=[];
  if (mayPick) {
    try {
      const catalog=simplePicker?(await request('simple-catalog')).tracks:catalogTracks();
      if (!stillHere()) return;
      const pending=new Set(state.pending.map(trackKey));
      tracks=catalog.filter(track=>!queued.has(trackKey(track)) && !track.banned &&
        (simplePicker || !pending.has(trackKey(track))));
      if (simplePicker) tracks=tracks.map(track=>({...track,id:trackKey(track)}));
    } catch (error) {
      return notice(error.message);
    }
  }
  const selected=new Set();
  const byId=new Map(tracks.map(track=>[track.id,track]));
  let submitting=false;
  const linkFields=mayLink?`<div class="picker-link-tools">
    <label>${tr('Lien Suno, YouTube, Vimeo ou audio direct')}<input type="url" name="url" placeholder="${tr('Collez le lien du titre')}"></label>
    ${button('list-plus',tr('Ajout en masse'),'picker-bulk-links','mini','aria-expanded="false" aria-controls="picker-bulk-field"')}
  </div>
  <label id="picker-bulk-field" hidden>${tr('Liens Suno, YouTube, Vimeo ou audio direct')}
    <textarea name="links" rows="4" placeholder="${tr('Un lien par ligne')}" spellcheck="false"></textarea>
  </label>`:'';
  const picker=mayPick?streamPlaylistPicker(tracks,selected,{showActions:false,groupArtists:true}):'';
  const actions=mayPick?[
    ['priority','arrow-up-to-line','Ajouter en priorité'],
    ['queue','list-plus','Ajouter en fin de file'],
    ...(!draft?[['play','play','Jouer maintenant']]:[])
  ].map(([destination,symbol,label])=>`<button type="submit" class="mini" value="${destination}"
    data-picker-destination="${destination}" title="${tr(label)}" aria-label="${tr(label)}">${icon(symbol)}</button>`).join(''):'';
  modal(tr('Ajouter des titres'),linkFields+picker+`
    <div class="playlist-picker-footer">
      <div class="actions playlist-picker-selection">
        ${mayPick?button('list-checks',tr('Tout sélectionner'),'picker-select-all','ghost')+
          button('x',tr('Tout désélectionner'),'picker-deselect-all','ghost'):''}
        <span data-picker-count role="status"></span>
      </div>
      ${modalButtons(tr(draft?'Ajouter à la file':'Soumettre'),actions)}
    </div>`,async(_values,submitter)=>{
    if (submitting) return;
    const destination=submitter?.dataset.pickerDestination || 'submit';
    const ids=[...selected];
    const urls=pickerUrls();
    const error=form.querySelector('.form-error');
    if (!ids.length && !urls.length) {
      error.textContent=tr('Sélectionnez au moins un titre ou ajoutez un lien.');
      return;
    }
    if (destination==='play' && ids.length+urls.length!==1) {
      error.textContent=tr('Choisissez un seul titre pour le jouer maintenant.');
      return;
    }
    submitting=true;
    try {
      const linked=new Map();
      for (const [index,url] of urls.entries()) {
        error.textContent=`${tr('Vérification du lien…')} ${index+1}/${urls.length}`;
        const result=await request('action',{action:draft?'add-simple-draft-link':'prepare-track-link',url});
        if (!stillHere() || !error.isConnected) return;
        linked.set(trackKey(result.track),result.track);
      }
      if (!stillHere() || !error.isConnected) return;
      if (draft) {
        const picked=new Map(ids.map(id=>[id,byId.get(id)]));
        for (const [id,track] of linked) if (!picked.has(id) && !queued.has(id)) picked.set(id,track);
        if (destination==='priority') simpleDraftTracks.unshift(...picked.values());
        else simpleDraftTracks.push(...picked.values());
      } else {
        const result=await run('add-track-selection',{tracks:ids,links:[...linked.keys()],destination,simple:!!simplePicker},
          message=>error.textContent=message);
        if (!result) return;
        const outcomes=result.submissions || [];
        if (outcomes.length===1) notice(submissionMessage(outcomes[0]));
        else if (outcomes.length) notice(`${tr('Sélection traitée')} · ${titleCount(outcomes.length)}`);
      }
      dialog.close();
      render(true);
    } catch (errorResult) {
      if (error.isConnected) error.textContent=errorResult.message;
    } finally { submitting=false; }
  });
  const form=dialog.querySelector('form');
  const pickerUrls=()=>[...new Set([form.elements.url?.value,...(form.elements.links?.value || '').split(/\r?\n/)]
    .map(value=>value?.trim()).filter(Boolean))];
  const refreshSelection=()=>{
    const urlCount=pickerUrls().length;
    form.querySelector('[data-picker-count]').textContent=`${tr('Sélection')} · ${titleCount(selected.size+urlCount)}`;
    const play=form.querySelector('[data-picker-destination="play"]');
    if (play) play.hidden=selected.size+urlCount!==1;
  };
  const bulk=form.querySelector('[data-action="picker-bulk-links"]');
  if (bulk) {
    bulk.onclick=()=>{
      const field=form.querySelector('#picker-bulk-field');
      field.hidden=!field.hidden;
      bulk.setAttribute('aria-expanded',String(!field.hidden));
      if (!field.hidden) form.elements.links.focus();
    };
    form.elements.url.addEventListener('input',refreshSelection);
    form.elements.links.addEventListener('input',refreshSelection);
  }
  if (mayPick) {
    dialog.dataset.playlistPicker='';
    bindStreamPlaylistPicker(form,selected,refreshSelection);
  } else refreshSelection();
}

function launchSimpleStream() {
  if (!simpleDraftVisible() || !simpleDraftTracks.length) return;
  if (missingDraftAudio().length) {
    notice(labText('Certains liens Suno raccourcis ne sont pas résolus. Colle le lien complet du morceau ou associe un fichier.',
      'Some short Suno links were not resolved. Paste the full song URL or attach an audio file.'));
    app.querySelector('[data-action="attach-draft-audio"]')?.focus();
    return;
  }
  const tracks=simpleDraftTracks.map(trackKey);
  modal(tr('Lancer le stream'),`
    <label>${tr('Nom du canal (facultatif)')}<input name="name" maxlength="80"></label>
    <p>${tr('Le stream sera créé dans un nouveau canal local. Si une lecture est en cours, elle sera mise en pause.')}</p>
    ${modalButtons(tr('Lancer le stream'))}`,async({name})=>{
    const error=dialog.querySelector('.form-error');
    const result=await run('start-simple-stream',{name,tracks,confirmed:true},message=>error.textContent=message);
    if (!result) return;
    preparingSimple=false;
    simpleDraftTracks=[];
    if (dialog.open) dialog.close();
    render(true);
  });
}

function replaceLiveQueueDialog() {
  if (!simpleDraftVisible() || !canReplaceLiveQueue() || !simpleDraftTracks.length) return;
  if (missingDraftAudio().length) {
    notice(labText('Certains liens Suno raccourcis ne sont pas résolus. Colle le lien complet du morceau ou associe un fichier.',
      'Some short Suno links were not resolved. Paste the full song URL or attach an audio file.'));
    app.querySelector('[data-action="attach-draft-audio"]')?.focus();
    return;
  }
  const channelId=state.activeStreamChannel;
  const channel=state.channel;
  const tracks=simpleDraftTracks.map(trackKey);
  const label=labText('Remplacer la file du direct','Replace live queue');
  return modal(label,`<p><strong>${esc(channel)}</strong> · ${titleCount(tracks.length)}</p>
    <p>${labText('Le morceau en cours continue. Ta sélection remplace uniquement les titres à venir. Les playlists enregistrées restent intactes.',
      'The current track keeps playing. Your selection replaces only the upcoming tracks. Saved playlists are unchanged.')}</p>
    ${modalButtons(label)}`,async()=>{
    const error=dialog.querySelector('.form-error');
    const result=await run('replace-live-queue',{channelId,tracks,confirmed:true},message=>error.textContent=message);
    if (!result) return;
    simpleDraftTracks=[];
    preparingSimple=false;
    if (!result.simpleStream) view='studio';
    if (dialog.open) dialog.close();
    render(true);
    notice(labText('File du direct remplacée. Le morceau en cours continue.','Live queue replaced. The current track is still playing.'));
  });
}
function discardSimpleStream() {
  const id=state.activeStreamChannel;
  if (!state.simpleStream || !id) return;
  modal(tr('Tout jeter ?'),`
    <p>${tr('La lecture de ce stream s’arrêtera et sa file sera vidée. L’historique, les propositions et les playlists enregistrées seront conservés.')}</p>
    ${modalButtons(tr('Arrêter et vider la file'))}`,async()=>{
    const error=dialog.querySelector('.form-error');
    if (!await run('discard-simple-stream',{id},message=>error.textContent=message)) return;
    simpleDraftTracks=[];
    preparingSimple=true;
    dialog.close();
    render(true);
    notice(tr('Stream arrêté et file vidée.'));
  });
}

function saveSimpleStream() {
  const channels=(state.streamChannels||[]).filter(channel=>channel.canEdit);
  modal(tr('Sauvegarder le stream en playlist'),`
    <label>${tr('Nom de la playlist')}<input name="name" maxlength="80" required></label>
    <label>${tr('Destination de la playlist')}<select name="destination">
      <option value="alone">${tr('Playlist seule')}</option>
      <option value="existing" ${channels.length?'':'disabled'}>${tr('Ajouter à un canal existant')}</option>
      <option value="new">${tr('Créer un nouveau canal')}</option>
    </select></label>
    <label data-save-destination="existing" hidden>${tr('Canal de diffusion')}<select name="channelId" required disabled>
      <option value="">${tr('Choisir un canal')}</option>
      ${channels.map(channel=>`<option value="${esc(channel.id)}">${esc(channel.name)}</option>`).join('')}
    </select></label>
    <label data-save-destination="new" hidden>${tr('Nom du canal')}<input name="channelName" maxlength="80" required disabled></label>
    <p>${tr('La playlist reprend les titres joués, le titre en cours et la file, sans doublons. Les titres bannis et les propositions sont exclus.')}</p>
    ${modalButtons(tr('Sauvegarder'))}`,async(values)=>{
    const error=dialog.querySelector('.form-error');
    if (await run('save-simple-playlist',values,message=>error.textContent=message)) {
      dialog.close();
      notice(tr('Playlist sauvegardée.'));
    }
  });
  const form=dialog.querySelector('form');
  form.elements.destination.addEventListener('change',()=>{
    for (const field of form.querySelectorAll('[data-save-destination]')) {
      field.hidden=field.dataset.saveDestination!==form.elements.destination.value;
      field.querySelector('input,select').disabled=field.hidden;
    }
  });
}
let historyChannel='';
let alternateHistory=null;
let streamHistory=null;
const readableChannel=id=>(state.streamChannels||[]).find(channel=>channel.id===id);
const historyTracks=()=>historyChannel && readableChannel(historyChannel) ? alternateHistory?.tracks || [] : state.history;

async function selectHistoryChannel(id) {
  historyChannel=id;
  for (const key of Object.keys(historyFilters)) historyFilters[key]='';
  historyDayOverrides.clear();
  const result={id,loading:!!id};
  alternateHistory=result;
  render(true);
  document.getElementById('history-channel')?.focus({preventScroll:true});
  if (!id) return;
  try {
    const data=await request('channel-history?view=tracks&channel='+encodeURIComponent(id));
    result.tracks=data.tracks;
  } catch (error) {
    result.error=error.message;
  } finally {
    result.loading=false;
    if (alternateHistory===result && view==='history') render(true);
  }
}

async function inspectStreamHistory(id) {
  if (!readableChannel(id)) return;
  const result={id,loading:true};
  streamHistory=result;
  render(true);
  app.querySelector('#stream-activity')?.scrollIntoView({block:'nearest'});
  try {
    const data=await request('channel-history?channel='+encodeURIComponent(id));
    result.intervals=data.intervals;
  } catch (error) {
    result.error=error.message;
  } finally {
    result.loading=false;
    if (streamHistory===result && view==='channels') render(true);
  }
}
const historyFilters={title:'',artist:'',playlist:'',from:'',to:''};
let historyFiltersExpanded=false;
const historyFilterCount=()=>Object.values(historyFilters).filter(value=>value.trim()).length;
audio.volume = volume / 100;
audio.muted = muted;
const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const videoDialog=document.querySelector('#video-dialog');
const sendVideo=(action,args)=>run(action,args);
const syncVideo=videoPopup(videoDialog,sendVideo,esc);
const syncMonitorVideo=videoPopup(document.querySelector('#monitor-video'),async()=>{},esc,{separate:true,listening:true});
const isYouTube=track=>track?.video?.provider==='YouTube';
const icon = (name,cls='') => `<i data-lucide="${name}" class="${cls}"></i>`;
const icons = () => window.lucide?.createIcons();
const button = (ic,label,act,cls='icon',data='') => `<button type="button" class="${cls}" data-action="${act}" title="${esc(label)}" aria-label="${esc(label)}" ${data}>${icon(ic)}${cls==='btn'||cls==='ghost'?`<span>${esc(label)}</span>`:''}</button>`;
const fmt = seconds => `${Math.floor(Math.max(0, seconds) / 60)}:${String(Math.floor(Math.max(0, seconds) % 60)).padStart(2,'0')}`;
const operator = () => state.canControl ?? ['admin','streamer'].includes(state.user.role);
const moderator = () => state.canModerate ?? state.user.role !== 'member';
const canSubmit = () => !state.activeStreamChannel || moderator();
const admin = () => true;
const brand=()=>studioBrandMarkup(esc);
function artworkImage(track,attributes) {
  if (!track?.artwork) return '';
  const fallback=track.artworkFallback?` data-artwork-fallback="${esc(track.artworkFallback)}"`:'';
  return `<img src="${esc(track.artwork)}" alt="" referrerpolicy="no-referrer" ${attributes}${fallback}>`;
}
const cover=t=>`<span class="cover ${esc(t?.art||'purple')}" aria-hidden="true">${artworkImage(t,'loading="lazy"')}</span>`;
function playButton(track, cls, disabled='') {
  if (sunoEmbedUrl(track)) return button('play',labText('Ouvrir le lecteur Suno','Open Suno player'),'play-suno',cls,disabled);

  return button(state.playing?'pause':'play',state.playing?tr('Mettre en pause'):tr('Lancer la lecture'),state.playing?'pause':'play',cls,disabled);
}
const relativeTime = localized(Intl.RelativeTimeFormat,{numeric:'auto'});
function lastPlayed(timestamp) {
  const age=Math.max(0,Date.now()-timestamp);
  if (age<60000) return tr('À l’instant');
  const unit=age<3600000?'minute':age<86400000?'hour':'day';
  return relativeTime.format(-Math.floor(age/({minute:60000,hour:3600000,day:86400000})[unit]),unit);
}
function playStats(track,includeCount=true) {
  const showCount=includeCount && state.showPlayCount;
  if (!track || (!showCount && !state.showLastPlayed)) return '';
  const count=track.stat?.count || 0;
  const last=track.stat?.lastPlayed;
  return `<span class="track-stats">${showCount?`<span>${count} ${track.embed?(count===1?tr('lancement Suno'):tr('lancements Suno')):(count===1?tr('écoute'):tr('écoutes'))}</span>`:''}
    ${state.showLastPlayed?(last?`<time data-last-played="${last}" datetime="${new Date(last).toISOString()}" title="${tr('Dernière lecture')}">${lastPlayed(last)}</time>`:`<span>${tr('Jamais joué')}</span>`):''}</span>`;
}
const trackInfo = (t,includeCount=true,id='') => `<div class="track-main" ${id?`id="${esc(id)}"`:''}>${cover(t)}<div class="track-copy"><strong>${esc(t?.title||tr('Aucun titre'))}</strong><small>${esc(t?.artist||tr('File d’attente vide'))}</small>${playStats(t,includeCount)}</div></div>`;
function nav(id,ic,count,shortTitle) {
  const title=tr(labels[id]);
  const playing=id==='studio' && state.playing && state.current;
  const countLabel=count==null?'':id==='access'?`${count} ${tr(count===1?'demande en attente':'demandes en attente')}`:id==='moderation'?`${count} ${tr(count===1?'titre à modérer':'titres à modérer')}`:titleCount(count);
  const label=[title,countLabel,playing?tr('EN LECTURE'):''].filter(Boolean).join(' · ');
  const opensPage=!shortTitle && ['queue','moderation','library'].includes(id);
  return `<button type="button" title="${esc(label)}" aria-label="${esc(label)}" class="${view===id?'selected ':''}${playing?'studio-playing':''}" data-view="${id}" ${opensPage?'':studioShortcutMarkup(id,shortTitle?'dock':'rail')} ${view===id?'aria-current="page"':''}>
    ${icon(ic)}<span>${shortTitle?tr(shortTitle):title}</span>${count==null?'':`<span class="counter">${count}</span>`}</button>`;
}
function profileAvatar(name,value) {
  const color=avatarColor(value) || defaultAvatarColor;
  const initial=Array.from(name.trim())[0]?.toLocaleUpperCase(locale()) || '?';
  return `<span class="avatar profile-avatar" aria-hidden="true"
    style="--avatar-color:${color};--avatar-ink:${avatarForeground(color)}">${esc(initial)}</span>`;
}
function headerIndicators() {
  const relayLocation=state.relayLocation;
  const relayLabel=relayLocation==='other-user'?'Autre utilisateur':relayLocation==='other-tab'?'Autre onglet':state.owner?'Cet onglet':'';
  const relay=state.connected
    ? [tr('Relais navigateur · Connecté'),relayLabel?tr(relayLabel):''].filter(Boolean).join(' · ')
    : tr('Relais navigateur · Inactif');
  const relayStatus=!state.connected?'status-off':
    state.owner?'status-ok':
      state.playing && relayLocation==='other-tab'?'status-review':
        state.playing && relayLocation==='other-user'?'status-remote':'status-idle';
  const relayName=state.connected?state.relayName:'';
  const relayLabelWithName=relayName?`${relay} · ${tr('Relais assuré par')} ${relayName}`:relay;
  const liveStatus=tr(state.playing?'EN LECTURE':'HORS ANTENNE');
  return `<div class="header-indicators" role="group" aria-label="${tr('État de diffusion')}">
    <span class="header-indicator relay-status ${relayStatus}" tabindex="0" role="img" aria-label="${esc(relayLabelWithName)}" data-tooltip="${esc(relayLabelWithName)}">
      ${icon('monitor-up')}${relayName?profileAvatar(relayName,state.relayColor):''}
    </span>
    <span class="header-indicator ${state.playing?'status-ok':'status-idle'}" tabindex="0" role="img"
      aria-label="${esc(liveStatus)}" data-tooltip="${esc(liveStatus)}">${icon('radio')}</span>
  </div>`;
}
function validationIndicator() {
  const reviewCount=state.pending.length;
  const validationMode=tr(modes[state.mode]);
  const validationTitle=validationMode+(reviewCount?` · ${reviewCount} ${tr('en attente')}`:'');
  const auto=state.mode==='auto';
  const validationTag=moderator()?'button':'span';
  const validationAction=admin()? `type="button" role="switch" aria-checked="${auto}" data-action="validation-mode"` :
    moderator()?`type="button" data-view="moderation" ${studioShortcutMarkup('moderation','validation')}`:'tabindex="0" role="img"';
  const validationLabel=admin()?tr('Validation automatique'):validationTitle;
  const validationTooltip=admin()?validationTitle+(' · '+tr(auto?'Basculer en manuel':'Basculer en automatique')):validationTitle;
  return `<${validationTag} ${validationAction} class="header-indicator validation-indicator ${auto?'status-review':'status-ok'}" aria-label="${esc(validationLabel)}" data-tooltip="${esc(validationTooltip)}">
      ${icon(auto?'toggle-right':admin()?'toggle-left':state.mode==='review'?'shield-check':state.mode==='queue'?'list-plus':'list-music')}
      <span class="validation-label">${validationMode}</span>
      ${reviewCount?`<span class="validation-count">${reviewCount}</span>`:''}
    </${validationTag}>`;
}
function fitStreamingQueue() {
  const stream=app.querySelector('.stream-view');
  if (!stream) return;
  const footerHeight=stream.querySelector('.player').offsetHeight;
  stream.style.setProperty('--stream-footer-height',`${footerHeight}px`);
  const list=stream.querySelector('#stream-upcoming');
  if (!list) return;
  const top=list.getBoundingClientRect().top-stream.getBoundingClientRect().top+stream.scrollTop;
  const available=stream.clientHeight-top-parseFloat(getComputedStyle(stream).paddingBottom)-1;
  const firstRow=list.firstElementChild.getBoundingClientRect().height;
  list.style.maxHeight=`${Math.max(firstRow,Math.floor(available))}px`;
  list.tabIndex=list.scrollHeight>list.clientHeight?0:-1;
}
const streamingResize=new ResizeObserver(fitStreamingQueue);
window.addEventListener('resize',fitStreamingQueue);

function canPreview() {
  return view!=='studio' && !state.owner && (!state.activeStreamChannel || moderator() || operator());
}
function previewButton(track,allowed=true) {
  if (!track?.id || !allowed || !canPreview()) return '';
  return button('headphones',`${tr('Préécouter')} · ${track.title}`,'preview-track','mini',`data-id="${esc(track.id)}" aria-haspopup="dialog"`);
}
function copyTrackLink(track,cls='mini',announcement='') {
  const source=track?.url?.trim();
  if (!source) return '';
  const url=URL.parse(source);
  if (!url || !['https:','http:'].includes(url.protocol) || url.username || url.password) return '';
  if (announcement) {
    const previous=announcement==='previous';
    const intro=previous?'Previously played':'Now playing';
    const message=`${intro}: “${track.title}” by ${track.artist}.`;
    const details=previous?`data-history-index="${state.history.indexOf(track)}"`:'';
    const label=tr(previous?'Copier l’annonce du titre déjà joué':'Copier l’annonce de diffusion');
    return button('message-square',label,'copy-track-announcement',cls,`data-copy="${esc(message)}" data-source="${esc(source)}" ${details}`);
  }
  return button('copy',tr('Copier le lien'),'copy-track-link',cls,`data-copy="${esc(source)}"`);
}
const studioFavoritesKey=userId=>`air-studio-favorites-${userId}`;
function studioFavorites(userId) {
  try {
    const saved=JSON.parse(localStorage.getItem(studioFavoritesKey(userId)));
    if (Array.isArray(saved)) return new Set(saved);
  } catch {}
  return new Set();
}
function studioFavoriteButton(track) {
  if (/^https?:\/\/(?:www\.)?suno\.(?:com|ai)\//i.test(track?.url || '')) return '';
  const key=track && trackKey(track);
  if (!key) return '';
  const selected=studioFavorites(state.user.id).has(key);
  return button('heart',tr('Favori dans la régie'),'toggle-studio-favorite','icon transport-like',
    `data-id="${esc(key)}" aria-pressed="${selected}"`);
}
function refreshStudioFavoriteButtons() {
  const favorites=studioFavorites(state.user.id);
  for (const control of app.querySelectorAll('[data-action="toggle-studio-favorite"]')) {
    control.setAttribute('aria-pressed',String(favorites.has(control.dataset.id)));
  }
}
window.addEventListener('storage',event=>{
  if (state && event.key===studioFavoritesKey(state.user.id)) refreshStudioFavoriteButtons();
});
const listSource=(track,previewAllowed)=>previewButton(track,previewAllowed)+copyTrackLink(track)+trackPlatformBadge(track,'mini list-source');
const streamingTracks=()=>state.queue.length>=5 ? state.queue : state.upcoming || state.queue;
function streamingView() {
  const tracks=streamingTracks();
  const rows=tracks.map((track,index)=>{
    const queued=index<state.queue.length;
    const movable=operator();
    return `<li ${queued&&wasRecent(track)?'class="recent-queue-track"':''} ${movable?`data-track="stream-${index}" data-stream-track="${esc(track.id)}" draggable="true"`:''}>
      ${movable?icon('grip-vertical','stream-grip'):''}
      ${trackInfo(track,false)}
      <div class="actions">
        ${playNow(track,queued?'queue':'upcoming',`${tr('Jouer maintenant')} · ${track.title}`)}
        ${movable?queueMoveButtons(track,index,tracks.length,'stream-'):''}${listSource(track)}
      </div>
    </li>`;
  }).join('');
  return `<div class="stream-view">
    <header class="stream-header">${brand()}
      <div class="actions stream-header-actions">
        ${operator()||canSubmit()?button('plus',tr('Ajouter des titres'),'simple-library','btn','aria-haspopup="dialog"'):''}
        ${button('arrow-left',tr(streamingReturnView==='simple'?'Retour à Nouveau stream':streamingReturnView==='studio'?'Retour à la régie':'Retour'),'exit-streaming','ghost')}
      </div>
    </header>
    <main class="stream-layout">
      ${hero()}
      <section class="stream-lineup panel" aria-labelledby="stream-lineup-title">
        <div class="stream-lineup-heading"><h2 id="stream-lineup-title">${tr('À suivre')}</h2>
          ${button('maximize-2',tr('Agrandir'),'expand-queue','ghost','aria-haspopup="dialog"')}
        </div>
        ${rows?`<ol id="stream-upcoming" aria-labelledby="stream-lineup-title">${rows}</ol>`:
          `<p class="empty">${tr('Aucun titre à suivre.')}</p>`}
      </section>
    </main>
    ${player()}
  </div>`;
}
function sidebarGroup(label,entries) {
  return `<div class="nav-group" role="group" aria-label="${tr(label)}"><p class="nav-label" aria-hidden="true">${tr(label)}</p>${entries}</div>`;
}
const labText=(fr,en)=>locale().startsWith('en')?en:fr;
const labCommand=document.querySelector('#lab-command');
const initials=()=>labText('Navigation rapide','Quick navigation');
let labFocus;
function openLabCommand() {
  if (!state || labCommand.open || document.querySelector('dialog[open]')) return;
  labFocus=document.activeElement;
  const items=[
    ['studio','layout-dashboard',labText('Régie','Studio')],
    ['queue','list-music',labText('File d’attente','Queue')],
    ['library','disc-3',labText('Playlists','Playlists')],
    ['exploration','compass',labText('Exploration','Explore')],
    ['channels','radio-tower',labText('Canaux de diffusion','Stream channels')],
    ['history','history',labText('Historique','History')],
    ['portfolio','contact-round',labText('Portfolio artistes','Artist portfolio')],
    ['settings','settings-2',labText('Paramètres','Settings')]
  ];
  if (canStartSimple()) items.unshift(['simple','file-plus',labText('Nouveau stream','New stream')]);
  if (moderator()) items.push(['moderation','shield-check',labText('Soumissions','Submissions')]);

  labCommand.innerHTML=`<header class="lab-command-top"><h2 id="lab-command-title">${initials()}</h2>${button('x',tr('Fermer'),'close')}</header>
    <label class="lab-command-field">${icon('search')}<input type="search" aria-label="${labText('Chercher une rubrique','Find a section')}" placeholder="${labText('File, playlists, paramètres…','Queue, playlists, settings…')}"></label>
    <div class="lab-command-list">${items.map(([id,ic,title])=>`<button type="button" data-view="${id}" data-lab-command>${icon(ic)}<span>${esc(title)}</span></button>`).join('')}</div>
    <p class="lab-command-empty" hidden>${labText('Aucune rubrique trouvée.','No matching section.')}</p>`;
  const search=labCommand.querySelector('input');
  const results=[...labCommand.querySelectorAll('[data-lab-command]')];
  search.addEventListener('input',()=>{
    for (const result of results) result.hidden=!matches(result.textContent,search.value);
    labCommand.querySelector('.lab-command-empty').hidden=results.some(result=>!result.hidden);
  });
  search.addEventListener('keydown',event=>{
    if (!['Enter','ArrowDown'].includes(event.key)) return;
    const result=results.find(b=>!b.hidden);
    if (!result) return;
    event.preventDefault();
    if (event.key==='Enter') result.click(); else result.focus();
  });
  labCommand.addEventListener('close',()=>{ if (labFocus?.isConnected) labFocus.focus({preventScroll:true}); },{once:true});
  labCommand.showModal(); icons(); search.focus();
}
document.addEventListener('keydown',event=>{
  if (event.key.toLowerCase()!=='k' || (!event.ctrlKey && !event.metaKey) || !state || document.querySelector('dialog[open]') || mobileSidebarOpen) return;
  event.preventDefault(); openLabCommand();
});
function labDock(inactive) {
  const channel=state.activeStreamChannel;
  const href=channel?'/ecouter?channel='+encodeURIComponent(channel):'/ecouter';
  return `<nav class="lab-dock" aria-label="${labText('Navigation mobile','Mobile navigation')}"${inactive?' inert':''}>
    ${nav('studio','layout-dashboard',null,'Régie')}${nav('queue','list-music',null,'File')}
    ${nav('library','disc-3',null,labText('Titres','Library'))}
    ${button('menu',labText('Menu','Menu'),'toggle-sidebar','ghost','aria-controls="studio-sidebar" aria-expanded="false"')}</nav>`;
}
function labOverview() {
  const on=!!state.playing;
  const shortcut=(id,symbol,label,count)=>{
    const accessibleLabel=label+' · '+titleCount(count);
    return `<button type="button" class="ghost simple-panel-button" data-view="${id}" data-id="${id}"
      data-has-tracks="${count>0}" ${studioShortcutMarkup(id,'overview')}
      aria-label="${esc(accessibleLabel)}" title="${esc(accessibleLabel)}">${icon(symbol)}<span class="counter" aria-hidden="true">${count}</span></button>`;
  };
  const status=on?labText('En diffusion','Broadcasting'):labText('Studio prêt','Studio ready');
  const channel=state.channel || studioBrand().name;
  return `<div class="lab-overview-actions" role="group" aria-label="${labText('État du studio et raccourcis','Studio status and shortcuts')}">
      <span class="ghost simple-panel-button lab-studio-status" role="img" aria-label="${esc(status)}" title="${esc(status+' · '+channel)}">${icon(on?'audio-lines':'circle-check')}</span>
      ${shortcut('queue','list-music',tr('File d’attente'),state.queue.length)}
      ${shortcut('library','disc-3',labText('Catalogue','Catalog'),catalogTracks().length)}
      ${moderator()?shortcut('moderation','shield-check',labText('À valider','To review'),state.pending.length):''}
      ${shortcut('history','history',tr('Titres déjà joués'),new Set(state.history.map(trackKey)).size)}
      ${narrowSidebar.matches?`${shortcut('broadcast','sparkles',tr('Propositions de diffusion'),filterBroadcastSuggestions(suggestionTracks(false)).length)}
      ${shortcut('recent','clock-3',tr('Déjà jouées il y a moins de 6 heures'),suggestionTracks(true).length)}`:''}
    </div>`;
}
function shell(content) {
  const compact=sidebarIsCompact();
  const queueKeys=queuedKeys();
  const studioCount=new Set([...queueKeys,...state.history.map(trackKey)]).size;
  const isMobile=narrowSidebar.matches;
  const mobileExpanded=isMobile && mobileSidebarOpen;
  const inert=mobileExpanded?' inert':'';
  const cards=frameUsesCards(view==='queue'?queueFrame(false):view);
  const simpleDraft=simpleDraftVisible();
  return `<div class="shell lab-shell ${cards?'cards-layout':'list-layout'}${view==='moderation'?' moderation-page':''}${view==='queue'&&cards?' queue-cards-page':''}${simpleDraft?' simple-draft':''}${compact?' rail-compact':''}${mobileExpanded?' rail-mobile-open':''}">
    <aside id="studio-sidebar" class="rail"${mobileExpanded?` role="dialog" aria-modal="true" aria-label="${tr('Menu de navigation')}"`:''}>
      ${brand()}
      <div class="rail-controls">
        ${button(isMobile?'x':compact?'panel-left-open':'panel-left-close',tr(isMobile?'Fermer le menu':compact?'Développer le menu':'Réduire le menu'),
          'toggle-sidebar','icon',`aria-expanded="${isMobile?mobileExpanded:!compact}" aria-controls="studio-navigation"`)}
      </div>
      <div class="workspace"><span class="channel-logo">${icon('headphones')}</span><div><strong>${esc(studioBrand().name)}</strong><small>${esc(state.channel)}</small></div>${icon('radio')}</div>
      <nav class="nav" id="studio-navigation" aria-label="${tr('Navigation')}">
        ${sidebarGroup('DIFFUSION',(canStartSimple()?nav('simple','file-plus'):'')+nav('studio','layout-dashboard',studioCount)+nav('queue','list-music',state.queue.length)+(moderator()?nav('moderation','shield-check',state.pending.length):'')+nav('channels','radio-tower')+nav('history','history'))}
        ${sidebarGroup('CATALOGUE',nav('library','disc-3')+nav('exploration','compass')+nav('portfolio','contact-round'))}
        ${moderator()?sidebarGroup('MODÉRATION',nav('banlist','ban')):''}
        ${sidebarGroup('CONFIGURATION',nav('settings','settings-2'))}
        ${sidebarGroup('AIDE',nav('notice','clipboard-list')+nav('guide','book-open'))}
      </nav>
      <div class="rail-bottom">
        <div class="lab-private">${icon('flask-conical')}<span>${labText('Studio local · sans compte','Local studio · no account')}</span></div>
      </div>
    </aside>
    ${mobileExpanded?`<button type="button" class="rail-scrim" data-action="toggle-sidebar" aria-label="${tr('Fermer le menu')}" tabindex="-1"></button>`:''}
    <header class="topbar"${inert}>
      <div class="topbar-heading">
        ${isMobile?button('menu',tr('Ouvrir le menu'),'toggle-sidebar','icon',`data-mobile-menu aria-expanded="${mobileExpanded}" aria-controls="studio-sidebar"`):''}
        ${content[0]}
      </div>
      <div class="top-actions">
        <div class="top-actions-end">
          ${simpleDraft?'':`
          
          <div class="top-action-group top-display" role="group" aria-label="${tr('Affichage')}">
            ${studioDisplayPicker()}${button('monitor-play','Streaming mode','enter-streaming')}
          </div>
          `}
          <div class="top-action-group top-submissions" role="group" aria-label="${tr('Soumissions')}">
            ${simpleDraft?'':validationIndicator()}${button('folder-open',labText('Importer des fichiers audio','Import audio files'),'easy-import','ghost')}${simpleDraft||operator()||canSubmit()?button('plus',tr('Ajouter des titres'),'simple-library','btn','aria-haspopup="dialog"'):''}
          </div>
        </div>
      </div>
      ${isMobile && view==='studio'?studioTopPlayerStrip():''}
    </header>
    <main class="main" data-page="${view}"${inert}>
      <div class="page-top" hidden><div class="page-controls"></div></div>
      <div class="page-scroll">
        <div id="current-track">${view==='studio' ? studioTopPlayer() : ''}</div>
        ${view==='studio'?labOverview():''}
        <div class="scene">${content[1]}</div>
      </div>
    </main>${simpleDraft?'':player(mobileExpanded,true)}${isMobile?labDock(mobileExpanded):''}
  </div>`;
}
function pinPageControls() {
  const scene=app.querySelector('.scene');
  if (!scene || view==='settings') return;
  const controls=app.querySelector('.page-controls');
  if (view==='simple') {
    controls.replaceChildren(scene.querySelector('.simple-stream-toolbar'));
    controls.parentElement.hidden=false;
    return;
  }
  if (view==='exploration') {
    const filters=scene.querySelector('.explore-filters') || controls.querySelector('.explore-filters');
    const toolbar=scene.querySelector('.explore-deck-header');
    if (filters && filters.parentElement!==controls) controls.replaceChildren(filters);
    controls.querySelector('.explore-deck-header')?.remove();
    if (toolbar) controls.append(toolbar);
    controls.parentElement.hidden=false;
    return;
  }
  const first=scene.querySelector('.panel');
  if (!first || first.classList.contains('studio-queue-panel')) return;
  if (first.matches('.portfolio-search')) {
    controls.replaceChildren(first);
    controls.parentElement.hidden=false;
    return;
  }
  const header=first.querySelector(':scope > .section-top');
  const options=first.querySelector(':scope > :is(.search-tools,.filter-grid,.playlist-tools,.form.inner-panel)');
  if (!header) return;
  controls.parentElement.hidden=false;
  controls.className=`page-controls panel${first.classList.contains('studio-song-panel')?' studio-song-panel':''}`;
  controls.replaceChildren(...[header,options].filter(Boolean));
  if (!first.querySelector(':scope > :not([hidden])')) first.hidden=true;
}
const heading = (name,description) => `<div class="page-heading">
  <div class="page-heading-title"><h1 tabindex="-1">${tr(name)}</h1>${state.activeStreamChannel && !simpleDraftVisible()?`<span class="tag">${esc(state.channel)}</span>`:''}</div>
  <p>${description}</p></div>`;
const rightStudioFrames=[
  {id:'moderation',icon:'shield-check',content:()=>pending()},
  {id:'broadcast',icon:'sparkles',content:()=>suggestions(false)},
  {id:'recent',icon:'clock-3',content:()=>suggestions(true)}
];
const visibleRightStudioFrames=()=>rightStudioFrames.filter(frame=>frame.id!=='moderation' || moderator());
function studioGrid() {
  const right=narrowSidebar.matches?[]:visibleRightStudioFrames();
  const anyOpen=right.some(({id})=>studioPanels[id]);
  const toggles=right.map(({id,icon:symbol})=>{
    const open=studioPanels[id];
    const label=tr(open?'Replier le cadre':'Déplier le cadre')+' · '+tr(frameLayouts[id]);
    return button(symbol,label,'toggle-studio-panel','mini studio-side-toggle',
      `data-id="${id}" aria-expanded="${open}" aria-controls="studio-docked-${id}"`);
  }).join('');
  return `<div class="grid studio-work-grid" data-side-open="${anyOpen}">
    <div class="left">${queue()}${narrowSidebar.matches?'':historyToggle()}</div>
    ${right.length?`<div class="studio-panel-dock" role="group" aria-label="${labText('Cadres de la régie','Control room panels')}">${toggles}</div>
    <div class="right studio-side-frames" ${anyOpen?'':'hidden'}>
      ${right.map(({id,content})=>`<div id="studio-docked-${id}" ${studioPanels[id]?'':'hidden'}>${studioPanels[id]?content():''}</div>`).join('')}
    </div>`:''}</div>`;
}
function panel(title,ic,body,aside='',studioPanel='') {
  const collapsible=view==='studio' && studioPanel==='queue';
  const open=!collapsible || studioPanels[studioPanel];
  const bodyId='studio-panel-'+studioPanel;
  const fold=collapsible?button(open?'chevron-up':'chevron-down',`${tr(open?'Replier le cadre':'Déplier le cadre')} · ${title}`,
    'toggle-studio-panel','icon',`data-id="${studioPanel}" aria-expanded="${open}" aria-controls="${bodyId}"`):'';
  return `<section class="panel${collapsible?' studio-song-panel':''}${collapsible?' studio-queue-panel':''}${open?'':' is-collapsed'}"><div class="section-top">
    <h2>${icon(ic,ic==='shield-check'?'accent':'')}${title}</h2>${aside}${fold}</div>
    ${collapsible?`<div id="${bodyId}" ${open?'':'hidden'}>${body}</div>`:body}</section>`;
}
function seekControl(id,label,track) {
  const enabled=operator() && track && !track.embed && !track.video;
  return `<input id="${id}" data-seek aria-label="${label}" type="range" min="0" max="${track?.duration||1}" step="1" value="0" ${enabled?'':'disabled'}>`;
}
function playbackControls(track,location) {
  const disabled=operator()?'':'disabled';
  const copyLink=copyTrackLink(track,'icon');
  return `<div class="transport ${location==='hero'?'hero-transport':''}" data-transport="${location}" role="group" aria-label="${tr('Commandes de lecture')}">
    ${button('shuffle',tr('Lecture aléatoire de la file'),'shuffle','icon',`${disabled} aria-pressed="${!!state.shuffle}"`)}
    ${button('skip-back',tr('Titre précédent'),'previous','icon',disabled)}
    ${playButton(track,'play',disabled)}
    ${button('skip-forward',tr('Titre suivant'),'next','icon',disabled)}
    ${button(state.repeat==='one'?'repeat-1':'repeat',tr(repeatLabels[state.repeat] || repeatLabels.off),'repeat','icon',`${disabled} aria-pressed="${['one','list'].includes(state.repeat)}"`)}
    ${button('infinity',tr('Autoplay · Continuer quand la file est vide'),'autoplay','icon',`${disabled} aria-pressed="${!!state.radio}"`)}
    ${copyLink?`<span class="transport-copy-actions">${copyLink}<span class="transport-copy-divider" aria-hidden="true"></span>${copyTrackLink(track,'icon','current')}${studioFavoriteButton(track)}</span>`:studioFavoriteButton(track)}
    ${state.radio && location==='player' && view==='studio'?`<span class="player-autoplay-status">${tr('Autoplay activé')}</span>`:''}
  </div>`;
}
const compactPlayerKey=()=>`air-compact-player-${state.user.id}${view==='streaming'?'-streaming':''}`;
let studioTopPlayerExpanded=false;
function studioTopPlayerStrip() {
  const artist=state.current?.artist || labText('Aucun artiste en cours','No artist playing');
  return `<button type="button" class="studio-top-player-toggle" data-action="toggle-studio-top-player"
      ${studioTopPlayerExpanded?'hidden':''} aria-expanded="false" aria-controls="studio-top-player-content" title="${esc(labText('Déplier le lecteur du haut','Expand the upper player'))}">
      <span>${esc(artist)}</span>${icon('chevron-down')}
    </button>`;
}
function studioTopPlayer() {
  return narrowSidebar.matches
    ? `<div id="studio-top-player-content" ${studioTopPlayerExpanded?'':'hidden'}>${hero(true)}</div>`
    : hero();
}
function toggleStudioTopPlayer() {
  const panel=document.getElementById('studio-top-player-content');
  const strip=app.querySelector('.studio-top-player-toggle');
  if (!strip || !panel) return;
  studioTopPlayerExpanded=!studioTopPlayerExpanded;
  panel.hidden=!studioTopPlayerExpanded;
  strip.hidden=studioTopPlayerExpanded;
  const next=studioTopPlayerExpanded ? panel.querySelector('.hero-size-toggle') : strip;
  next?.focus({preventScroll:!studioTopPlayerExpanded});
}
function hero(forceFull=false) {
  const t = state.current;
  const compact=!forceFull && localStorage.getItem(compactPlayerKey())==='true';
  const label=tr(compact?'Agrandir le cadre de lecture':'Réduire le cadre de lecture');
  return `<section class="hero${compact?' hero-compact':''}">
    ${forceFull?button('chevron-up',labText('Réduire le lecteur du haut','Collapse the upper player'),'toggle-studio-top-player','icon hero-size-toggle','aria-expanded="true" aria-controls="studio-top-player-content"'):
      button(compact?'chevron-down':'chevron-up',label,'toggle-compact-player','icon hero-size-toggle',`aria-expanded="${!compact}" aria-controls="hero-content"`)}
    ${artworkImage(t,'class="hero-art" hidden')}
    <div class="hero-content" id="hero-content">
    ${state.radio?`<div class="autoplay-status">${icon('infinity')} <span>${tr('Autoplay activé')}</span></div>`:''}
    <div class="hero-kicker">${icon('audio-lines')}${state.playing?tr('EN COURS DE LECTURE'):tr('TITRE PROGRAMMÉ')}</div>
    <div class="hero-title-line"><h2 title="${esc(t?.title)}">${esc(t?.title||tr('Aucun titre'))}</h2>${compact?playbackControls(t,'hero'):''}</div><p>${trackPlatformBadge(t)}${esc(t?.artist||tr('Ajoutez un morceau pour lancer la lecture.'))}</p>
    ${t?`<span class="tag hero-genre">${esc(t.genre)}</span>
    ${isYouTube(t)&&operator()?`<div class="actions">${button('external-link',tr('Afficher la vidéo'),'show-youtube','ghost')}</div>`:''}
    ${t.video || sunoEmbedUrl(t)?'':`<div class="hero-progress">
      ${seekControl('hero-duration',tr('Position dans le morceau en cours'),t)}
      <div><time id="hero-elapsed">0:00</time><time>${fmt(t.duration)}</time></div>
    </div>`}`:''}
    ${compact?'':playbackControls(t,'hero')}
    </div>
    <div class="equalizer ${state.playing?'playing':''}" aria-hidden="true">${[8,14,20,11,17,7].map((h,i)=>`<span style="--h:${h}px;--d:-${i*.13}s"></span>`).join('')}</div>
    </section>`;
}
function playNow(track,scope,label=tr('Jouer maintenant'),cls='mini play-track',list=playlistChoice) {
  return operator() && !track.banned?button('play',track.video?`${label} · ${tr('Vidéo')} ${track.video.provider}`:label,'play-now',cls,
    `data-id="${esc(scope==='history' ? (track.playId || track.id) : track.id)}" data-scope="${scope}" data-list="${esc(scope==='saved'?list:'')}"`):'';
}
function queuePlaylist(compact=false) {
  const active=state.activeStreamChannel || '';
  const {channelId,canLoad,lists}=streamSelectionOptions();
  const playlist=canLoad && (lists.some(list=>list.id===streamPlaylistChoice) ||
    (channelId==='' && streamPlaylistChoice==='library')) ? streamPlaylistChoice : '';
  return `<div class="queue-playlist form">
    ${state.streamChannels?.length?`<select id="${compact?'mobile-':''}queue-channel-choice" aria-label="${tr('Canal de diffusion')}">
      <option value="" ${!channelId?'selected':''}>${tr('Régie personnelle')}</option>${streamChannelOptions(channelId)}
    </select>`:''}
    ${canLoad&&(lists.length||!channelId)?`<select id="${compact?'mobile-':''}queue-playlist-choice" aria-label="${tr('Playlist à charger')}">
      <option value="" ${!playlist?'selected':''}>${tr('Choisir une playlist')}</option>
      ${channelId?'':`<option value="library" ${playlist==='library'?'selected':''}>${tr('Bibliothèque')}</option>`}
      ${lists.map(list=>`<option value="${esc(list.id)}" ${list.id===playlist?'selected':''}>${esc(list.name)}</option>`).join('')}
    </select>`:''}
    ${button('check',tr('Appliquer la sélection'),'load-playlist-dialog','ghost',`aria-haspopup="dialog" ${channelId!==active||playlist?'':'disabled'}`)}
  </div>`;
}
function queueMoveButtons(track,index,count=state.queue.length,scope='') {
  const data=`data-id="${esc(track.id)}"`;
  return button('chevron-up',tr('Monter'),scope+'up','icon',data+(index===0?' disabled':''))+
    button('chevron-down',tr('Descendre'),scope+'down','icon',data+(index===count-1?' disabled':''));
}
const expandQueueButton=()=>button('maximize-2',tr('Agrandir la file d’attente'),'expand-queue','icon','aria-haspopup="dialog"');
function studioDisplayPicker() {
  const [symbol,label]=studioLayouts[studioLayout];
  return button(symbol,tr('Affichage général')+' · '+tr(label),'studio-layout');
}
function frameLayoutButton(id) {
  const cards=frameUsesCards(id);
  const title=tr(cards?'Afficher en liste':'Afficher en cartes')+' · '+frameLayoutLabel(id);
  return button(cards?'list':'layout-grid',title,'frame-layout','mini',`data-id="${id}" aria-pressed="${cards}"`);
}
function refreshDialogLayout(dialog,id) {
  const current=dialog.querySelector('[data-action="frame-layout"]');
  if (!current || current.getAttribute('aria-pressed')===String(frameUsesCards(id))) return;
  const focused=current===document.activeElement;
  current.outerHTML=frameLayoutButton(id);
  if (focused) dialog.querySelector('[data-action="frame-layout"]')?.focus({preventScroll:true});
  icons();
}
function studioTile(track,actions,{attributes='',status='',details='',recent=false}={}) {
  return `<article class="explore-tile studio-track-card${recent?' studio-track-recent':''}" ${attributes}>
    <div class="explore-card studio-card-copy">
      ${cover(track)}${status}
      ${track.duration?`<span class="tag studio-card-duration">${fmt(track.duration)}</span>`:''}
      <strong title="${esc(track.title)}">${esc(track.title)}</strong><small>${esc(track.artist)}</small>
      ${playStats(track,false)}
    </div>
    <div class="actions explore-card-actions">${actions}${listSource(track)}</div>${details}
  </article>`;
}
function studioCardGrid(id,label,cards,empty) {
  return cards?`<div class="studio-card-grid track-card-flow" id="${id}" data-studio-card-scroll tabindex="0" role="region" aria-label="${tr(label)}">${cards}</div>`:
    `<p class="empty">${tr(empty)}</p>`;
}
function queueRows(floating=false) {
  const query=floating ? '' : queueQuery;
  const tracks=floating && view==='streaming' ? streamingTracks() : state.queue;
  const list=[...tracks.entries()].filter(([,track])=>matches(track.title+' '+track.artist,query));
  const empty=tracks.length?'Aucun titre correspondant.':'Aucun titre en attente.';
  const rowActions=(track,index,cards)=>{
    if (!operator()) return '';
    if (index>=state.queue.length) return playNow(track,'upcoming');
    return playNow(track,'queue')+(cards?'':queueMoveButtons(track,index))+
      button('x',tr('Retirer de la file'),'remove',cards?'mini':'icon',`data-id="${esc(track.id)}"`);
  };
  if (frameUsesCards(queueFrame(floating))) {
    const cards=list.map(([index,track])=>{
      const actions=rowActions(track,index,true);
      return studioTile(track,actions,{
        attributes:index<state.queue.length?`data-track="${esc(track.id)}" ${operator()?'draggable="true"':''}`:'',
        status:`<span class="counter studio-card-position">#${index+1}</span>`,
        recent:wasRecent(track)
      });
    }).join('');
    return studioCardGrid(floating?'floating-queue-cards':'studio-queue-cards','File d’attente',cards,empty);
  }
  const touchTools=!floating || view!=='streaming';
  const rows = list.map(([i,t])=>{
    const queued=i<state.queue.length;
    const draggable=queued && operator();
    return `<div class="track${wasRecent(t)?' recent-queue-track':''}" ${queued?`data-track="${esc(t.id)}"`:''} ${draggable?'draggable="true"':''}>
      <span class="grip" title="${draggable?tr('Glisser pour déplacer'):''}">${draggable?icon('grip-vertical'):i+1}</span>${trackInfo(t)}<span class="genre">${esc(t.genre)}</span><span class="time">${t.video && !t.duration?'—':fmt(t.duration)}</span>
      <div class="actions ${touchTools?'queue-row-wide':''}">${rowActions(t,i,false)}${listSource(t)}</div>
      ${!touchTools?'':`<div class="actions queue-row-touch">${playNow(t,'queue')}${button('ellipsis',labText('Actions du titre','Track actions')+' · '+t.title,'mobile-queue-track','icon',`data-id="${esc(t.id)}" aria-haspopup="dialog"`)}</div>`}</div>`;
  }).join('');
  return `<div class="queue-head"><span>#</span><span>${tr('TITRE')}</span><span>GENRE</span><span>${tr('DURÉE')}</span><span></span></div>
    ${rows||`<p class="empty">${tr(empty)}</p>`}`;
}
function queue() {
  const count=state.queue.length;
  const inStudio=view==='studio';
  const autocomplete=inStudio || view==='simple';
  const searchLabel=tr('Titre ou artiste');
  const suggestions=autocomplete?`<datalist id="queue-query-suggestions">${historyOptions(
    [...new Set(state.queue.flatMap(track=>[track.title,track.artist]).map(value=>value?.trim()).filter(Boolean))]
      .sort((a,b)=>a.localeCompare(b,locale()))
  )}</datalist>`:'';
  const search=`<input type="search" id="queue-query" aria-label="${esc(searchLabel)}" placeholder="${esc(searchLabel)}"
    aria-controls="queue-list" ${autocomplete?'list="queue-query-suggestions" autocomplete="off"':''} value="${esc(queueQuery)}">${suggestions}`;
  return panel(tr('File d’attente'),'list-music',`<div id="queue-list">${queueRows()}</div>
    ${operator()&&count?`<div class="panel-foot queue-drag-hint">${icon('grip-vertical')} ${tr('Glissez les titres pour modifier leur ordre')}</div>`:''}`,
    `<div class="actions queue-actions queue-wide-actions${inStudio?'':' queue-inline-actions'}">${search}${inStudio?queuePlaylist():''}<span class="counter">${inStudio?titleCount(count):`<span class="queue-inline-count-full">${titleCount(count)}</span><span class="queue-inline-count-short" aria-hidden="true">${count}</span>`}</span>${operator()&&count&&!state.activeStreamChannel?button('save',tr('Sauvegarder la file'),'save-playlist-dialog',inStudio?'icon':'ghost'):''}${frameLayoutButton(queueFrame(false))}${expandQueueButton()}</div>
    <div class="queue-touch-actions" role="group" aria-label="${labText('Outils de la file','Queue tools')}">
      <span class="counter" aria-label="${esc(titleCount(count))}">${count}</span>
      ${button('search',labText('Rechercher dans la file','Search the queue'),'mobile-queue-search','icon',`aria-haspopup="dialog" aria-pressed="${!!queueQuery.trim()}"`)}
      ${button('sliders-horizontal',labText('Options de la file','Queue options'),'mobile-queue-options','icon','aria-haspopup="dialog"')}
    </div>`,'queue');
}
function updateQueueSearch(value) {
  queueQuery=value;
  const list=document.getElementById('queue-list');
  if (list) list.innerHTML=queueRows();
  const wide=document.getElementById('queue-query');
  if (wide&&wide.value!==value) wide.value=value;
  app.querySelector('[data-action="mobile-queue-search"]')?.setAttribute('aria-pressed',String(!!value.trim()));
  const count=dialog.querySelector('[data-mobile-queue-results]');
  if (count) count.textContent=titleCount(state.queue.filter(track=>matches(track.title+' '+track.artist,value)).length);
  icons();
}
function mobileQueueSearch() {
  const title=labText('Rechercher dans la file','Search the queue');
  modal(title,`<label>${tr('Titre ou artiste')}<input type="search" id="mobile-queue-query" value="${esc(queueQuery)}" autofocus autocomplete="off"></label>
    <p class="muted" data-mobile-queue-results role="status"></p><div class="modal-actions">
    ${button('x',labText('Effacer la recherche','Clear search'),'mobile-queue-clear','ghost')}
    <button type="submit" class="btn">${labText('Voir les résultats','See results')}</button></div>`,()=>dialog.close());
  updateQueueSearch(queueQuery);
}
function mobileQueueOptions() {
  const cards=frameUsesCards(queueFrame(false));
  const controls=(ic,label,act,attrs='')=>button(ic,label,act,'ghost',attrs);
  modal(labText('Options de la file','Queue options'),`<div class="mobile-queue-options-grid">
    ${view==='studio'?`<p class="muted">${labText('Changer de canal ou charger une playlist','Switch channel or load a playlist')}</p>${queuePlaylist(true)}`:''}
    <div class="mobile-queue-layout" role="group" aria-label="${labText('Affichage','Display')}">
      ${controls('list',tr('Liste'),'mobile-queue-layout',`data-id="list" aria-pressed="${!cards}"`)}
      ${controls('layout-grid',tr('Cartes'),'mobile-queue-layout',`data-id="cards" aria-pressed="${cards}"`)}
    </div>
    ${operator()&&state.queue.length&&!state.activeStreamChannel?controls('save',tr('Sauvegarder la file'),'save-playlist-dialog'):''}
    ${controls('maximize-2',tr('Agrandir la file d’attente'),'expand-queue')}
  </div><div class="modal-actions">${controls('x',tr('Fermer'),'close')}</div>`,()=>{});
}
function mobileQueueTrack(id) {
  const index=state.queue.findIndex(track=>track.id===id);
  if(index<0)return;
  const track=state.queue[index];
  const actions=(operator()?queueMoveButtons(track,index)+button('x',tr('Retirer de la file'),'remove','icon',`data-id="${esc(id)}"`):'')+listSource(track);
  modal(esc(track.title),`<div class="mobile-queue-track-grid">${actions||`<p class="muted">${labText('Aucune action disponible.','No actions available.')}</p>`}</div>
    <div class="modal-actions">${button('x',tr('Fermer'),'close','ghost')}</div>`,()=>{});
}
function refreshQueueDialog() {
  if (!queueDialog.open) return;
  refreshDialogLayout(queueDialog,queueFrame(true));
  const list=queueDialog.querySelector('#floating-queue-list');
  const top=list.scrollTop;
  const focused=document.activeElement;
  const focusedRow=focused?.closest('[data-track]');
  list.innerHTML=queueRows(true);
  queueDialog.querySelector('.counter').textContent=titleCount((view==='streaming'?streamingTracks():state.queue).length);
  list.scrollTop=top;
  if (focusedRow && !focused.isConnected) {
    const row=[...list.querySelectorAll('[data-track]')].find(item=>item.dataset.track===focusedRow.dataset.track);
    const buttons=[...(row?.querySelectorAll('button:not(:disabled)')||[])];
    (buttons.find(item=>item.dataset.action===focused.dataset.action) || buttons[0] || list).focus({preventScroll:true});
  }
}
function openQueueDialog() {
  const title=view==='streaming'?'À suivre':'File d’attente';
  queueDialog.innerHTML=`<header class="expanded-proposals-header">
    <h2 id="queue-dialog-title">${tr(title)}</h2>
    <div class="actions"><span class="counter"></span>${frameLayoutButton(queueFrame(true))}${button('x',tr('Fermer'),'close','icon','autofocus')}</div>
  </header>
  <div id="floating-queue-list" role="region" aria-labelledby="queue-dialog-title" tabindex="0" ${view==='streaming'?'':'data-touch-queue'}></div>`;
  queueDialog.showModal();
  refreshQueueDialog();
  icons();
}
const visibleProposals = 4;
function proposalList(id,label,rows,count,full=false) {
  const limited=!full && count>visibleProposals;
  return `<div id="${id}" class="proposal-list" ${limited?'data-scroll-proposals':''} ${full||limited?`tabindex="0" role="region" aria-label="${esc(label)}"`:''}>${rows}</div>`;
}
function fitProposalList(list) {
  if (list.closest('[hidden]') || list.children.length<visibleProposals) return;
  const rows=[...list.children].slice(0,visibleProposals).map(row=>row.getBoundingClientRect());
  const {paddingTop,paddingBottom}=getComputedStyle(list);
  const height=Math.max(...rows.map(row=>row.bottom))-rows[0].top+parseFloat(paddingTop)+parseFloat(paddingBottom);
  list.style.maxHeight=`${Math.ceil(height)}px`;
}
const proposalResize = new ResizeObserver(entries=>{
  const lists=new Set(entries.map(entry=>entry.target.parentElement));
  for (const list of lists) if (list?.isConnected) fitProposalList(list);
});
function proposalRow(track,actions,queued,background,scope) {
  const sources=banButton(track)+listSource(track);
  const toolsId=`tools-${scope}-${esc(track.id)}`;
  const toolsLabel=labText('Outils du titre','Track tools');
  const onQueue=queued.has(trackKey(track));
  const queueLabel=tr('Déjà en file d’attente');
  return `<div class="track proposal-song ${background}">
    <div class="proposal-song-info">${trackInfo(track)}
      ${onQueue?`<span class="proposal-queued-mark" role="img" aria-label="${esc(queueLabel)}" title="${esc(queueLabel)}">${icon('list-checks')}</span>`:''}
      <span class="genre proposal-song-genre">${esc(track.genre||'')}</span>
      <span class="time proposal-song-time">${track.duration?fmt(track.duration):'—'}</span></div>
    <div class="actions proposal-song-actions">${actions}${sources?`
      <span class="proposal-source-direct">${sources}</span>
      <button type="button" class="mini proposal-source-trigger" popovertarget="${toolsId}" aria-label="${esc(toolsLabel)}" title="${esc(toolsLabel)}">${icon('ellipsis')}</button>
      <div id="${toolsId}" class="proposal-source-popover" popover role="group" aria-label="${esc(toolsLabel)}">
        <strong>${esc(track.title)}</strong><div class="actions">${sources}</div>
      </div>`:''}</div></div>`;
}
function proposalPlay(track,review) {
  return review ? playNow(review,'proposal',tr('Valider et jouer maintenant')) :
    playNow(track,'suggestion',tr('Jouer maintenant'));
}
const banButton=track=>moderator() && !track.banned ? button('ban',tr('Bannir ce titre'),'ban-track-dialog','mini',`data-id="${esc(track.id)}"`) : '';
function trackBanButton(track) {
  if (!moderator()) return '';
  if (!track.banned) return banButton(track);
  const entry=state.bans.find(item=>!item.revokedAt && item.scope!=='artist' && item.identity===trackKey(track));
  return entry?button('unlock',tr('Lever le bannissement'),'unban-track','mini',`data-id="${esc(entry.id)}"`):'';
}
function historyReplay(track) {
  return track.banned?`<span class="tag history-ban-status">${tr('Banni')}</span>`:playNow(track,'history',tr('Rejouer'));
}
const expandProposals=(kind,label)=>button('maximize-2',label,'expand-proposals','mini',`data-id="${kind}" aria-haspopup="dialog"`);
let moderationQuery='';
const matchingPending=()=>state.pending.filter(track=>matches(track.title+' '+track.artist,moderationQuery));
const moderationCount=count=>moderationQuery.trim()?count+'/'+state.pending.length:String(state.pending.length);
const clearModerationSearch=()=>tr('Effacez la recherche pour tout valider.');
function pendingResults(full,expanded,tracks) {
  const cards=frameUsesCards(proposalFrame('moderation',expanded));
  const queued=queuedKeys();
  const rows=tracks.map(t=>{
    const inQueue=queued.has(trackKey(t));
    const replay=!!t.stat?.lastPlayed;
    const keepIcon=inQueue?'list-checks':replay?'rotate-ccw':'list-plus';
    const keepLabel=inQueue?tr('Valider et garder la place'):replay?tr('Valider et remettre en file'):tr('Valider et ajouter en fin de file');
    const data=`data-id="${esc(t.id)}"`;
    const actions=proposalPlay(t,t)+
      button('arrow-up-to-line',tr('Valider et prioriser'),'approve','mini approve',data)+
      button(keepIcon,keepLabel,'approve-keep','mini',data)+
      button('x',tr('Refuser la proposition'),'reject','mini',data);
    const background=proposalBackground(t,queued);
    if (cards) return studioTile(t,actions+banButton(t),{attributes:`data-proposal-status="${background}"`,details:queueNotice(t,queued)});
    return proposalRow(t,actions,queued,background,expanded?'expanded-moderation':'moderation');
  }).join('');
  const title='Propositions à modérer', empty=full && state.pending.length?'Aucun titre correspondant.':'Aucune proposition à modérer.';
  return cards ? studioCardGrid(expanded?'expanded-moderation':'moderation-proposals',title,rows,empty) :
    rows?proposalList(expanded?'expanded-moderation':'moderation-proposals',tr(title),rows,tracks.length,full):`<p class="empty">${tr(empty)}</p>`;
}
function updateModerationSearch(value) {
  moderationQuery=value;
  const tracks=matchingPending();
  document.getElementById('moderation-results').innerHTML=pendingResults(true,false,tracks);
  const controls=app.querySelector('.moderation-inline-actions');
  controls.querySelector('.pending-count').textContent=moderationCount(tracks.length);
  const approval=controls.querySelector('[data-action="approve-all"]');
  approval.disabled=!state.pending.length || !!moderationQuery.trim() || approval.hasAttribute('aria-busy');
  approval.title=moderationQuery.trim()?clearModerationSearch():tr('Tout valider');
  icons();
}
function pending(full=false,expanded=false) {
  const tracks=full?matchingPending():state.pending;
  const results=pendingResults(full,expanded,tracks);
  const list=full?`<div id="moderation-results">${results}</div>`:results;
  const label=esc(tr('Titre ou artiste'));
  const search=full?`<input type="search" id="moderation-query" aria-label="${label}" placeholder="${label}"
    aria-controls="moderation-results" value="${esc(moderationQuery)}">`:'';
  const unavailable=!state.pending.length || !!moderationQuery.trim();
  const link=full?'':`<button type="button" class="link-btn" data-view="moderation" ${studioShortcutMarkup('moderation','panel')}>${tr('Ouvrir les soumissions')} ${icon(view==='studio'?'maximize-2':'arrow-right')}</button>`;
  return panel(tr('Propositions'),'shield-check',list+link,`<div class="actions moderation-panel-actions${full?' moderation-inline-actions':''}">${search}<span class="counter pending-count"${full?' role="status"':''}>${full?moderationCount(tracks.length):state.pending.length}</span>${full?button('list-checks',tr('Tout valider'),'approve-all','ghost',unavailable?'disabled':''):''}${expanded?'':frameLayoutButton(proposalFrame('moderation',false))+expandProposals('moderation',tr('Agrandir les propositions à modérer'))}</div>`,full?'':'moderation');
}
let mobilePlayerExpanded=false;
const mobilePlayerToggleLabel=()=>mobilePlayerExpanded
  ? labText('Replier le lecteur','Collapse player') : labText('Déplier le lecteur','Expand player');
function measureMobilePlayer(footer) {
  if (narrowSidebar.matches && footer.hasAttribute('data-mobile-player-open')) {
    document.documentElement.style.setProperty('--lab-actual-player-height',footer.offsetHeight+'px');
  }
}
const mobilePlayerResize=new ResizeObserver(([entry])=>{if (entry) measureMobilePlayer(entry.target);});
function toggleMobilePlayer(control) {
  const footer=control.closest('[data-mobile-player]');
  if (!footer || !narrowSidebar.matches) return;
  mobilePlayerExpanded=!mobilePlayerExpanded;
  footer.toggleAttribute('data-mobile-player-open',mobilePlayerExpanded);
  const volumeControls=footer.querySelector('#studio-volume-controls');
  if (volumeControls) {
    if (mobilePlayerExpanded) volumeControls.hidePopover?.();
    if (mobilePlayerExpanded) volumeControls.removeAttribute('popover');
    else volumeControls.setAttribute('popover','auto');
  }
  measureMobilePlayer(footer);
  control.setAttribute('aria-expanded',String(mobilePlayerExpanded));
  control.setAttribute('aria-label',mobilePlayerToggleLabel());
  control.title=mobilePlayerToggleLabel();
}
function playerVolumeIcons(controls) {
  const mute=controls.querySelector('[data-action="mute"]');
  const label=muted?tr('Réactiver le son local'):tr('Couper le son local');
  mute.title=label;
  mute.setAttribute('aria-label',label);
  mute.innerHTML=icon(muted?'volume-x':'volume-2');
  const trigger=controls.parentElement.querySelector('.mobile-player-volume-toggle');
  trigger.innerHTML=icon(muted || volume===0?'volume-x':'volume-2');
  icons();
}
function player(inactive=false,collapsible=false) {
  const t = state.current;
  const volumeLabel=labText('Régler le volume','Adjust volume');
  const compactVolume=collapsible && narrowSidebar.matches && !mobilePlayerExpanded;
  const link = trackPlatformBadge(t,'icon link-icon') || (t?.url ? `<a class="icon link-icon" href="${esc(t.url)}" target="_blank" rel="noopener noreferrer" aria-label="${tr('Ouvrir sur')} ${t.video?.provider||'Suno'}" title="${tr('Ouvrir sur')} ${t.video?.provider||'Suno'}">${icon('external-link')}</a>` : '');
  return `<footer class="player" aria-label="${tr('Lecteur du studio')}"${inactive?' inert':''}${collapsible?` data-mobile-player ${mobilePlayerExpanded?'data-mobile-player-open':''}`:''}>
    ${trackInfo(t,true,'studio-player-track')}
    <div class="player-center">${playbackControls(t,'player')}<div id="studio-player-details">${t?.video?`<div class="video-transport">${isYouTube(t)&&operator()?button('external-link',tr('Afficher la vidéo'),'show-youtube','ghost'):`<span class="muted">${tr('Lecteur')} ${t.video.provider} ${tr('en fenêtre')}</span>`}</div>`:`<div class="progress"><time id="elapsed">0:00</time>${seekControl('seek',tr('Position de lecture'),t)}<time>${fmt(t?.duration||0)}</time></div>`}</div></div>
    <div class="volume" id="studio-player-volume">${t?.video?'':`
      ${collapsible?`<button type="button" class="icon mobile-player-volume-toggle" popovertarget="studio-volume-controls" aria-label="${esc(volumeLabel)}" title="${esc(volumeLabel)}">${icon(muted || volume===0?'volume-x':'volume-2')}</button>`:''}
      <div id="studio-volume-controls" class="studio-volume-controls"${compactVolume?' popover="auto"':''}>
        ${button(muted?'volume-x':'volume-2',muted?tr('Réactiver le son local'):tr('Couper le son local'),'mute')}
        <input id="volume" aria-label="${tr('Volume de cet onglet')}" type="range" min="0" max="100" value="${volume}" style="--fill:${volume}%">
        ${collapsible?`<span class="mobile-volume-value" aria-hidden="true">${volume}%</span>`:''}
      </div><span class="divider"></span>`}
    ${collapsible && isYouTube(t) && operator()?button('external-link',tr('Afficher la vidéo'),'show-youtube','icon mobile-player-video'):''}${previewButton(t)}${link}</div>
    ${collapsible?`<button type="button" class="mobile-player-toggle" data-action="toggle-mobile-player"
      aria-expanded="${mobilePlayerExpanded}" aria-controls="studio-player-track studio-player-details studio-player-volume"
      aria-label="${esc(mobilePlayerToggleLabel())}" title="${esc(mobilePlayerToggleLabel())}">
      ${icon('audio-lines')}<span class="mobile-player-current">${esc(t?.title || labText('Lecteur','Player'))}</span>${icon('chevron-up','mobile-player-chevron')}
    </button>`:''}</footer>`;
}
const sixHours = 6*60*60*1000;
const historyRecentAge = 24*60*60*1000;
const dayFormat = localized(Intl.DateTimeFormat,{dateStyle:'full'});
const clockFormat = localized(Intl.DateTimeFormat,{hour:'2-digit',minute:'2-digit'});
const dateTimeFormat = localized(Intl.DateTimeFormat,{dateStyle:'medium',timeStyle:'short'});
const passTimeFormat = localized(Intl.DateTimeFormat,{dateStyle:'short',timeStyle:'medium'});
const fold = value => String(value||'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().trim();
const matches = (value,query) => fold(query).split(/\s+/).every(word=>fold(value).includes(word));
const trackKey = track => track.trackKey || track.url || track.src;
const queuedKeys = () => new Set(state.queue.map(trackKey));
const queueNotice = (track,queued=queuedKeys()) => queued.has(trackKey(track)) ?
  `<span class="queue-notice">${tr('Déjà en file d’attente')}</span>` : '';
function catalogTracks() {
  const data = new Map();
  for (const track of [state.current,...state.queue,...state.library,...state.playlists.flatMap(list=>list.tracks),...state.history,...(state.simpleSuggestions||[])]) {
    if (!track) continue;
    const id=trackKey(track);
    if (!data.has(id) || (!data.get(id).src && track.src)) data.set(id,track);
  }
  return [...data.values()];
}
const wasRecent = (track,now=Date.now()) => !!track.stat?.lastPlayed && now-track.stat.lastPlayed<sixHours;
function suggestionActions(track,queued,pendingByTrack) {
  if (!operator()) return '';
  const identity=trackKey(track);
  const review=pendingByTrack.get(identity);
  const priority=review ? button('arrow-up-to-line',tr('Valider et prioriser'),'approve','mini approve',`data-id="${esc(review.id)}"`) :
    button('arrow-up-to-line',tr('Prioriser dans la file'),'prioritize-catalog','mini approve',`data-id="${esc(track.id)}"`);
  if (queued.has(identity)) return priority;
  const replay=!!track.stat?.lastPlayed;
  return priority+button(replay?'rotate-ccw':'plus',replay?tr('Remettre en file d’attente'):tr('Ajouter à la file'),
    'enqueue-catalog','mini',`data-id="${esc(track.id)}"`);
}
function proposalBackground(track,queued,highlightUnplayedQueue=true) {
  const played=!!(track.stat?.lastPlayed || track.stat?.count);
  if ((played || highlightUnplayedQueue) && queued.has(trackKey(track))) return 'queued-proposal';
  return played ? 'played-proposal' : '';
}
function rankedBroadcastSuggestions(catalog,history,now) {
  const historyByTrack=new Map();
  for (const pass of history) {
    const key=trackKey(pass);
    const stat=historyByTrack.get(key) || {count:0,last:0};
    stat.count++;
    stat.last=Math.max(stat.last,pass.playedAt||0);
    historyByTrack.set(key,stat);
  }
  const artists=new Map();
  const candidates=catalog.map(track=>{
    const historyStat=historyByTrack.get(trackKey(track));
    const last=Math.max(track.stat?.lastPlayed||0,historyStat?.last||0);
    const plays=Math.max(track.stat?.count||0,historyStat?.count||0,Number(!!last));
    const artist=artistIdentity(track.artist);
    if (artist && plays) {
      const previous=artists.get(artist) || {titles:0,plays:0};
      previous.titles++;
      previous.plays+=plays;
      artists.set(artist,previous);
    }
    return {track,last,plays,artist};
  }).filter(({track,last})=>!track.banned && (!last || now-last>=sixHours));
  const emptyArtist={titles:0,plays:0};
  const language=locale();
  return candidates.sort((a,b)=>{
    const first=artists.get(a.artist)||emptyArtist;
    const second=artists.get(b.artist)||emptyArtist;
    const debutA=!!a.artist && !first.plays;
    const debutB=!!b.artist && !second.plays;
    return Number(!!a.plays)-Number(!!b.plays) ||
      Number(debutB)-Number(debutA) ||
      a.plays-b.plays ||
      first.titles-second.titles ||
      first.plays-second.plays ||
      a.last-b.last ||
      a.track.title.localeCompare(b.track.title,language);
  }).map(({track})=>track);
}
function suggestionTracks(recent) {
  const catalog=catalogTracks();
  if (!recent) return rankedBroadcastSuggestions(catalog,state.history,Date.now());
  const resubmissions=new Set(state.recentResubmissionKeys);
  return catalog.filter(track=>!track.banned && resubmissions.has(trackKey(track)))
    .sort((a,b)=>(b.stat?.lastPlayed||0)-(a.stat?.lastPlayed||0) || a.title.localeCompare(b.title,locale()));
}
function suggestionResults(recent,expanded,tracks) {
  const cards=frameUsesCards(proposalFrame(recent?'recent':'broadcast',expanded));
  const queued=queuedKeys();
  const pendingByTrack=new Map(state.pending.map(track=>[trackKey(track),track]));
  const title=recent?'Déjà jouées il y a moins de 6 heures':'Propositions de diffusion';
  const empty=recent?'Aucun titre joué récemment n’a été soumis à nouveau.':
    broadcastQuery.trim()?'Aucun titre correspondant.':'Aucun titre à proposer pour le moment.';
  const id=recent?(expanded?'expanded-recent':'recent-proposals'):expanded?'expanded-broadcast':'broadcast-proposals';
  const row=track=>{
    const actions=proposalPlay(track,pendingByTrack.get(trackKey(track)))+suggestionActions(track,queued,pendingByTrack);
    const background=recent?'':proposalBackground(track,queued,false);
    if (cards) return studioTile(track,actions+banButton(track),{attributes:`data-proposal-status="${background}"`,details:queueNotice(track,queued)});
    return proposalRow(track,actions,queued,background,id);
  };
  if (!tracks.length) return `<p class="empty">${tr(empty)}</p>`;
  if (!recent && artistGrouping.broadcast) {
    const groups=groupByArtist(tracks,track=>track).map(({name,entries})=>{
      const artist=artistIdentity(name);
      const open=broadcastArtistOpen.get(artist) ?? !!broadcastQuery.trim();
      const rows=entries.map(row).join('');
      return `<details class="artist-result-group broadcast-artist-group" data-broadcast-artist="${esc(artist)}" ${open?'open':''}>
        <summary>${icon('chevron-down','broadcast-artist-chevron')}<strong>${esc(name)}</strong>
          <span class="counter">${titleCount(entries.length)}</span>
        </summary>
        ${cards?`<div class="studio-card-grid track-card-flow">${rows}</div>`:rows}
      </details>`;
    }).join('');
    return `<div class="broadcast-artist-results" id="${id}" data-studio-card-scroll tabindex="0" role="region" aria-label="${tr(title)}">
      <div class="artist-result-groups">${groups}</div>
    </div>`;
  }
  const rows=tracks.map(row).join('');
  if (cards) return studioCardGrid(id,title,rows,empty);
  if (recent && !expanded) return `<div class="suggestion-list">${rows}</div>`;
  return proposalList(id,tr(title),rows,tracks.length,expanded);
}
const filterBroadcastSuggestions=tracks=>tracks.filter(track=>matches(track.title+' '+track.artist,broadcastQuery));
function suggestions(recent,expanded=false) {
  const layout=recent?'recent':'broadcast';
  const all=suggestionTracks(recent);
  const tracks=recent?all:filterBroadcastSuggestions(all);
  const title=recent?tr('Déjà jouées il y a moins de 6 heures'):tr('Propositions de diffusion');
  const results=suggestionResults(recent,expanded,tracks);
  const searchId=expanded?'expanded-broadcast-query':'broadcast-query';
  const content=recent?results:`
    <div class="form broadcast-suggestion-tools">
      <input type="search" id="${searchId}" data-broadcast-query list="${searchId}-suggestions"
        aria-label="${tr('Titre ou artiste')}" placeholder="${tr('Titre ou artiste')}" autocomplete="off" value="${esc(broadcastQuery)}">
      <datalist id="${searchId}-suggestions">${historyOptions([...new Set(all.flatMap(track=>[track.title,track.artist]).filter(Boolean))]
        .sort((a,b)=>a.localeCompare(b,locale())))}</datalist>
      ${groupArtistsButton('broadcast')}
    </div>
    <div class="broadcast-suggestion-results" data-expanded="${expanded}">${results}</div>`;
  const expandLabel=recent?'Agrandir les titres joués récemment':'Agrandir les propositions de diffusion';
  return panel(title,recent?'clock-3':'sparkles',content,`<div class="actions"><span class="counter" ${recent?'':'data-broadcast-count'}>${tracks.length}</span>${expanded?'':frameLayoutButton(layout)+expandProposals(layout,tr(expandLabel))}</div>`,expanded?'':recent?'recent':'broadcast');
}
function refreshBroadcastSearch(source) {
  const tracks=filterBroadcastSuggestions(suggestionTracks(false));
  for (const field of document.querySelectorAll('[data-broadcast-query]')) {
    if (field!==source) field.value=broadcastQuery;
    const panel=field.closest('.panel');
    const results=panel.querySelector('.broadcast-suggestion-results');
    const prior=results.querySelector('[data-scroll-proposals]');
    if (prior) for (const row of [...prior.children].slice(0,visibleProposals)) proposalResize.unobserve(row);
    results.innerHTML=suggestionResults(false,results.dataset.expanded==='true',tracks);
    panel.querySelector('[data-broadcast-count]').textContent=tracks.length;
    const list=results.querySelector('[data-scroll-proposals]');
    if (list) {
      fitProposalList(list);
      for (const row of [...list.children].slice(0,visibleProposals)) proposalResize.observe(row);
    }
  }
  icons();
}
const historyPlaylist = track => track.playlist?.id || (track.playlist===null?'manual':'unknown');
function historyPlaylistName(track) {
  return track.playlist?.id==='library' ? tr('Bibliothèque') : track.playlist?.name || (track.playlist===null?tr('Hors playlist'):tr('Playlist non renseignée'));
}
function dateKey(timestamp) {
  if (!timestamp) return '';
  const date=new Date(timestamp);
  return [date.getFullYear(),date.getMonth()+1,date.getDate()].map(part=>String(part).padStart(2,'0')).join('-');
}
const explorationFilters={artist:'',playlist:'',date:'',query:''};
let explorationSelection='';
const explorationPageSize=100;
let explorationMonth;
const explorationMonthFormat=localized(Intl.DateTimeFormat,{month:'long',year:'numeric'});
const explorationWeekdayFormat=localized(Intl.DateTimeFormat,{weekday:'short'});

function showExplorationCalendar() {
  const counts=new Map();
  for (const track of state.history) {
    const day=dateKey(track.playedAt);
    if (day) counts.set(day,(counts.get(day)||0)+1);
  }
  if (!dialog.open) {
    const date=explorationFilters.date;
    const initial=date ? new Date(date+'T12:00:00') : new Date();
    explorationMonth=new Date(initial.getFullYear(),initial.getMonth(),1,12);
  }
  const year=explorationMonth.getFullYear();
  const month=explorationMonth.getMonth();
  const weekStart=locale()==='en'?0:1;
  const offset=(explorationMonth.getDay()-weekStart+7)%7;
  const days=new Date(year,month+1,0).getDate();
  const focused=document.activeElement?.dataset;
  const today=dateKey(Date.now());
  const cells=Array.from({length:offset+days},(_,index)=>{
    if (index<offset) return '<span aria-hidden="true"></span>';
    const day=index-offset+1;
    const value=new Date(year,month,day,12).getTime();
    const id=dateKey(value);
    const count=counts.get(id)||0;
    const label=dayFormat.format(value)+(count?' · '+count+' '+tr(count===1?'passage':'passages'):'');
    return `<button type="button" class="explore-calendar-day ${count?'has-plays':''}" data-action="exploration-calendar-day" data-id="${id}" aria-label="${esc(label)}" aria-pressed="${id===explorationFilters.date}" ${id===today?'aria-current="date"':''} title="${esc(label)}">${day}</button>`;
  }).join('');
  dialog.setAttribute('aria-labelledby','explore-calendar-title');
  dialog.innerHTML=`<div class="portfolio-dialog-header"><h2 id="explore-calendar-title">${tr('Date de lecture')}</h2>${button('x',tr('Fermer'),'close')}</div>
    <div class="explore-calendar-heading">
      ${button('chevron-left',tr('Mois précédent'),'exploration-calendar-month','icon','data-id="-1"')}
      <strong aria-live="polite">${esc(explorationMonthFormat.format(explorationMonth))}</strong>
      ${button('chevron-right',tr('Mois suivant'),'exploration-calendar-month','icon','data-id="1"')}
    </div>
    <div class="explore-calendar-grid">
      ${Array.from({length:7},(_,i)=>`<span class="muted">${explorationWeekdayFormat.format(new Date(2024,0,7+weekStart+i,12))}</span>`).join('')}
      ${cells}
    </div>
    <div class="explore-calendar-footer"><span>${tr('Jour avec des lectures')}</span>
      ${explorationFilters.date?button('x',tr('Effacer la date'),'exploration-calendar-day','ghost','data-id=""'):''}</div>`;
  if (!dialog.open) {
    dialog.showModal();
    (dialog.querySelector('.explore-calendar-day[aria-pressed="true"],.explore-calendar-day[aria-current="date"]') ||
      dialog.querySelector('.explore-calendar-day'))?.focus({preventScroll:true});
  } else if (focused?.action==='exploration-calendar-month') {
    [...dialog.querySelectorAll('[data-action="exploration-calendar-month"]')].find(item=>item.dataset.id===focused.id)?.focus();
  }
  icons();
}
function groupByArtist(entries,trackOf) {
  const groups=new Map();
  for (const entry of entries) {
    const name=trackOf(entry).artist?.trim() || tr('Artiste non renseigné');
    const key=artistIdentity(name);
    if (!groups.has(key)) groups.set(key,{name,entries:[]});
    groups.get(key).entries.push(entry);
  }
  return [...groups.values()].sort((a,b)=>artistOrder.compare(a.name,b.name));
}
function artistSections(groups,renderEntries,{openArtists,openByDefault=false}={}) {
  return `<div class="artist-result-groups">${groups.map(({name,entries})=>{
    const id=artistIdentity(name);
    const open=openArtists?.get(id) ?? openByDefault;
    return `<details class="artist-result-group" ${openArtists?`data-exploration-artist="${esc(id)}"`:''} ${open?'open':''}>
      <summary><strong>${esc(name)}</strong><span class="counter">${titleCount(entries.length)}</span>
        ${icon('chevron-down','artist-result-chevron')}</summary>
      ${renderEntries(entries)}
    </details>`;
  }).join('')}</div>`;
}
const groupArtistsButton=id=>button('users-round',tr('Grouper par artiste'),'group-artists','ghost',
  `data-id="${id}" aria-pressed="${artistGrouping[id]}"`);
function explorationData() {
  const data=exploreCatalog(state,catalogTracks(),explorationFilters,{trackKey,dateKey,historyPlaylist,historyPlaylistName});
  const candidates=data.results;
  const query=explorationFilters.query;
  const matching=query.trim()?candidates.filter(([,entry])=>
    matches(entry.track.title+' '+entry.track.artist,query)):candidates;
  const groups=artistGrouping.exploration?groupByArtist(matching,([,entry])=>entry.track):null;
  return {...data,candidates,results:groups?groups.flatMap(group=>group.entries):matching};
}

function mobileExplorationFilter(symbol,label,action,id,value='') {
  const title=value?`${label} · ${value}`:label;
  return button(symbol,title,action,'icon',
    `data-id="${id}" aria-haspopup="dialog" aria-pressed="${!!value}"`);
}
function showExplorationChoice(field) {
  if (view!=='exploration' || !['artist','playlist'].includes(field)) return;
  const {artists,playlists}=explorationData();
  const isArtist=field==='artist';
  const options=isArtist?artists:[...playlists].map(([id,list])=>[id,list.name]);
  const all=tr(isArtist?'Tous les artistes':'Toutes les playlists');
  const label=tr(isArtist?'Artiste':'Playlist');
  const searchLabel=isArtist?labText('Chercher un artiste','Find an artist'):labText('Chercher une playlist','Find a playlist');
  modal(label,`<label>${searchLabel}<input type="search" id="explore-choice-search" autocomplete="off"></label>
    <div class="explore-choice-list" role="group" aria-label="${esc(label)}"></div>
    <div class="modal-actions">${button('x',tr('Fermer'),'close','ghost','autofocus')}</div>`,()=>{});
  const search=dialog.querySelector('#explore-choice-search');
  const list=dialog.querySelector('.explore-choice-list');
  const choice=(id,name)=>`<button type="button" class="ghost" data-explore-choice="${esc(id)}"
    aria-pressed="${id===explorationFilters[field]}"><span>${esc(name)}</span>${id===explorationFilters[field]?icon('check'):''}</button>`;
  function show() {
    const matchesQuery=options.filter(([,name])=>matches(name,search.value));
    list.innerHTML=choice('',all)+matchesQuery.map(([id,name])=>choice(id,name)).join('')+
      (matchesQuery.length?'':`<p class="muted" role="status">${labText('Aucun résultat','No matches')}</p>`);
    list.scrollTop=0;
    icons();
  }
  search.addEventListener('input',show);
  list.addEventListener('click',event=>{
    const item=event.target.closest('[data-explore-choice]');
    if (!item) return;
    explorationFilters[field]=item.dataset.exploreChoice;
    explorationSelection='';
    dialog.close();
    refreshExploration(true);
    app.querySelector(`[data-action="exploration-choice"][data-id="${field}"]`)?.focus({preventScroll:true});
  });
  show();
}

const coverCardContent=track=>`${cover(track)}<strong title="${esc(track.title)}">${esc(track.title)}</strong><small>${esc(track.artist)}</small>`;

function explorationCoverCard(track,attributes,marker='') {
  return `<button type="button" class="explore-card" ${attributes}>
    ${coverCardContent(track)}${marker}
  </button>`;
}

function catalogTrackActions(track,count) {
  const playCount=`${count} ${tr(count===1?'écoute':'écoutes')}`;
  const platform=trackPlatformBadge(track,'mini');
  const source=platform ? '' : track.url || track.src;
  const linkLabel=`${tr('Lien direct')} · ${track.title}`;
  return `<div class="actions explore-card-actions">
    ${playNow(track,'catalog',`${tr('Jouer maintenant')} · ${track.title}`)}
    ${source?`<a class="mini" href="${esc(source)}" target="_blank" rel="noopener noreferrer" title="${esc(linkLabel)}" aria-label="${esc(linkLabel)}">${icon('external-link')}</a>`:''}
    ${banButton(track)}${previewButton(track)}${copyTrackLink(track)}${platform}
    <span class="mini explore-play-count" role="img" aria-label="${esc(playCount)}" title="${esc(playCount)}">${icon('headphones')}<span>${count}</span></span>
  </div>`;
}

function explorationView(includeFilters=true) {
  const {results,candidates,artists,playlists}=explorationData();
  const index=Math.max(0,results.findIndex(([id])=>id===explorationSelection));
  const [selected,entry]=results[index] || [];
  const page=Math.floor(index/explorationPageSize);
  const pageCount=Math.ceil(results.length/explorationPageSize);
  const pageStart=page*explorationPageSize;
  const pageEntries=results.slice(pageStart,pageStart+explorationPageSize);
  const groups=artistGrouping.exploration?groupByArtist(pageEntries,([,item])=>item.track):null;
  const {artist,playlist,date,query}=explorationFilters;
  const options=(values,current)=>values.map(([id,name])=>
    `<option value="${esc(id)}" ${id===current?'selected':''}>${esc(name)}</option>`).join('');
  const jump=(field,value,label)=>`<button type="button" class="explore-chip" data-action="exploration-jump" data-field="${field}" data-id="${esc(value)}">${esc(label)}${icon('arrow-up-right')}</button>`;
  const {spotlight,connections}=entry?explorationFeature(entry,playlists,jump):{
    spotlight:`<div class="panel empty">${tr('Aucun titre correspondant.')}</div>`,connections:''
  };
  const context=catalogTrackContext();
  const cards=frameUsesCards('exploration');
  const renderEntries=entries=>catalogTrackResults(entries.map(([id,{track}])=>({track,selection:
    `data-action="exploration-track" data-id="${esc(id)}" aria-pressed="${id===selected}"`})),context,cards);
  return `<div class="exploration">
    ${includeFilters?`<div class="panel form explore-filters">
      <label class="explore-query-field"><span>${tr('Titre ou artiste')}</span><input type="search" id="explore-query"
        aria-label="${esc(tr('Titre ou artiste'))}" placeholder="${esc(tr('Titre ou artiste'))}" data-exploration-filter="query"
        list="explore-query-suggestions" autocomplete="off" value="${esc(query)}"></label>
      <datalist id="explore-query-suggestions">${historyOptions([...new Set(candidates.flatMap(([,entry])=>
        [entry.track.title,entry.track.artist].map(value=>value?.trim()).filter(Boolean)))].sort(artistOrder.compare))}</datalist>
      ${narrowSidebar.matches?`<div class="explore-mobile-choices" role="group" aria-label="${labText('Filtres de l’exploration','Explore filters')}">
        ${mobileExplorationFilter('users-round',tr('Artiste'),'exploration-choice','artist',artists.find(([id])=>id===artist)?.[1])}
        ${mobileExplorationFilter('list-music',tr('Playlist'),'exploration-choice','playlist',playlists.get(playlist)?.name)}
        ${mobileExplorationFilter('calendar-days',tr('Date de lecture'),'exploration-calendar','date',date?dayFormat.format(new Date(date+'T12:00:00')):'')}
      </div>`:`
      <label>${tr('Artiste')}<select data-exploration-filter="artist">
        <option value="">${tr('Tous les artistes')}</option>${options(artists,artist)}
      </select></label>
      <label>${tr('Playlist')}<select data-exploration-filter="playlist">
        <option value="">${tr('Toutes les playlists')}</option>${options([...playlists].map(([id,list])=>[id,list.name]),playlist)}
      </select></label>
      <div class="explore-date-filter"><span id="explore-date-label">${tr('Date de lecture')}</span>
        ${button('calendar-days',date?dayFormat.format(new Date(date+'T12:00:00')):tr('Toutes les dates'),'exploration-calendar','ghost',
          `aria-haspopup="dialog" aria-describedby="explore-date-label"`)}
      </div>`}
      ${button('x',tr('Effacer les filtres'),'exploration-reset','icon',artist||playlist||date||query?'':'hidden')}
    </div>`:''}
    ${entry?`<div class="explore-feature">${spotlight}${connections}</div>`:spotlight}
    <header class="panel explore-deck-header">
        <h2 id="explore-deck-title">${tr(frameUsesCards('exploration')?'Les pochettes':'Titres')} <span class="counter">${titleCount(results.length)}</span></h2>
        <div class="actions">
          ${groupArtistsButton('exploration')}${frameLayoutButton('exploration')}
          ${button('shuffle',tr('Surprends-moi'),'exploration-browse','ghost',`data-id="random" ${results.length<2?'disabled':''}`)}
          ${button('chevron-left',tr('Titre précédent'),'exploration-browse','mini',`data-id="previous" ${index===0?'disabled':''}`)}
          ${button('chevron-right',tr('Titre suivant'),'exploration-browse','mini',`data-id="next" ${index>=results.length-1?'disabled':''}`)}
        </div>
      ${pageCount>1?`<nav class="actions explore-pagination" aria-label="${tr('Pagination')}">
        ${button('chevron-left',tr('Page précédente'),'exploration-page','mini',`data-id="previous" ${page===0?'disabled':''}`)}
        <span class="muted" role="status">${tr('Page')} ${page+1} / ${pageCount} · ${pageStart+1}–${pageStart+pageEntries.length}</span>
        ${button('chevron-right',tr('Page suivante'),'exploration-page','mini',`data-id="next" ${page===pageCount-1?'disabled':''}`)}
      </nav>`:''}
    </header>
    ${entry?`<section class="explore-deck${cards?'':' explore-deck-list'}" aria-labelledby="explore-deck-title">
      ${groups?artistSections(groups,renderEntries,{openArtists:explorationArtistOpen,openByDefault:!!query.trim()}):renderEntries(pageEntries)}
    </section>`:''}
  </div>`;
}
function explorationFeature({track,artist,passes,playlists},allLists,jump) {
  const name=track.artist?.trim() || tr('Artiste non renseigné');
  const count=track.stat?.count ?? passes.length;
  return {spotlight:`<article class="explore-spotlight panel" aria-label="${esc(track.title)}">
      ${artworkImage(track,'class="explore-backdrop"')}
      ${cover(track)}
      <div class="explore-spotlight-copy">
        <h2>${esc(track.title)}</h2>
        <div class="actions">${previewButton(track)}${copyTrackLink(track)}${trackPlatformBadge(track)}${jump('artist',artist,name)}</div>
        <div class="actions">
          ${track.banned?`<span class="tag">${tr('Banni')}</span>`:playNow(track,'catalog',tr('Jouer maintenant'),'btn')}
          ${track.duration?`<span class="tag">${fmt(track.duration)}</span>`:''}
        </div>
      </div>
    </article>`,connections:`<aside class="panel explore-connections" aria-label="${tr('Connexions du titre')}">
      <section><h3>${tr('Playlists')}</h3>
        ${playlists.size?`<div class="explore-chips">${[...playlists].map(id=>jump('playlist',id,allLists.get(id).name)).join('')}</div>`:
          `<p class="muted">${tr('Aucune playlist associée.')}</p>`}
      </section>
      <section><h3>${tr('Passages')} <span class="counter">${count}</span></h3>
        ${passes.length?`<ol class="explore-plays">${passes.map(({pass,date,playlist})=>`<li>
          ${date?jump('date',date,passTimeFormat.format(pass.playedAt)):`<span>${tr('Date non renseignée')}</span>`}
          <small class="muted">${esc(allLists.get(playlist).name)}</small>
        </li>`).join('')}</ol>`:`<p class="muted">${tr('Jamais joué')}</p>`}
      </section>
    </aside>`};
}
function restoreExplorationFocus(focused) {
  const area=app.querySelector('.exploration');
  if (!area) return;
  if (!focused) return;
  const {explorationFilter,action,id}=focused.dataset;
  const match=[...app.querySelectorAll(':is(.exploration,.explore-filters,.explore-deck-header) :is([data-action],[data-exploration-filter])')].find(item=>
    explorationFilter ? item.dataset.explorationFilter===explorationFilter :
      item.dataset.action===action && item.dataset.id===id && !item.disabled);
  (match || area.querySelector('.explore-card[aria-pressed="true"]') || app.querySelector('[data-exploration-filter]'))?.focus({preventScroll:true});
}
function fitExplorationPanel() {
  const panel=app.querySelector('.explore-feature');
  if (!panel) return;
  const scroll=panel.closest('.page-scroll');
  panel.classList.toggle('explore-feature-sticky',panel.offsetHeight<=scroll.clientHeight);
}
const explorationResize=new ResizeObserver(fitExplorationPanel);
function observeExplorationPanel() {
  explorationResize.disconnect();
  const panel=app.querySelector('.explore-feature');
  if (!panel) return;
  explorationResize.observe(panel);
  explorationResize.observe(panel.closest('.page-scroll'));
  fitExplorationPanel();
}
function refreshExploration(resetScroll=false,keepFilters=false) {
  const area=app.querySelector('.exploration');
  if (!area) return;
  const focused=document.activeElement?.closest('.exploration,.explore-filters,.explore-deck-header')?document.activeElement:null;
  const scroller=area.closest('.page-scroll');
  const scroll=resetScroll ? 0 : scroller.scrollTop;
  area.outerHTML=explorationView(!keepFilters);
  pinPageControls();
  if (keepFilters) {
    const {artist,playlist,date,query}=explorationFilters;
    app.querySelector('[data-action="exploration-reset"]').hidden=!(artist||playlist||date||query);
  }
  observeExplorationPanel();
  scroller.scrollTop=scroll;
  if (!keepFilters || !focused?.isConnected) restoreExplorationFocus(focused);
  icons();
}

function timelineEntry(track,toolsId) {
  const time=track.playedAt? `<time class="timeline-time" datetime="${new Date(track.playedAt).toISOString()}">${clockFormat.format(track.playedAt)}</time>`:
    '<span class="timeline-time">—</span>';
  const streamerName=esc(track.streamerName || tr('Streamer non renseigné'));
  const streamerLabel=track.streamerName ? tr('Diffusé par')+' '+streamerName : streamerName;
  const streamer=`<small class="timeline-streamer" title="${streamerLabel}">${icon('radio-tower')} ${streamerName}</small>`;
  const actions=historyChannel ? copyTrackLink(track)+trackPlatformBadge(track,'mini list-source') :
    historyReplay(track)+trackBanButton(track)+copyTrackLink(track,'mini','previous')+listSource(track);
  if (!frameUsesCards('history')) {
    const toolsLabel=labText('Actions du passage','Playback actions');
    const tools=narrowSidebar.matches && actions ? `<div class="timeline-touch-tools">
      <button type="button" class="icon" popovertarget="${toolsId}" aria-label="${esc(toolsLabel+' · '+track.title)}" title="${esc(toolsLabel)}">${icon('ellipsis')}</button>
      <div id="${toolsId}" class="proposal-source-popover timeline-popover" popover role="group" aria-label="${esc(toolsLabel)}">
        <strong>${esc(track.title)}</strong><div class="actions">${actions}</div></div></div>` :
      `<div class="actions">${actions}</div>`;
    return `<div class="timeline-entry">${time}<div class="timeline-track">${trackInfo(track)}${streamer}</div>${tools}</div>`;
  }
  return `<article class="history-card explore-tile">
    <div class="history-card-art">${cover(track)}${time}</div>
    <div class="history-card-copy">
      <strong title="${esc(track.title)}">${esc(track.title)}</strong>
      <small title="${esc(track.artist)}">${esc(track.artist)}</small>
      <div class="history-card-stats">${playStats(track)}</div>${streamer}
    </div>
    <div class="actions explore-card-actions history-card-actions">${actions}</div>
  </article>`;
}
function timelineGroup(group,groupId) {
  return `<section class="timeline-group">
    <h3><span>${esc(group.name)}</span></h3>
    <ol${frameUsesCards('history')?' class="history-card-grid track-card-flow"':''}>${group.tracks.map((track,index)=>`<li>${timelineEntry(track,`timeline-tools-${groupId}-${index}`)}</li>`).join('')}</ol>
    </section>`;
}
function timeline() {
  if (historyChannel && readableChannel(historyChannel)) {
    if (alternateHistory?.loading) return `<p class="empty" role="status">${tr('Chargement de l’historique…')}</p>`;
    if (alternateHistory?.error) return `<p class="empty" role="alert">${esc(alternateHistory.error)}</p>`;
  }
  const cutoff=Date.now()-historyRecentAge;
  const days=new Map();
  const filters=historyFilters;
  for (const track of historyTracks()) {
    const date=dateKey(track.playedAt);
    const id=date || 'unknown';
    const playlist=historyPlaylist(track);
    if (!days.has(id)) days.set(id,{date,newest:track.playedAt || 0,groups:[],count:0});
    const day=days.get(id);
    day.newest=Math.max(day.newest,track.playedAt || 0);
    let group=day.groups.at(-1);
    if (!group || group.playlist!==playlist) {
      group={playlist,name:historyPlaylistName(track),tracks:[]};
      day.groups.push(group);
    }
    if (!matches(track.title,filters.title) || !matches(track.artist,filters.artist) ||
        (filters.playlist && filters.playlist!==playlist) ||
        (filters.from && (!date || date<filters.from)) || (filters.to && (!date || date>filters.to))) continue;
    group.tracks.push(track);
    day.count++;
  }
  return [...days].filter(([,day])=>day.count).map(([id,day],dayIndex)=>{
    const open=historyDayOverrides.get(id) ?? (day.newest>=cutoff || (narrowSidebar.matches && historyFilterCount()>0));
    return `<details class="timeline-day" data-history-day="${esc(id)}" ${open?'open':''}>
      <summary id="history-day-${esc(id)}">
        ${day.date?`<time datetime="${esc(day.date)}">${esc(dayFormat.format(day.newest))}</time>`:`<strong>${tr('Date non renseignée')}</strong>`}
        <span class="counter">${day.count} ${tr(day.count===1?'passage':'passages')}</span>
        ${icon('chevron-down','timeline-day-chevron')}
      </summary>
      ${day.groups.filter(group=>group.tracks.length).map((group,index)=>timelineGroup(group,`${dayIndex}-${index}`)).join('')}
    </details>`;
  }).join('') || `<p class="empty">${tr('Aucun passage correspondant.')}</p>`;
}
function historySuggestions(field) {
  const values=new Map();
  for (const track of historyTracks()) {
    const value=track[field]?.trim();
    if (value && !values.has(fold(value))) values.set(fold(value),value);
  }
  return [...values.values()].sort((a,b)=>a.localeCompare(b,locale()));
}
const historyOptions = values => values.map(value=>`<option value="${esc(value)}"></option>`).join('');
function historySearchField(field,label) {
  const list='history-'+field+'-suggestions';
  return `<label>${label}<input type="search" data-history="${field}" list="${list}" autocomplete="off" value="${esc(historyFilters[field])}"></label>
    <datalist id="${list}" data-history-suggestions="${field}">${historyOptions(historySuggestions(field))}</datalist>`;
}
function mobileHistoryFilterButton() {
  const count=historyFilterCount();
  const label=labText('Filtres de l’historique','History filters');
  const title=count?`${label} · ${count}`:label;
  return `<button type="button" class="ghost history-toggle-filters" data-action="toggle-history-filters"
    aria-expanded="${historyFiltersExpanded}" aria-controls="history-filter-grid" aria-label="${esc(title)}" title="${esc(title)}">
    ${icon('sliders-horizontal')}<span>${labText('Filtres','Filters')}</span>${count?`<span class="counter">${count}</span>`:''}</button>`;
}
function refreshHistoryFilterButton() {
  const control=app.querySelector('.history-toggle-filters');
  if (!control) return;
  const focused=control===document.activeElement;
  control.outerHTML=mobileHistoryFilterButton();
  if (focused) app.querySelector('.history-toggle-filters')?.focus({preventScroll:true});
}
function historyView() {
  const lists=new Map(historyTracks().map(track=>[historyPlaylist(track),historyPlaylistName(track)]));
  const selectedChannel=readableChannel(historyChannel);
  const currentChannel=readableChannel(state.activeStreamChannel);
  const channels=(state.streamChannels || []).filter(channel=>channel.id!==currentChannel?.id);
  const options=[...lists].sort((a,b)=>a[1].localeCompare(b[1],locale()));
  return panel(tr('Chronologie'),'history',`
    <div class="form filter-grid" id="history-filter-grid" ${historyFiltersExpanded?'data-expanded':''} aria-label="${tr('Filtres de l’historique')}">
      <label>${tr('Canal de diffusion')}<select id="history-channel">
        <option value="">${esc(currentChannel?.name || tr('Régie personnelle'))} · ${tr('Actuel')}</option>
        ${channels.map(channel=>`<option value="${esc(channel.id)}" ${selectedChannel?.id===channel.id?'selected':''}>${esc(channel.name)}</option>`).join('')}
      </select></label>
      ${historySearchField('title',tr('Titre'))}
      ${historySearchField('artist',tr('Artiste'))}
      <label>Playlist<select data-history="playlist" aria-label="Playlist"><option value="">${tr('Toutes')}</option>
        ${options.map(([id,name])=>`<option value="${esc(id)}" ${id===historyFilters.playlist?'selected':''}>${esc(name)}</option>`).join('')}
      </select></label>
      <label>${tr('Depuis le')}<input type="date" data-history="from" value="${esc(historyFilters.from)}"></label>
      <label>${tr('Jusqu’au')}<input type="date" data-history="to" value="${esc(historyFilters.to)}"></label>
      ${button('rotate-ccw',tr('Réinitialiser les filtres'),'clear-history-filters','ghost')}
    </div>
    <div id="timeline-results">${timeline()}</div>`,`<div class="actions timeline-header-actions">${mobileHistoryFilterButton()}${frameLayoutButton('history')}</div>`);
}
function catalogTrackContext() {
  const lists=new Map();
  const history=new Map();
  for (const list of [{name:tr('Bibliothèque'),tracks:state.library},...state.playlists]) {
    for (const track of list.tracks) {
      const id=trackKey(track);
      if (!lists.has(id)) lists.set(id,new Set());
      lists.get(id).add(list.name);
    }
  }
  for (const track of state.history) {
    const id=trackKey(track);
    if (!history.has(id)) history.set(id,[]);
    history.get(id).push(track);
  }
  return {lists,history};
}
function catalogTrackResults(entries,{lists,history},cards) {
  const renderTrack=({track:t,selection})=>{
    const id=trackKey(t);
    const memberships=[...lists.get(id)||[]];
    const events=history.get(id)||[];
    const banned=t.banned?`<span class="tag">${tr('Banni')}</span>`:'';
    const playlistTags=memberships.length?`<div class="playlist-tags" aria-label="Playlists">${memberships.map(name=>`<span class="tag">${esc(name)}</span>`).join('')}</div>`:
      `<span class="muted">${tr('Hors playlist')}</span>`;
    const passages=events.length?`<ul>${events.map(event=>`<li>${esc(event.playedAt?dateTimeFormat.format(event.playedAt):tr('Date non renseignée'))} · ${esc(historyPlaylistName(event))}</li>`).join('')}</ul>`:'';
    if (cards) return `<article class="explore-tile catalog-cover-tile">
      ${explorationCoverCard(t,selection,banned)}
      ${catalogTrackActions(t,t.stat?.count ?? events.length)}
      <details class="catalog-meta"><summary>${tr('Playlists et historique')}</summary>${playlistTags}${passages}</details>
    </article>`;
    return `<article class="catalog-result">
      <div class="submission"><button type="button" class="catalog-track-select" ${selection}>${trackInfo(t)}</button><div class="actions">${t.banned?banned:playNow(t,'catalog')+banButton(t)}${listSource(t)}</div></div>
      <div class="catalog-meta">
        ${playlistTags}
        ${passages?`<details><summary>${tr('Passages enregistrés (')}${events.length})</summary>${passages}</details>`:''}
      </div>
    </article>`;
  };
  const rendered=entries.map(renderTrack).join('');
  return cards?`<div class="explore-grid catalog-card-grid track-card-flow">${rendered}</div>`:
    `<div class="panel explore-track-list">${rendered}</div>`;
}
function portfolioArtists() {
  const byTrack=new Map(catalogTracks().map(track=>[trackKey(track),{track,inReview:false}]));
  for (const track of state.pending) {
    if (!byTrack.has(trackKey(track))) byTrack.set(trackKey(track),{track,inReview:true});
  }
  const artists=new Map();
  for (const item of byTrack.values()) {
    const name=item.track.artist?.trim() || tr('Artiste non renseigné');
    const identity=artistIdentity(name);
    if (!artists.has(identity)) artists.set(identity,{name,titles:[]});
    const artist=artists.get(identity);
    artist.titles.push(item);
    artist.banned ||= item.track.artistBanned;
  }
  for (const ban of state.bans) {
    if (ban.scope!=='artist' || ban.revokedAt) continue;
    if (!artists.has(ban.identity)) artists.set(ban.identity,{name:ban.artist,titles:[]});
    artists.get(ban.identity).banned=true;
  }
  return artists;
}
const artistTitles = artist => [...artist.titles].sort((a,b)=>a.track.title.localeCompare(b.track.title,'fr'));
const titleCount = count => `${count} ${tr(count===1?'titre':'titres')}`;
const artistOrder = localized(Intl.Collator,{sensitivity:'base',numeric:true});
function portfolioResults() {
  const artists=[...portfolioArtists()].filter(([,artist])=>
    matches(artist.name,portfolioQuery) || artist.titles.some(({track})=>matches(track.title,portfolioQuery)));
  const historyCounts=new Map();
  for (const track of state.history) {
    const id=trackKey(track);
    historyCounts.set(id,(historyCounts.get(id)||0)+1);
  }
  const cards=artists.sort((a,b)=>artistOrder.compare(a[1].name,b[1].name)).map(([identity,artist])=>{
    const titles=artistTitles(artist);
    const plays=titles.reduce((sum,{track})=>sum+Math.max(track.stat?.count||0,historyCounts.get(trackKey(track))||0),0);
    const playLabel=`${plays.toLocaleString(locale())} ${tr(plays===1?'écoute':'écoutes')}`;
    const artwork=titles.find(item=>item.track.artwork)?.track || titles[0]?.track;
    return `<button type="button" class="panel portfolio-artist ${artist.banned?'portfolio-artist-banned':''}" data-action="portfolio-artist" data-id="${esc(identity)}" aria-haspopup="dialog">
      ${cover(artwork)}
      <span class="portfolio-artist-name"><strong>${esc(artist.name)}</strong><small>${titleCount(titles.length)}</small><span class="portfolio-artist-plays counter">${icon('headphones')}${playLabel}</span>${artist.banned?`<span class="artist-ban-mark">${icon('ban')} ${tr('Artiste banni')}</span>`:''}</span>
      ${icon('chevron-right','portfolio-chevron')}
    </button>`;
  }).join('');
  return cards?`<div class="portfolio-grid">${cards}</div>`:
    `<p class="panel empty">${portfolioQuery.trim()?tr('Aucun artiste ou titre correspondant.'):tr('Aucun artiste dans le studio.')}</p>`;
}
function portfolio() {
  return `<div class="panel form search-tools portfolio-search">
    <label>${tr('Rechercher un artiste ou un titre')}<input type="search" id="portfolio-query" value="${esc(portfolioQuery)}"></label>
    <div class="actions portfolio-search-actions">${frameLayoutButton('portfolio')}
      ${button('list-music',tr('Toutes les chansons'),'portfolio-all','ghost','aria-haspopup="dialog"')}</div>
  </div><div id="portfolio-results">${portfolioResults()}</div>`;
}
function showArtistPortfolio(identity,message='') {
  const layout=identity?'portfolioTracks':'portfolioAll';
  const cards=frameUsesCards(layout);
  const artists=portfolioArtists();
  const artist=identity ? artists.get(identity) : {
    name:tr('Toutes les chansons'),titles:[...artists.values()].flatMap(item=>item.titles)
  };
  if (!artist) return;
  const artistBan=state.bans.find(entry=>entry.scope==='artist' && entry.identity===identity && !entry.revokedAt);
  const artistControls=identity && moderator() && (artistBan || artist.titles.some(({track})=>artistIdentity(track.artist)===identity)) ?
    (artistBan?button('unlock',tr('Lever le bannissement de l’artiste'),'unban-track','ghost',`data-id="${esc(artistBan.id)}"`):
      button('ban',tr('Bannir cet artiste'),'ban-artist-dialog','ghost',`data-id="${esc(identity)}"`)):'';
  const events=new Map();
  for (const track of state.history) {
    const id=trackKey(track);
    if (!events.has(id)) events.set(id,[]);
    events.get(id).push(track);
  }
  const queued=queuedKeys();
  const pending=new Map(state.pending.map(track=>[trackKey(track),track]));
  const revisiting=dialog.open && dialog.dataset.portfolioArtist===identity;
  const openPasses=new Set(revisiting?[...dialog.querySelectorAll('.portfolio-passes[open]')].map(item=>item.dataset.track):[]);
  const scroll=revisiting ? dialog.querySelector('.portfolio-titles')?.scrollTop : 0;
  const active=revisiting ? document.activeElement : null;
  const focus=active?.dataset;
  const focusedHistory=active?.matches('.portfolio-passes summary') ? active.parentElement.dataset.track : null;
  const titles=artist.titles.map(({track,inReview})=>{
    const id=trackKey(track);
    const passes=events.get(id)||[];
    return {track,inReview,id,passes,count:track.stat?.count ?? passes.length,last:track.stat?.lastPlayed ?? passes[0]?.playedAt ?? 0};
  }).sort((a,b)=>{
    const byTitle=artistOrder.compare(a.track.title,b.track.title);
    if (portfolioSort==='title') return portfolioDirection*byTitle;
    return portfolioDirection*(a[portfolioSort]-b[portfolioSort]) || byTitle;
  });
  let maxActions=0;
  const rows=titles.map(({track,inReview,id,passes,count,last})=>{
    const label=`${passes.length} ${tr(passes.length===1?'passage':'passages')}`;
    const review=pending.get(id);
    const priority=!operator()||track.banned?'':review?
      button('arrow-up-to-line',tr('Valider et prioriser'),'approve','mini',`data-id="${esc(review.id)}"`):
      button('arrow-up-to-line',tr('Ajouter en priorité'),'prioritize-catalog','mini',`data-id="${esc(track.id)}"`);
    const controls=[inReview?'':playNow(track,'catalog'),previewButton(track),copyTrackLink(track),priority,
      trackBanButton(track),trackPlatformBadge(track,'mini')].filter(Boolean);
    maxActions=Math.max(maxActions,controls.length);
    const actions=`<div class="actions portfolio-track-actions">${controls.join('')}</div>`;
    return `<article class="portfolio-title">
      ${cover(track)}
      <div class="portfolio-card-body">
        <div class="portfolio-song-name"><h3 title="${esc(track.title)}">${esc(track.title)}</h3></div>
        <p class="muted portfolio-song-artist" title="${esc(track.artist)}">${identity?'':esc(track.artist || tr('Artiste non renseigné'))}</p>
        <div class="track-stats portfolio-song-stats">
          ${state.showPlayCount?`<span>${count} ${tr(count===1?'écoute':'écoutes')}</span>`:''}
          ${state.showLastPlayed?(last?`<time datetime="${new Date(last).toISOString()}" title="${tr('Dernière lecture')}">${passTimeFormat.format(last)}</time>`:`<span>${tr('Jamais joué')}</span>`):''}
        </div>
        <div class="portfolio-song-status">
          ${queueNotice(track,queued)}
          ${inReview?`<span class="tag">${tr('En modération')}</span>`:''}
          ${track.banned?`<span class="tag">${tr(track.artistBanned?'Artiste banni':'Titre banni.')}</span>`:''}
        </div>
      </div>
      ${actions}
      ${passes.length?`<details class="portfolio-passes" data-track="${esc(id)}" ${openPasses.has(id)?'open':''}>
        <summary aria-label="${esc(label+' pour '+track.title)}">${icon('history')} ${label} ${icon('chevron-down','portfolio-chevron')}</summary>
        <ol>${passes.map(pass=>`<li>
          ${pass.playedAt?`<time datetime="${new Date(pass.playedAt).toISOString()}">${passTimeFormat.format(pass.playedAt)}</time>`:`<span>${tr('Date non renseignée')}</span>`}
          <span>${esc(historyPlaylistName(pass))}</span>
        </li>`).join('')}</ol>
      </details>`:''}
    </article>`;
  }).join('');
  delete dialog.dataset.playlistPicker;
  dialog.dataset.portfolioArtist=identity;
  dialog.setAttribute('aria-labelledby','portfolio-dialog-title');
  dialog.innerHTML=`<div class="portfolio-dialog-header"><div>
    <h2 id="portfolio-dialog-title">${esc(artist.name)}</h2><p class="muted">${titleCount(titles.length)}</p>
    ${artist.banned?`<p class="artist-ban-mark">${icon('ban')} ${tr('Artiste banni')}</p>`:''}
    </div><div class="actions">${frameLayoutButton(layout)}${button('x',tr('Fermer'),'close')}</div></div>
    ${artistControls?`<div class="actions portfolio-moderation">${artistControls}</div>`:''}
    <div class="form portfolio-sort">
      <label>${tr('Trier par')}<select id="portfolio-sort">
        ${Object.entries(portfolioSortLabels).map(([key,label])=>`<option value="${key}" ${portfolioSort===key?'selected':''}>${tr(label)}</option>`).join('')}
      </select></label>
      ${button(portfolioDirection===1?'arrow-up':'arrow-down',tr(portfolioDirection===1?'Ordre croissant':'Ordre décroissant'),'portfolio-direction','ghost')}
    </div>
    <div class="portfolio-titles ${cards?'':'portfolio-titles-list'}">${rows?(cards?
      `<div class="portfolio-titles-cards track-card-flow" style="--portfolio-actions:${maxActions}">${rows}</div>`:rows):
      `<p class="empty">${tr('Aucun titre')}</p>`}</div>
    <p class="portfolio-feedback" role="status">${esc(message)}</p>`;
  if (!dialog.open) dialog.showModal();
  icons();
  dialog.querySelector('.portfolio-titles').scrollTop=scroll||0;
  if (focus?.action) {
    const nextFocus=[...dialog.querySelectorAll('button')].find(item=>item.dataset.action===focus.action && item.dataset.id===focus.id);
    (nextFocus || dialog.querySelector('[data-action="close"]')).focus({preventScroll:true});
  } else if (active?.id==='portfolio-sort') {
    dialog.querySelector('#portfolio-sort').focus({preventScroll:true});
  } else if (focusedHistory) {
    [...dialog.querySelectorAll('.portfolio-passes')].find(item=>item.dataset.track===focusedHistory)?.querySelector('summary').focus({preventScroll:true});
  }
}
function portfolioFeedback(message) {
  if (dialog.open && dialog.hasAttribute('data-portfolio-artist')) showArtistPortfolio(dialog.dataset.portfolioArtist,message);
}
const englishElapsed=new Intl.RelativeTimeFormat('en',{numeric:'always'});
function previousPlayDetails(index) {
  const track=state.history[index];
  if (!track) return '';
  const count=index>0?`${index} ${index===1?'track':'tracks'} ago`:'';
  let seconds=track.playedAt>0 ? (Date.now()-track.playedAt)/1000 : NaN;
  const estimated=!Number.isFinite(seconds);
  if (estimated && index>0) {
    // Estimate from the start of this track to the start of the newest play.
    const durations=state.history.slice(1,index+1).map(play=>play.duration);
    if (durations.every(duration=>Number.isFinite(duration)&&duration>0)) {
      seconds=durations.reduce((total,duration)=>total+duration,0);
    }
  }
  if (!Number.isFinite(seconds) || seconds<0) return count;
  const [unit,size]=seconds>=86400?['day',86400]:seconds>=3600?['hour',3600]:['minute',60];
  const elapsed=seconds<60?'less than a minute ago':englishElapsed.format(-Math.floor(seconds/size),unit);
  const time=estimated?`about ${elapsed} by track duration`:elapsed;
  return count?`${count} (${time})`:time;
}
function historyToggle(expanded=false) {
  const cards=frameUsesCards(proposalFrame('played',expanded));
  const grouped=new Map();
  const queued=queuedKeys();
  for (const track of state.history) {
    const identity=trackKey(track);
    if (!grouped.has(identity)) grouped.set(identity,{track,total:0,passes:[]});
    const group=grouped.get(identity);
    group.total++;
    if (state.sessionStartedAt==null || track.playedAt>=state.sessionStartedAt) group.passes.push(track);
  }
  const rows=[...grouped].map(([identity,{track,total,passes}])=>{
    const count=Math.max(total,track.stat?.count||0);
    const label=`${count} ${tr(count===1?'écoute':'écoutes')}`;
    const expandable=passes.length>1;
    const open=historyPassesOpen.has(identity);
    const passesLabel=tr('Passages dans cette session');
    const toggleLabel=tr('Passages de')+' '+track.title+' '+tr('dans cette session');
    const entries=expandable?passes.map(pass=>`<li>
      ${pass.playedAt?`<time datetime="${new Date(pass.playedAt).toISOString()}">${passTimeFormat.format(pass.playedAt)}</time>`:`<span>${tr('Date non renseignée')}</span>`}
      <span>${esc(historyPlaylistName(pass))}</span>
    </li>`).join(''):'';
    const badge=state.showPlayCount?`<span class="history-count" aria-label="${label}" title="${label}">${count}</span>`:'';
    const inQueue=queued.has(identity);
    const queueData=`data-id="${esc(track.id)}"`;
    const queueActions=operator() && !track.banned ?
      button('list-plus',tr(inQueue?'Déjà en file d’attente':'Ajouter en fin de file'),'enqueue-catalog','mini',
        inQueue?queueData+' disabled':queueData)+
      button('arrow-up-to-line',tr('Prioriser dans la file'),'prioritize-catalog','mini',queueData) : '';
    if (cards) {
      const toggle=expandable?button('chevron-down',toggleLabel,'toggle-card-passes','mini',`data-id="${esc(identity)}" aria-expanded="${open}"`):'';
      const details=expandable?`<ol class="studio-card-passes" aria-label="${esc(passesLabel)}" ${open?'':'hidden'}>${entries}</ol>`:'';
      return studioTile(track,toggle+historyReplay(track)+queueActions+trackBanButton(track)+copyTrackLink(track,'mini','previous'),{status:badge,details});
    }
    const details=expandable?`<details class="history-passes" data-history-passes="${esc(identity)}" ${open?'open':''}>
      <summary class="mini" aria-label="${esc(toggleLabel)}" title="${esc(passesLabel)}">${icon('chevron-down','history-chevron')}</summary>
      <ol aria-label="${esc(passesLabel)}">${entries}</ol>
    </details>`:'';
    return `<div class="history-entry">
      <div class="submission">${trackInfo(track,false)}<div class="actions">
        ${badge}${historyReplay(track)}${queueActions}${trackBanButton(track)}${copyTrackLink(track,'mini','previous')}${previewButton(track)}${copyTrackLink(track)}
      </div></div>
      ${details}${trackPlatformBadge(track,'mini list-source')}
    </div>`;
  }).join('');
  const title='Titres déjà joués', empty='Aucun titre pour le moment.';
  const content=cards?studioCardGrid(expanded?'expanded-history':'studio-history-cards',title,rows,empty):
    expanded&&rows?proposalList('expanded-history',tr(title),rows,grouped.size,true):rows||`<p class="empty">${tr(empty)}</p>`;
  if (expanded) return panel(tr(title),'history',content,`<span class="counter">${grouped.size}</span>`);
  return `<details class="panel history-panel" id="recent-history" ${historyOpen?'open':''}>
    <summary class="section-top">
      <span>${icon('history')} ${tr(title)} <span class="counter">${grouped.size}</span></span>
      <div class="actions">${frameLayoutButton('played')}${expandProposals('history',tr('Agrandir les titres déjà joués'))}${icon('chevron-down','history-chevron')}</div>
    </summary>
    ${content}
  </details>`;
}
function playlistSummary(tracks,retained) {
  const artists=new Set();
  let total=0;
  let unknown=0;
  for (const track of tracks) {
    const artist=artistIdentity(track.artist);
    if (artist) artists.add(artist);
    if (Number.isFinite(track.duration) && track.duration>0) total+=track.duration;
    else unknown++;
  }
  const seconds=Math.round(total);
  const hours=Math.floor(seconds/3600);
  const duration=hours ? `${hours}:${fmt(seconds%3600).padStart(5,'0')}` : fmt(seconds);
  return `<dl class="playlist-summary">
    <div><dt>${tr('Artistes')}</dt><dd>${artists.size}</dd></div>
    <div><dt>${tr('Titres')}</dt><dd>${tracks.length}</dd></div>
    ${retained?`<div><dt>${tr('Titres retenus')}</dt><dd>${retained.length}</dd></div>
      <div><dt>${tr('Artistes retenus')}</dt><dd>${new Set(retained.map(track=>artistIdentity(track.artist)).filter(Boolean)).size}</dd></div>`:''}
    <div><dt>${tr('Durée totale')}</dt><dd>${unknown && !total?'—':duration}</dd>
      ${unknown?`<small>${unknown} ${tr(unknown===1?'durée inconnue':'durées inconnues')}</small>`:''}</div>
  </dl>`;
}
function playlistSources() {
  const activeChannel=state.streamChannels?.find(channel=>channel.id===state.activeStreamChannel);
  const sources=[
    {id:'library',name:tr('Bibliothèque'),tracks:state.library,canBroadcast:true,canEdit:true},
    ...(state.streamPlaylists||state.playlists).map(list=>({...list,
      canBroadcast:list.canBroadcast!==false && (!activeChannel || activeChannel.playlistIds.includes(list.id)),
      canEdit:list.canEdit!==false && (!activeChannel || (activeChannel.canEdit && state.ownContext!==false))
    }))
  ];
  if (state.playlistDraft && state.playlistDraftId!==clearedPlaylistDraftId) {
    sources.push({id:'draft',name:tr('File actuelle chargée'),tracks:state.playlistDraft,canBroadcast:true,canEdit:true});
  }
  return sources;
}
function playlistEntries(sources) {
  const entries=new Map();
  for (const source of sources) {
    for (const track of source.tracks) {
      const key=trackKey(track);
      const existing=entries.get(key);
      if (!existing || (!existing.source.canEdit && source.canEdit) ||
          (!existing.source.canBroadcast && source.canBroadcast && existing.source.canEdit===source.canEdit)) {
        entries.set(key,{track,source});
      }
    }
  }
  return entries;
}
function currentPlaylistSelection() {
  const sources=playlistSources();
  const source=sources.find(item=>item.id===playlistChoice);
  const entries=playlistEntries(playlistChoice==='complete'?sources.filter(item=>!['library','draft'].includes(item.id)):source?[source]:[]);
  for (const [key,ref] of playlistAdditions) {
    if (entries.has(key)) continue;
    const origin=sources.find(item=>item.id===ref.source);
    const track=origin?.tracks.find(item=>item.id===ref.id && trackKey(item)===key);
    if (track) entries.set(key,{track,source:origin});
  }
  const ordered=new Map(playlistOrder.filter(key=>entries.has(key)).map(key=>[key,entries.get(key)]));
  for (const [key,entry] of entries) ordered.set(key,entry);
  const kept=[...ordered].filter(([key])=>!playlistExcluded.has(key)).map(([,entry])=>entry);
  return {sources,entries:ordered,kept,selected:!!source||playlistChoice==='complete',
    name:source?.name||tr(playlistChoice==='complete'?'Bibliothèque complète':'Sélection de titres')};
}
const playlistRefs = entries=>entries.map(({track,source})=>[source.id,track.id]);
function resetPlaylistSelection(choice) {
  playlistChoice=choice;
  playlistQuery='';
  playlistAdditions.clear();
  playlistExcluded.clear();
  playlistOrder=[];
}
function movePlaylistEntry(key,direction) {
  const order=[...currentPlaylistSelection().entries.keys()];
  const index=order.indexOf(key);
  const destination=index+direction;
  if (index<0 || destination<0 || destination>=order.length) return;
  [order[index],order[destination]]=[order[destination],order[index]];
  playlistOrder=order;
}
function dropPlaylistEntry(key,target,after) {
  const order=[...currentPlaylistSelection().entries.keys()];
  const index=order.indexOf(key);
  if (key===target || index<0 || !order.includes(target)) return;
  order.splice(index,1);
  order.splice(order.indexOf(target)+(after?1:0),0,key);
  playlistOrder=order;
}
function mobilePlaylistTrackOptions(key,origin) {
  const entry=currentPlaylistSelection().entries.get(key);
  if (!entry || dialog.open) return;
  const actions=origin.closest('[data-playlist-order-key]').querySelectorAll('.actions :is(button,a)');
  const secondary=[...actions].filter(control=>!['mobile-playlist-track','playlist-toggle-track','play-now'].includes(control.dataset.action));
  modal(esc(entry.track.title),`<div class="mobile-playlist-track-grid mobile-queue-track-grid">
    ${secondary.map(control=>control.outerHTML).join('') || `<p class="muted">${labText('Aucune action disponible.','No actions available.')}</p>`}
    </div><div class="modal-actions">${button('x',tr('Fermer'),'close','ghost')}</div>`,()=>{});
}
function playlistSelectionRows(entries) {
  if (!entries.size) return `<p class="empty">${tr('Aucun titre pour le moment.')}</p>`;
  const rows=[...entries].map(([key,{track,source}],index)=>{
    if (!matches(track.title+' '+track.artist,playlistQuery)) return '';
    const excluded=playlistExcluded.has(key);
    const label=tr(excluded?'Inclure le titre':'Exclure le titre')+' · '+track.title;
    const attributes=`data-id="${esc(key)}" aria-pressed="${excluded}" aria-label="${esc(label)}" title="${esc(label)}"`;
    const mark=`<span class="playlist-selection-mark" aria-hidden="true">${icon(excluded?'x':'check')}</span>`;
    const play=source.id==='library'?playNow(track,'library'):
      state.playlists.some(list=>list.id===source.id)&&source.canBroadcast?
        playNow(track,'saved',undefined,undefined,source.id):'';
    const enqueue=source.id==='library'&&operator()&&!track.banned?
      button('plus',tr('Ajouter à la file'),'enqueue','mini',`data-id="${esc(track.id)}"`):'';
    const restriction=!source.canBroadcast?'Consultation':
      !state.activeStreamChannel&&(!source.canEdit||track.sharedPlaylistId)?'Partagé':'';
    const badge=restriction?`<span class="tag" title="${esc(source.name)}">${tr(restriction)}</span>`:'';
    const sourceActions=previewButton(track,source.canBroadcast)+trackPlatformBadge(track,'mini list-source');
    const handle=entries.size>1?`<span class="playlist-drag-handle" data-playlist-grip aria-hidden="true" title="${esc(tr('Glisser pour déplacer'))}">${icon('grip-vertical')}</span>`:'';
    const row=`data-playlist-order-key="${esc(key)}"`;
    const touch=button('ellipsis',labText('Actions du titre','Track actions')+' · '+track.title,'mobile-playlist-track','icon playlist-touch-more',
      `data-id="${esc(key)}" aria-haspopup="dialog"`);
    if (frameUsesCards('library')) return `<article class="explore-tile playlist-selection-track ${excluded?'playlist-excluded':''}" ${row}>
      ${explorationCoverCard(track,`data-action="playlist-toggle-track" ${attributes}`,mark)}
      <div class="actions explore-card-actions">${handle}${badge}${play}${enqueue}${sourceActions}${touch}</div>
    </article>`;
    const exclude=button(excluded?'x':'check',label,'playlist-toggle-track','mini playlist-exclude-control',
      `data-id="${esc(key)}" aria-pressed="${excluded}"`);
    return `<div class="submission playlist-selection-track ${excluded?'playlist-excluded':''}" ${row}>
      ${handle}
      <button type="button" class="playlist-track-toggle" data-action="playlist-toggle-track-title" ${attributes}>${trackInfo(track)}</button>
      <div class="actions"><span class="time">${track.duration?fmt(track.duration):'—'}</span>${queueMoveButtons({id:key},index,entries.size,'playlist-')}${badge}${play}${enqueue}${exclude}${sourceActions}${touch}</div>
    </div>`;
  }).join('');
  if (!rows) return `<p class="empty">${tr('Aucun titre correspondant.')}</p>`;
  return frameUsesCards('library')?`<div class="collection-cards playlist-selection-cards track-card-flow">${rows}</div>`:rows;
}
const editablePlaylists=()=> (state.streamPlaylists || state.playlists).filter(list=>list.canEdit!==false);
function playlists() {
  const lists=state.playlists;
  const canImport=state.ownContext!==false && ['admin','streamer'].includes(state.user.role);
  const {sources,entries,kept,selected}=currentPlaylistSelection();
  const canLoad=operator() && kept.length && kept.every(item=>item.source.canBroadcast);
  const canCapture=state.canCapturePlaylist ?? (operator() && !state.activeStreamChannel);
  const ownPlaylists=editablePlaylists();
  const canSave=operator() && kept.length && kept.every(item=>!item.track.sharedPlaylistId &&
    item.source.canEdit && (!state.activeStreamChannel || (canCapture && item.source.id!=='library')));
  const notBroadcastable=kept.some(item=>!item.source.canBroadcast);
  const notCopyable=kept.some(item=>!item.source.canEdit||item.track.sharedPlaylistId);
  const activeName=state.activePlaylistName || lists.find(list=>list.id===state.activePlaylist)?.name || tr('Bibliothèque');
  const summaryLabel=`${kept.length} / ${titleCount(entries.size)} · ${tr('Playlist sélectionnée pour la diffusion :')} ${activeName}`;
  return panel(tr('Listes de lecture'),'disc-3',`
    <div class="playlist-tools form">
      <div class="playlist-source-controls"><label><span>${tr('Choisir une playlist')}</span><select id="playlist-choice" aria-label="${tr('Choisir une playlist')}">
      <option value="" ${selected?'':'selected'}>${tr('Choisir une playlist')}</option>
      <option value="complete" ${playlistChoice==='complete'?'selected':''}>${tr('Bibliothèque complète')}</option>
      ${sources.map(source=>`<option value="${esc(source.id)}" ${playlistChoice===source.id?'selected':''}>${esc(source.name)}</option>`).join('')}
      </select></label>
      ${selected?`<label class="playlist-search"><span>${tr('Titre ou artiste')}</span><input type="search" id="playlist-query"
        aria-label="${tr('Titre ou artiste')}" placeholder="${tr('Titre ou artiste')}"
        aria-controls="playlist-results" value="${esc(playlistQuery)}"></label>`:''}
      </div>
      ${playlistSummary([...entries.values()].map(item=>item.track),kept.map(item=>item.track))}
      <div class="playlist-tools-actions" role="group" aria-label="${labText('Commandes de la playlist','Playlist controls')}">
      <div class="actions">
      ${button('list-plus',tr('Ajouter depuis une autre playlist'),'playlist-add-tracks','ghost',
        selected&&sources.some(source=>!['library','draft',playlistChoice].includes(source.id))?'':'disabled')}
        ${button('users-round',tr('Choisir les artistes'),'playlist-artists','ghost',entries.size?'':'disabled')}
        ${button(narrowSidebar.matches?'list-checks':'check',narrowSidebar.matches?labText('Tout inclure','Include all'):tr('Tout valider'),'playlist-include-all','ghost',kept.length<entries.size?'':'disabled')}
        ${button(narrowSidebar.matches?'list-x':'x',tr('Tout exclure'),'playlist-exclude-all','ghost',kept.length?'':'disabled')}
        ${button('rotate-ccw',tr('Réinitialiser la préparation'),'playlist-reset','icon',selected?'':'disabled')}
      </div>
      ${operator()?`<div class="actions">
        ${button('list-music',tr('Charger dans la file'),'load-playlist-dialog','ghost',canLoad?'':'disabled')}
        ${canCapture?`
          ${button('list-video',tr('Charger les titres joués et en attente'),'capture-playlist','ghost')}
          ${button('save',tr('Sauvegarder comme nouvelle playlist'),'save-playlist-draft','btn',canSave?'':'disabled')}
          ${button('replace',tr('Remplacer une playlist'),'replace-playlist-draft','ghost',canSave&&ownPlaylists.length?'':'disabled')}
        `:''}
        ${!state.activeStreamChannel?`
          ${button('download',tr('Exporter JSON'),'export-playlist','ghost',canSave?'':'disabled')}
        `:''}
      </div>`:''}
      ${notBroadcastable?`<small class="muted">${tr('Certains titres retenus sont en consultation seule pour cette diffusion.')}</small>`:''}
      ${notCopyable&&!state.activeStreamChannel?`<small class="muted">${tr('Pour sauvegarder la sélection, excluez les titres des playlists partagées.')}</small>`:''}
      <small class="muted playlist-active-source">${tr('Playlist sélectionnée pour la diffusion :')} ${esc(activeName)}</small>
      </div>
    </div>
    <div id="playlist-results">${selected?playlistSelectionRows(entries):`<p class="empty">${tr('Choisir une playlist')}</p>`}</div>`,
    `<div class="actions playlist-header-actions"><span class="counter playlist-touch-summary" title="${esc(summaryLabel)}"
      aria-label="${esc(summaryLabel)}">${kept.length}/${entries.size}</span>
      ${canImport?button('upload',tr('Importer JSON'),'import-playlist-dialog','ghost','aria-haspopup="dialog"'):''}${frameLayoutButton('library')}</div>`);
}
const sharingPermissions={none:'Aucun accès',read:'Consultation',moderate:'Modération',broadcast:'Diffusion'};
let streamPlaylistChoice;
let streamChannelChoice;
function streamSelectionOptions() {
  const channels=state.streamChannels||[];
  const draftValid=streamChannelChoice==='' || channels.some(item=>item.id===streamChannelChoice);
  const channel=channels.find(item=>item.id===(draftValid?streamChannelChoice:state.activeStreamChannel));
  const channelId=channel?.id || '';
  const canLoad=channel ? channel.canBroadcast : ['admin','streamer'].includes(state.user.role);
  const lists=(state.streamPlaylists||state.playlists).filter(list=>list.canBroadcast!==false &&
    (!channel || channel.playlistIds.includes(list.id)));
  return {channelId,channel,canLoad,lists};
}
function streamChannelOptions(channelId) {
  return (state.streamChannels||[]).map(channel=>
    `<option value="${esc(channel.id)}" ${channelId===channel.id?'selected':''}>${esc(channel.name)}</option>`).join('');
}
function broadcastDuration(ms) {
  const seconds=Math.floor(ms/1000);
  const hours=Math.floor(seconds/3600);
  const minutes=Math.floor((seconds%3600)/60);
  return `${hours}:${String(minutes).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`;
}
function broadcastDays(intervals) {
  const days=new Map();
  for (const interval of intervals) {
    for (let start=interval.startedAt;start<interval.endedAt;) {
      const midnight=new Date(start);
      midnight.setHours(24,0,0,0);
      const end=Math.min(interval.endedAt,midnight.getTime());
      const key=dateKey(start);
      if (!days.has(key)) days.set(key,{date:start,total:0,entries:[]});
      const day=days.get(key);
      day.total+=end-start;
      day.entries.push({...interval,start,end,live:interval.live && end===interval.endedAt});
      start=end;
    }
  }
  return [...days.values()].reverse();
}
function streamActivityPanel() {
  const channel=readableChannel(streamHistory?.id);
  if (!channel) return '';
  const {loading,error,intervals=[]}=streamHistory;
  const total=intervals.reduce((sum,entry)=>sum+entry.endedAt-entry.startedAt,0);
  const days=broadcastDays(intervals);
  const content=loading ? `<p class="empty" role="status">${tr('Chargement de l’historique…')}</p>` :
    error ? `<p class="empty" role="alert">${esc(error)}</p>` :
    `<div class="inner-panel stream-activity-content">
      <p class="muted">${tr('Durées mesurées depuis l’ajout de l’historique de diffusion, dans le fuseau horaire de cet appareil.')}</p>
      <p><strong>${tr('Temps total de diffusion')}</strong> <span class="tag">${broadcastDuration(total)}</span></p>
      ${days.length?days.map(day=>`<section class="stream-activity-day">
        <h3>${esc(dayFormat.format(day.date))} <span class="tag">${broadcastDuration(day.total)}</span></h3>
        <ol>${[...day.entries].reverse().map(entry=>`<li>
          <strong>${esc(entry.streamerName)}</strong>
          <span>${esc(clockFormat.format(entry.start))} – ${entry.live?tr('En cours'):esc(clockFormat.format(entry.end))}</span>
          <span class="tag">${broadcastDuration(entry.end-entry.start)}</span>
        </li>`).join('')}</ol>
      </section>`).join(''):`<p class="muted">${tr('Aucune diffusion mesurée pour ce canal.')}</p>`}
    </div>`;
  return `<div id="stream-activity">${panel(tr('Historique de diffusion')+' · '+esc(channel.name),'history',content,
    `<div class="actions">${button('refresh-cw',tr('Actualiser'),'inspect-stream-history','icon',`data-id="${esc(channel.id)}" ${loading?'disabled':''}`)}${button('x',tr('Fermer'),'close-channel-activity','icon',`data-id="${esc(channel.id)}"`)}</div>`)}</div>`;
}
let channelDirectoryTab='channels';
let channelDirectoryLive=false;
const channelDirectoryQuery={channels:'',playlists:''};
const channelDirectoryOpen={channels:new Set(),playlists:new Set()};
function channelDirectoryCrew(item,access,participants) {
  const owner=access.find(person=>person.permission==='owner');
  const present=new Set(participants.map(person=>person.id));
  const moderators=access.filter(person=>person.permission==='moderate' && present.has(person.id));
  const people=[...(owner?[owner]:item.ownerName?[{name:item.ownerName,permission:'owner'}]:[]),...moderators];
  if (!people.length) return '';
  const avatars=people.map(person=>{
    const role=person.permission==='owner'?labText('Propriétaire','Owner'):labText('Modération','Moderator');
    const label=esc(role+' : '+person.name);
    return `<span class="channel-directory-person" role="img" aria-label="${label}" title="${label}">${profileAvatar(person.name,person.avatarColor)}</span>`;
  });
  return `<span class="channel-directory-crew">${avatars.join('<span class="channel-directory-person-separator" aria-hidden="true">|</span>')}</span>`;
}
function channelDirectoryMatches(query) {
  const channels=channelDirectoryTab==='channels';
  return (state[channels?'streamChannels':'streamPlaylists']||[])
    .filter(item=>(!channels||!channelDirectoryLive||item.live)&&matches(`${item.name} ${item.ownerName||''}`,query));
}
function closeChannelSuggestions(field) {
  field.setAttribute('aria-expanded','false');
  field.removeAttribute('aria-activedescendant');
  document.getElementById('channel-directory-suggestions').hidden=true;
}
function showChannelSuggestions(field) {
  const list=document.getElementById('channel-directory-suggestions');
  const suggestions=channelDirectoryMatches(field.value).sort((a,b)=>a.name.localeCompare(b.name,locale()));
  if (!suggestions.length) return closeChannelSuggestions(field);
  list.innerHTML=suggestions.map((item,index)=>`<li id="channel-suggestion-${index}" role="option"
    aria-selected="false" data-channel-suggestion="${esc(item.name)}"><strong>${esc(item.name)}</strong>
    ${item.ownerName?`<small>${esc(item.ownerName)}</small>`:''}</li>`).join('');
  list.hidden=false;
  field.setAttribute('aria-expanded','true');
  field.removeAttribute('aria-activedescendant');
}
function pickChannelSuggestion(field,option) {
  field.value=option.dataset.channelSuggestion;
  channelDirectoryQuery[channelDirectoryTab]=field.value;
  refreshChannelDirectory();
  closeChannelSuggestions(field);
}
document.addEventListener('focusin',event=>{
  if (event.target.id==='channel-directory-query') showChannelSuggestions(event.target);
});
document.addEventListener('focusout',event=>{
  if (event.target.id==='channel-directory-query') closeChannelSuggestions(event.target);
});
document.addEventListener('pointerdown',event=>{
  if (event.target.closest('[data-channel-suggestion]')) event.preventDefault();
});
document.addEventListener('keydown',event=>{
  const field=event.target;
  if (field.id!=='channel-directory-query' || event.isComposing) return;
  const list=document.getElementById('channel-directory-suggestions');
  if (event.key==='Escape' && !list.hidden) {
    event.preventDefault();
    closeChannelSuggestions(field);
  }
  if (event.key==='Enter' && !list.hidden) {
    const chosen=list.querySelector('[aria-selected="true"]');
    if (!chosen) return;
    event.preventDefault();
    pickChannelSuggestion(field,chosen);
  }
  if (!['ArrowDown','ArrowUp'].includes(event.key)) return;
  if (list.hidden) showChannelSuggestions(field);
  if (list.hidden) return;
  event.preventDefault();
  const options=[...list.children];
  const index=options.findIndex(option=>option.getAttribute('aria-selected')==='true');
  const next=options[index<0?(event.key==='ArrowDown'?0:options.length-1):
    (index+(event.key==='ArrowDown'?1:-1)+options.length)%options.length];
  if (index>=0) options[index].setAttribute('aria-selected','false');
  next.setAttribute('aria-selected','true');
  field.setAttribute('aria-activedescendant',next.id);
  next.scrollIntoView({block:'nearest'});
});
function channelDirectoryRows() {
  const tab=channelDirectoryTab;
  const isChannels=tab==='channels';
  const byId=new Map((state.streamPlaylists||[]).map(list=>[list.id,list]));
  const query=channelDirectoryQuery[tab];
  const cards=frameUsesCards(isChannels?'channels':'channelPlaylists');
  const controls=(item,kind)=>item.canEdit?[
    button('pencil',tr('Modifier'),'edit-stream-resource','ghost',`data-kind="${kind}" data-id="${esc(item.id)}"`),
    ''
  ].join(''):'';
  const row=item=>{
    const current=isChannels&&item.id===state.activeStreamChannel;
    const participants=item.participants||[];
    const status=item.live?'live':current?'current':participants.length?'occupied':'idle';
    const statusLabel=item.live?labText('En direct','Live'):current?labText('Actuel','Current'):participants.length?labText('Occupé','In use'):labText('Hors antenne','Off air');
    const expanded=channelDirectoryOpen[tab].has(item.id);
    const title=esc(item.name),id=esc(item.id),extraId=`channel-extra-${tab}-${id}`;
    const playlists=(item.playlistIds||[]).map(id=>byId.get(id)).filter(Boolean);
    const countPlaylists=`${playlists.length} ${labText(playlists.length===1?'playlist':'playlists',playlists.length===1?'playlist':'playlists')}`;
    const countPeople=`${participants.length} ${labText(participants.length===1?'personne':'personnes',participants.length===1?'person':'people')}`;
    const order=['owner','admin','broadcast','moderate','read'];
    const rights={owner:'Propriétaire',admin:'Administrateur',...sharingPermissions};
    const access=[...(item.access||[])].sort((a,b)=>order.indexOf(a.permission)-order.indexOf(b.permission)||a.name.localeCompare(b.name,locale()));
    const permission=item.canEdit?tr('Propriétaire'):tr(sharingPermissions[item.permission||(item.canBroadcast?'broadcast':'read')]);
    const listen=`<a class="icon channel-icon-link" href="/ecouter?channel=${encodeURIComponent(item.id)}" target="_blank" rel="noopener" title="${tr('Écouter')}" aria-label="${tr('Écouter')} · ${title}">${icon('headphones')}</a>`;
    return `<article class="channel-directory-row" data-channel-dir-status="${isChannels?status:'playlist'}">
      <div class="channel-directory-row-main">
        <h3><button type="button" class="channel-directory-detail-toggle" data-action="channel-directory-detail" data-id="${id}" aria-expanded="${expanded}" aria-controls="${extraId}" title="${title}">
          <span class="channel-directory-symbol">${icon(isChannels?(item.live?'radio':'radio-tower'):'disc-3')}</span>
          <span class="channel-directory-title"><strong>${title}</strong><small>${isChannels?`
            <span class="channel-directory-status">${esc(statusLabel)}</span><span>${esc(countPlaylists)}</span>
          `:`<span>${titleCount(item.tracks.length)}</span>`}</small>
          ${''}</span>
          ${icon('chevron-down','channel-directory-chevron')}
        </button></h3>
        ${isChannels?`<div class="channel-directory-row-actions">
          <button type="button" class="ghost channel-join" data-action="join-channel" data-id="${id}"
            title="${esc(labText('Rejoindre','Join')+' · '+item.name)}" aria-label="${esc(labText('Rejoindre','Join')+' · '+item.name)}">
            ${icon('log-in')}<span>${labText('Rejoindre','Join')}</span></button>
          ${button('history',tr('Historique de diffusion'),'inspect-stream-history','icon',`data-id="${id}"`)}
          ${item.canDelete?button('trash-2',labText('Supprimer le canal','Delete channel')+' · '+item.name,'delete-stream-channel','icon channel-directory-delete',`data-id="${id}" aria-haspopup="dialog"`):''}
        </div>`:''}
      </div>
      <div id="${extraId}" class="channel-directory-extra" ${expanded?'':'hidden'}>${!expanded?'':isChannels?`
        <div class="channel-directory-extra-top"><span class="muted">Studio local</span><div class="actions">${controls(item,'channel')}</div></div>
        <div class="channel-directory-details-grid">
          <section><h4>${tr('Playlists associées')}</h4>
            ${playlists.length?`<ul class="channel-directory-linked">${playlists.map(playlist=>`<li><button type="button" class="link-btn" data-action="channel-directory-playlist" data-id="${esc(playlist.id)}">${icon('disc-3')}${esc(playlist.name)}</button></li>`).join('')}</ul>`:`<small class="muted">${tr('Aucune playlist.')}</small>`}</section>
          ${false?`<section><h4>${tr('Droits du canal')}</h4><ul class="channel-directory-permissions">${access.map(person=>`<li><span>${esc(person.name)}</span><small>${tr(rights[person.permission])}</small></li>`).join('')}</ul></section>`:''}
        </div>`:`
        <div class="channel-directory-extra-top"><span class="muted">${titleCount(item.tracks.length)}</span><div class="actions">${controls(item,'playlist')}</div></div>
        ${item.tracks.length?`<ul class="channel-directory-tracks">${item.tracks.map(track=>`<li>${trackInfo(track,false)}<div class="actions">${listSource(track,item.canBroadcast)}</div></li>`).join('')}</ul>`:`<p class="muted">${labText('Playlist vide.','This playlist is empty.')}</p>`}`}</div>
    </article>`;
  };
  const visible=channelDirectoryMatches(query);
  if(isChannels) visible.sort((a,b)=>Number(b.live)-Number(a.live)||Number(b.id===state.activeStreamChannel)-Number(a.id===state.activeStreamChannel)||a.name.localeCompare(b.name,locale()));
  else visible.sort((a,b)=>a.name.localeCompare(b.name,locale()));
  return visible.length?`<div class="channel-directory-rows${cards?' channel-directory-cards':''}">${visible.map(row).join('')}</div>`:
    `<p class="channel-directory-empty empty">${query?labText('Aucun résultat pour cette recherche.','No results match your search.'):isChannels&&channelDirectoryLive?labText('Aucun canal en direct.','No channels are live.'):tr(isChannels?'Aucun canal de diffusion.':'Aucune playlist.')}</p>`;
}
function refreshChannelDirectory() {
  const results=document.getElementById('channel-directory-results');
  if (results) {results.innerHTML=channelDirectoryRows();icons();}
}
function streamChannelsView() {
  const channels=state.streamChannels||[];
  const lists=state.streamPlaylists||[];
  const live=channels.filter(item=>item.live).length;
  const tab=channelDirectoryTab;
  const isChannels=tab==='channels';
  const queryLabel=isChannels?labText('Rechercher un canal','Search channels'):labText('Rechercher une playlist','Search playlists');
  const sectionName=isChannels?tr('Canaux de diffusion'):tr('Listes de lecture');
  const section=(id,label,count)=>`<button type="button" data-action="channel-directory-tab" data-id="${id}" aria-pressed="${tab===id}">${icon(id==='channels'?'radio-tower':'disc-3')}<span>${label}</span><small>${count}</small></button>`;
  return `<section class="channel-directory" aria-label="${esc(sectionName)}">
    <div class="channel-directory-head">
      <div class="channel-directory-tabs" role="group" aria-label="${labText('Type de contenu','Content type')}">
        ${section('channels',labText('Canaux','Channels'),channels.length)}
        ${section('playlists',labText('Playlists','Playlists'),lists.length)}
      </div>
      ${false? `<label class="channel-directory-account">${icon('users-round')}<select id="stream-studio-choice" aria-label="${tr('Espace à consulter')}">
        ${(state.studioAccounts||[]).map(account=>`<option value="${esc(account.id)}" ${state.studioId===account.id?'selected':''}>${esc(account.name)}</option>`).join('')}
      </select></label>`:''}
    </div>
    <div class="channel-directory-toolbar">
      <div class="channel-directory-search-wrap">
        <label class="channel-directory-search">${icon('search')}<input type="search" id="channel-directory-query" role="combobox"
          aria-label="${esc(queryLabel)}" placeholder="${esc(queryLabel)}" value="${esc(channelDirectoryQuery[tab])}"
          aria-controls="channel-directory-suggestions" aria-expanded="false" aria-autocomplete="list" autocomplete="off"></label>
        <ul id="channel-directory-suggestions" role="listbox" aria-label="${labText('Suggestions','Suggestions')}" hidden></ul>
      </div>
      <div class="channel-directory-tools">
        ${isChannels?`<button type="button" class="channel-directory-live" data-action="channel-directory-live" aria-pressed="${channelDirectoryLive}" title="${labText('Afficher uniquement les canaux en direct','Show live channels only')}"><span></span>${labText('En direct','Live')} <b>${live}</b></button>`:''}
        ${frameLayoutButton(isChannels?'channels':'channelPlaylists')}
        ${state.ownContext!==false?`<button type="button" class="channel-directory-create" data-action="edit-stream-resource" data-kind="${isChannels?'channel':'playlist'}" aria-label="${tr(isChannels?'Créer un canal':'Créer une playlist')}">${icon('plus')}<span>${labText(isChannels?'Canal':'Playlist',isChannels?'Channel':'Playlist')}</span></button>`:''}
      </div>
    </div>
    <div id="channel-directory-results" role="region" aria-label="${esc(sectionName)}">${channelDirectoryRows()}</div>
  </section>${isChannels?streamActivityPanel():''}`;
}
function playlistDestinationFields() {
  const channels=(state.streamChannels||[]).filter(channel=>channel.canEdit);
  if (!channels.length) return '';
  return `<fieldset class="rules stream-resource-entries"><legend>${tr('Ajouter à des canaux')}</legend>
    ${channels.map(channel=>`<label class="check"><input type="checkbox" name="channelId" value="${esc(channel.id)}"> ${esc(channel.name)}</label>`).join('')}
    <p class="muted">${tr('Les personnes ayant accès à un canal pourront consulter les playlists qui y sont ajoutées.')}</p>
  </fieldset>`;
}
const playlistDestinationIds=()=>[...dialog.querySelectorAll('input[name="channelId"]:checked')].map(input=>input.value);
function streamPlaylistPicker(tracks,selected,{showActions=true,groupArtists=false}={}) {
  const layoutId=groupArtists?(view==='simple'?'simpleAddTracks':'addTracks'):'channelPlaylistTracks';
  const layout=frameUsesCards(layoutId)?'cards':'list';
  const artistName=track=>track.artist?.trim() || tr('Artiste non renseigné');
  const artists=new Map(tracks.map(track=>[artistIdentity(artistName(track)),artistName(track)]));
  const artistOptions=[...artists].sort((a,b)=>a[1].localeCompare(b[1],locale()))
    .map(([id,name])=>`<option value="${esc(id)}">${esc(name)}</option>`).join('');
  return `<div class="playlist-picker-filters">
    <label>${tr('Titre ou artiste')}<input type="search" name="trackQuery"></label>
    ${groupArtists?button('users-round',tr('Grouper par artiste'),'group-picker-artists','ghost','aria-pressed="false"'):
      `<label>${tr('Artiste')}<select name="trackArtist"><option value="">${tr('Tous les artistes')}</option>${artistOptions}</select></label>`}
    ${frameLayoutButton(layoutId)}
  </div>
  <div class="playlist-picker-results" data-picker-layout="${layout}">
    <div class="explore-grid track-card-flow" tabindex="0" role="region" aria-label="${tr('Titres de la playlist')}">
      ${tracks.map(track=>`<article class="explore-tile" data-artist="${esc(artistIdentity(artistName(track)))}" data-artist-name="${esc(artistName(track))}" data-search="${esc(track.title+' '+artistName(track))}">
        ${explorationCoverCard(track,`data-playlist-track="${esc(track.id)}" aria-pressed="${selected.has(track.id)}" ${track.readOnly?'disabled':''}`,
          `<span class="playlist-track-check" aria-hidden="true">${icon('check')}</span>`)}
        ${track.readOnly?`<span class="tag">${tr('Consultation')}</span>`:''}
        ${showActions?`<div class="actions explore-card-actions">${previewButton(track)}${copyTrackLink(track)}</div>`:''}
      </article>`).join('')}
    </div>
    <p class="empty" data-picker-empty hidden>${tr(tracks.length?'Aucun titre correspondant.':'Ajoutez des titres à votre bibliothèque pour les inclure ici.')}</p>
  </div>`;
}

function bindStreamPlaylistPicker(form,selected,onSelectionChange) {
  const grid=form.querySelector('.explore-grid');
  const tiles=[...grid.children];
  const artistFilter=form.elements.trackArtist;
  const groupButton=form.querySelector('[data-action="group-picker-artists"]');
  const empty=form.querySelector('[data-picker-empty]');
  const status=form.querySelector('[data-picker-count]');
  const selectAll=form.querySelector('[data-action="picker-select-all"]');
  const deselectAll=form.querySelector('[data-action="picker-deselect-all"]');
  const visibleCards=()=>grid.querySelectorAll('.explore-tile:not([hidden]) > [data-playlist-track]:not(:disabled)');
  const updateCount=()=>{
    if (onSelectionChange) onSelectionChange();
    else status.textContent=`${tr('Sélection')} · ${titleCount(selected.size)}`;
    if (selectAll) selectAll.disabled=![...visibleCards()].some(card=>!selected.has(card.dataset.playlistTrack));
    if (deselectAll) deselectAll.disabled=!selected.size;
  };
  if (selectAll) selectAll.onclick=()=>{
    for (const card of visibleCards()) {
      selected.add(card.dataset.playlistTrack);
      card.setAttribute('aria-pressed','true');
    }
    updateCount();
  };
  if (deselectAll) deselectAll.onclick=()=>{
    selected.clear();
    for (const card of grid.querySelectorAll('[data-playlist-track][aria-pressed="true"]')) {
      card.setAttribute('aria-pressed','false');
    }
    updateCount();
  };
  const filter=()=>{
    const query=form.elements.trackQuery.value;
    const artist=artistFilter?.value;
    let visible=0;
    for (const tile of tiles) {
      tile.hidden=!!(artist && tile.dataset.artist!==artist) || !matches(tile.dataset.search,query);
      if (!tile.hidden) visible++;
    }
    for (const section of grid.querySelectorAll('.artist-result-group')) {
      section.hidden=!section.querySelector('.explore-tile:not([hidden])');
    }
    grid.hidden=!visible;
    empty.hidden=!!visible;
    grid.scrollTop=0;
    updateCount();
  };
  form.elements.trackQuery.oninput=filter;
  form.elements.trackQuery.onkeydown=event=>{ if (event.key==='Enter' && !event.isComposing) event.preventDefault(); };
  if (artistFilter) artistFilter.onchange=filter;
  if (groupButton) groupButton.onclick=()=>{
    const grouped=groupButton.getAttribute('aria-pressed')!=='true';
    groupButton.setAttribute('aria-pressed',String(grouped));
    grid.classList.toggle('playlist-picker-grouped',grouped);
    if (grouped) {
      const artists=groupByArtist(tiles,tile=>({artist:tile.dataset.artistName}));
      grid.innerHTML=artistSections(artists,()=>'<div class="explore-grid track-card-flow"></div>');
      const groups=grid.querySelectorAll('.artist-result-group>.explore-grid');
      artists.forEach(({entries},index)=>groups[index].append(...entries));
      icons();
    } else {
      grid.replaceChildren(...tiles);
    }
    filter();
  };
  grid.onclick=event=>{
    const card=event.target.closest('[data-playlist-track]');
    if (!card || card.disabled) return;
    const id=card.dataset.playlistTrack;
    const wasSelected=selected.delete(id);
    if (!wasSelected) selected.add(id);
    card.setAttribute('aria-pressed',String(!wasSelected));
    updateCount();
  };
  filter();
}

function confirmChannelDeletion(id) {
  const item=state?.streamChannels?.find(channel=>channel.id===id && channel.canDelete);
  if (!item || document.getElementById('delete-channel-dialog')) return;
  const confirmation=document.createElement('dialog');
  confirmation.id='delete-channel-dialog';
  confirmation.setAttribute('role','alertdialog');
  confirmation.setAttribute('aria-labelledby','delete-channel-title');
  confirmation.setAttribute('aria-describedby','delete-channel-warning');
  const label=labText('Supprimer le canal','Delete channel');
  confirmation.innerHTML=`<h2 id="delete-channel-title">${label}</h2><form class="form">
    <div id="delete-channel-warning">
      <p><strong>${esc(item.name)}</strong></p>
      <p>${item.live
        ? labText('Arrêtez la diffusion avant de supprimer ce canal.','Stop broadcasting before deleting this channel.')
        : labText('La file, les droits et l’historique de ce canal seront supprimés définitivement. Les playlists associées et les titres du catalogue seront conservés.',
                  'This channel’s queue, access and history will be permanently deleted. Linked playlists and catalog tracks will be kept.')}</p>
    </div>
    <p class="form-error" role="status" hidden></p>
    <div class="modal-actions"><button type="button" class="ghost" autofocus>${tr(item.live?'Fermer':'Annuler')}</button>
      ${item.live?'':`<button type="submit" class="btn channel-delete-confirm">${label}</button>`}</div>
    </form>`;
  const form=confirmation.querySelector('form');
  const cancel=form.querySelector('button[type=button]');
  const submit=form.querySelector('button[type=submit]');
  const error=form.querySelector('.form-error');
  let pending=false;
  let deleted=false;
  cancel.onclick=()=>confirmation.close();
  confirmation.addEventListener('cancel',event=>{if(pending)event.preventDefault();});
  confirmation.addEventListener('close',()=>{
    confirmation.remove();
    const origin=!deleted && [...app.querySelectorAll('[data-action="delete-stream-channel"]')].find(button=>button.dataset.id===id);
    (origin || app.querySelector('.page-heading h1'))?.focus({preventScroll:true});
  },{once:true});
  form.onsubmit=async event=>{
    event.preventDefault();
    if (!submit || pending) return;
    pending=cancel.disabled=submit.disabled=true;
    error.hidden=true;
    try {
      const result=await run('delete-stream-channel',{id,confirmed:true},message=>{
        error.textContent=message;
        error.hidden=false;
      });
      if (result?.deletedChannelId!==id) return;
      deleted=true;
      channelDirectoryOpen.channels.delete(id);
      if (streamHistory?.id===id) {streamHistory=null;render(true);}
      confirmation.close();
      notice(labText('Canal supprimé.','Channel deleted.'));
    } finally {pending=cancel.disabled=submit.disabled=false;}
  };
  document.body.append(confirmation);
  confirmation.showModal();
  cancel.focus();
}
function streamResourceDialog(kind,id) {
  const channel=kind==='channel';
  const list=channel?state.streamChannels:state.streamPlaylists;
  const item=list?.find(resource=>resource.id===id);
  if (id && !item?.canEdit) return;
  const selected=new Set(channel?(item?.playlistIds||[]):(item?.tracks||[]).map(track=>track.id));
  const catalog=new Map();
  if (!channel) {
    for (const track of [...(item?.tracks||[]),...catalogTracks()]) {
      const key=trackKey(track);
      if (!track.sharedPlaylistId && !catalog.has(key)) catalog.set(key,track);
    }
  }
  const options=channel ? (state.streamPlaylists||[]).filter(list=>list.canEdit) :
    [...catalog.values()].sort((a,b)=>a.title.localeCompare(b.title,locale()));
  const confirm=tr(channel || item?'Enregistrer':'Créer une playlist');
  const entriesMarkup=channel?`<fieldset class="rules stream-resource-entries"><legend>${tr('Playlists associées')}</legend>
    ${options.length?options.map(option=>`<label class="check"><input type="checkbox" name="entry" value="${esc(option.id)}" ${selected.has(option.id)?'checked':''}>
      ${esc(option.name)}</label>`).join(''):`<p class="muted">${tr('Créez une playlist pour l’associer à ce canal.')}</p>`}
    </fieldset>`:streamPlaylistPicker(options,selected)+playlistDestinationFields();
  modal(tr(channel?(item?'Modifier le canal':'Créer un canal'):(item?'Modifier la playlist':'Créer une playlist')),
    `<label>${tr('Nom')}<input name="name" maxlength="80" required value="${esc(item?.name||'')}"></label>
    ${entriesMarkup}<div class="playlist-picker-footer">${channel?'':'<span data-picker-count role="status"></span>'}${modalButtons(confirm)}</div>`,async({name})=>{
      const entries=channel?[...dialog.querySelectorAll('input[name="entry"]:checked')].map(input=>input.value):[...selected];
      const error=dialog.querySelector('.form-error');
      if (await run(channel?'stream-channel':'stream-playlist',{id,name,entries,channelIds:playlistDestinationIds()},message=>error.textContent=message)) dialog.close();
    });
  if (!channel) {
    dialog.dataset.playlistPicker='';
    bindStreamPlaylistPicker(dialog.querySelector('form'),selected);
  }
}
function banHistoryEvent(label,timestamp,actor) {
  return `<li><strong>${label}</strong>
    <time datetime="${new Date(timestamp).toISOString()}">${dateTimeFormat.format(timestamp)}</time>
    <span>${esc(actor)}</span>
  </li>`;
}
function banResults() {
  const {query,scope,status}=banFilters;
  const entries=state.bans.filter(entry=>{
    const type=entry.scope==='artist'?'artist':'track';
    if (scope && scope!==type) return false;
    if (status && status!==(entry.revokedAt?'lifted':'active')) return false;
    return matches([entry.artist,entry.track?.title,entry.track?.artist,tr(banReasons[entry.reason]),
      entry.bannedBy,entry.revokedBy].filter(Boolean).join(' '),query);
  }).sort((a,b)=>(b.revokedAt||b.bannedAt)-(a.revokedAt||a.bannedAt));
  return entries.map(entry=>`<article class="ban-entry submission">
    ${entry.scope==='artist'? `<div class="track-main"><div class="track-copy"><strong>${esc(entry.artist)}</strong><small>${tr('Artiste')}</small></div></div>`:trackInfo(entry.track,false)}
    <div class="ban-info"><strong>${tr(banReasons[entry.reason])}</strong>
      <ol class="ban-events">
        ${banHistoryEvent(tr('Bannissement appliqué'),entry.bannedAt,entry.bannedBy)}
        ${entry.revokedAt?banHistoryEvent(tr('Bannissement levé.'),entry.revokedAt,entry.revokedBy):''}
      </ol>
    </div>
    ${entry.revokedAt?`<div class="actions"><span class="tag">${tr('Levée')}</span>${button('trash-2',tr('Effacer cette entrée'),'delete-ban-history-entry','mini',`data-id="${esc(entry.id)}"`)}</div>`:button('unlock',tr(entry.scope==='artist'?'Lever le bannissement de l’artiste':'Lever le bannissement'),'unban-track','ghost',`data-id="${esc(entry.id)}"`)}
    ${listSource(entry.track)}
  </article>`).join('') || `<p class="empty">${tr(state.bans.length?'Aucun bannissement correspondant.':'Aucun bannissement enregistré.')}</p>`;
}
function banlist() {
  const hasActive=state.bans.some(entry=>!entry.revokedAt);
  const hasLifted=state.bans.some(entry=>entry.revokedAt);
  return panel(tr('Historique des bannissements'),'ban',`
    <div class="form filter-grid">
      <label>${tr('Rechercher dans la Banlist')}<input type="search" data-ban-filter="query" value="${esc(banFilters.query)}" placeholder="${tr('Titre, artiste, motif ou modérateur')}"></label>
      <label>${tr('Type de bannissement')}<select data-ban-filter="scope">
        <option value="">${tr('Tous les types')}</option>
        <option value="artist" ${banFilters.scope==='artist'?'selected':''}>${tr('Artiste')}</option>
        <option value="track" ${banFilters.scope==='track'?'selected':''}>${tr('Titre')}</option>
      </select></label>
      <label>${tr('Statut')}<select data-ban-filter="status">
        <option value="">${tr('Tous les statuts')}</option>
        <option value="active" ${banFilters.status==='active'?'selected':''}>${tr('Actif')}</option>
        <option value="lifted" ${banFilters.status==='lifted'?'selected':''}>${tr('Levée')}</option>
      </select></label>
    </div>
    <div id="ban-results">${banResults()}</div>`,`<div class="actions ban-history-actions">
      ${frameLayoutButton('banlist')}
      ${button('unlock',tr('Tout débannir'),'unban-all','ghost',hasActive?'':'disabled')}
      ${button('trash-2',tr('Effacer l’historique des bans levés'),'clear-ban-history','ghost',hasLifted?'':'disabled')}
    </div>`);
}
const expandedSongPanels={
  moderation:{title:'Propositions à modérer',render:()=>pending(true,true)},
  broadcast:{title:'Propositions de diffusion',render:()=>suggestions(false,true)},
  recent:{title:'Déjà jouées il y a moins de 6 heures',render:()=>suggestions(true,true)},
  history:{title:'Titres déjà joués',render:()=>historyToggle(true)}
};
function refreshProposals() {
  if (!proposalsDialog.open) return;
  const kind=proposalsDialog.dataset.kind;
  if (!state || (kind==='moderation' && !moderator())) return proposalsDialog.close();
  refreshDialogLayout(proposalsDialog,proposalFrame(kind==='history'?'played':kind,true));
  const body=proposalsDialog.querySelector('.expanded-proposals-body');
  const selector='.proposal-list, .studio-card-grid, .broadcast-artist-results';
  const list=body.querySelector(selector);
  const scroll=list?.scrollTop || 0;
  const focus=document.activeElement;
  const pass=focus?.closest('[data-history-passes]')?.dataset.historyPasses;
  body.innerHTML=expandedSongPanels[kind].render();
  const updated=body.querySelector(selector);
  if (updated) updated.scrollTop=scroll;
  if (list===focus) updated?.focus({preventScroll:true});
  else if (focus?.matches('[data-action="group-artists"]') && focus.dataset.id==='broadcast') {
    body.querySelector('[data-action="group-artists"]')?.focus({preventScroll:true});
  } else if (focus?.matches('.broadcast-artist-group > summary')) {
    const artist=focus.parentElement.dataset.broadcastArtist;
    [...body.querySelectorAll('.broadcast-artist-group')].find(group=>group.dataset.broadcastArtist===artist)
      ?.querySelector('summary').focus({preventScroll:true});
  } else if (pass) {
    [...body.querySelectorAll('[data-history-passes]')].find(item=>item.dataset.historyPasses===pass)?.querySelector('summary').focus({preventScroll:true});
  } else if (list?.contains(focus)) {
    const replacement=[...body.querySelectorAll('button')].find(item=>item.dataset.id===focus.dataset.id && item.dataset.action===focus.dataset.action);
    (replacement||updated)?.focus({preventScroll:true});
  }
  icons();
}
function showProposals(kind) {
  if (!Object.hasOwn(expandedSongPanels,kind) || (kind==='moderation' && !moderator())) return;
  proposalsDialog.dataset.kind=kind;
  proposalsDialog.innerHTML=`<header class="expanded-proposals-header">
    <h2 id="proposals-dialog-title">${tr(expandedSongPanels[kind].title)}</h2>
    <div class="actions">${frameLayoutButton(proposalFrame(kind==='history'?'played':kind,true))}${button('x',tr('Fermer'),'close-proposals','ghost')}</div>
  </header><p class="expanded-proposals-feedback muted" role="status"></p><div class="expanded-proposals-body"></div>`;
  proposalsDialog.showModal();
  refreshProposals();
}
function banTrackDialog(id) {
  const track=[...state.pending,state.current,...state.queue,...state.library,...state.history,
    ...state.playlists.flatMap(list=>list.tracks),...(state.simpleSuggestions||[])].find(item=>item?.id===id);
  if (!track) return;
  banDialog('ban-track',id,track.title);
}
function banDialog(action,id,name,preview=false) {
  const artist=action==='ban-artist';
  const confirmation=preview || (!artist && dialog.open && dialog.hasAttribute('data-portfolio-artist')) ? portfolioBanDialog : dialog;
  modal(tr(artist?'Bannir un artiste':'Bannir un titre'),`<p>${esc(name)}</p>
    ${artist?`<p class="muted">${tr('Les titres de cet artiste seront retirés de la file et de la modération. Ses nouvelles soumissions seront refusées.')}</p>`:''}
    <label>${tr('Motif')}<select name="reason" required><option value="">${tr('Choisir un motif')}</option>
      ${Object.entries(banReasons).map(([key,label])=>`<option value="${key}">${tr(label)}</option>`).join('')}
    </select></label>${modalButtons(tr('Bannir'))}`,async({reason})=>{
    if (await run(action,{id,reason,...(preview?{preview:true}:{})},message=>confirmation.querySelector('.form-error').textContent=message)) {
      confirmation.close();
      const message=tr(artist?'Artiste banni.':'Titre banni.');
      if (preview) { refreshPreviewActions(id); notice(message,'header'); }
      else if (confirmation===portfolioBanDialog) portfolioFeedback(message);
      else notice(message,'header');
    }
  },confirmation);
}

function previewActions({track,pendingId,ban}) {
  const action=(iconName,label,name,id=track.id,disabled=false)=>
    button(iconName,tr(label),'preview-command','ghost',`data-command="${name}" data-id="${esc(id)}" ${disabled?'disabled':''}`);
  const playingHere=state.playing && state.current && trackKey(state.current)===trackKey(track);
  return `${operator()&&!track.banned?action('play','Diffuser maintenant','play-now'):''}
    ${!track.banned && (operator()||pendingId)?
      action('list-plus',pendingId?'Valider et ajouter en fin de file':'Ajouter à la file',pendingId?'approve-keep':'enqueue-catalog',pendingId||track.id)+
      action('arrow-up-to-line',pendingId?'Valider et prioriser':'Prioriser dans la file',pendingId?'approve':'prioritize-catalog',pendingId||track.id):''}
    ${moderator()?(ban?action('unlock',ban.scope==='artist'?'Lever le bannissement de l’artiste':'Lever le bannissement','unban-track',ban.id):
      action('ban','Bannir ce titre','ban-track',track.id,playingHere)) : ''}`;
}
const sunoDialog=document.createElement('dialog');
sunoDialog.id='easy-suno-player';
sunoDialog.setAttribute('aria-labelledby','easy-suno-heading');
document.body.append(sunoDialog);
function hideSunoPlayer() {
  if (sunoDialog.open) sunoDialog.close();
  sunoDialog.replaceChildren();
  delete sunoDialog.dataset.playback;
}
sunoDialog.addEventListener('close',()=>{
  if (!sunoDialog.open) hideSunoPlayer();
});
function showSunoPlayer() {
  const track=state?.current;
  const src=sunoEmbedUrl(track);
  if (!src || sunoDialog.open && sunoDialog.dataset.playback===state.playbackId) return;
  if (sunoDialog.open) hideSunoPlayer();
  closePreview();
  audio.pause();
  sunoDialog.dataset.playback=state.playbackId;
  const name=labText('Lecteur Suno intégré','Embedded Suno player');
  sunoDialog.innerHTML=`<header class="preview-header"><h2 id="easy-suno-heading">${name}</h2>${button('x',tr('Fermer'),'close-suno-player','icon','autofocus')}</header>
    <p><strong>${esc(track.title)}</strong></p>
    <iframe src="${esc(src)}" title="${name}" allow="autoplay; encrypted-media; fullscreen" allowfullscreen style="width:100%;height:250px;border:0;border-radius:.75rem"></iframe>
    <p class="muted">${labText('Appuie sur Lecture dans le lecteur Suno, puis sur Titre suivant quand le morceau se termine.',
      'Press Play in the Suno player, then Next track when the song ends.')}</p>
    <div class="modal-actions"><a class="ghost" href="${esc(track.url)}" target="_blank" rel="noopener noreferrer">${labText('Ouvrir sur Suno','Open on Suno')}</a>
      ${button('skip-forward',tr('Titre suivant'),'next','btn')}</div>`;
  sunoDialog.showModal();
  icons();
}
function previewMedia(track) {
  const {video}=track;
  let embed;
  if (video?.provider==='YouTube' && /^[\w-]{11}$/.test(video.id)) embed='https://www.youtube-nocookie.com/embed/'+video.id+'?playsinline=1';
  if (video?.provider==='Vimeo' && /^\d{1,15}$/.test(video.id)) {
    embed='https://player.vimeo.com/video/'+video.id+(/^[a-f\d]{10}$/i.test(video.hash||'')?'?h='+video.hash:'');
  }
  embed ||= sunoEmbedUrl(track);
  if (embed) return `<iframe src="${esc(embed)}" title="${tr('Lecteur de préécoute')}" allow="autoplay; encrypted-media; fullscreen" allowfullscreen></iframe>`;
  return track.src?`<audio controls preload="metadata" src="${esc(track.src)}" aria-label="${tr('Lecteur de préécoute')}"></audio>`:'';
}
async function openPreview(id) {
  if (!canPreview() || previewDialog.open) return;
  const token=++previewRequestId;
  previewDialog.dataset.track=id;
  previewDialog.innerHTML=`<header class="preview-header"><h2 id="preview-title">${tr('Préécoute')}</h2>${button('x',tr('Fermer'),'close','icon','autofocus')}</header>
    <div data-preview-body></div><p data-preview-message role="status">${tr('Chargement…')}</p>`;
  previewDialog.showModal();
  syncLocalMonitor();
  icons();
  try {
    const data=await request('preview?id='+encodeURIComponent(id));
    if (token!==previewRequestId || !previewDialog.open || !canPreview()) return;
    const {track}=data;
    previewDialog.dataset.title=track.title;
    const player=previewMedia(track);
    previewDialog.querySelector('[data-preview-body]').innerHTML=`${trackInfo(track,false)}
      ${player || `<p class="muted">${tr('Préécoute indisponible pour ce titre.')}</p>`}
      <p class="muted">${tr('La préécoute est locale à cet onglet.')}</p>
      <div class="actions preview-actions">${previewActions(data)}</div>`;
    const status=previewDialog.querySelector('[data-preview-message]');
    status.textContent='';
    const localAudio=previewDialog.querySelector('audio');
    localAudio?.addEventListener('error',()=>status.textContent=tr('Préécoute indisponible pour ce titre.'));
    localAudio?.play().catch(()=>{});
    icons();
  } catch(error) {
    if (token===previewRequestId && previewDialog.open) previewDialog.querySelector('[data-preview-message]').textContent=error.message;
  }
}
async function refreshPreviewActions(id) {
  const token=previewRequestId;
  try {
    const data=await request('preview?id='+encodeURIComponent(id));
    if (token===previewRequestId && previewDialog.open && canPreview()) {
      previewDialog.querySelector('.preview-actions').innerHTML=previewActions(data);
      icons();
    }
  } catch(error) {
    if (token===previewRequestId && previewDialog.open) previewDialog.querySelector('[data-preview-message]').textContent=error.message;
  }
}
function installHelp() {
  modal(tr('Installer la régie'),`<ul class="install-steps">
    <li><strong>Windows · Chrome / Edge</strong><p>${tr('Ouvre le menu du navigateur et choisis l’option d’installation de l’application ou du site.')}</p></li>
    <li><strong>Android · Chrome</strong><p>${tr('Dans le menu ⋮, choisis Ajouter à l’écran d’accueil, puis Installer si l’option apparaît.')}</p></li>
    <li><strong>iPhone · Safari</strong><p>${tr('Dans le menu Partager, choisis Sur l’écran d’accueil. Active Ouvrir comme app web si l’option apparaît, puis touche Ajouter.')}</p></li>
  </ul><div class="modal-actions">${button('x',tr('Fermer'),'close','ghost')}</div>`);
}
const migratedThemeAccounts=new Set();
async function changeThemes(data) {
  const account=state?.user.id;
  const result=await request('themes',data);
  if (state?.user.id!==account || !state) return;
  if (!(result.serverRevision<state.serverRevision)) {
    state.themes=result.themes;
    state.serverRevision=result.serverRevision ?? state.serverRevision;
    setThemeCatalog(result.themes);
  }
  return result;
}
async function migrateThemes(account) {
  if (migratedThemeAccounts.has(account)) return;
  const entries=Object.entries(legacyThemes());
  if (!entries.length) return;
  migratedThemeAccounts.add(account);
  try {
    for (let offset=0;offset<entries.length;offset+=50) {
      const items=entries.slice(offset,offset+50);
      if (!await changeThemes({action:'import',items})) return;
      clearLegacyThemes(items.map(([id])=>id));
    }
    render(true);
  } catch {
    migratedThemeAccounts.delete(account);
  }
}
function themeEditor(id) {
  if (id && !themeRights(id).canEdit) return;
  const data=themeColors(themePalette(id));
  const fonts=Object.entries(themeFonts);
  const fontGroup=font=>font.group || 'Polices classiques';
  const fontGroups=[...new Set(fonts.map(([,font])=>fontGroup(font)))];
  modal(tr(id?'Modifier le thème':'Créer un thème'),`
    <label>${tr('Nom du thème')}<input name="name" maxlength="40" required value="${id?esc(data.name):''}"></label>
    <label>${tr('Titre du site')}<input name="title" maxlength="60" placeholder="Stream On Air" value="${esc(data.title || '')}"></label>
    <div class="theme-color-fields">${Object.entries(themeColorFields).map(([field,label])=>`
      <label>${tr(label)}<input name="${field}" type="color" value="${data[field]}"></label>`).join('')}
    </div>
    <label>${tr('Police des titres')}<select name="font">${fontGroups.map(group=>`
      <optgroup label="${tr(group)}">${fonts.filter(([,font])=>fontGroup(font)===group).map(([key,{label}])=>
        `<option value="${key}" ${key===data.font?'selected':''}>${tr(label)}</option>`).join('')}</optgroup>`).join('')}</select>
    </label>
    <figure class="theme-preview" data-theme-preview>
      <figcaption>${tr('Aperçu du thème')}</figcaption>
      <div><h3><img alt=""> <b></b></h3><p>${tr('Texte principal')}</p>
        <small>${tr('Texte secondaire')}</small>
        <select aria-label="${tr('Aperçu de la liste déroulante')}">
          <option>${tr('Choisir une playlist')}</option><option>${tr('Bibliothèque complète')}</option>
        </select>
        <span>${icon('play')} ${tr('Jouer maintenant')}</span>
      </div>
    </figure>
    <fieldset class="rules theme-icon-picker">
      <legend>${tr('Icône du site')}</legend>
      <div class="theme-icon-grid">${Object.entries(themeIcons).map(([key,label])=>`
        <label title="${esc(tr(label))}">
          <input type="radio" name="icon" value="${key}" ${key===(data.icon || 'classic')?'checked':''} aria-label="${esc(tr(label))}">
          <img alt="" src="${studioIcon(key)}" decoding="async">
        </label>`).join('')}
      </div>
      <p class="muted" data-theme-icon-name></p>
    </fieldset>
    ${modalButtons(tr('Enregistrer et appliquer'))}`,async values=>{
      try {
        const result=await changeThemes({action:'save',id,palette:values});
        if (!result) return;
        setTheme(result.id);
      } catch {
        dialog.querySelector('.form-error').textContent=tr('Impossible d’enregistrer le thème.');
        return;
      }
      dialog.close();
      render(true);
      document.getElementById('interface-theme')?.focus({preventScroll:true});
    });
  const form=dialog.querySelector('form');
  const preview=form.querySelector('[data-theme-preview]');
  const refresh=()=>{
    const values=Object.fromEntries(new FormData(form));
    applyPalette(preview,values);
    preview.querySelector('img').src=studioIcon(values.icon);
    form.querySelector('[data-theme-icon-name]').textContent=tr(themeIcons[values.icon]);
    preview.querySelector('h3 b').textContent=values.title.trim() || 'Stream On Air';
  };
  form.addEventListener('input',refresh);
  refresh();
}
function frameLayoutSettings() {
  const menuFrames={
    simple:['simpleDraftQueue','simpleQueue','simpleQueuePopup','simpleModerationPopup','simpleBroadcastPopup','simplePlayedPopup','simpleAddTracks'],
    studio:['queue','studioModeration','broadcast','broadcastPopup','recent','recentPopup','played','playedPopup'],
    queue:['queuePage','queuePopup'],
    moderation:['moderation','moderationPopup'],
    channels:['channels','channelPlaylists','channelPlaylistTracks'],
    history:['history'],
    exploration:['exploration'],
    library:['library','playlistMerge'],
    portfolio:['portfolio','portfolioTracks','portfolioAll'],
    banlist:['banlist'],
    addTracks:['addTracks']
  };
  return panel(tr('Affichage par cadre'),'layout-grid',`<div class="frame-layout-settings">
    <p class="muted">${tr('Ces préférences s’appliquent en mode Préférences enregistrées. Chaque fenêtre flottante peut avoir son propre affichage.')}</p>
    ${Object.entries(menuFrames).map(([menu,ids])=>{
      if (menu==='simple' && !canStartSimple()) return '';
      const visible=ids.filter(id=>moderator() || !['moderation','studioModeration','moderationPopup','simpleModerationPopup','banlist'].includes(id));
      return visible.length?`<section class="frame-layout-menu">
        <h3>${tr(labels[menu] || 'Ajouter des titres')}</h3>
        ${visible.map(id=>{
          const label=frameLayoutLabel(id);
          const selected=preferredFrameLayout(id);
          const followsGlobal=localStorage.getItem(frameLayoutKey+id)===null;
          return `<div class="frame-layout-row">
            <div class="frame-layout-name">
              <strong id="layout-name-${id}">${label}</strong>
              ${followsGlobal?`<small>${inheritedFrameLayouts[id]?tr('Hérite de')+' '+frameLayoutLabel(inheritedFrameLayouts[id]):tr('Par défaut dans le profil')}</small>`:
                `<button type="button" class="frame-layout-reset" data-action="reset-frame-layout" data-id="${id}">${tr('Réglage par défaut du profil')}</button>`}
            </div>
            <div class="frame-layout-choice" role="radiogroup" aria-labelledby="layout-name-${id}">
              ${[['list','list','Liste'],['cards','layout-grid','Cartes']].map(([value,symbol,title])=>`
                <label title="${tr(title)}">
                  <input id="frame-layout-${id}-${value}" type="radio" name="frame-layout-${id}" data-frame-layout="${id}" value="${value}" aria-label="${tr(title)}" ${selected===value?'checked':''}>
                  ${icon(symbol)}
                </label>`).join('')}
            </div>
          </div>`;
        }).join('')}
      </section>`:'';
    }).join('')}
  </div>`);
}
function settings() {
  const options=themeOptions();
  const groups=[...new Set(options.map(({group})=>group))];
  const selected=currentTheme();
  const {canEdit,canDelete}=themeRights(selected);
  const appearance=panel(tr('Apparence'),'palette',`<div class="form inner-panel appearance-form">
    <label>${tr('Langue de l’interface')}<select id="interface-language">
      <option value="fr" ${locale()==='fr'?'selected':''}>Français</option>
      <option value="en" ${locale()==='en'?'selected':''}>English</option>
    </select></label>
    <label>${tr('Taille des cartes')}<select id="interface-card-size">
      ${cardSizes.map(size=>`<option value="${size}" ${size===cardSize(state.user)?'selected':''}>${size===100?tr('100 % (taille normale)'):esc(new Intl.NumberFormat(locale(),{style:'percent'}).format(size/100))}</option>`).join('')}
    </select></label>
    <label>${tr('Thème')}<select id="interface-theme">
      ${groups.map(group=>`<optgroup label="${tr(group)}">${options.filter(option=>option.group===group).map(({id,name})=>
        `<option value="${id}" ${id===selected?'selected':''}>${esc(id.startsWith('custom-')?name:tr(name))}</option>`).join('')}</optgroup>`).join('')}
    </select></label>
    <div class="theme-actions">
      ${button('plus',tr('Créer un thème'),'create-theme','ghost')}
      ${canEdit?button('pencil',tr('Modifier le thème'),'edit-theme','ghost'):''}
      ${canDelete?button('trash-2',tr('Supprimer le thème'),'delete-theme','ghost'):''}
    </div>
  </div>`);
  const layouts=frameLayoutSettings();
  const install=panel(tr('Installation'),'download',`<div class="inner-panel form">
    ${installedApp()?`<p>${tr('La régie est installée.')}</p>`:button('download',tr('Installer la régie'),'install-app','btn')}
  </div>`);
  const profile=panel(tr('Mon profil'),'user-round',`<form id="profile-form" class="form inner-panel">
    <label>${tr('Nom affiché')}<input name="name" autocomplete="nickname" maxlength="50" required value="${esc(state.user.name)}"></label>
    <label>${tr('Couleur de l’avatar')}<span class="profile-color-picker">
      <input type="color" name="avatarColor" value="${avatarColor(state.user.avatarColor)||defaultAvatarColor}">
      <span data-avatar-preview>${profileAvatar(state.user.name,state.user.avatarColor)}</span>
    </span></label>
    <div class="form-error" aria-live="polite"></div>
    <button class="btn" type="submit">${icon('save')} ${tr('Enregistrer')}</button>
  </form>`);
  return `<div class="settings-grid">${appearance}${layouts}${profile}${install}${admin()?panel(tr('Configuration du studio'),'settings-2',`<form id="settings-form" class="form inner-panel">
    <label>${labText('Nom du studio','Studio name')}<input name="channel" maxlength="60" required value="${esc(state.channel)}"></label>
    <fieldset class="rules"><legend>${tr('Règles de diffusion')}</legend>
    <label>${tr('Traitement des propositions')}<select name="mode">${Object.entries(modes).map(([id,label])=>`<option value="${id}" ${id===state.mode?'selected':''}>${tr(label)}</option>`).join('')}</select></label>
    <label class="check"><input type="checkbox" name="radio" ${state.radio?'checked':''}> ${tr('Continuer avec la playlist quand la file est vide')}</label>
    <label class="check setting-toggle"><input type="checkbox" role="switch" name="showPlayCount" ${state.showPlayCount?'checked':''}> ${tr('Afficher le nombre d’écoutes')}</label>
    <label class="check setting-toggle"><input type="checkbox" role="switch" name="showLastPlayed" ${state.showLastPlayed?'checked':''}> ${tr('Afficher le temps depuis la dernière lecture')}</label>
    
    </fieldset>
    <button class="btn" type="submit">${icon('save')} ${tr('Enregistrer')}</button>
    </form>`):''}</div>`;
}
function render(force=false) {
  if (!state) return;
  if ((view==='simple' && !canStartSimple()) || view==='access' || (!moderator()&&['moderation','banlist'].includes(view))) view='studio';
  const {position,localVideoPosition,serverRevision,...rest} = state;
  const historyCutoff=Date.now()-historyRecentAge;
  const historyBoundary=view==='history'?historyTracks().findIndex(track=>track.playedAt && track.playedAt<historyCutoff):null;
  const recentQueue=state.queue.map(track=>wasRecent(track));
  const nextSignature = JSON.stringify([view,locale(),currentTheme(),rest,historyBoundary,recentQueue,view==='studio'?catalogTracks().filter(track=>wasRecent(track)).map(trackKey):null]);
  if (!force && nextSignature === signature) return;
  // Preserve native pickers across background studio updates.
  if (!force && document.activeElement?.matches('.appearance-form select, #history-channel, #queue-query[list], [data-broadcast-query], #channel-directory-query, #volume')) return;
  if (dragId || playlistDrag || seeking || document.activeElement?.closest('#settings-form, #profile-form, .role')) return;
  if (!force && document.activeElement?.id==='explore-query') return refreshExploration(false,true);
  if (!force && document.activeElement?.matches('#portfolio-query, [data-history], [data-ban-filter]')) {
    refreshSearchResults();
    return;
  }
  signature = nextSignature;
  const scenes = {
    studio:()=>[heading(labels.studio,tr('Pilotez vos titres et vos demandes en direct.')),
      studioGrid()],
    simple:()=>[heading(labels.simple,tr('Préparez une file vide et lancez votre propre diffusion.')),simpleStreamPage()],
    queue:()=>[heading(labels.queue,tr('Organisez les prochains titres.')),queue()],
    banlist:()=>[heading(labels.banlist,tr('Consultez les titres bannis, leurs motifs et les dates.')),banlist()],
    moderation:()=>[heading(labels.moderation,tr('Validez ou refusez les titres proposés au studio.')),pending(true)],
    library:()=>[heading(labels.library,tr('Retrouvez les titres disponibles pour la diffusion.')),playlists()],
    history:()=>[heading(labels.history,tr('Retrouvez les passages par date, titre, artiste ou playlist.')),historyView()],
    portfolio:()=>[heading(labels.portfolio,tr('Parcours les artistes, leurs titres et leurs passages.')),portfolio()],
    exploration:()=>[heading(labels.exploration,tr('Parcourez les pochettes et suivez les liens entre les titres.')),explorationView()],
    channels:()=>[heading(labText('Canaux de diffusion','Stream channels'),''),streamChannelsView()],
    notice:()=>[heading(labels.notice,''),helpPage('notice')],
    guide:()=>[heading(labels.guide,''),helpPage('guide')],
    settings:()=>[heading(labels.settings,tr('Configurez les soumissions et la lecture continue.')),settings()]
  };
  const focus = document.activeElement;
  const searchFocus=['queue-query','playlist-query','moderation-query'].includes(focus?.id)
    ? {id:focus.id,selection:[focus.selectionStart,focus.selectionEnd,focus.selectionDirection]} : null;
  const explorationFocus=focus?.closest('.exploration,.explore-filters') ? focus : null;
  const oldSeek = focus?.matches('[data-seek]') ? focus.id : null;
  const oldDay=focus?.matches('.timeline-day>summary') ? focus.id : null;
  const oldArtist=focus?.matches('.broadcast-artist-group > summary')?focus.parentElement.dataset.broadcastArtist:null;
  const oldPasses=focus?.closest('[data-history-passes]')?.dataset.historyPasses;
  const oldNav = focus?.dataset.view;
  const railScroll=app.querySelector('.rail .nav')?.scrollTop || 0;
  const pickerFocused=['queue-playlist-choice','queue-channel-choice','stream-studio-choice','history-channel'].includes(focus?.id) ? focus.id : null;
  const oldTransport=focus?.closest('[data-transport]');
  const oldTransportIndex=oldTransport ? [...oldTransport.children].indexOf(focus) : -1;
  const oldAction = !queueDialog.open && focus?.dataset.action;
  const oldId = focus?.dataset.id;
  const oldListFocus=focus?.matches('.proposal-list, #stream-upcoming, [data-studio-card-scroll]') ? focus.id : null;
  const pageScroll=app.querySelector(`main[data-page="${view}"] .page-scroll`)?.scrollTop || 0;
  const streamScroll=app.querySelector('.stream-view')?.scrollTop || 0;
  const controlsScroll=app.querySelector(`main[data-page="${view}"] .page-top`)?.scrollTop || 0;
  const scrollPositions=new Map([...app.querySelectorAll('.proposal-list, #stream-upcoming, [data-studio-card-scroll]')].map(list=>[list.id,list.scrollTop]));
  proposalResize.disconnect();
  streamingResize.disconnect();
  mobilePlayerResize.disconnect();
  app.innerHTML = view==='streaming' ? streamingView() : shell(scenes[view]());
  const mobileFooter=app.querySelector('[data-mobile-player]');
  if (mobileFooter && narrowSidebar.matches) mobilePlayerResize.observe(mobileFooter);
  if (view!=='streaming') {
    pinPageControls();
    app.querySelector('.page-scroll').scrollTop=pageScroll;
    app.querySelector('.page-top').scrollTop=controlsScroll;
  }
  observeExplorationPanel();
  const railNav=app.querySelector('.rail .nav');
  if (railNav) railNav.scrollTop=railScroll;
  restoreExplorationFocus(explorationFocus);
  refreshProposals();
  refreshQueueDialog();
  icons(); updateProgress();
  if (view==='streaming') {
    fitStreamingQueue();
    app.querySelector('.stream-view').scrollTop=streamScroll;
    for (const element of app.querySelectorAll('.stream-header, .stream-layout .hero, .stream-lineup h2, .stream-view .player')) {
      streamingResize.observe(element);
    }
  }
  for (const list of app.querySelectorAll('[data-scroll-proposals]')) {
    fitProposalList(list);
    for (const row of [...list.children].slice(0,visibleProposals)) proposalResize.observe(row);
  }
  for (const list of app.querySelectorAll('.proposal-list, #stream-upcoming, [data-studio-card-scroll]')) list.scrollTop=scrollPositions.get(list.id)||0;
  if (oldListFocus) document.getElementById(oldListFocus)?.focus({preventScroll:true});
  if (pickerFocused) document.getElementById(pickerFocused)?.focus({preventScroll:true});
  if (searchFocus) {
    const field=document.getElementById(searchFocus.id);
    field?.focus({preventScroll:true});
    field?.setSelectionRange(...searchFocus.selection);
  }
  if (oldSeek) document.getElementById(oldSeek)?.focus({preventScroll:true});
  if (oldDay) document.getElementById(oldDay)?.focus({preventScroll:true});
  if (oldArtist!==null) [...app.querySelectorAll('.broadcast-artist-group')].find(group=>group.dataset.broadcastArtist===oldArtist)
    ?.querySelector('summary').focus({preventScroll:true});
  if (oldPasses) [...app.querySelectorAll('[data-history-passes]')].find(item=>item.dataset.historyPasses===oldPasses)?.querySelector('summary').focus({preventScroll:true});
  if (oldTransportIndex>=0) app.querySelector(`[data-transport="${oldTransport.dataset.transport}"]`)?.children[oldTransportIndex]?.focus({preventScroll:true});
  else if (oldNav || oldAction) [...app.querySelectorAll('button')].find(el=>oldNav?el.dataset.view===oldNav:el.dataset.action===oldAction&&el.dataset.id===oldId)?.focus({preventScroll:true});
}
function notice(message,placement='bottom',persistent=false) {
  clearTimeout(toastTimer);
  toast.dataset.placement=placement;
  toast.textContent = message;
  if (!persistent) toastTimer = setTimeout(()=>toast.textContent='',3600);
}
async function request(path,data,keepalive=false) {
  const response = await easyRequest(path,data,{tab,channel:streamChannelId});
  const payload=await response.json().catch(()=>null);
  if (!payload || typeof payload!=='object' || Array.isArray(payload)) {
    const message=response.status===401 ? 'Connectez-vous pour accéder au studio.' :
      response.status===403 ? 'Votre compte n’a pas accès à cette action.' :
      'Le serveur du studio n’a pas répondu correctement. Réessayez.';
    throw Object.assign(new Error(tr(message)),{status:response.status,unexpectedResponse:true});
  }
  if (!response.ok) {
    if (payload.listenOnly) location.replace('/ecouter');
    throw Object.assign(new Error(tr(payload.error || 'Le studio a rencontré une erreur.')),
      {status:response.status,adminMfaRequired:payload.adminMfaRequired});
  }
  if ((payload.user || payload.relayPatch || path==='themes') && response.headers.has('X-Studio-Revision')) {
    payload.serverRevision=Number(response.headers.get('X-Studio-Revision'));
  }
  return payload;
}
async function resumeAfterReload(playback) {
  const restore=()=>request('action',{action:'resume-after-reload',...playback});
  try { return await restore(); }
  catch (error) {
    if (error.status!==409) throw error;
    return restore();
  }
}
function update(next) {
  const nextChannel=next.activeStreamChannel || '';
  if (nextChannel===streamChannelId && next.studioId===state?.studioId && next.serverRevision<state?.serverRevision) return;
  const changedChannel=nextChannel!==streamChannelId;
  streamChannelId=nextChannel;
  const lostRelay=state?.owner && !next.owner;
  const changedStudio=!!state && state.studioId!==next.studioId;
  if (changedChannel || changedStudio || next.owner) dismissRelayNotice();
  if (changedChannel || changedStudio || next.owner || lostRelay) localMonitor=false;
  if (lostRelay) {
    const handoff=!changedChannel && !changedStudio && nextChannel && next.connected && next.relayExclusive;
    const keepSound=!!(handoff && next.keepPreviousMonitor && next.playing && (next.current?.src || next.current?.video));
    stopLocalMonitorMedia(true);
    localMonitor=keepSound;
    if (keepSound && !previewDialog.open && !next.current?.video && next.current?.src &&
        next.playbackId===audioPlayback && next.current.id===audioId && !audio.paused && !audio.error) {
      // Keep using the already-playing element as a local monitor until this
      // song ends. No second decoder, stream request, or autoplay is needed.
      relayMonitorBridge={channel:nextChannel,playback:next.playbackId,track:next.current.id};
    } else audio.pause();
    syncVideo(null);
    if (handoff) showRelayNotice(next,keepSound);
  }
  if (changedChannel) {
    sessionStorage.setItem(streamChannelKey,streamChannelId);
    resetPlaylistSelection(undefined);
    clearedPlaylistDraftId=undefined;
    streamChannelChoice=undefined;
    streamPlaylistChoice=undefined;
    closePreview();
    for (const modalDialog of [dialog,queueDialog,proposalsDialog]) {
      if (modalDialog.open) modalDialog.close();
    }
  }
  const showNextSuno=state?.playbackId!==next.playbackId && !changedChannel && !!(state?.playing || sunoDialog.open);
  if (sunoDialog.open && sunoDialog.dataset.playback!==next.playbackId) hideSunoPlayer();
  const portfolioHistoryChanged=state?.recordedId!==next.recordedId;
  if (state?.current?.id!==next.current?.id || state?.playbackId!==next.playbackId) seeking=false;
  if (state?.activeStreamChannel!==next.activeStreamChannel || state?.studioId!==next.studioId || state?.user?.id!==next.user.id) {
    historyChannel='';
    alternateHistory=null;
    streamHistory=null;
    broadcastQuery='';
    broadcastArtistOpen.clear();
    for (const key of Object.keys(historyFilters)) historyFilters[key]='';
    historyDayOverrides.clear();
  }
  if (historyChannel && !next.streamChannels?.some(channel=>channel.id===historyChannel)) {
    historyChannel='';
    alternateHistory=null;
  }
  state = next;
  if (previewDialog.open && !canPreview()) closePreview();
  setThemeAccount(next.user,next.demo);
  applyCardSize(next.user);
  setThemeCatalog(next.themes);
  migrateThemes(next.user.id);
  playlistChoice ??= playlistSources().some(source=>source.id===state.activePlaylist)?state.activePlaylist:'library';
  stamp = performance.now();
  if (state.owner) { leaseUntil = stamp + 12000; leaseExpired=false; }
  render();
  syncAudio();
  syncLocalMonitor();
  syncVideo(state);
  if (showNextSuno && sunoEmbedUrl(next.current)) requestAnimationFrame(showSunoPlayer);
  if (portfolioHistoryChanged) portfolioFeedback(dialog.querySelector('.portfolio-feedback')?.textContent || '');
}
const expectedPosition = () => state.current ? Math.min(state.current.duration || Infinity,state.position+(state.playing?(performance.now()-stamp)/1000:0)) : 0;
function isRelayMonitorBridge() {
  return !!(relayMonitorBridge && localMonitor && !state?.owner && state?.playing &&
    !previewDialog.open && !audio.paused && !audio.error &&
    relayMonitorBridge.channel===state.activeStreamChannel &&
    relayMonitorBridge.playback===state.playbackId && relayMonitorBridge.track===state.current?.id);
}
function stopRelayMonitorBridge() {
  if (!relayMonitorBridge) return;
  relayMonitorBridge=undefined;
  audio.pause();
  audioId=audioPlayback=undefined;
}
function syncAudio() {
  if (activatingSimpleAudio) return;
  if (isRelayMonitorBridge()) return;
  stopRelayMonitorBridge();
  const current = state?.current;
  if (!state?.owner || performance.now() >= leaseUntil || !current?.src) {
    audio.pause();
    audioId=undefined;
    audioPlayback=undefined;
    return;
  }
  if (audioId!==current.id) {
    audioId=current.id;
    audio.src=current.src;
    if (state.position>0) audio.currentTime=state.position;
  }
  if (audioPlayback !== state.playbackId && audio.readyState && state.position===0 && audio.currentTime>0) audio.currentTime=0;
  audioPlayback=state.playbackId;
  const pos = expectedPosition();
  if (audio.readyState && Math.abs(audio.currentTime-pos)>1.5) audio.currentTime=pos;
  if (!state.playing) audio.pause();
  else if (audio.paused && !audio.error) audio.play().catch(error=>{
    if (error.name!=='AbortError' && state?.playing && state.owner && audioId===current.id) {
      const resumeAt=restoringPlayback?.playbackId===state.playbackId ? restoringPlayback : null;
      restoringPlayback=undefined;
      if (resumeAt && error.name==='NotAllowedError') {
        notice(tr('Chrome a bloqué la reprise automatique. Cliquez sur Lecture pour reprendre à la position sauvegardée.'),'bottom',true);
        run('pause',resumeAt);
      } else {
        notice(tr('Le navigateur a bloqué la lecture. Cliquez sur Lancer la lecture pour réessayer.'));
        run('pause',resumeAt || {});
      }
    }
  });
}
function stopLocalMonitorMedia(clear=false) {
  stopRelayMonitorBridge();
  monitorAudio.pause();
  syncMonitorVideo(null);
  monitorPanel.hidden=true;
  if (clear && monitorAudio.getAttribute('src')) {
    monitorPlayback=undefined;
    monitorAudio.removeAttribute('src');
    monitorAudio.load();
  }
}
function syncLocalMonitor() {
  if (isRelayMonitorBridge()) {
    const position=expectedPosition();
    if (audio.readyState>=1 && Math.abs(audio.currentTime-position)>1.5) audio.currentTime=position;
    return;
  }
  stopRelayMonitorBridge();
  const track=state?.current;
  if (!localMonitor || !state?.playing || state.owner || previewDialog.open || !track) {
    return stopLocalMonitorMedia(!localMonitor || !track);
  }
  if (track.video) {
    monitorAudio.pause();
    monitorPanel.hidden=false;
    monitorClose.textContent=tr('Arrêter l’écoute dans cet onglet');
    syncMonitorVideo({...state,owner:true,position:state.localVideoPosition ?? state.position});
    return;
  }
  syncMonitorVideo(null);
  monitorPanel.hidden=true;
  if (!track.src) return stopLocalMonitorMedia(true);
  const channel=state.activeStreamChannel;
  const url=channel && track.src.startsWith('/api/audio/') ?
    '/api/listen/audio?'+new URLSearchParams({channel,playback:state.playbackId}) : track.src;
  if (monitorPlayback!==state.playbackId || monitorAudio.getAttribute('src')!==url) {
    monitorPlayback=state.playbackId;
    monitorAudio.src=url;
  }
  monitorAudio.volume=volume/100;
  monitorAudio.muted=muted;
  const position=expectedPosition();
  if (monitorAudio.readyState>=1 && Math.abs(monitorAudio.currentTime-position)>1.5) monitorAudio.currentTime=position;
  if (monitorAudio.paused && !monitorAudio.ended && !monitorAudio.error && !monitorPlayPending) {
    const playback=monitorPlayback;
    monitorPlayPending=true;
    monitorAudio.play().catch(error=>{
      if (error.name==='NotAllowedError' && localMonitor && monitorPlayback===playback) {
        localMonitor=false;
        stopLocalMonitorMedia(true);
        if (!relayNotice.hidden) showRelayNotice(state);
        render(true);
        notice(tr('Le navigateur a bloqué l’écoute locale. Réessayez avec le bouton du bandeau.'));
      }
    }).finally(()=>{ monitorPlayPending=false; });
  }
}
monitorAudio.addEventListener('loadedmetadata',syncLocalMonitor);
monitorAudio.addEventListener('error',()=>{
  if (!localMonitor || !monitorAudio.getAttribute('src') || state?.current?.video) return;
  localMonitor=false;
  stopLocalMonitorMedia(true);
  if (!relayNotice.hidden) showRelayNotice(state);
  render(true);
  notice(tr('Le flux est temporairement indisponible.'));
});
audio.addEventListener('playing',()=>{
  restoringPlayback=undefined;
  if (toast.textContent===tr('Chrome a bloqué la reprise automatique. Cliquez sur Lecture pour reprendre à la position sauvegardée.')) notice('');
});
function paintPosition(position,source) {
  for (const control of app.querySelectorAll('[data-seek]')) {
    if (control !== source) control.value=position;
    control.style.setProperty('--fill',100*position/Number(control.max)+'%');
    control.setAttribute('aria-valuetext',fmt(position)+' / '+fmt(Number(control.max)));
  }
  for (const clock of app.querySelectorAll('#elapsed, #hero-elapsed')) {
    clock.textContent=fmt(position);
  }
}
function updateProgress() {
  if (state && !seeking) paintPosition(expectedPosition());
}
audio.addEventListener('loadedmetadata',syncAudio);
audio.addEventListener('ended',()=>{ if(state?.owner && state.playing) tick(); });
audio.addEventListener('error',()=>{
  if (!state?.owner || !state.playing || audioId!==state.current?.id || audioPlayback!==state.playbackId) return;
  notice(tr('Flux audio indisponible. Passage au titre suivant.'));
  run('audio-failed',{playbackId:audioPlayback});
});
async function run(action,args={},onError=notice) {
  if (changingChannel && !['select-stream-channel','switch-studio'].includes(action)) return null;
  const channel=streamChannelId;
  const previousPlayback=state?.playbackId;
  // Activate the studio audio element during the confirmation click, then let
  // the server pick the actual first title without disturbing an active relay.
  const takeover=action==='take-live-relay';
  const activateAudio=(action==='start-simple-stream' || (takeover && state?.current?.src)) && audio.paused && !activatingSimpleAudio;
  if (activateAudio) {
    activatingSimpleAudio=true;
    audioId=undefined;
    audio.src=audioActivationSource;
    audio.play().catch(()=>{});
  }
  revision++;
  actionCount++;
  try {
    if (action==='play' && (!state.connected || state.owner)) {
      const current = state.current || (!state.shuffle && (state.queue[0] || (state.repeat!=='list' && state.radio && state.library[0])));
      if (current?.src && !current.banned) {
        audioId=current.id;
        if (audio.getAttribute('src')!==current.src || audio.error) audio.src=current.src;
        if (audio.readyState) audio.currentTime=expectedPosition();
        audio.play().catch(()=>{});
      }
    }
    const payload={action,...args};
    const result=await request('action',payload);
    if (!result) return null;
    if (activateAudio) {
      activatingSimpleAudio=false;
      audio.pause();
    }
    if (takeover && result.relayPatch && channel===streamChannelId && state?.playbackId===result.playbackId) {
      closePreview();
      localMonitor=false;
      stopLocalMonitorMedia(true);
      muted=audio.muted=monitorAudio.muted=false;
      if (volume===0) volume=75;
      audio.volume=monitorAudio.volume=volume/100;
      localStorage.setItem('air-muted','false');
      localStorage.setItem('air-volume',String(volume));
      update({...state,...result.relayPatch, serverRevision:result.serverRevision});
    }
    if (result.user && channel===streamChannelId) {
      update(result);
      if (sunoEmbedUrl(result.current) && (['play','play-now','next','previous','start-simple-stream'].includes(action) ||
          ['submit','add-track-selection'].includes(action) && args.destination==='play')) requestAnimationFrame(showSunoPlayer);

    }
    return result;
  } catch(e) {
    if (e.unexpectedResponse && ![401,403].includes(e.status) &&
        ['play','play-now','next'].includes(action) && state && channel===streamChannelId) {
      // The command may have succeeded before the gateway lost its response.
      try {
        const next=await request('state');
        if (state && channel===streamChannelId && (next.activeStreamChannel || '')===channel) {
          update(next);
          if (next.playing && (next.playbackId!==previousPlayback || action==='play')) return next;
        }
      } catch { /* Keep the error from the original playback request. */ }
    }
    if (action==='play' && !state?.playing) audio.pause();
    if (e.status===401) {
      syncVideo(null); audio.pause();
    }
    onError(e.message);
    return null;
  } finally {
    if (activateAudio && activatingSimpleAudio) {
      activatingSimpleAudio=false;
      audio.pause();
      syncAudio();
    }
    actionCount--;
  }
}
async function selectStreamChannel(id,playlistId,onError,{preventPausingRelay=false}={}) {
  if (changingChannel) return;
  changingChannel=true;
  try { return await run('select-stream-channel',{id,playlistId,preventPausingRelay},onError); }
  finally { changingChannel=false; }
}
async function joinDirectoryChannel(id) {
  const channel=state && readableChannel(id);
  if (!channel || changingChannel) return;
  const isHere=id===state.activeStreamChannel;
  if (!isHere && state.owner && state.playing) return confirmStreamSelection(id,'',true);
  if (!isHere) {
    const next=await selectStreamChannel(id,'',undefined,{preventPausingRelay:true});
    if (next?.activeStreamChannel!==id) return;
  }
  view='studio';
  render(true);
  app.querySelector('.page-heading h1')?.focus({preventScroll:true});
}
function confirmedPlayback() {
  return state?.playing && state.owner && state.current?.src &&
    audioPlayback===state.playbackId && !audio.paused && audio.readyState>=2 && audio.currentTime>0;
}
let lastBackgroundSync=0;
async function tick(background=false) {
  if (!state || actionCount || refreshing) return;
  const now=performance.now();
  if (background && now-lastBackgroundSync<(streamChannelId?1000:2500)) return;
  lastBackgroundSync=now;
  refreshing=true;
  const readRevision = revision;
  try {
    const next = state.owner && operator() ? await request('action',{
      action:'heartbeat',playbackId:confirmedPlayback()?state.playbackId:undefined,
      duration:state.current?.src && !state.current.duration && audioPlayback===state.playbackId && Number.isFinite(audio.duration) ? audio.duration : undefined
    }).catch(error=>{
      if (error.status===403 && streamChannelId) return request('state');
      throw error;
    }) : await request('state');
    if (revision===readRevision && !actionCount && state) update(next);
  } catch (e) {
    if (!background) notice(e.message);
  } finally { refreshing=false; }
}
audio.addEventListener('timeupdate',()=>{
  if (confirmedPlayback() && state.playbackId!==state.recordedId) tick();
});
dialog.addEventListener('close',()=>{
  if (dialog.open) return;
  const artist=dialog.dataset.portfolioArtist;
  delete dialog.dataset.portfolioArtist;
  delete dialog.dataset.playlistPicker;
  dialog.removeAttribute('aria-labelledby');
  dialog.replaceChildren();
  if (artist) [...app.querySelectorAll('[data-action="portfolio-artist"]')].find(card=>card.dataset.id===artist)?.focus();
  else if (artist==='') app.querySelector('[data-action="portfolio-all"]')?.focus();
});
app.addEventListener('load',event=>{
  if (event.target.matches?.('.hero-art')) event.target.hidden=false;
},true);
document.addEventListener('error',event=>{
  const image=event.target;
  if (!(image instanceof HTMLImageElement)) return;
  const fallback=image.dataset.artworkFallback;
  if (fallback) {
    delete image.dataset.artworkFallback;
    image.src=fallback;
  } else image.hidden=true;
},true);
function modal(title,content,onSubmit,modalDialog=dialog) {
  delete modalDialog.dataset.portfolioArtist;
  delete modalDialog.dataset.playlistPicker;
  const titleId=modalDialog.id+'-form-title';
  modalDialog.setAttribute('aria-labelledby',titleId);
  modalDialog.innerHTML = `<h2 id="${titleId}">${title}</h2><form class="form">${content}<div class="form-error" aria-live="polite"></div></form>`;
  modalDialog.showModal();
  icons();
  modalDialog.querySelector('form').onsubmit = async event=>{
    event.preventDefault();
    const form=event.currentTarget;
    const submits=[...form.querySelectorAll('button[type=submit]:not(:disabled)')];
    for (const submit of submits) submit.disabled=true;
    try { await onSubmit(Object.fromEntries(new FormData(form)),event.submitter); }
    finally { for (const submit of submits) submit.disabled=false; }
  };
}
const modalButtons = (label,extra='') => {
  const submit=`<button type="submit" class="btn">${label}</button>`;
  return `<div class="modal-actions"><button type="button" class="ghost" data-action="close">${tr('Annuler')}</button>${extra?`<div class="submission-submit">${submit}${extra}</div>`:submit}</div>`;
};
const submissionMessage=status=>({
  review:tr('Proposition envoyée aux modérateurs.'),queued:tr('Titre ajouté en fin de file.'),
  library:tr('Titre ajouté à la playlist.'),recent:tr('Titre joué il y a moins de 6 heures. Il figure dans les resoumissions récentes.'),
  priority:tr('Titre déjà en file remonté en tête.'),alreadyQueued:tr('Titre déjà en file d’attente.'),
  submittedPriority:tr('Titre placé en tête de file.'),played:tr('Titre lancé.'),
  alreadyPlaying:tr('Ce titre est déjà en cours de lecture.')
})[status];
function addPlaylistTracksDialog() {
  const {sources,entries}=currentPlaylistSelection();
  const origins=sources.filter(source=>!['library','draft'].includes(source.id) && source.id!==playlistChoice);
  const pending=new Map();
  modal(tr('Ajouter depuis une autre playlist'),`<div class="playlist-merge-tools"><label>${tr('Choisir une playlist')}<select name="origin" required>
    <option value="">${tr('Choisir une playlist')}</option>
    ${origins.map(source=>`<option value="${esc(source.id)}">${esc(source.name)}</option>`).join('')}
  </select></label>${frameLayoutButton('playlistMerge')}</div><div class="playlist-merge-grid explore-grid track-card-flow" data-picker-layout="${frameUsesCards('playlistMerge')?'cards':'list'}" role="region" tabindex="0" aria-label="${tr('Titres disponibles')}"></div>
  <p data-merge-count role="status"></p>${modalButtons(tr('Ajouter les titres'))}`,()=>{
    for (const [key,ref] of pending) playlistAdditions.set(key,ref);
    dialog.close();
    render(true);
  });
  const form=dialog.querySelector('form');
  const grid=form.querySelector('.playlist-merge-grid');
  const submit=form.querySelector('[type=submit]');
  const picker=form.elements.origin;
  const updateCount=()=>{
    form.querySelector('[data-merge-count]').textContent=titleCount(pending.size);
    submit.disabled=!pending.size;
  };
  const refresh=()=>{
    const source=origins.find(item=>item.id===picker.value);
    grid.innerHTML=source?[...playlistEntries([source])].filter(([key])=>!entries.has(key)).map(([key,{track}])=>`
      <article class="explore-tile">${explorationCoverCard(track,`data-merge-key="${esc(key)}" data-track-id="${esc(track.id)}" aria-pressed="${pending.has(key)}"`)}
      <div class="actions explore-card-actions">${previewButton(track,source.canBroadcast)}</div></article>`).join(''):'';
    if (!grid.children.length) grid.innerHTML=`<p class="empty">${tr(source?'Aucun nouveau titre dans cette playlist.':'Choisir une playlist')}</p>`;
    grid.scrollTop=0;
  };
  picker.onchange=refresh;
  grid.onclick=event=>{
    const card=event.target.closest('[data-merge-key]');
    if (!card) return;
    const key=card.dataset.mergeKey;
    if (pending.has(key)) pending.delete(key);
    else pending.set(key,{source:picker.value,id:card.dataset.trackId});
    card.setAttribute('aria-pressed',String(pending.has(key)));
    updateCount();
  };
  refresh();
  updateCount();
}
function playlistArtistsDialog() {
  const groups=new Map();
  for (const [key,{track}] of currentPlaylistSelection().entries) {
    const id=artistIdentity(track.artist);
    if (!groups.has(id)) groups.set(id,{name:track.artist||tr('Artiste non renseigné'),keys:[]});
    groups.get(id).keys.push(key);
  }
  const artists=[...groups].sort((a,b)=>artistOrder.compare(a[1].name,b[1].name));
  modal(tr('Choisir les artistes'),`<div class="actions playlist-picker-selection">
    ${button('list-checks',tr('Tout sélectionner'),'playlist-artists-select-all','ghost')}
    ${button('x',tr('Tout désélectionner'),'playlist-artists-deselect-all','ghost')}
  </div><fieldset class="rules stream-resource-entries">
    ${artists.map(([id,{name,keys}])=>`<label class="check"><input type="checkbox" name="artist" value="${esc(id)}"
      ${keys.some(key=>!playlistExcluded.has(key))?'checked':''}> ${esc(name)} · ${titleCount(keys.length)}</label>`).join('')}
  </fieldset>${modalButtons(tr('Appliquer la sélection'))}`,()=>{
    for (const input of dialog.querySelectorAll('input[name="artist"]')) {
      if (input.indeterminate) continue;
      for (const key of groups.get(input.value).keys) {
        if (input.checked) playlistExcluded.delete(key);
        else playlistExcluded.add(key);
      }
    }
    dialog.close();
    render(true);
  });
  const inputs=[...dialog.querySelectorAll('input[name="artist"]')];
  for (const input of inputs) {
    const keys=groups.get(input.value).keys;
    input.indeterminate=input.checked && keys.some(key=>playlistExcluded.has(key));
  }
  for (const [action,checked] of [['playlist-artists-select-all',true],['playlist-artists-deselect-all',false]]) {
    const control=dialog.querySelector(`[data-action="${action}"]`);
    control.disabled=!inputs.length;
    control.onclick=()=>{
      for (const input of inputs) {
        input.indeterminate=false;
        input.checked=checked;
      }
    };
  }
}
function resetPlaylistDialog() {
  modal(tr('Réinitialiser la préparation'),`<p>${tr('La sélection, les ajouts et les exclusions seront effacés. Les playlists sauvegardées seront conservées.')}</p>
    ${modalButtons(tr('Réinitialiser'))}`,()=>{
    clearedPlaylistDraftId=state.playlistDraftId;
    resetPlaylistSelection('');
    dialog.close();
    render(true);
  });
}
function savePlaylistDialog(prepared=false) {
  const selection=prepared?playlistRefs(currentPlaylistSelection().kept):undefined;
  modal(prepared?tr('Nouvelle playlist'):tr('Sauvegarder la file'),`<label>${tr('Nom de la playlist')}<input name="name" maxlength="80" required></label>
    <p class="muted">${prepared?tr('Les titres retenus seront sauvegardés dans l’ordre affiché.'):tr('Les titres en attente seront sauvegardés dans leur ordre actuel.')}</p>${playlistDestinationFields()}${modalButtons(tr('Sauvegarder'))}`,async data=>{
    const error=dialog.querySelector('.form-error');
    const result=await run('save-playlist',{...data,source:prepared?'selection':'queue',selection,channelIds:playlistDestinationIds()},message=>error.textContent=message);
    if (result) {
      resetPlaylistSelection(result.savedPlaylistId);
      dialog.close(); render(true); notice(tr('Playlist sauvegardée.'));
    }
  });
}
function replacePlaylistDialog() {
  const selection=playlistRefs(currentPlaylistSelection().kept);
  modal(tr('Remplacer une playlist'),`<label>${tr('Playlist à remplacer')}<select name="replaceId" required>
    <option value="">${tr('Choisir une playlist')}</option>
    ${editablePlaylists().map(list=>`<option value="${esc(list.id)}">${esc(list.name)}</option>`).join('')}
    </select></label>
    <p class="muted">${tr('Les titres de cette playlist seront remplacés par les titres retenus.')}</p>${playlistDestinationFields()}${modalButtons(tr('Remplacer'))}`,async data=>{
    const error=dialog.querySelector('.form-error');
    const result=await run('save-playlist',{...data,source:'selection',selection,channelIds:playlistDestinationIds()},message=>error.textContent=message);
    if (result) {
      resetPlaylistSelection(result.savedPlaylistId);
      dialog.close(); render(true); notice(tr('Playlist remplacée.'));
    }
  });
}
function confirmStreamSelection(channelId,playlistId='',openStudio=false) {
  const changeChannel=channelId!==(state.activeStreamChannel || '');
  const channel=(state.streamChannels||[]).find(item=>item.id===channelId);
  if ((channelId && !channel) || (!changeChannel && !playlistId && !openStudio)) return;
  if (!changeChannel && !playlistId) {
    view='studio';
    render(true);
    return;
  }
  const channelName=channel?.name || tr('Régie personnelle');
  const playlistName=(state.streamPlaylists||state.playlists).find(list=>list.id===playlistId)?.name ||
    (playlistId==='library'?tr('Bibliothèque'):'');
  modal(tr('Remplacer la diffusion actuelle ?'),`
    <p><strong>${esc(channelName)}${playlistName?` · ${esc(playlistName)}`:''}</strong></p>
    ${changeChannel?`<p>${tr('Si ce navigateur diffuse le canal actuel, la lecture y sera mise en pause lorsque vous confirmerez.')}</p>`:''}
    ${playlistId?`<p>${tr('La playlist remplacera la file du canal choisi. Le morceau déjà en cours sur ce canal continuera.')}</p>`:''}
    ${modalButtons(tr('Confirmer la sélection'))}`,async()=>{
    const error=dialog.querySelector('.form-error');
    const result=await selectStreamChannel(channelId,playlistId,message=>error.textContent=message);
    if (!result) return;
    streamChannelChoice=undefined;
    streamPlaylistChoice=undefined;
    if (dialog.open) dialog.close();
    if (openStudio) view='studio';
    render(true);
    notice(tr('Sélection appliquée.'));
  });
}
function loadPlaylistDialog() {
  const {name,kept}=currentPlaylistSelection();
  const selection=playlistRefs(kept);
  if (!selection.length) return;
  modal(tr('Charger une playlist'),`<p>${tr('Charger «')} ${esc(name)} ${tr('» ? Les titres jamais joués remplacent la file. Les titres déjà joués passent en modération. Le morceau en cours continue.')}</p>${modalButtons(tr('Charger dans la file'))}`,async()=>{
    const result=await run('load-playlist',{selection,name});
    if (result) {
      dialog.close();
      const {queued,addedToReview,alreadyInReview}=result.playlistLoad;
      const queuedLabel=queued===1?tr('1 titre en file'):`${queued} ${tr('titres en file')}`;
      const addedLabel=addedToReview===1?tr('1 titre envoyé en modération'):`${addedToReview} ${tr('titres envoyés en modération')}`;
      const existingLabel=alreadyInReview===1?tr('1 titre déjà en modération'):`${alreadyInReview} ${tr('titres déjà en modération')}`;
      notice([queuedLabel,addedToReview&&addedLabel,alreadyInReview&&existingLabel].filter(Boolean).join(' · '));
    }
  });
}
function importPlaylistDialog() {
  modal(tr('Importer une playlist JSON'),`<label>${tr('Fichier JSON')}<input name="file" type="file" accept=".json,application/json" required></label>
    <p class="muted">${tr('Formats acceptés : Zoé’s Sonic Rocket et Resonance Forge.')}</p>${playlistDestinationFields()}${modalButtons(tr('Importer'))}`,async ({file})=>{
    const error=dialog.querySelector('.form-error');
    let playlist;
    try {
      if (!file?.size || file.size>120000) throw Error();
      playlist=JSON.parse(await file.text());
    } catch { error.textContent=tr('Choisissez un fichier JSON valide de 120 Ko maximum.'); return; }
    error.textContent=tr('Vérification des titres…');
    const result=await run('import-playlist',{playlist,channelIds:playlistDestinationIds()},message=>error.textContent=message);
    if (result) {
      resetPlaylistSelection(result.savedPlaylistId || playlistChoice);
      dialog.close(); render(true); notice(tr('Playlist importée.'));
    }
  });
}
async function downloadPlaylist() {
  const {name,kept}=currentPlaylistSelection();
  const result=await run('export-playlist',{selection:playlistRefs(kept),name});
  if (!result) return;
  const url=URL.createObjectURL(new Blob([JSON.stringify(result.playlist,null,2)],{type:'application/json'}));
  const link=document.createElement('a');
  link.href=url;
  link.download=result.playlist.name.replace(/[\\/:*?"<>|]/g,'-')+'.json';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
document.addEventListener('toggle',event=>{
  const details=event.target;
  if (!details.isConnected) return;
  if (details.id==='recent-history') {
    historyOpen=details.open;
    localStorage.setItem('air-history-open',historyOpen);
  } else if (details.dataset.historyPasses) {
    if (details.open) historyPassesOpen.add(details.dataset.historyPasses);
    else historyPassesOpen.delete(details.dataset.historyPasses);
  }
},true);
app.addEventListener('keydown',event=>{
  if (!mobileSidebarOpen || !app.querySelector('.rail-mobile-open')) return;
  if (event.key==='Escape') {
    event.preventDefault();
    app.querySelector('.rail-controls button')?.click();
  } else if (event.key==='Tab') {
    const buttons=[...app.querySelectorAll('.rail :is(button:not(:disabled),a[href])')];
    const first=buttons[0],last=buttons.at(-1);
    if (event.shiftKey ? document.activeElement===first : document.activeElement===last) {
      event.preventDefault();
      (event.shiftKey?last:first)?.focus();
    }
  }
});
document.addEventListener('click',async event=>{
  const suggestion=event.target.closest('[data-channel-suggestion]');
  if (suggestion) return pickChannelSuggestion(document.getElementById('channel-directory-query'),suggestion);
  if (event.target.id==='channel-directory-query' && event.target.getAttribute('aria-expanded')==='false') {
    showChannelSuggestions(event.target);
  }
  const explorationSummary=event.target.closest('[data-exploration-artist] > summary');
  if (explorationSummary) {
    const group=explorationSummary.parentElement;
    explorationArtistOpen.set(group.dataset.explorationArtist,!group.open);
    return;
  }
  const artistSummary=event.target.closest('.broadcast-artist-group > summary');
  if (artistSummary) {
    const group=artistSummary.parentElement;
    const artist=group.dataset.broadcastArtist;
    const open=!group.open;
    broadcastArtistOpen.set(artist,open);
    for (const other of document.querySelectorAll('.broadcast-artist-group')) {
      if (other!==group && other.dataset.broadcastArtist===artist) other.open=open;
    }
    return;
  }
  const daySummary=event.target.closest('.timeline-day > summary');
  if (daySummary) {
    event.preventDefault();
    const day=daySummary.parentElement;
    day.open=!day.open;
    historyDayOverrides.set(day.dataset.historyDay,day.open);
    return;
  }
  const helpLink=event.target.closest('[data-help-section]');
  if (helpLink && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
    event.preventDefault();
    const section=document.getElementById(helpLink.dataset.helpSection);
    section?.focus({preventScroll:true});
    section?.scrollIntoView({block:'start'});
    return;
  }
  const layoutChoice=event.target.closest('input[type="radio"][data-frame-layout]');
  if (layoutChoice && localStorage.getItem(frameLayoutKey+layoutChoice.dataset.frameLayout)===null &&
      layoutChoice.value===preferredFrameLayout(layoutChoice.dataset.frameLayout)) {
    setFrameLayout(layoutChoice.dataset.frameLayout,layoutChoice.value);
    render(true);
    document.getElementById(layoutChoice.id)?.focus({preventScroll:true});
    return;
  }
  const target=event.target.closest('button');
  if(!target) return;
  if (target.closest('.mobile-playlist-track-grid')) dialog.close();
  if (target.dataset.studioShortcut && state && view==='studio') {
    const destination=target.dataset.view;
    if (destination==='moderation' && !moderator()) return;
    const shortcut=studioShortcuts.get(destination);
    if (!shortcut || shortcut.dialog.open) return;
    const origin=target.dataset.studioShortcut;
    if (mobileSidebarOpen) {
      mobileSidebarOpen=false;
      render(true);
    }
    shortcut.open();
    if (shortcut.dialog.open) {
      shortcut.dialog.dataset.studioReturn=origin;
      shortcut.dialog.querySelector('[data-action="close"],[data-action="close-proposals"]')?.focus({preventScroll:true});
    }
    return;
  }
  if(target.dataset.view && state) {
    if (target.hasAttribute('data-lab-command')) labCommand.close();
    view=target.dataset.view;
    mobileSidebarOpen=false;
    render(true);
    if (narrowSidebar.matches || target.hasAttribute('data-lab-command')) app.querySelector('.page-heading h1')?.focus({preventScroll:true});
    app.querySelector('.page-scroll')?.scrollTo(0,0);
    window.scrollTo(0,0);
    return;
  }
  const {action,id}=target.dataset;
  if (dialog.open && (target.closest('.mobile-queue-track-grid')||
      target.closest('.mobile-queue-options-grid')&&['save-playlist-dialog','expand-queue'].includes(action))) dialog.close();
  switch(action) {
    case 'play-suno': return showSunoPlayer();
    case 'close-suno-player': return hideSunoPlayer();
    case 'attach-draft-audio': {
      const track=simpleDraftTracks[Number(id)];
      if (!track || !previewOnlySuno(track)) return;
      audioAttachmentTarget=track;
      attachmentInput.click();
      return;
    }
    case 'easy-import': return document.querySelector('#easy-files').click();
    case 'simple-library': return openStreamTrackPicker();
    case 'start-simple-stream': return launchSimpleStream();
    case 'replace-live-queue-dialog': return replaceLiveQueueDialog();
    case 'discard-simple-stream-dialog': return discardSimpleStream();
    case 'save-simple-stream': return saveSimpleStream();
    case 'reset-simple-draft':
    case 'return-simple-stream':
      preparingSimple=action==='reset-simple-draft';
      return render(true);
    case 'simple-draft-up':
    case 'simple-draft-down':
    case 'simple-draft-remove': {
      const index=Number(id);
      if (!Number.isInteger(index) || index<0 || index>=simpleDraftTracks.length) return;
      if (action==='simple-draft-remove') simpleDraftTracks.splice(index,1);
      else {
        const to=index+(action==='simple-draft-up'?-1:1);
        if (to<0 || to>=simpleDraftTracks.length) return;
        [simpleDraftTracks[index],simpleDraftTracks[to]]=[simpleDraftTracks[to],simpleDraftTracks[index]];
      }
      return render(true);
    }
    case 'create-theme': return themeEditor();
    case 'edit-theme': return themeEditor(currentTheme());
    case 'delete-theme': {
      const theme=currentTheme();
      if (!themeRights(theme).canDelete) return;
      return modal(tr('Supprimer le thème'),`<p>${tr('Ce thème sera supprimé définitivement.')}</p>
        ${modalButtons(tr('Supprimer'))}`,async()=>{
        try { if (!await changeThemes({action:'delete',id:theme})) return; }
        catch {
          dialog.querySelector('.form-error').textContent=tr('Impossible de supprimer le thème.');
          return;
        }
        dialog.close();
        render(true);
        document.getElementById('interface-theme')?.focus({preventScroll:true});
      });
    }
    case 'install-app': {
      const prompt=installPrompt;
      if (!prompt) return installHelp();
      installPrompt=undefined;
      try { await prompt.prompt(); }
      catch { return installHelp(); }
      render(true);
      return;
    }
    case 'toggle-sidebar':
      if (narrowSidebar.matches) mobileSidebarOpen=!mobileSidebarOpen;
      else {
        sidebarPreference=String(!sidebarIsCompact());
        localStorage.setItem('air-sidebar-compact',sidebarPreference);
      }
      render(true);
      app.querySelector(narrowSidebar.matches&&!mobileSidebarOpen?'[data-mobile-menu]':'.rail-controls button')?.focus({preventScroll:true});
      return;
    case 'enter-streaming':
    case 'exit-streaming': {
      if (action==='enter-streaming') {
        streamingReturnView=view;
        view='streaming';
      } else {
        view=streamingReturnView;
      }
      render(true);
      window.scrollTo(0,0);
      app.querySelector(`[data-action="${view==='streaming'?'exit-streaming':'enter-streaming'}"]`)?.focus({preventScroll:true});
      return;
    }
    case 'close': return target.closest('dialog')===previewDialog?closePreview():target.closest('dialog')?.close();
    case 'preview-track': return openPreview(id);
    case 'preview-command': {
      if (!previewDialog.open || !canPreview()) return;
      const command=target.dataset.command;
      if (command==='ban-track') return banDialog(command,id,previewDialog.dataset.title,true);
      if (command==='play-now') {
        closePreview();
        return run(command,{id,scope:'preview',preview:true});
      }
      if (!['approve','approve-keep','prioritize-catalog','enqueue-catalog','unban-track'].includes(command)) return;
      target.disabled=true;
      const previewId=previewDialog.dataset.track;
      const status=previewDialog.querySelector('[data-preview-message]');
      try {
        const result=await run(command,{id,preview:true},message=>status.textContent=message);
        if (result && previewDialog.open && previewDialog.dataset.track===previewId) {
          status.textContent=tr(command==='unban-track'?'Bannissement levé.':
            result.approval==='kept'?'Titre validé. Sa place dans la file est conservée.':
              result.alreadyQueued?'Titre déjà en file d’attente.':
              ['approve','prioritize-catalog'].includes(command)?'Titre placé en tête de file.':'Titre ajouté à la file.');
          await refreshPreviewActions(previewId);
        }
      } finally { if (target.isConnected) target.disabled=false; }
      return;
    }
    case 'reset-frame-layout':
      setFrameLayout(id,'default');
      render(true);
      document.getElementById(`frame-layout-${id}-${preferredFrameLayout(id)}`)?.focus({preventScroll:true});
      return;
    case 'frame-layout':
      event.preventDefault();
      if (!Object.hasOwn(frameLayouts,id)) return;
      temporaryLayouts.set(id,frameUsesCards(id)?'list':'cards');
      const picker=target.closest('dialog')?.querySelector('[data-picker-layout]');
      if (picker) {
        picker.dataset.pickerLayout=frameUsesCards(id)?'cards':'list';
        return refreshDialogLayout(dialog,id);
      }
      if (['portfolioTracks','portfolioAll'].includes(id) && dialog.hasAttribute('data-portfolio-artist')) {
        return portfolioFeedback(dialog.querySelector('.portfolio-feedback').textContent);
      }
      return render(true);
    case 'group-artists':
      if (!Object.hasOwn(artistGrouping,id)) return;
      artistGrouping[id]=!artistGrouping[id];
      localStorage.setItem(`air-${id}-group-artists`,String(artistGrouping[id]));
      return render(true);
    case 'studio-layout': {
      const modes=Object.keys(studioLayouts);
      applyStudioLayout(modes[(modes.indexOf(studioLayout)+1)%modes.length]);
      render(true);
      app.querySelector('[data-action="studio-layout"]')?.focus({preventScroll:true});
      return;
    }
    case 'toggle-studio-top-player': return toggleStudioTopPlayer();
    case 'toggle-mobile-player': return toggleMobilePlayer(target);
    case 'toggle-compact-player':
      localStorage.setItem(compactPlayerKey(),String(localStorage.getItem(compactPlayerKey())!=='true'));
      return render(true);
    case 'toggle-studio-panel':
      if (!Object.hasOwn(studioPanels,id)) return;
      studioPanels[id]=!studioPanels[id];
      localStorage.setItem(studioPanelKey(id),studioPanels[id]);
      return render(true);
    case 'mobile-queue-search': return mobileQueueSearch();
    case 'mobile-queue-options': return mobileQueueOptions();
    case 'mobile-queue-track': return mobileQueueTrack(id);
    case 'mobile-queue-clear': {
      const field=dialog.querySelector('#mobile-queue-query');
      if (field) {field.value='';updateQueueSearch('');field.focus();}
      return;
    }
    case 'mobile-queue-layout':
      if (!['list','cards'].includes(id)) return;
      temporaryLayouts.set(queueFrame(false),id);
      dialog.close();
      render(true);
      app.querySelector('[data-action="mobile-queue-options"]')?.focus({preventScroll:true});
      return;
    case 'expand-queue': return openQueueDialog();
    case 'expand-proposals': event.preventDefault(); return showProposals(id);
    case 'close-proposals': return proposalsDialog.close();
    case 'ban-track-dialog': return banTrackDialog(id);
    case 'ban-artist-dialog': {
      const artist=portfolioArtists().get(id);
      if (artist) banDialog('ban-artist',id,artist.name);
      return;
    }
    case 'unban-all':
      if (await run(action)) notice(tr('Tous les bannissements ont été levés.'));
      return;
    case 'delete-ban-history-entry':
    case 'clear-ban-history': {
      const all=action==='clear-ban-history';
      const title=tr(all?'Effacer l’historique des bans levés':'Effacer cette entrée');
      const warning=tr(all
        ? 'L’historique de tous les bannissements levés sera définitivement perdu. Les bannissements actifs restent en vigueur.'
        : 'L’historique de ce bannissement levé sera définitivement perdu.');
      return modal(title,`<p>${warning}</p>${modalButtons(tr('Effacer définitivement'))}`,async()=>{
        const error=dialog.querySelector('.form-error');
        error.textContent='';
        if (await run(action,{id},message=>{ error.textContent=message; })) {
          dialog.close();
          notice(tr(all?'Historique des bans levés effacé.':'Entrée effacée.'));
        }
      });
    }
    case 'unban-track':
      if (await run(action,{id})) {
        notice(tr('Bannissement levé.'));
        portfolioFeedback(tr('Bannissement levé.'));
      }
      return;
    case 'toggle-card-passes': {
      const open=target.getAttribute('aria-expanded')!=='true';
      if (open) historyPassesOpen.add(id);
      else historyPassesOpen.delete(id);
      target.setAttribute('aria-expanded',String(open));
      target.closest('.studio-track-card').querySelector('.studio-card-passes').hidden=!open;
      return;
    }
    case 'toggle-studio-favorite': {
      if (!id) return;
      const favorites=studioFavorites(state.user.id);
      const added=!favorites.delete(id);
      if (added) favorites.add(id);
      try {
        localStorage.setItem(studioFavoritesKey(state.user.id),JSON.stringify([...favorites]));
      } catch {
        return notice(tr('Impossible d’enregistrer le favori.'));
      }
      refreshStudioFavoriteButtons();
      return notice(tr(added?'Ajouté aux favoris de la régie.':'Retiré des favoris de la régie.'));
    }
    case 'copy-track-announcement':
    case 'copy-track-link': {
      const announcement=action==='copy-track-announcement';
      const previous=target.dataset.historyIndex!==undefined;
      const label=target.getAttribute('aria-label');
      const details=previous?previousPlayDetails(Number(target.dataset.historyIndex)):'';
      const content=announcement
        ? `${target.dataset.copy}${details?` Played ${details}.`:''}\n${target.dataset.source}`
        : target.dataset.copy;
      try {
        await navigator.clipboard.writeText(content);
        notice(tr(announcement?'Annonce copiée.':'Lien copié.'));
      } catch {
        const copyDialog=document.getElementById('copy-track-dialog');
        modal(label,`<label>${tr(announcement?'Sélectionnez le message pour le copier.':'Sélectionnez le lien pour le copier.')}
          ${announcement?`<textarea rows="4" readonly>${esc(content)}</textarea>`:`<input type="text" readonly value="${esc(content)}">`}</label>
          <div class="modal-actions"><button type="button" class="ghost" data-action="close">${tr('Fermer')}</button></div>`,
          ()=>{},copyDialog);
        const field=copyDialog.querySelector('input,textarea');
        field.focus();
        field.select();
      }
      return;
    }
    case 'copy':
      try { await navigator.clipboard.writeText(target.dataset.copy); notice(tr('Lien copié.')); }
      catch { notice(tr('Sélectionnez le lien pour le copier.')); }
      return;
    case 'validation-mode': {
      target.disabled=true;
      try {
        const mode=state.mode==='auto'?'review':'auto';
        if (await run(action,{mode})) notice(tr(modes[mode])+' '+tr('activée.'),'header');
      } finally { target.disabled=false; }
      return;
    }
    case 'portfolio-artist': return showArtistPortfolio(id);
    case 'exploration-choice': return showExplorationChoice(id);
    case 'exploration-calendar': return showExplorationCalendar();
    case 'exploration-calendar-month':
      explorationMonth.setMonth(explorationMonth.getMonth()+Number(id));
      return showExplorationCalendar();
    case 'exploration-calendar-day':
      dialog.close();
      explorationFilters.date=id;
      explorationSelection='';
      refreshExploration(true);
      return app.querySelector('[data-action="exploration-calendar"]')?.focus({preventScroll:true});
    case 'exploration-track':
      explorationSelection=id;
      return refreshExploration();
    case 'exploration-page':
    case 'exploration-browse': {
      const {results}=explorationData();
      const index=Math.max(0,results.findIndex(([key])=>key===explorationSelection));
      const direction=id==='next'?1:-1;
      const next=action==='exploration-page'?(Math.floor(index/explorationPageSize)+direction)*explorationPageSize:
        id==='random'?(index+1+Math.floor(Math.random()*(results.length-1)))%results.length:index+direction;
      if (!results[next]) return;
      explorationSelection=results[next][0];
      return refreshExploration();
    }
    case 'exploration-jump':
    case 'exploration-reset':
      Object.assign(explorationFilters,{artist:'',playlist:'',date:'',query:''});
      if (action==='exploration-jump') explorationFilters[target.dataset.field]=id;
      explorationSelection='';
      return refreshExploration(true);
    case 'portfolio-all': return showArtistPortfolio('');
    case 'portfolio-direction':
      portfolioDirection*=-1;
      dialog.querySelector('.portfolio-titles').scrollTop=0;
      return portfolioFeedback(dialog.querySelector('.portfolio-feedback').textContent);
    case 'show-youtube':
      if (!state.playing) return run('play');
      return syncVideo(state);
    case 'shuffle': return run(action,{enabled:!state.shuffle});
    case 'autoplay': return run(action,{enabled:!state.radio});
    case 'repeat': return run(action,{mode:({off:'list',list:'one',one:'off'})[state.repeat] || 'list'});
    case 'play-now': {
      const result=await run(action,{id,scope:target.dataset.scope,list:target.dataset.list});
      if (result?.playing && target.dataset.scope==='proposal') notice(tr('Titre validé et lancé.'),'header');
      return;
    }
    case 'capture-playlist': {
      if (await run(action)) { resetPlaylistSelection('draft'); render(true); notice(tr('File actuelle chargée.')); }
      return;
    }
    case 'mobile-playlist-track': return mobilePlaylistTrackOptions(id,target);
    case 'playlist-toggle-track-title':
    case 'playlist-toggle-track':
      if (!playlistExcluded.delete(id)) playlistExcluded.add(id);
      return render(true);
    case 'playlist-up':
    case 'playlist-down':
      movePlaylistEntry(id,action==='playlist-up'?-1:1);
      return render(true);
    case 'playlist-include-all':
      playlistExcluded.clear();
      return render(true);
    case 'playlist-exclude-all':
      for (const key of currentPlaylistSelection().entries.keys()) playlistExcluded.add(key);
      return render(true);
    case 'playlist-add-tracks': return addPlaylistTracksDialog();
    case 'playlist-artists': return playlistArtistsDialog();
    case 'playlist-reset': return resetPlaylistDialog();
    case 'save-playlist-draft': return savePlaylistDialog(true);
    case 'replace-playlist-draft': return replacePlaylistDialog();
    case 'save-playlist-dialog': return savePlaylistDialog();
    case 'load-playlist-dialog': {
      const chooser=target.closest('.queue-playlist');
      if (!chooser) return loadPlaylistDialog();
      const playlist=chooser.querySelector('#queue-playlist-choice,#mobile-queue-playlist-choice')?.value;
      if (chooser.closest('dialog')===dialog) dialog.close();
      return confirmStreamSelection(streamSelectionOptions().channelId,playlist);
    }
    case 'channel-directory-tab':
      if (id!=='channels' && id!=='playlists') return;
      channelDirectoryTab=id;
      return render(true);
    case 'channel-directory-live':
      channelDirectoryLive=!channelDirectoryLive;
      return render(true);
    case 'channel-directory-detail':
      if (channelDirectoryOpen[channelDirectoryTab].has(id)) channelDirectoryOpen[channelDirectoryTab].delete(id);
      else channelDirectoryOpen[channelDirectoryTab].add(id);
      return render(true);
    case 'channel-directory-playlist':
      channelDirectoryTab='playlists';
      channelDirectoryQuery.playlists='';
      channelDirectoryOpen.playlists.add(id);
      render(true);
      document.getElementById('channel-extra-playlists-'+id)?.scrollIntoView({block:'nearest'});
      document.getElementById('channel-extra-playlists-'+id)?.parentElement.querySelector('[data-action="channel-directory-detail"]')?.focus({preventScroll:true});
      return;
    case 'close-channel-activity':
      streamHistory=null;
      render(true);
      [...document.querySelectorAll('[data-action="inspect-stream-history"]')].find(button=>button.dataset.id===id)?.focus({preventScroll:true});
      return;
    case 'inspect-stream-history': return inspectStreamHistory(id);
    case 'delete-stream-channel': return confirmChannelDeletion(id);
    case 'join-channel': return joinDirectoryChannel(id);
    case 'edit-stream-resource': return streamResourceDialog(target.dataset.kind,id);
    case 'import-playlist-dialog': return importPlaylistDialog();
    case 'export-playlist': return downloadPlaylist();
    case 'toggle-local-monitor':
      if (!state || state.owner) return;
      localMonitor=!localMonitor;
      dismissRelayNotice();
      syncLocalMonitor();
      return render(true);
    case 'restore-simple-sound':
      muted=false;
      if (volume===0) volume=75;
      audio.muted=monitorAudio.muted=false;
      audio.volume=monitorAudio.volume=volume/100;
      localStorage.setItem('air-muted','false');
      localStorage.setItem('air-volume',String(volume));
      return render(true);
    case 'mute':
      muted=!muted;
      audio.muted=monitorAudio.muted=muted;
      localStorage.setItem('air-muted',muted);
      const compactControls=target.closest('.studio-volume-controls[popover]');
      if (compactControls) return playerVolumeIcons(compactControls);
      render(true);
      return;
    case 'stream-up':
    case 'stream-down': {
      const row=target.closest('[data-stream-track]');
      return moveUpcoming(row,action==='stream-up'?row.previousElementSibling:row.nextElementSibling);
    }
    case 'up':
    case 'down': {
      const index=state.queue.findIndex(t=>t.id===id);
      const before=state.queue[index+(action==='up'?-1:2)]?.id;
      return run('move',{id,before});
    }
    case 'toggle-history-filters':
      historyFiltersExpanded=!historyFiltersExpanded;
      document.getElementById('history-filter-grid')?.toggleAttribute('data-expanded',historyFiltersExpanded);
      refreshHistoryFilterButton();
      return icons();
    case 'clear-history-filters':
      for (const key of Object.keys(historyFilters)) historyFilters[key]='';
      return render(true);
    case 'prioritize-catalog': {
      if (await run(action,{id})) {
        notice(tr('Titre placé en tête de file.'),'header');
        portfolioFeedback(tr('Titre placé en tête de file.'));
      }
      return;
    }
    case 'enqueue-catalog': {
      const result=await run(action,{id});
      if (result) notice(result.alreadyQueued?tr('Titre déjà en file d’attente.'):tr('Titre ajouté à la file.'));
      return;
    }
    case 'approve-all': {
      const feedback=proposalsDialog.open?proposalsDialog.querySelector('.expanded-proposals-feedback'):null;
      const filteredPage=!!target.closest('.moderation-inline-actions');
      if (filteredPage && moderationQuery.trim()) return;
      target.disabled=true;
      target.setAttribute('aria-busy','true');
      try {
        const result=await run(action,{},message=>feedback?feedback.textContent=message:notice(message));
        if (result) {
          const message=result.approved ? `${result.approved} ${tr(result.approved===1?'proposition validée':'propositions validées')}` :
            tr('Aucune proposition à modérer.');
          if (feedback && proposalsDialog.open) {
            feedback.textContent=message;
            proposalsDialog.querySelector('[data-action="close-proposals"]')?.focus();
          } else notice(message,'header');
        }
      } finally {
        target.removeAttribute('aria-busy');
        if (target.isConnected) target.disabled=!state?.pending.length || (filteredPage && !!moderationQuery.trim());
      }
      return;
    }
    case 'approve':
    case 'approve-keep': {
      const result=await run(action,{id});
      if (result) {
        const message={priority:tr('Titre validé et placé en tête de file.'),kept:tr('Titre validé. Sa place dans la file est conservée.'),added:tr('Titre validé et ajouté en fin de file.')}[result.approval];
        notice(message,'header');
        portfolioFeedback(message);
      }
      return;
    }
    case 'reject':
    case 'enqueue': {
      const result = await run(action,{id});
      if(result) notice({reject:tr('Proposition refusée.'),enqueue:tr('Titre ajouté à la file.')}[action]);
      return;
    }
    default: if(action) return run(action,{id});
  }
});
document.addEventListener('submit',async event=>{
  const form=event.target;
  if (form.id==='profile-form') {
    event.preventDefault();
    const data=new FormData(form);
    const error=form.querySelector('.form-error');
    const submit=form.querySelector('[type=submit]');
    submit.disabled=true;
    document.activeElement?.blur();
    try {
      if (await run('update-profile',{name:data.get('name'),avatarColor:data.get('avatarColor')},message=>error.textContent=message)) {
        notice(tr('Profil enregistré.'));
      }
    } finally { submit.disabled=false; }
    return;
  }
  if(form.id!=='settings-form') return;
  event.preventDefault();
  const data=Object.fromEntries(new FormData(event.target));
  document.activeElement?.blur();
  if (await run('settings',{...data,radio:!!data.radio,showPlayCount:!!data.showPlayCount,showLastPlayed:!!data.showLastPlayed})) notice(tr('Paramètres enregistrés.'));
});
function refreshSearchResults() {
  const history=document.querySelector('#timeline-results');
  const portfolio=document.querySelector('#portfolio-results');
  const bans=document.querySelector('#ban-results');
  if (bans) bans.innerHTML=banResults();
  if (portfolio) portfolio.innerHTML=portfolioResults();
  if (history) {
    history.innerHTML=timeline();
    refreshHistoryFilterButton();
    for (const list of app.querySelectorAll('[data-history-suggestions]')) {
      const values=historySuggestions(list.dataset.historySuggestions);
      if (list.options.length!==values.length || values.some((value,i)=>value!==list.options[i].value)) {
        list.innerHTML=historyOptions(values);
      }
    }
  }
  icons();
}
document.addEventListener('input',event=>{
  const target=event.target;
  if (target.id==='moderation-query') return updateModerationSearch(target.value);
  if (target.form?.id==='profile-form') {
    const form=target.form;
    form.querySelector('[data-avatar-preview]').innerHTML=profileAvatar(form.elements.name.value,form.elements.avatarColor.value);
    return;
  }
  if (target.id==='channel-directory-query') {
    channelDirectoryQuery[channelDirectoryTab]=target.value;
    refreshChannelDirectory();
    showChannelSuggestions(target);
    return;
  }
  if (target.dataset.banFilter==='query') { banFilters.query=target.value; return refreshSearchResults(); }
  if (target.id==='explore-query') {
    explorationFilters.query=target.value;
    explorationSelection='';
    return refreshExploration(true,true);
  }
  if (target.id==='portfolio-query') { portfolioQuery=target.value; return refreshSearchResults(); }
  if (target.id==='playlist-query') {
    playlistQuery=target.value;
    document.getElementById('playlist-results').innerHTML=playlistSelectionRows(currentPlaylistSelection().entries);
    return icons();
  }
  if (target.hasAttribute('data-broadcast-query')) {
    broadcastQuery=target.value;
    return refreshBroadcastSearch(target);
  }
  if (target.id==='queue-query'||target.id==='mobile-queue-query') return updateQueueSearch(target.value);
  if (target.dataset.history && target.tagName!=='SELECT') {
    historyFilters[target.dataset.history]=target.value;
    return refreshSearchResults();
  }
  if (target.id==='volume') {
    volume=Number(target.value); audio.volume=monitorAudio.volume=volume/100; localStorage.setItem('air-volume',volume);
    target.style.setProperty('--fill',volume+'%');
    const controls=target.closest('.studio-volume-controls');
    const meter=controls.querySelector('.mobile-volume-value');
    if (meter) meter.textContent=volume+'%';
    if (controls.hasAttribute('popover') && muted && volume>0) {
      muted=audio.muted=monitorAudio.muted=false;
      localStorage.setItem('air-muted','false');
    }
    if (controls.hasAttribute('popover')) playerVolumeIcons(controls);
  }
  if (target.matches('[data-seek]')) {
    seeking=true;
    paintPosition(target.valueAsNumber,target);
  }
});
document.addEventListener('change',event=>{
  const target=event.target;
  if (target.tagName==='SELECT' && target.dataset.banFilter) {
    banFilters[target.dataset.banFilter]=target.value;
    refreshSearchResults();
  }
  if (target.id==='history-channel') return selectHistoryChannel(target.value);
  if (target.dataset.history) {
    historyFilters[target.dataset.history]=target.value;
    refreshSearchResults();
  }
  const explorationFilter=target.dataset.explorationFilter;
  if (explorationFilter && explorationFilter!=='query') {
    explorationFilters[explorationFilter]=target.value;
    explorationSelection='';
    return refreshExploration(true);
  }
  if (target.id==='portfolio-sort') {
    portfolioSort=target.value;
    dialog.querySelector('.portfolio-titles').scrollTop=0;
    portfolioFeedback(dialog.querySelector('.portfolio-feedback').textContent);
  }
  if (target.dataset.frameLayout) {
    setFrameLayout(target.dataset.frameLayout,target.value);
    render(true);
    document.getElementById(target.id)?.focus({preventScroll:true});
    return;
  }
  if (target.id==='interface-card-size') {
    const size=Number(target.value);
    if (!state?.user || !cardSizes.includes(size)) return;
    localStorage.setItem(cardSizeKey(state.user),String(size));
    applyCardSize(state.user);
    return;
  }
  if(target.id==='interface-theme') {
    setTheme(target.value);
    render(true);
    document.getElementById('interface-theme')?.focus({preventScroll:true});
  }
  if(target.id==='interface-language') {
    setLocale(target.value);
    render(true);
    document.getElementById('interface-language')?.focus({preventScroll:true});
  }
  if (target.id==='queue-playlist-choice') {
    streamPlaylistChoice=target.value;
    return render(true);
  }
  if (target.id==='mobile-queue-channel-choice') {
    streamChannelChoice=target.value;
    streamPlaylistChoice=undefined;
    target.closest('.queue-playlist').outerHTML=queuePlaylist(true);
    document.getElementById('mobile-queue-channel-choice')?.focus({preventScroll:true});
    icons();
    return;
  }
  if (target.id==='mobile-queue-playlist-choice') {
    streamPlaylistChoice=target.value;
    target.closest('.queue-playlist').querySelector('[data-action="load-playlist-dialog"]').disabled=
      streamSelectionOptions().channelId===(state.activeStreamChannel||'')&&!streamPlaylistChoice;
    return;
  }
  if (target.id==='queue-channel-choice') {
    streamChannelChoice=target.value;
    streamPlaylistChoice=undefined;
    return render(true);
  }
  if (target.id==='stream-studio-choice') {
    resetPlaylistSelection(undefined);
    clearedPlaylistDraftId=undefined;
    streamChannelChoice=undefined;
    streamPlaylistChoice=undefined;
    return run('switch-studio',{id:target.value});
  }
  if(target.id==='playlist-choice') {
    resetPlaylistSelection(target.value);
    render(true);
    document.getElementById('playlist-choice')?.focus({preventScroll:true});
  }
  if(target.matches('[data-seek]')) {
    seeking=false;
    const seconds=target.valueAsNumber;
    paintPosition(seconds,target);
    if(state.owner&&audio.readyState) audio.currentTime=seconds;
    run('seek',{position:seconds});
  }
  if(target.dataset.user) { target.blur(); run('role',{id:target.dataset.user,role:target.value}); }
});
document.addEventListener('pointercancel',event=>{
  if (event.target.matches('[data-seek]')) {
    seeking=false;
    updateProgress();
  }
});
function moveUpcoming(fromRow,toRow) {
  if (!fromRow || !toRow || fromRow===toRow) return;
  const rows=[...document.getElementById('stream-upcoming').children];
  return run('move-upcoming',{
    from:rows.indexOf(fromRow),to:rows.indexOf(toRow),
    fromId:fromRow.dataset.streamTrack,toId:toRow.dataset.streamTrack
  });
}
function updatePlaylistDrag() {
  const drag=playlistDrag;
  if (!drag) return;
  const rect=drag.scroll.getBoundingClientRect();
  if (drag.x>=rect.left && drag.x<=rect.right) {
    if (drag.y>rect.top && drag.y<rect.top+48) drag.scroll.scrollTop-=12;
    if (drag.y<rect.bottom && drag.y>rect.bottom-48) drag.scroll.scrollTop+=12;
  }
  placePlaylistDrop(drag);
  drag.frame=requestAnimationFrame(updatePlaylistDrag);
}
function placePlaylistDrop(drag) {
  const row=document.elementFromPoint(drag.x,drag.y)?.closest('[data-playlist-order-key]');
  delete drag.target?.dataset.playlistDrop;
  drag.target=row && row!==drag.row && drag.scroll.contains(row)?row:null;
  if (drag.target) {
    const bounds=row.getBoundingClientRect();
    const after=frameUsesCards('library')?drag.x>bounds.left+bounds.width/2:drag.y>bounds.top+bounds.height/2;
    row.dataset.playlistDrop=after?'after':'before';
  }
}
app.addEventListener('pointerdown',event=>{
  const handle=event.target.closest('[data-playlist-grip]');
  if (!handle || playlistDrag || !event.isPrimary || event.button!==0) return;
  const row=handle.closest('[data-playlist-order-key]');
  event.preventDefault();
  handle.setPointerCapture(event.pointerId);
  row.classList.add('playlist-dragging');
  playlistDrag={pointerId:event.pointerId,row,scroll:row.closest('.page-scroll'),x:event.clientX,y:event.clientY};
  updatePlaylistDrag();
});
document.addEventListener('pointermove',event=>{
  if (event.pointerId!==playlistDrag?.pointerId) return;
  playlistDrag.x=event.clientX;
  playlistDrag.y=event.clientY;
});
function finishPlaylistDrag(event) {
  const drag=playlistDrag;
  if (event.pointerId!==drag?.pointerId) return;
  if (event.type==='pointerup') {
    drag.x=event.clientX;
    drag.y=event.clientY;
    placePlaylistDrop(drag);
  }
  const drop=event.type==='pointerup' && drag.target;
  if (drop) dropPlaylistEntry(drag.row.dataset.playlistOrderKey,drop.dataset.playlistOrderKey,drop.dataset.playlistDrop==='after');
  cancelAnimationFrame(drag.frame);
  drag.row.classList.remove('playlist-dragging');
  delete drag.target?.dataset.playlistDrop;
  playlistDrag=undefined;
  render(!!drop);
}
for (const type of ['pointerup','pointercancel','lostpointercapture']) document.addEventListener(type,finishPlaylistDrag);
document.addEventListener('dragstart',event=>{
  const row=event.target.closest('[data-track]');
  if(!row||!operator()) return;
  dragId=row.dataset.track;
  event.dataTransfer.setData('text/plain',dragId);
  event.dataTransfer.effectAllowed='move';
  row.classList.add('dragging');
});
document.addEventListener('dragover',event=>{
  const row=event.target.closest('[data-track]');
  if(!dragId||!row) return;
  event.preventDefault();
  document.querySelector('.drop')?.classList.remove('drop');
  if(row.dataset.track!==dragId) row.classList.add('drop');
});
document.addEventListener('drop',event=>{
  const row=event.target.closest('[data-track]');
  if(!dragId||!row) return;
  event.preventDefault();
  const id=dragId;
  dragId=null;
  document.querySelectorAll('.drop,.dragging').forEach(el=>el.classList.remove('drop','dragging'));
  if (row.hasAttribute('data-stream-track')) {
    const from=[...row.parentElement.children].find(item=>item.dataset.track===id);
    return moveUpcoming(from,row);
  }
  if(row.dataset.track!==id) run('move',{id,before:row.dataset.track});
});
document.addEventListener('dragend',()=>{
  dragId=null;
  document.querySelectorAll('.drop,.dragging').forEach(el=>el.classList.remove('drop','dragging'));
});
window.addEventListener('pagehide',()=>{
  localMonitor=false;
  stopLocalMonitorMedia(true);
  if (!state) return;
  const playback=state.owner && state.playbackId ? {
    previousTab:tab,playbackId:state.playbackId,
    position:state.current?.video ? (syncVideo.position() ?? state.position) :
      audioPlayback===state.playbackId && audio.readyState ? audio.currentTime : state.position
  } : null;
  try {
    sessionStorage.setItem(reloadKey,JSON.stringify({
      savedAt:Date.now(),view,streamingReturnView,scroll:app.querySelector('.page-scroll, .stream-view')?.scrollTop ?? window.scrollY,playback:state.playing ? playback : null
    }));
  } catch {}
  audio.pause();
  if (playback) request('action',{action:'suspend-for-reload',...playback},true).catch(()=>{});
  else if (state.owner) request('action',{action:'release'},true).catch(()=>{});
});
setInterval(()=>tick(true),500);
setInterval(()=>app.querySelectorAll('[data-last-played]').forEach(time=>time.textContent=lastPlayed(Number(time.dataset.lastPlayed))),15000);
setInterval(()=>{
  updateProgress();
  if (state?.owner && !leaseExpired && performance.now() >= leaseUntil) {
    leaseExpired=true;
    if (!audio.paused || videoDialog.open) {
      audio.pause();
      syncVideo(null);
      notice(tr('Le relais a perdu sa connexion au studio.'));
    }
  }
},250);
try {
  const session=await request('session');
  if (session.user) {
    const previousView=reloadSnapshot?.view==='search'?'exploration':reloadSnapshot?.view;
    if (Object.hasOwn(labels,previousView) || previousView==='streaming') view=previousView;
    if (Object.hasOwn(labels,reloadSnapshot?.streamingReturnView)) streamingReturnView=reloadSnapshot.streamingReturnView;
    const playback=reloadSnapshot?.playback;
    const next=playback && ['admin','streamer'].includes(session.user.role)
      ? await resumeAfterReload(playback)
      : await request('state');
    if (playback && next.playing && next.owner && next.playbackId===playback.playbackId && !next.current?.video) {
      restoringPlayback={playbackId:next.playbackId,position:next.position};
    }
    update(next);
    if (reloadSnapshot) (app.querySelector('.page-scroll, .stream-view') || window).scrollTo(0,reloadSnapshot.scroll);
  }
  
  else throw new Error('Impossible d’ouvrir le stockage local.');
} catch(e) { app.textContent=e.message; notice(e.message); }

document.querySelector('#easy-files').addEventListener('change',async event=>{
  const files=[...event.target.files];
  event.target.value='';
  if (!files.length) return;
  let added=0, failed=0, firstError;
  actionCount++;
  try {
    for (const file of files) {
      try {
        const input=await storeAudioFile(file);
        await request('action',{action:'import-local-file',...input});
        added++;
      } catch (e) { failed++; firstError ||= e.message; }
    }
    await applyLocalImport();
    if (!added && firstError) return notice(firstError);
    notice(labText(`${added} titre(s) ajouté(s) au catalogue local${failed?` · ${failed} import(s) impossible(s)`:''}.`,
      `${added} track(s) added to the local catalog${failed?` · ${failed} failed`:''}.`));
  } catch (e) { notice(e.message); }
  finally { actionCount--; }
});
async function applyLocalImport() {
  revision++;
  update(await request('state'));
}
