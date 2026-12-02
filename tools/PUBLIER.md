# Publier ou mettre à jour un script

Adresse du dépôt de mises à jour PixInsight :
**https://johnpetrucci28.github.io/pixinsight-scripts/repo/**

Les scripts s'installent dans `src/scripts/AstrOlivier/<id>/` et apparaissent dans
le menu **Script › AstrOlivier**.

## À chaque modification

1. Copier la nouvelle version dans `scripts/<id>/`. La ligne `#feature-id` doit être de la
   forme `#feature-id <id> : AstrOlivier > <Titre>`.
2. Dans `assets/js/data.js`, **augmenter `version`** et mettre à jour la fiche.
   Nouveau script : ajouter une entrée, un `LICENSE` MIT, et une ligne `!/scripts/<id>/`
   dans `.gitignore` (liste blanche : rien d'autre n'est publié).
3. Signer les scripts modifiés (voir plus bas), **avant** l'étape 4.
4. `node tools/build.js` : reconstruit les zips du site, les paquets `repo/` dont le contenu
   a changé, et `repo/updates.xri`.
5. Signer `repo/updates.xri` (voir plus bas). **Obligatoire après chaque build.**
6. Commit puis push sur `main` : GitHub Pages publie en environ une minute.

## Signature (PixInsight 1.9 refuse les dépôts non signés)

### Une seule fois : devenir développeur certifié (CPD)
1. `Script › Development › SigningKeys` : choisir un identifiant de développeur, un mot de passe,
   et enregistrer le fichier `.xssk`. **Le sauvegarder ailleurs : il est irremplaçable.**
   Ne jamais le mettre dans ce dépôt.
2. `Script › Development › SubmitCPD` : envoyer la clé publique à Pleiades Astrophoto
   (gratuit), puis attendre leur validation par e-mail.

### À chaque publication
`Script › Development › CodeSign`, avec le fichier `.xssk` :
- ajouter les `.js` modifiés de `scripts/<id>/`, ce qui crée les `.xsgn` à côté ;
- après `node tools/build.js`, ajouter `repo/updates.xri`, qui est signé sur place.

Une fois le dépôt signé pour la première fois, dans `index.html` : retirer le paragraphe
`repo-pending` et remplacer le badge « Bientôt » par « Recommandé ».
