# Air Stream-EasyMode

Studio de préparation et de lecture audio mono-utilisateur dans le navigateur, adapté du LAB de Sonic Rocket. Le site ne requiert ni compte, ni base distante, ni serveur d’application. Le LAB et le site principal sont indépendants.

## Lancer

- Pour tester localement : `npm start` (Python 3 requis), puis ouvrir http://localhost:8080.
- Pour GitHub Pages : publier un nouveau dépôt indépendant, puis **Settings → Pages → Deploy from a branch → main → /docs → Save**. Tout ce qu’il faut héberger est dans `docs/`. Rien à compiler.
- Tests du moteur : `npm test` (Node.js 22+).

## Usage

1. **Importer des fichiers audio** pour alimenter le catalogue. Le format « Artiste - Titre.ext » permet de remplir automatiquement les deux champs.
2. **Nouveau stream → Ajouter des titres**, sélectionner et organiser le set, puis lancer.
3. Ajuster la file et le lecteur dans la régie, sauvegarder en playlist et consulter l’historique.
4. Le mode **Streaming mode** reste un affichage local. Il ne retransmet pas l’audio et il n’existe pas de page d’écoute publique.

Les fichiers, playlists, préférences et historiques sont enregistrés dans le navigateur, pas dans le dépôt. Une playlist JSON contient des références, pas les fichiers audio : les références aux imports locaux ne sont utilisables que dans le navigateur qui les contient. Conserver les originaux séparément. Vider les données du site efface aussi les imports.

Les fichiers audio locaux et les liens audio HTTPS directs dépendent des formats pris en charge par le navigateur. Les liens YouTube/Vimeo utilisent les lecteurs officiels et ne fonctionnent que si l’intégration est autorisée. Un lien de page Suno ne fournit pas nécessairement un fichier audio lisible par l’interface : l’intégration officielle sert à la préécoute, pas à l’enchaînement automatique. Pour intégrer le titre à un set, importer un fichier audio autorisé ou utiliser un lien audio direct autorisé. Les liens Suno raccourcis peuvent nécessiter de coller l’URL complète du titre. Aucun mécanisme ne contourne les restrictions de ces services.

Ce paquet ne contient ni catalogue, ni audio du LAB, ni données personnelles. Les fichiers de licence des polices et des icônes sont conservés à côté des actifs correspondants.
