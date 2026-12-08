import {themeFonts,validatePalette} from './theme-options.js';
export {themeFonts,themeIcons,themeColorFields} from './theme-options.js';
import {setStudioName} from './language.js';

const originals={zoe:'Signal rose',classic:'Classique',forge:'Cuivre'};
export const studioIcon=key=>'./media/studio-'+key+'.svg';
const palette=(name,base,panel,accent,font='modern')=>({name,base,panel,accent,font});
const presets={
  'neon-grid':palette('Neon Grid','#0d0a19','#1c1430','#ba8cff','mono'),
  'deep-ocean':palette('Deep Ocean','#061824','#102936','#5ce1f0'),
  'amber-studio':palette('Amber Studio','#191108','#2b1d13','#ffbd62','serif'),
  'velvet-room':palette('Velvet Room','#1d0c19','#311a2c','#ff87bd','serif'),
  'forest-signal':palette('Forest Signal','#091711','#14291f','#85e3a9'),
  'lunar-dust':palette('Lunar Dust','#13171e','#222932','#d0dfed','mono'),
  'cobalt-wave':palette('Cobalt Wave','#09132a','#172749','#8eb7ff','condensed'),
  'ember-core':palette('Ember Core','#1c0c0a','#331b17','#ff896c','condensed'),
  'acid-lime':palette('Acid Lime','#131708','#242b15','#d3f875','mono'),
  'arctic-dawn':palette('Arctic Dawn','#111926','#232e40','#b5aaff')
};
const originalPalettes={
  zoe:palette(originals.zoe,'#100b0b','#1a1213','#ff5bb6','condensed'),
  classic:palette(originals.classic,'#101014','#17171d','#ff3c8d'),
  forge:palette(originals.forge,'#102327','#16262d','#eac67a','serif')
};
const key='air-theme';
const classicStudio={name:'Air Stream-EasyMode',design:'classic'};
const zoeStudio={name:'Air Stream-EasyMode',mark:'rocket',design:'zoe'};
const forgeStudio={name:'Air Stream-EasyMode',mark:'atom',design:'forge'};
let account=null;
let demo=false;
let remote={};

function accountName() {
  return (account?.themeName || account?.name)?.normalize('NFD').replace(/\p{Diacritic}|['’]/gu,'').trim().toLowerCase();
}
function themeKey() {
  return account && !demo ? key+':'+account.id : key;
}
function collectionKey() { return themeKey()+':custom'; }
export function legacyThemes() {
  let records;
  try { records=JSON.parse(localStorage.getItem(collectionKey())); }
  catch { return {}; }
  if (!records || typeof records!=='object' || Array.isArray(records)) return {};
  return Object.fromEntries(Object.entries(records).flatMap(([id,record])=>{
    const checked=validatePalette(record);
    return /^custom-[a-f0-9-]+$/.test(id) && checked ? [[id,checked]] : [];
  }));
}
function customThemes() { return {...legacyThemes(),...remote}; }
export function setThemeCatalog(records) {
  const next=Object.fromEntries((records || []).map(({id,...theme})=>[id,theme]));
  if (JSON.stringify(next)===JSON.stringify(remote)) return;
  remote=next;
  applyTheme();
}
export function clearLegacyThemes(ids) {
  const records=legacyThemes();
  for (const id of ids) delete records[id];
  localStorage.setItem(collectionKey(),JSON.stringify(records));
  applyTheme();
}
export function themeRights(id) {
  return {canEdit:!!remote[id]?.canEdit,canDelete:!!remote[id]?.canDelete};
}
export function themeOptions() {
  return [
    ...Object.entries(originals).map(([id,name])=>({id,name,group:'Thèmes d’origine'})),
    ...Object.entries(presets).map(([id,{name}])=>({id,name,group:'Thèmes prédéfinis'})),
    ...Object.entries(customThemes()).map(([id,{name,creator}])=>({id,name:creator?name+' · '+creator:name,group:creator?'Thèmes des utilisateurs':'Mes thèmes'}))
  ];
}
export function currentTheme() {
  const saved=localStorage.getItem(themeKey());
  return themeOptions().some(({id})=>id===saved) ? saved : 'zoe';
}
export function themePalette(id=currentTheme()) {
  return originalPalettes[id] || presets[id] || customThemes()[id];
}
export function studioBrand() {
  const theme=currentTheme();
  if (theme==='forge') return forgeStudio;
  if (theme==='zoe') return zoeStudio;
  const custom=theme.startsWith('custom-') && themePalette(theme);
  return custom?{...classicStudio,name:custom.title || classicStudio.name,icon:custom.icon}:classicStudio;
}

function ink(color) {
  const components=color.slice(1).match(/../g).map(value=>{
    const n=parseInt(value,16)/255;
    return n<=0.04045 ? n/12.92 : ((n+0.055)/1.055)**2.4;
  });
  const luminance=components[0]*0.2126+components[1]*0.7152+components[2]*0.0722;
  return luminance>0.179 ? '#000000' : '#ffffff';
}
export function themeColors(data) {
  const text=data.text ?? ink(data.panel);
  const muted=data.muted ?? '#'+[1,3,5].map(i=>{
    const primary=parseInt(text.slice(i,i+2),16);
    const panel=parseInt(data.panel.slice(i,i+2),16);
    return Math.round(primary*.75+panel*.25).toString(16).padStart(2,'0');
  }).join('');
  return {
    ...data,text,heading:data.heading ?? text,muted,
    selectBackground:data.selectBackground ?? '#000000',selectText:data.selectText ?? '#ffffff'
  };
}
const themeProperties={
  '--base':data=>data.base,
  '--panel':data=>data.panel,
  '--pink':data=>data.accent,
  '--text':data=>data.text,
  '--theme-heading':data=>data.heading,
  '--theme-muted':data=>data.muted,
  '--theme-select-bg':data=>data.selectBackground,
  '--theme-select-text':data=>data.selectText,
  '--theme-select-scheme':data=>ink(data.selectBackground)==='#000000'?'light':'dark',
  '--theme-accent-ink':data=>ink(data.accent),
  '--theme-base-ink':data=>ink(data.base),
  '--head':data=>themeFonts[data.font].value
};
export function applyPalette(element,palette) {
  const data=palette && themeColors(palette);
  for (const [name,value] of Object.entries(themeProperties)) {
    if (data) element.style.setProperty(name,value(data));
    else element.style.removeProperty(name);
  }
}
function applyTheme() {
  const theme=currentTheme();
  const original=Object.hasOwn(originals,theme);
  const data=themePalette(theme);
  document.documentElement.dataset.theme=original ? theme : 'palette';
  applyPalette(document.documentElement,original ? null : data);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content',data.base);
  const brand=studioBrand();
  setStudioName(brand.name);
  const favicon=document.querySelector('link[rel="icon"]');
  const iconPath=studioIcon(brand.icon || brand.design);
  if (favicon?.getAttribute('href')!==iconPath) favicon?.setAttribute('href',iconPath);
}

export function setTheme(theme) {
  if (!themeOptions().some(({id})=>id===theme)) return;
  localStorage.setItem(themeKey(),theme);
  applyTheme();
}

export function setThemeAccount(user,isDemo=false) {
  if (user?.id===account?.id && user?.name===account?.name && user?.themeName===account?.themeName && isDemo===demo) return;
  if (user?.id!==account?.id) remote={};
  account=user;
  demo=isDemo;
  applyTheme();
}

applyTheme();
window.addEventListener('storage',event=>{
  if (event.key===themeKey() || event.key===collectionKey() || event.key===null) applyTheme();
});
