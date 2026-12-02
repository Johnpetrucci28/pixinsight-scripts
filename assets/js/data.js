/* Catalogue des scripts : source unique du site ET du dépôt de mises à jour PixInsight.
   Pour en ajouter un : copier un bloc, déposer le dossier dans scripts/<id>/, l'ajouter
   à la liste blanche de .gitignore, puis lancer « node tools/build.js ». */
var GH_USER = "Johnpetrucci28";
var GH_REPO = "pixinsight-scripts";

var CATEGORIES = [
  { id: "all", label: "Tous" },
  { id: "couleur", label: "Couleur" },
  { id: "masques", label: "Masques" },
  { id: "empilement", label: "Empilement" },
  { id: "retouche", label: "Retouche" },
  { id: "utilitaires", label: "Utilitaires" }
];

var SCRIPTS = [
  {
    id: "SpectralStarMix",
    name: "SpectralStarMix",
    category: "couleur",
    tagline: "Des étoiles aux couleurs physiques, à partir de vos couches LRVBSHO.",
    summary: "Recompose une image d'étoiles couleur à partir de 1 à 7 couches « étoiles seules » (L, R, V, B, SII, Hα, OIII). Chaque filtre est pondéré par son recouvrement spectral avec la vision humaine : un Hα donne un rouge juste, un OIII un bleu-vert juste, sans réglage à l'œil.",
    features: [
      "Poids couleur calculés depuis la longueur d'onde et la largeur de bande de chaque filtre (fonctions CIE 1931)",
      "Égalisation automatique des niveaux entre bandes larges et bandes étroites (régression robuste)",
      "Un curseur de contribution artistique par couche",
      "Saturation, vibrance et aperçu par étirement hyperbolique (GHS)",
      "Sortie linéaire par défaut, prête à réinjecter dans votre traitement"
    ],
    menu: "Script › AstrOlivier › SpectralStarMix",
    requires: "PixInsight 1.9.6+",
    version: "1.1",
    license: "MIT",
    origin: "Création"
  },
  {
    id: "MixHaL",
    name: "Mix Hα + Luminance",
    category: "couleur",
    tagline: "Injecter le Hα dans la luminance, avec aperçu en direct.",
    summary: "Mélange une couche Hα à la luminance pour révéler les nébuleuses sans écraser le reste de l'image. Trois modes de fusion, un aperçu actualisable pour comparer avant de valider.",
    features: [
      "Mode 1 : addition pondérée",
      "Mode 2 : Screen",
      "Mode 3 : Screen + égalisation locale (LHE)",
      "Aperçu actualisable dans une fenêtre dédiée"
    ],
    menu: "Script › AstrOlivier › Mix Ha-Luminance",
    requires: "PixInsight 1.9.6+",
    version: "1.0",
    license: "MIT",
    origin: "Création"
  },
  {
    id: "SHORGBMix",
    name: "SHO + RVB Mix",
    category: "couleur",
    tagline: "Injecter Hα, OIII et SII dans une image RVB, couche par couche.",
    summary: "Ajoute jusqu'à trois couches bande étroite à une image RVB, avec un réglage indépendant pour chacune : poids, fond, gamma, couleur de projection et soustraction du continuum. Luminance et masque optionnels, palette Foraxx dynamique incluse.",
    features: [
      "Poids, fond, gamma et couleur de projection propres à chaque couche",
      "Soustraction du continuum par couche (largeur de bande et canal de référence)",
      "Fusion par addition, écran ou maximum ; palettes SHO, HOO ou Foraxx dynamique",
      "Masque optionnel : inversion, dilatation, fondu, opacité",
      "Luminance optionnelle par la méthode du rapport, sur données linéaires"
    ],
    menu: "Script › AstrOlivier › SHORGBMix",
    requires: "PixInsight 1.9.6+",
    version: "1.2",
    license: "MIT",
    origin: "Création"
  },
  {
    id: "FusionMasquesMax",
    name: "Fusion de masques (max)",
    category: "masques",
    tagline: "Fusionner 2 ou 3 masques en gardant le plus clair, pixel par pixel.",
    summary: "Combine deux ou trois masques en niveaux de gris par maximum (et non minimum) : chaque zone protégée par l'un des masques le reste dans le résultat. Dilatation et lissage optionnels pour adoucir les transitions.",
    features: [
      "Résultat = max(M1, M2, M3)",
      "Dilatation des zones blanches de X pixels (élément circulaire)",
      "Lissage gaussien de sigma réglable",
      "Fonctionne avec 2 ou 3 masques ouverts"
    ],
    menu: "Script › AstrOlivier › FusionMasquesMax",
    requires: "PixInsight 1.9.6+",
    version: "1.0",
    license: "MIT",
    origin: "Création"
  },
  {
    id: "DrizzleStack",
    name: "DrizzleStack",
    category: "empilement",
    tagline: "Empiler plusieurs sessions déjà alignées, puis drizzler, en un seul passage.",
    summary: "Retrouve dans un dossier racine toutes les images alignées (*_r.xisf / *_r.fits) et leurs fichiers drizzle, intègre, drizzle, puis propose une résolution astrométrique. Idéal pour ajouter une nouvelle nuit à un projet existant sans relancer tout le prétraitement.",
    features: [
      "Recherche récursive des images alignées et des fichiers .xdrz",
      "Normalisation locale (.xnml) proposée automatiquement si présente",
      "ImageIntegration puis DrizzleIntegration enchaînés",
      "Résolution astrométrique de l'empilement, puis du drizzle",
      "Résultats enregistrés dans le dossier racine, sans jamais remplacer un fichier sans votre accord",
      "Attention : ImageIntegration met à jour les fichiers drizzle (.xdrz) des images alignées"
    ],
    menu: "Script › AstrOlivier › DrizzleStack",
    requires: "PixInsight 1.9.6 (build 1713+), StarAlignment avec « Generate drizzle data »",
    version: "1.2",
    pi: "1.9.6.1713:1.9.99",
    license: "MIT",
    origin: "Création"
  },
  {
    id: "BatchSaveWorkspace",
    name: "BatchSaveWorkspace",
    category: "utilitaires",
    tagline: "Enregistrer d'un coup toutes les images ouvertes.",
    summary: "Fini les « Enregistrer sous… » à la chaîne : cochez les fenêtres voulues, choisissez un dossier et un format, c'est fait.",
    features: [
      "Liste des fenêtres ouvertes, à cocher / décocher",
      "Formats XISF, FITS, TIFF, PNG et JPEG",
      "Préfixe et suffixe facultatifs",
      "Écrasement des fichiers existants au choix"
    ],
    menu: "Script › AstrOlivier › BatchSaveWorkspace",
    requires: "PixInsight 1.9.6+",
    version: "1.0",
    license: "MIT",
    origin: "Création"
  },
  {
    id: "PixInk",
    name: "PixInk",
    category: "retouche",
    tagline: "Le pinceau qui manquait à PixInsight.",
    summary: "Un pinceau à main levée : couleur, taille, opacité et dureté du bord réglables à la volée. On peint sur une copie de travail ; rien ne touche l'image tant qu'on n'a pas cliqué « Appliquer ».",
    features: [
      "Couleur via le sélecteur de PixInsight (niveaux de gris sur image mono)",
      "Taille au curseur ou par Ctrl + clic droit glissé",
      "Opacité plafonnée par trait : repasser sur un trait déjà levé fonce à nouveau",
      "Dégradé du bord de 0 à 100 %",
      "Annulation trait par trait, puis validation en une seule étape annulable"
    ],
    menu: "Script › AstrOlivier › PixInk",
    requires: "PixInsight 1.9.6+",
    version: "1.0.1",
    license: "MIT",
    origin: "Création",
    repo: "https://github.com/Johnpetrucci28/PixInk"
  },
  {
    id: "MultiSourceStacking",
    name: "MultiSourceStacking",
    category: "empilement",
    tagline: "Empiler ensemble les images d'une caméra couleur et d'une caméra monochrome.",
    summary: "Prétraitement et empilement par lots qui combine, à l'intégration, les couches R/V/B extraites des sessions d'une caméra couleur avec les filtres R/V/B d'une caméra monochrome, puis construit une luminance synthétique à partir des couches choisies.",
    features: [
      "Couches R/V/B des sessions couleur combinées avec les groupes mono du même filtre",
      "Caméras de tailles différentes : définition de base commune pour l'alignement et le drizzle",
      "Luminance synthétique à partir des filtres choisis",
      "Basé sur le code de WeightedBatchPreprocessing (Pleiades Astrophoto), licence PCL 2.0 ; copyrights d'origine conservés"
    ],
    menu: "Script › AstrOlivier › MultiSourceStacking",
    requires: "PixInsight 1.9.6 (build 1713+)",
    pi: "1.9.6.1713:1.9.99",
    version: "1.0.0",
    license: "PCL 2.0",
    origin: "Dérivé de code Pleiades Astrophoto",
    noRepo: true
  }
];
