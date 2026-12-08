export const banReasons={
  spam:'Spam ou publicité',
  abuse:'Contenu haineux ou harcelant',
  explicit:'Contenu explicite',
  rights:'Droits d’auteur',
  quality:'Qualité audio insuffisante',
  rules:'Hors des règles du studio',
  other:'Autre motif'
};

export function artistIdentity(name) {
  return String(name||'').normalize('NFD').replace(/\p{Diacritic}/gu,'').trim().toLowerCase().replace(/\s+/g,' ');
}
