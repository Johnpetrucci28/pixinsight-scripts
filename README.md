# AstrOlivier — Scripts PixInsight

Scripts PixInsight gratuits d'AstrOlivier, et le site qui les présente :
**https://johnpetrucci28.github.io/pixinsight-scripts/**

| Script | Catégorie | Menu PixInsight |
|---|---|---|
| SpectralStarMix | Couleur | Script › AstrOlivier › SpectralStarMix |
| Mix Hα + Luminance | Couleur | Script › AstrOlivier › Mix Ha-Luminance |
| SHO + RVB Mix | Couleur | Script › AstrOlivier › SHORGBMix |
| Fusion de masques (max) | Masques | Script › AstrOlivier › FusionMasquesMax |
| DrizzleStack | Empilement | Script › AstrOlivier › DrizzleStack |
| MultiSourceStacking ¹ | Empilement | Script › AstrOlivier › MultiSourceStacking |
| BatchSaveWorkspace | Utilitaires | Script › AstrOlivier › BatchSaveWorkspace |
| PixInk | Retouche | Script › AstrOlivier › PixInk |

¹ Installation manuelle uniquement pour l'instant (pas encore dans le dépôt de mises à jour). Basé sur le code de WeightedBatchPreprocessing (Pleiades Astrophoto), sous PixInsight Class Library License 2.0 ; copyrights d'origine conservés dans les fichiers.

## Installation

**Dépôt de mises à jour PixInsight** (installe tout dans `Script › AstrOlivier` et tient à jour) :
`Resources › Updates › Manage Repositories…` › **Add** › `https://johnpetrucci28.github.io/pixinsight-scripts/repo/`
puis `Resources › Updates › Check for Updates…`.

**À la main :** télécharger le zip du script sur le site, puis `Script › Feature Scripts…` › **Add**.

## Organisation du dépôt

```
index.html, assets/   le site (GitHub Pages, aucune compilation)
assets/js/data.js     le catalogue : source unique du site et du dépôt PixInsight
scripts/<id>/         le code de chaque script (liste blanche dans .gitignore)
downloads/<id>.zip    archives du site          } générées par
repo/                 dépôt PixInsight (.xri)   } node tools/build.js
```

Publier ou mettre à jour un script : voir [tools/PUBLIER.md](tools/PUBLIER.md).

## Licences

Mes propres scripts sont sous **licence MIT** (fichier `LICENSE` dans chaque dossier).

PixInsight est une marque de Pleiades Astrophoto S.L.
