export const themeFonts={
  modern:{label:'Moderne',value:"'Space Grotesk',sans-serif"},
  condensed:{label:'Condensée',value:"'Barlow Condensed','Arial Narrow',sans-serif"},
  serif:{label:'Avec empattements',value:'Georgia,serif'},
  mono:{label:'Monospace',value:"'Courier New',monospace"},
  "dm-serif":{label:"DM Serif Display",value:"'DM Serif Display',serif",group:"Éditoriales"},
  "instrument":{label:"Instrument Serif",value:"'Instrument Serif',serif",group:"Éditoriales"},
  "playfair":{label:"Playfair Display",value:"'Playfair Display',serif",group:"Éditoriales"},
  "spectral":{label:"Spectral",value:"'Spectral',serif",group:"Éditoriales"},
  "cinzel":{label:"Cinzel",value:"'Cinzel',serif",group:"Éditoriales"},
  "bricolage":{label:"Bricolage Grotesque",value:"'Bricolage Grotesque',sans-serif",group:"Sans empattements"},
  "rethink":{label:"Rethink Sans",value:"'Rethink Sans',sans-serif",group:"Sans empattements"},
  "rubik":{label:"Rubik",value:"'Rubik',sans-serif",group:"Sans empattements"},
  "archivo":{label:"Archivo Black",value:"'Archivo Black',sans-serif",group:"Titres expressifs"},
  "oswald":{label:"Oswald",value:"'Oswald',sans-serif",group:"Titres expressifs"},
  "rajdhani":{label:"Rajdhani",value:"'Rajdhani',sans-serif",group:"Titres expressifs"},
  "unbounded":{label:"Unbounded",value:"'Unbounded',sans-serif",group:"Titres expressifs"},
  "marker":{label:"Permanent Marker",value:"'Permanent Marker',sans-serif",group:"Titres expressifs"},
  "ibm-plex":{label:"IBM Plex Mono",value:"'IBM Plex Mono',monospace",group:"Tech et rétro"},
  "michroma":{label:"Michroma",value:"'Michroma',monospace",group:"Tech et rétro"},
  "silkscreen":{label:"Silkscreen",value:"'Silkscreen',monospace",group:"Tech et rétro"},
};
export const themeIcons={
  classic:'Monogramme ZK',zoe:'Fusée',forge:'Atome',personal:'Studio',
  "headphones":"Casque",
  "mic":"Micro",
  "radio":"Radio",
  "disc":"Disque",
  "music":"Note de musique",
  "waveform":"Forme d’onde",
  "speaker":"Enceinte",
  "vinyl":"Vinyle",
  "piano":"Piano",
  "guitar":"Guitare",
  "drum":"Batterie",
  "cable":"Câble audio",
  "lightning":"Éclair",
  "flame":"Flamme",
  "star":"Étoile",
  "moon":"Lune étoilée",
  "orbit":"Orbite",
  "satellite":"Satellite",
  "sparkles":"Étincelles",
  "globe":"Globe",
  "gem":"Gemme",
  "crown":"Couronne",
  "heart":"Cœur",
  "mountain":"Montagne",
};
const requiredColors={base:'Arrière-plan',panel:'Panneaux',accent:'Couleur d’accent'};
const optionalColors={
  text:'Texte principal',heading:'Texte des titres',muted:'Texte secondaire',
  selectBackground:'Fond des listes déroulantes',selectText:'Texte des listes déroulantes'
};
export const themeColorFields={...requiredColors,...optionalColors};
const validColor=value=>/^#[0-9a-f]{6}$/i.test(value);
export function validatePalette(data) {
  const name=typeof data?.name==='string' ? data.name.trim() : '';
  if (!name || name.length>40 || !Object.hasOwn(themeFonts,data.font)) return null;
  if (!Object.keys(requiredColors).every(field=>validColor(data[field]))) return null;
  const title=typeof data.title==='string' ? data.title.trim().slice(0,60) : '';
  const icon=Object.hasOwn(themeIcons,data.icon) ? data.icon : 'classic';
  const colors=Object.entries(optionalColors).flatMap(([field])=>Object.hasOwn(data,field)?[[field,data[field]]]:[]);
  if (!colors.every(([,value])=>validColor(value))) return null;
  return {name,base:data.base,panel:data.panel,accent:data.accent,font:data.font,title,icon,...Object.fromEntries(colors)};
}
