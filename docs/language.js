import {english} from './english.js';

const key='air-language';
let studioName='Zoé’s Sonic Rocket';
let language=localStorage.getItem(key)==='en'?'en':'fr';
export const locale=()=>language;
export const tr=message=>language==='en' && Object.hasOwn(english,message) ? english[message] : message;

function applyLocale() {
  document.documentElement.lang=language;
  document.title=studioName+' — '+tr('Régie de diffusion');
}

export function setStudioName(name) {
  studioName=name;
  applyLocale();
}

export function setLocale(value) {
  if (!['fr','en'].includes(value)) return;
  language=value;
  localStorage.setItem(key,value);
  applyLocale();
}

export function localized(Constructor,options) {
  const formatters={fr:new Constructor('fr',options),en:new Constructor('en',options)};
  return {
    format:(...values)=>formatters[language].format(...values),
    compare:(...values)=>formatters[language].compare(...values)
  };
}

applyLocale();
