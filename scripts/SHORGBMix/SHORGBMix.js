/*
   SHORGBMix.js
   ------------
   Script PixInsight (PJSR) : injecte jusqu'a trois couches bande etroite
   (Halpha, OIII, SII) dans une image RVB, avec un reglage independant pour
   chaque couche, une luminance optionnelle et un masque optionnel.

   Pourquoi ce script ?
   --------------------
   NBRGBCombination (Combine RGB and Narrowband data) associe une couche bande
   etroite a un seul canal (NBr->R, NBg->V, NBb->B) et applique le meme
   traitement a toutes. Ici chaque couche a :
     - son propre poids ;
     - son propre fond (soustraction d'un multiple de sa mediane) ;
     - son propre gamma (renforce les faibles signaux sans toucher au pic) ;
     - sa propre couleur de projection (R, V, B libres) : Ha et SII peuvent
       aller tous deux dans le rouge, OIII dans le vert ET le bleu, ou une
       palette SHO / HOO / Foraxx ;
     - sa propre soustraction du continuum (largeur de bande et canal RVB
       de reference).

   Calcul, pour chaque couche k
   ----------------------------
     1) continuum : c = (NB*bwRVB - a*RVBcanal*bwNB) / (bwRVB - bwNB)
        (meme formule que NBRGBCombination, a = intensite, 1 par defaut)
        sinon c = NB
     2) fond      : f = max(0, c - fondK*mediane(c))
     3) gamma     : g = pic * (f/pic)^(1/gamma), pic = max(f)
        (gamma > 1 releve les faibles signaux, le pic reste a sa place)
     4) apport au canal C : poidsK * couleurK[C] * g

   Puis, par canal C : N_C = somme des apports, et
     Addition : RVB_C + N_C
     Ecran    : 1 - (1 - RVB_C)(1 - N_C)
     Maximum  : max(RVB_C, N_C)

   Palette Foraxx (dynamique)
   --------------------------
   Implementation independante de la formule publiee par Paul Hancock
   (palette Foraxx). Au lieu de couleurs fixes, le melange de chaque pixel
   depend de la force relative de OIII et Ha (avec ~x = 1 - x) :
     wO  = Os^~Os                  wOH = (Os*Hs)^~(Os*Hs)
     R_NB = wO*S + ~wO*H           (sans SII : R_NB = H, variante HOO)
     V_NB = wOH*H + ~wOH*O
     B_NB = O
   Os et Hs sont des versions etirees (mediane ramenee a 0.25) des couches,
   utilisees seulement pour calculer les poids : la formule est prevue pour
   des donnees etirees. S, H, O sont les couches lineaires (apres continuum,
   fond, gamma et poids), donc le melange au RVB reste lineaire.

   Masque (optionnel)
   ------------------
   Limite l'injection NB aux zones blanches du masque :
     resultat = RVB + masque * (melange - RVB)
   Un masque couleur est converti en niveaux de gris (moyenne des canaux).
   Traitements du masque, dans l'ordre : inversion, extension des zones
   blanches (dilatation circulaire de N px), fondu (flou gaussien sigma N px),
   poids (opacite 0..1). En apercu reduit, les pixels sont mis a l'echelle.

   Luminance (optionnelle)
   -----------------------
   Appliquee apres le melange (et apres le masque), par la methode du
   rapport, qui marche sur des donnees lineaires et conserve les couleurs :
     Y0 = luminance du RVB d'origine, Ym = luminance du melange
     Lfit = (L - med(L)) * MAD(Y0)/MAD(L) + med(Y0)   (si recalage coche)
     Lnew = max(0, Lfit + garde * (Ym - Y0))          (garde = gain NB conserve)
     C    = (1 - force) * C + force * C * Lnew / Ym
   Luminance Y = 0.2126 R + 0.7152 V + 0.0722 B.

   Images temporaires
   ------------------
   Toutes les images de travail sont cachees et nommees "SHORGBtmp_...".
   Elles sont fermees apres chaque calcul, et un balayage final ferme toute
   image restante portant ce prefixe, meme apres une erreur.

   Les images doivent etre alignees, de memes dimensions, et de preference
   lineaires. Les images sources ne sont jamais modifiees.

   Copyright (c) 2026 Olivier (AstrOlivier) - Licence MIT
*/

#feature-id    SHORGBMix : AstrOlivier > SHORGBMix
#feature-info  Injecte Ha, OIII et SII dans une image RVB avec poids, fond, \
               gamma, couleur et soustraction du continuum reglables pour \
               chaque couche, luminance et masque optionnels, palette Foraxx \
               dynamique et apercu integre.

#include <pjsr/Sizer.jsh>
#include <pjsr/FrameStyle.jsh>
#include <pjsr/TextAlign.jsh>
#include <pjsr/StdButton.jsh>
#include <pjsr/StdIcon.jsh>
#include <pjsr/UndoFlag.jsh>
#include <pjsr/DataType.jsh>
#include <pjsr/NumericControl.jsh>

#define TITLE    "SHORGBMix"
#define VERSION  "1.2.1"
#define SETTINGS_KEY "SHORGBMix/params"
#define TMP      "SHORGBtmp_"

/* ------------------------------------------------------------------------ */
/* Parametres                                                               */
/* ------------------------------------------------------------------------ */

var CHANNEL_NAMES = [ "R", "V", "B", "(V+B)/2", "(R+V+B)/3" ];
var MODE_NAMES    = [ "Addition", "Ecran (Screen)", "Maximum" ];
var PREVIEW_NAMES = [ "1:1 (pleine resolution)", "1:2", "1:4", "1:8" ];
var PREVIEW_ZOOM  = [ 1, 2, 4, 8 ];
var STRETCH_NAMES = [ "STF de l'image RVB d'origine", "Auto STF du resultat", "Aucun" ];

// Couleurs de projection [R, V, B] par preset, dans l'ordre Ha, OIII, SII.
var PRESETS = [
   { name: "Naturel (Ha+SII rouge, OIII cyan)", maps: [ [1, 0, 0], [0, 1, 0.8], [1, 0, 0] ] },
   { name: "SHO (Hubble)",                      maps: [ [0, 1, 0], [0, 0, 1],   [1, 0, 0] ] },
   { name: "HOO",                               maps: [ [1, 0, 0], [0, 1, 1],   [1, 0, 0] ] },
   { name: "Foraxx (dynamique)",                maps: null, foraxx: true },
   { name: "Personnalise",                      maps: null }
];
var CUSTOM_PRESET = PRESETS.length - 1;

function isForaxx( p )
{
   return PRESETS[p.preset] != null && PRESETS[p.preset].foraxx === true;
}

function defaultParameters()
{
   return {
      version: VERSION,
      rgbId: "",
      rgbBw: 100,
      mode: 0,
      rescale: false,
      preset: 0,
      previewIndex: 2,
      stretch: 0,
      autoPreview: false,
      layers: [
         { key: "Ha",   label: "H-alpha", viewId: "", enabled: true,
           weight: 0.50, bg: 1.0, gamma: 1.0, map: [1, 0, 0],
           cs: true, bw: 7.0, ch: 0, csAmount: 1.0 },
         { key: "OIII", label: "OIII",    viewId: "", enabled: true,
           weight: 0.50, bg: 1.0, gamma: 1.0, map: [0, 1, 0.8],
           cs: true, bw: 8.5, ch: 1, csAmount: 1.0 },
         { key: "SII",  label: "SII",     viewId: "", enabled: true,
           weight: 0.30, bg: 1.0, gamma: 1.0, map: [1, 0, 0],
           cs: true, bw: 7.0, ch: 0, csAmount: 1.0 }
      ],
      lum:  { enabled: false, viewId: "", amount: 1.0, keepNB: 1.0, fit: true },
      mask: { enabled: false, viewId: "", invert: false, weight: 1.0, expand: 0, feather: 0 }
   };
}

function mergeInto( dst, src, skip )
{
   for ( var k in dst )
      if ( ( !skip || skip.indexOf( k ) < 0 ) && src[k] !== undefined &&
           typeof src[k] == typeof dst[k] )
         dst[k] = src[k];
}

function loadParameters()
{
   var p = defaultParameters();
   try
   {
      var s = Settings.read( SETTINGS_KEY, DataType_String );
      if ( Settings.lastReadOK && s && s.length > 0 )
      {
         var q = JSON.parse( s );
         if ( q && q.layers && q.layers.length == 3 )
         {
            mergeInto( p, q, [ "layers", "lum", "mask", "version" ] );
            for ( var i = 0; i < 3; ++i )
               mergeInto( p.layers[i], q.layers[i], [ "key", "label" ] );
            if ( q.lum )  mergeInto( p.lum, q.lum );
            if ( q.mask ) mergeInto( p.mask, q.mask );
            if ( p.preset < 0 || p.preset >= PRESETS.length )
               p.preset = CUSTOM_PRESET;
         }
      }
   }
   catch ( e )
   {
      console.warningln( TITLE + " : parametres enregistres ignores (" + e.message + ")" );
   }
   return p;
}

function saveParameters( p )
{
   try
   {
      Settings.write( SETTINGS_KEY, DataType_String, JSON.stringify( p ) );
   }
   catch ( e )
   {
      console.warningln( TITLE + " : impossible d'enregistrer les parametres (" + e.message + ")" );
   }
}

/* ------------------------------------------------------------------------ */
/* Outils image                                                             */
/* ------------------------------------------------------------------------ */

function fmt( x )
{
   // Nombre lisible par PixelMath, sans notation exponentielle.
   if ( Math.abs( x ) < 1e-12 )
      return "0";
   return x.toFixed( 10 );
}

function runPixelMath( targetView, exprs, rescale, symbols )
{
   var P = new PixelMath;
   if ( exprs.length == 1 )
   {
      P.expression = exprs[0];
      P.useSingleExpression = true;
   }
   else
   {
      P.expression  = exprs[0];
      P.expression1 = exprs[1];
      P.expression2 = exprs[2];
      P.useSingleExpression = false;
   }
   P.symbols = symbols ? symbols : "";
   P.generateOutput = true;
   P.singleThreaded = false;
   P.use64BitWorkingImage = false;
   P.rescale = rescale ? true : false;
   P.rescaleLower = 0;
   P.rescaleUpper = 1;
   P.truncate = true;
   P.truncateLower = 0;
   P.truncateUpper = 1;
   P.createNewImage = false;
   P.showNewImage = false;
   if ( !P.executeOn( targetView, false /*swapFile*/ ) )
      throw new Error( "Echec PixelMath : " + exprs.join( " | " ) );
}

// Ferme toute image de travail du script encore ouverte (cachee ou non).
function closeTempWindows()
{
   var wins = ImageWindow.windows;
   var n = 0;
   for ( var i = 0; i < wins.length; ++i )
   {
      var w = wins[i];
      if ( w == null || w.isNull )
         continue;
      if ( w.mainView.id.indexOf( TMP ) == 0 )
      {
         w.forceClose();
         ++n;
      }
   }
   return n;
}

/*
 * Gestionnaire d'images temporaires : chaque fenetre creee est enregistree
 * AVANT toute operation qui pourrait echouer, puis fermee par closeAll().
 */
function TempSet()
{
   this.list = [];
   this.create = function( w, h, nch, name )
   {
      var win = new ImageWindow( w, h, nch, 32, true, nch > 1, TMP + name );
      this.list.push( win );
      win.mainView.beginProcess( UndoFlag_NoSwapFile );
      win.mainView.image.fill( 0 );
      win.mainView.endProcess();
      return win;
   };
   // Copie (eventuellement reduite) d'une vue.
   this.copy = function( view, factor, name )
   {
      var img = view.image;
      var win = this.create( 1, 1, img.numberOfChannels, name );
      win.mainView.beginProcess( UndoFlag_NoSwapFile );
      win.mainView.image.assign( img );
      win.mainView.endProcess();
      if ( factor > 1 )
      {
         var R = new IntegerResample;
         R.zoomFactor = -factor;
         R.downsamplingMode = IntegerResample.prototype.Average;
         R.noGUIMessages = true;
         if ( !R.executeOn( win.mainView, false ) )
            throw new Error( "Echec de la reduction de " + view.id );
      }
      return win;
   };
   // Retire une fenetre de la liste (elle ne sera pas fermee par closeAll).
   this.release = function( win )
   {
      var i = this.list.indexOf( win );
      if ( i >= 0 )
         this.list.splice( i, 1 );
   };
   this.closeAll = function()
   {
      for ( var j = 0; j < this.list.length; ++j )
         try
         {
            if ( !this.list[j].isNull )
               this.list[j].forceClose();
         }
         catch ( e ) {}
      this.list = [];
   };
}

// Auto STF lie (meme reglage pour les 3 canaux).
function linkedAutoSTF( img )
{
   var n = img.numberOfChannels;
   var med = 0, mad = 0;
   for ( var c = 0; c < n; ++c )
   {
      img.selectedChannel = c;
      med += img.median();
      mad += img.MAD();
   }
   img.resetSelections();
   med /= n;
   mad = 1.4826 * mad / n;

   var c0 = 0;
   if ( med < 0.5 && mad > 0 )
      c0 = Math.range( med - 2.8 * mad, 0, 1 );
   var m = Math.mtf( 0.25, med - c0 );
   var s = [ m, c0, 1, 0, 1 ];
   return [ s.slice(), s.slice(), s.slice(), [ 0.5, 0, 1, 0, 1 ] ];
}

var IDENTITY_STF = [ [0.5,0,1,0,1], [0.5,0,1,0,1], [0.5,0,1,0,1], [0.5,0,1,0,1] ];

// Cuit un STF dans l'image (pour l'apercu uniquement).
function applySTF( win, stf )
{
   var H = new HistogramTransformation;
   var rows = [];
   for ( var c = 0; c < 3; ++c )
   {
      var s = stf[c];
      rows.push( [ s[1], s[0], s[2], 0, 1 ] );   // c0, m, c1, r0, r1
   }
   rows.push( [ 0, 0.5, 1, 0, 1 ] );
   rows.push( [ 0, 0.5, 1, 0, 1 ] );
   H.H = rows;
   if ( !H.executeOn( win.mainView, false ) )
      throw new Error( "Echec de l'etirement de l'apercu." );
}

/*
 * Masque : dilatation circulaire et fondu gaussien (repris de
 * FusionMasquesMax). MorphologicalTransformation accepte une taille de
 * structure de 25 au plus (rayon 12) : au-dela, on itere des disques plus
 * petits (somme de disques de rayons r1+r2+... = disque de rayon total).
 */
#define MAX_RAYON_MT 12

function disque( r )
{
   var way = [];
   for ( var y = -r; y <= r; ++y )
      for ( var x = -r; x <= r; ++x )
         way.push( ( x*x + y*y <= r*r + r ) ? 1 : 0 );   // +r : disque discret plus rond
   return { size: 2*r + 1, table: [ way ] };
}

function dilater( view, px )
{
   var iterations = Math.ceil( px / MAX_RAYON_MT );
   var r = Math.ceil( px / iterations );
   var s = disque( r );

   var M = new MorphologicalTransformation;
   M.operator = MorphologicalTransformation.prototype.Dilation;
   M.interlacingDistance = 1;
   M.lowThreshold = 0.0;
   M.highThreshold = 0.0;
   M.numberOfIterations = iterations;
   M.amount = 1.0;
   M.selectionPoint = 0.5;
   M.structureName = "";
   M.structureSize = s.size;
   M.structureWayTable = [ s.table ];
   if ( !M.executeOn( view, false ) )
      throw new Error( "Echec de l'extension du masque." );
}

function lisser( view, sigma )
{
   var C = new Convolution;
   C.mode = Convolution.prototype.Parametric;
   C.sigma = sigma;
   C.shape = 2;           // gaussienne
   C.aspectRatio = 1;
   C.rotationAngle = 0;
   C.rescaleHighPass = false;
   if ( !C.executeOn( view, false ) )
      throw new Error( "Echec du fondu du masque." );
}

function lumaExpr( id )
{
   return "(0.2126*" + id + "[0]+0.7152*" + id + "[1]+0.0722*" + id + "[2])";
}

/* ------------------------------------------------------------------------ */
/* Moteur de melange                                                        */
/* ------------------------------------------------------------------------ */

function channelExpr( ch, rgbId )
{
   switch ( ch )
   {
   case 0: return rgbId + "[0]";
   case 1: return rgbId + "[1]";
   case 2: return rgbId + "[2]";
   case 3: return "((" + rgbId + "[1]+" + rgbId + "[2])/2)";
   default: return "((" + rgbId + "[0]+" + rgbId + "[1]+" + rgbId + "[2])/3)";
   }
}

function checkView( id, what, w, h, mono, used )
{
   var v = View.viewById( id );
   if ( v == null || v.isNull )
      throw new Error( "Image " + what + " introuvable : " + id );
   if ( mono && v.image.numberOfChannels != 1 )
      throw new Error( what + " doit etre une image monochrome." );
   if ( v.image.width != w || v.image.height != h )
      throw new Error( what + " n'a pas les dimensions de l'image RVB." );
   if ( used[v.id] )
      throw new Error( "La meme image est utilisee deux fois (" + v.id + ")." );
   used[v.id] = true;
   return v;
}

/*
 * Verifie les sources et renvoie
 *   { rgb: View, layers: [ {par, view} ], lum: View|null, mask: View|null }.
 */
function collectSources( p )
{
   var rgb = View.viewById( p.rgbId );
   if ( rgb == null || rgb.isNull )
      throw new Error( "Choisis l'image RVB." );
   if ( rgb.image.numberOfChannels != 3 )
      throw new Error( "L'image RVB doit etre une image couleur (3 canaux)." );

   var w = rgb.image.width, h = rgb.image.height;
   var out = { rgb: rgb, layers: [], lum: null, mask: null };
   var used = {};
   used[rgb.id] = true;

   for ( var i = 0; i < 3; ++i )
   {
      var L = p.layers[i];
      if ( !L.enabled || !L.viewId )
         continue;
      if ( L.cs && L.bw >= p.rgbBw )
         throw new Error( L.label + " : la largeur de bande NB doit etre inferieure a celle du RVB." );
      out.layers.push( { par: L, view: checkView( L.viewId, L.label, w, h, true, used ) } );
   }
   if ( out.layers.length == 0 )
      throw new Error( "Active au moins une couche bande etroite." );

   if ( p.lum.enabled )
   {
      if ( !p.lum.viewId )
         throw new Error( "Choisis l'image de luminance, ou desactive-la." );
      out.lum = checkView( p.lum.viewId, "La luminance", w, h, true, used );
   }
   if ( p.mask.enabled )
   {
      if ( !p.mask.viewId )
         throw new Error( "Choisis le masque, ou desactive-le." );
      // Un masque peut etre la meme image qu'une couche (ex. masque = Ha) :
      // on ne le compte pas dans les doublons.
      out.mask = checkView( p.mask.viewId, "Le masque", w, h, false, {} );
   }
   return out;
}

/*
 * Calcule le melange et renvoie { win, before, stf }.
 *   factor  : facteur de reduction (1 = pleine resolution)
 *   outName : null -> fenetre temporaire (apercu) ; sinon id de l'image finale
 *   wantBefore : renvoie aussi une copie du RVB (reduit) pour l'avant/apres
 * Toutes les images de travail sont fermees avant le retour, y compris en
 * cas d'erreur. Les fenetres renvoyees appartiennent a l'appelant.
 */
function computeMix( p, src, factor, outName, wantBefore )
{
   var T = new TempSet;
   var T0 = Date.now();
   var out = null, before = null;

   try
   {
      var rgbWin = T.copy( src.rgb, factor, "rgb" );
      var rgbId = rgbWin.mainView.id;
      var w = rgbWin.mainView.image.width;
      var h = rgbWin.mainView.image.height;

      console.writeln( "<b>" + TITLE + "</b> : calcul (" + w + "x" + h + ", mode " + MODE_NAMES[p.mode] +
                       ", palette " + PRESETS[p.preset].name + ")" );

      var sums = [ [], [], [] ];
      var layerInfo = {};

      for ( var i = 0; i < src.layers.length; ++i )
      {
         var L = src.layers[i].par;
         var nb = T.copy( src.layers[i].view, factor, "src_" + L.key ).mainView.id;

         // 1) continuum
         var e;
         if ( L.cs )
            e = "max(0,(" + nb + "*" + fmt( p.rgbBw ) + "-" + fmt( L.csAmount * L.bw ) + "*" +
                channelExpr( L.ch, rgbId ) + ")/" + fmt( p.rgbBw - L.bw ) + ")";
         else
            e = "max(0," + nb + ")";

         var tw = T.create( w, h, 1, "layer_" + L.key );
         runPixelMath( tw.mainView, [ e ], false );

         // 2) fond + 3) gamma
         var img = tw.mainView.image;
         var med = img.median();
         var bg = L.bg * med;
         var peak = img.maximum() - bg;
         var tid = tw.mainView.id;

         var e2 = "max(0," + tid + "-" + fmt( bg ) + ")";
         if ( Math.abs( L.gamma - 1 ) > 1e-6 && peak > 1e-9 )
            e2 = fmt( peak ) + "*(" + e2 + "/" + fmt( peak ) + ")^" + fmt( 1 / L.gamma );
         runPixelMath( tw.mainView, [ e2 ], false );

         console.writeln( format( "  %-5s mediane=%.6f fond=%.6f pic=%.5f poids=%.2f gamma=%.2f",
                                  L.key, med, bg, peak, L.weight, L.gamma ) );

         // Version etiree (pour les poids Foraxx) : x/pic, mediane -> 0.25
         var med2 = img.median(), pk2 = img.maximum();
         var stretched = "0";
         if ( pk2 > 1e-9 )
         {
            var mn = Math.range( med2 / pk2, 1e-6, 0.999 );
            stretched = "mtf(" + fmt( Math.mtf( 0.25, mn ) ) + ",min(1," + tid + "/" + fmt( pk2 ) + "))";
         }
         layerInfo[L.key] = { lin: fmt( L.weight ) + "*" + tid, stretched: stretched };

         // 4) apports par canal (palettes a couleurs fixes)
         for ( var c = 0; c < 3; ++c )
         {
            var k = L.weight * L.map[c];
            if ( Math.abs( k ) > 1e-9 )
               sums[c].push( fmt( k ) + "*" + tid );
         }
      }

      if ( isForaxx( p ) )
      {
         var H = layerInfo["Ha"], O = layerInfo["OIII"], S = layerInfo["SII"];
         if ( !H || !O )
            throw new Error( "La palette Foraxx demande au moins les couches Ha et OIII." );

         var wOwin = T.create( w, h, 1, "foraxx_wO" );
         runPixelMath( wOwin.mainView, [ "x=" + O.stretched + "; x^(1-x)" ], false, "x" );
         var wOHwin = T.create( w, h, 1, "foraxx_wOH" );
         runPixelMath( wOHwin.mainView, [ "x=" + O.stretched + "*" + H.stretched + "; x^(1-x)" ], false, "x" );
         var wO = wOwin.mainView.id, wOH = wOHwin.mainView.id;

         sums = [
            [ S ? "(" + wO + "*" + S.lin + "+(1-" + wO + ")*" + H.lin + ")" : H.lin ],
            [ "(" + wOH + "*" + H.lin + "+(1-" + wOH + ")*" + O.lin + ")" ],
            [ O.lin ]
         ];
         console.writeln( "  palette Foraxx " + ( S ? "SHO" : "HOO" ) );
      }

      // Masque : ramene en niveaux de gris, inverse si demande.
      var maskTerm = null;
      if ( src.mask != null )
      {
         var mc = T.copy( src.mask, factor, "mask_src" ).mainView;
         var mExpr = mc.image.numberOfChannels == 1 ? mc.id :
                     "((" + mc.id + "[0]+" + mc.id + "[1]+" + mc.id + "[2])/3)";
         if ( p.mask.invert )
            mExpr = "(1-" + mExpr + ")";
         var mw = T.create( w, h, 1, "mask" );
         runPixelMath( mw.mainView, [ mExpr ], false );

         // Extension puis fondu, en pixels de l'image pleine resolution :
         // ramenes a l'echelle de l'apercu reduit.
         var ext = Math.round( p.mask.expand / factor );
         var sig = p.mask.feather / factor;
         if ( ext >= 1 )
            dilater( mw.mainView, ext );
         if ( sig >= 0.3 )
            lisser( mw.mainView, sig );
         if ( Math.abs( p.mask.weight - 1 ) > 1e-6 )
            runPixelMath( mw.mainView, [ fmt( p.mask.weight ) + "*" + mw.mainView.id ], false );

         maskTerm = mw.mainView.id;
         console.writeln( format( "  masque %s%s : poids %.2f, extension %d px, fondu %.1f px",
                                  src.mask.id, p.mask.invert ? " (inverse)" : "",
                                  p.mask.weight, p.mask.expand, p.mask.feather ) );
      }

      var exprs = [];
      for ( var c = 0; c < 3; ++c )
      {
         var base = rgbId + "[" + c + "]";
         var N = sums[c].length > 0 ? "(" + sums[c].join( "+" ) + ")" : "0";
         var mix;
         switch ( p.mode )
         {
         case 1:  mix = "(1-(1-" + base + ")*(1-min(1," + N + ")))"; break;
         case 2:  mix = "max(" + base + "," + N + ")"; break;
         default: mix = "(" + base + "+" + N + ")"; break;
         }
         if ( maskTerm != null )
            mix = base + "+" + maskTerm + "*(" + mix + "-" + base + ")";
         exprs.push( mix );
      }

      // La fenetre de sortie est creee dans le TempSet : si une erreur
      // survient, elle est fermee avec le reste.
      out = T.create( w, h, 3, "out" );
      runPixelMath( out.mainView, exprs, p.rescale );

      // Luminance
      if ( src.lum != null )
      {
         var lv = T.copy( src.lum, factor, "lum_src" ).mainView;
         var y0w = T.create( w, h, 1, "Y0" );
         runPixelMath( y0w.mainView, [ lumaExpr( rgbId ) ], false );
         var ymw = T.create( w, h, 1, "Ym" );
         runPixelMath( ymw.mainView, [ lumaExpr( out.mainView.id ) ], false );

         var y0 = y0w.mainView.image, li = lv.image;
         var medY = y0.median(), madY = y0.MAD();
         var medL = li.median(),  madL = li.MAD();
         var lfit = lv.id;
         if ( p.lum.fit && madL > 1e-12 )
            lfit = "((" + lv.id + "-" + fmt( medL ) + ")*" + fmt( madY / madL ) + "+" + fmt( medY ) + ")";

         var lnw = T.create( w, h, 1, "Lnew" );
         runPixelMath( lnw.mainView, [ "max(0," + lfit + "+" + fmt( p.lum.keepNB ) + "*(" +
                                       ymw.mainView.id + "-" + y0w.mainView.id + "))" ], false );

         var a = fmt( p.lum.amount );
         var eps = "0.00001";
         runPixelMath( out.mainView, [ "(1-" + a + ")*$T+" + a + "*$T*(" + lnw.mainView.id + "+" + eps +
                                       ")/(" + ymw.mainView.id + "+" + eps + ")" ], false );
         console.writeln( format( "  luminance %s : recalage x%.4f, force %.2f, gain NB garde %.2f",
                                  src.lum.id, ( p.lum.fit && madL > 1e-12 ) ? madY / madL : 1,
                                  p.lum.amount, p.lum.keepNB ) );
      }

      // Etirement d'affichage
      var stf;
      if ( p.stretch == 0 )
         stf = linkedAutoSTF( rgbWin.mainView.image );
      else if ( p.stretch == 1 )
         stf = linkedAutoSTF( out.mainView.image );
      else
         stf = IDENTITY_STF;

      if ( wantBefore )
         before = rgbWin;   // la copie du RVB sert d'image "avant"

      // Ces fenetres sortent du TempSet : l'appelant en devient responsable.
      T.release( out );
      if ( before != null )
         T.release( before );

      console.writeln( format( "  termine en %.2f s", ( Date.now() - T0 ) / 1000 ) );
      return { win: out, before: before, stf: stf };
   }
   finally
   {
      T.closeAll();
   }
}

/* ------------------------------------------------------------------------ */
/* Apercu integre                                                           */
/* ------------------------------------------------------------------------ */

function PreviewControl( parent )
{
   this.__base__ = Control;
   this.__base__( parent );

   this.after = null;
   this.before = null;
   this.showBefore = false;
   this.message = "Clique sur \"Actualiser l'apercu\".";

   this.setScaledMinSize( 560, 420 );

   this.onPaint = function()
   {
      var g = new Graphics( this );
      try
      {
         g.fillRect( this.boundsRect, new Brush( 0xff181818 ) );
         var bmp = this.showBefore ? this.before : this.after;
         if ( bmp != null )
         {
            var s = Math.min( this.width / bmp.width, this.height / bmp.height );
            var dw = Math.max( 1, Math.round( bmp.width * s ) );
            var dh = Math.max( 1, Math.round( bmp.height * s ) );
            var x = Math.round( ( this.width - dw ) / 2 );
            var y = Math.round( ( this.height - dh ) / 2 );
            g.smoothInterpolation = true;
            g.drawScaledBitmap( new Rect( x, y, x + dw, y + dh ), bmp );
            g.pen = new Pen( 0xffffffff );
            g.drawText( 8, 8 + this.font.ascent, this.showBefore ? "AVANT (RVB seul)" : "APRES" );
         }
         else
         {
            g.pen = new Pen( 0xffa0a0a0 );
            g.drawTextRect( this.boundsRect, this.message, TextAlign_Center );
         }
      }
      finally
      {
         g.end();
      }
   };

   this.onResize = function() { this.update(); };

   this.setBitmaps = function( after, before )
   {
      this.after = after;
      this.before = before;
      this.update();
   };
}

PreviewControl.prototype = new Control;

/* ------------------------------------------------------------------------ */
/* Interface                                                                */
/* ------------------------------------------------------------------------ */

function rowLabel( parent, text, minWidth )
{
   var l = new Label( parent );
   l.text = text;
   l.textAlignment = TextAlign_Right | TextAlign_VertCenter;
   if ( minWidth )
      l.minWidth = minWidth;
   return l;
}

function SHORGBMixDialog( p )
{
   this.__base__ = Dialog;
   this.__base__();

   var self = this;
   this.p = p;
   this.busy = false;
   this.updatingUI = false;

   this.windowTitle = TITLE + " " + VERSION + " - SHO + RVB";
   this.userResizable = true;

   var labelW = this.font.width( "Soustr. continuum :" ) + 8;

   // --- debounce pour l'apercu automatique
   this.timer = new Timer;
   this.timer.interval = 0.6;
   this.timer.periodic = false;
   this.timer.onTimeout = function()
   {
      if ( self.p.autoPreview )
         self.safe( function() { self.updatePreview(); } );
   };
   this.changed = function()
   {
      if ( self.updatingUI || !self.p.autoPreview )
         return;
      self.timer.stop();
      self.timer.start();
   };

   // --- En-tete
   this.helpLabel = new Label( this );
   this.helpLabel.frameStyle = FrameStyle_Box;
   this.helpLabel.margin = 6;
   this.helpLabel.wordWrapping = true;
   this.helpLabel.useRichText = true;
   this.helpLabel.text =
      "<b>" + TITLE + " " + VERSION + "</b> &mdash; injecte Ha, OIII et SII dans une image RVB, " +
      "avec luminance et masque optionnels. Images alignees, memes dimensions, de preference " +
      "lineaires et sans etoiles pour les couches NB.";

   // --- Image RVB
   this.rgbList = new ViewList( this );
   this.rgbList.getMainViews();
   this.rgbList.onViewSelected = function( view )
   {
      self.p.rgbId = view.isNull ? "" : view.id;
      self.changed();
   };

   this.rgbBw = new NumericEdit( this );
   this.rgbBw.label.text = "Bande RVB (nm) :";
   this.rgbBw.setRange( 20, 400 );
   this.rgbBw.setPrecision( 1 );
   this.rgbBw.toolTip = "<p>Largeur de bande typique des filtres R, V, B (ou du filtre couleur du capteur). " +
                        "Utilisee pour la soustraction du continuum.</p>";
   this.rgbBw.onValueUpdated = function( v ) { self.p.rgbBw = v; self.changed(); };

   var rgbSizer = new HorizontalSizer;
   rgbSizer.spacing = 6;
   rgbSizer.add( rowLabel( this, "Image RVB :", labelW ) );
   rgbSizer.add( this.rgbList, 100 );
   var rgbSizer2 = new HorizontalSizer;
   rgbSizer2.addSpacing( labelW + 6 );
   rgbSizer2.add( this.rgbBw );
   rgbSizer2.addStretch();

   this.rgbGroup = new GroupBox( this );
   this.rgbGroup.title = "Image couleur";
   this.rgbGroup.sizer = new VerticalSizer;
   this.rgbGroup.sizer.margin = 6;
   this.rgbGroup.sizer.spacing = 4;
   this.rgbGroup.sizer.add( rgbSizer );
   this.rgbGroup.sizer.add( rgbSizer2 );

   // --- Onglets : couches NB, luminance, masque
   this.tabs = new TabBox( this );
   this.layerUI = [];
   for ( var i = 0; i < 3; ++i )
   {
      var ui = this.makeLayerPage( i, labelW );
      this.layerUI.push( ui );
      this.tabs.addPage( ui.page, this.p.layers[i].key );
   }
   this.lumUI = this.makeLumPage( labelW );
   this.tabs.addPage( this.lumUI.page, "Luminance" );
   this.maskUI = this.makeMaskPage( labelW );
   this.tabs.addPage( this.maskUI.page, "Masque" );

   // --- Melange
   this.presetCombo = new ComboBox( this );
   for ( var i = 0; i < PRESETS.length; ++i )
      this.presetCombo.addItem( PRESETS[i].name );
   this.presetCombo.toolTip = "<p>Remplit les couleurs de projection des trois couches. " +
                              "<i>Foraxx</i> calcule les couleurs pixel par pixel. " +
                              "Toute modification manuelle bascule sur <i>Personnalise</i>.</p>";
   this.presetCombo.onItemSelected = function( idx )
   {
      self.p.preset = idx;
      var maps = PRESETS[idx].maps;
      if ( maps != null )
      {
         for ( var k = 0; k < 3; ++k )
            self.p.layers[k].map = maps[k].slice();
         self.updateControls();
      }
      self.updateEnabled();
      self.changed();
   };

   this.modeCombo = new ComboBox( this );
   for ( var i = 0; i < MODE_NAMES.length; ++i )
      this.modeCombo.addItem( MODE_NAMES[i] );
   this.modeCombo.toolTip = "<p><b>Addition</b> : RVB + NB (le plus naturel sur des donnees lineaires).<br/>" +
                            "<b>Ecran</b> : 1-(1-RVB)(1-NB), ne sature jamais.<br/>" +
                            "<b>Maximum</b> : garde le plus lumineux des deux, comme NBRGBCombination.</p>";
   this.modeCombo.onItemSelected = function( idx ) { self.p.mode = idx; self.changed(); };

   this.rescaleCheck = new CheckBox( this );
   this.rescaleCheck.text = "Recaler [0,1] au lieu de tronquer";
   this.rescaleCheck.toolTip = "<p>Par defaut les valeurs > 1 sont tronquees. Coche pour recaler toute l'image.</p>";
   this.rescaleCheck.onCheck = function( c ) { self.p.rescale = c; self.changed(); };

   var mixRow1 = new HorizontalSizer;
   mixRow1.spacing = 6;
   mixRow1.add( rowLabel( this, "Palette :", labelW ) );
   mixRow1.add( this.presetCombo, 100 );
   var mixRow2 = new HorizontalSizer;
   mixRow2.spacing = 6;
   mixRow2.add( rowLabel( this, "Mode :", labelW ) );
   mixRow2.add( this.modeCombo );
   mixRow2.addStretch();
   var mixRow3 = new HorizontalSizer;
   mixRow3.addSpacing( labelW + 6 );
   mixRow3.add( this.rescaleCheck );
   mixRow3.addStretch();

   this.mixGroup = new GroupBox( this );
   this.mixGroup.title = "Melange";
   this.mixGroup.sizer = new VerticalSizer;
   this.mixGroup.sizer.margin = 6;
   this.mixGroup.sizer.spacing = 4;
   this.mixGroup.sizer.add( mixRow1 );
   this.mixGroup.sizer.add( mixRow2 );
   this.mixGroup.sizer.add( mixRow3 );

   // --- Apercu (options)
   this.previewCombo = new ComboBox( this );
   for ( var i = 0; i < PREVIEW_NAMES.length; ++i )
      this.previewCombo.addItem( PREVIEW_NAMES[i] );
   this.previewCombo.toolTip = "<p>Resolution de calcul de l'apercu. 1:4 est beaucoup plus rapide " +
                               "pour regler les curseurs.</p>";
   this.previewCombo.onItemSelected = function( idx ) { self.p.previewIndex = idx; self.changed(); };

   this.stretchCombo = new ComboBox( this );
   for ( var i = 0; i < STRETCH_NAMES.length; ++i )
      this.stretchCombo.addItem( STRETCH_NAMES[i] );
   this.stretchCombo.toolTip = "<p><b>STF de l'image RVB d'origine</b> : meme etirement que le RVB seul, " +
                               "ce qui montre honnetement ce que le NB ajoute.<br/>" +
                               "<b>Auto STF du resultat</b> : etirement recalcule sur le melange.</p>";
   this.stretchCombo.onItemSelected = function( idx ) { self.p.stretch = idx; self.changed(); };

   this.autoCheck = new CheckBox( this );
   this.autoCheck.text = "Apercu automatique";
   this.autoCheck.toolTip = "<p>Recalcule l'apercu peu apres chaque modification.</p>";
   this.autoCheck.onCheck = function( c ) { self.p.autoPreview = c; if ( c ) self.changed(); };

   this.beforeCheck = new CheckBox( this );
   this.beforeCheck.text = "Afficher l'avant (RVB seul)";
   this.beforeCheck.toolTip = "<p>Bascule l'apercu entre le RVB d'origine et le melange, avec le meme etirement.</p>";
   this.beforeCheck.onCheck = function( c ) { self.preview.showBefore = c; self.preview.update(); };

   var prevRow1 = new HorizontalSizer;
   prevRow1.spacing = 6;
   prevRow1.add( rowLabel( this, "Resolution :", labelW ) );
   prevRow1.add( this.previewCombo );
   prevRow1.addStretch();
   var prevRow2 = new HorizontalSizer;
   prevRow2.spacing = 6;
   prevRow2.add( rowLabel( this, "Etirement :", labelW ) );
   prevRow2.add( this.stretchCombo, 100 );
   var prevRow3 = new HorizontalSizer;
   prevRow3.spacing = 12;
   prevRow3.addSpacing( labelW + 6 );
   prevRow3.add( this.autoCheck );
   prevRow3.add( this.beforeCheck );
   prevRow3.addStretch();

   this.previewGroup = new GroupBox( this );
   this.previewGroup.title = "Apercu";
   this.previewGroup.sizer = new VerticalSizer;
   this.previewGroup.sizer.margin = 6;
   this.previewGroup.sizer.spacing = 4;
   this.previewGroup.sizer.add( prevRow1 );
   this.previewGroup.sizer.add( prevRow2 );
   this.previewGroup.sizer.add( prevRow3 );

   // --- Apercu (image)
   this.preview = new PreviewControl( this );

   // --- Boutons
   this.resetButton = new PushButton( this );
   this.resetButton.text = "Reinitialiser";
   this.resetButton.onClick = function()
   {
      var d = defaultParameters();
      d.rgbId = self.p.rgbId;
      for ( var k = 0; k < 3; ++k )
         d.layers[k].viewId = self.p.layers[k].viewId;
      d.lum.viewId = self.p.lum.viewId;
      d.mask.viewId = self.p.mask.viewId;
      self.p = d;
      self.updateControls();
      self.changed();
   };

   this.previewButton = new PushButton( this );
   this.previewButton.text = "Actualiser l'apercu";
   this.previewButton.icon = this.scaledResource( ":/icons/refresh.png" );
   this.previewButton.onClick = function() { self.safe( function() { self.updatePreview(); } ); };

   this.createButton = new PushButton( this );
   this.createButton.text = "Creer l'image finale";
   this.createButton.icon = this.scaledResource( ":/icons/ok.png" );
   this.createButton.onClick = function() { self.safe( function() { self.createFinal(); } ); };

   this.closeButton = new PushButton( this );
   this.closeButton.text = "Fermer";
   this.closeButton.icon = this.scaledResource( ":/icons/close.png" );
   this.closeButton.onClick = function() { self.cancel(); };

   var buttons = new HorizontalSizer;
   buttons.spacing = 6;
   buttons.add( this.resetButton );
   buttons.addStretch();
   buttons.add( this.previewButton );
   buttons.add( this.createButton );
   buttons.add( this.closeButton );

   // --- Mise en page : reglages a gauche, apercu a droite
   var left = new VerticalSizer;
   left.spacing = 6;
   left.add( this.helpLabel );
   left.add( this.rgbGroup );
   left.add( this.tabs );
   left.add( this.mixGroup );
   left.add( this.previewGroup );
   left.addStretch();

   var body = new HorizontalSizer;
   body.spacing = 8;
   body.add( left );
   body.add( this.preview, 100 );

   this.sizer = new VerticalSizer;
   this.sizer.margin = 8;
   this.sizer.spacing = 8;
   this.sizer.add( body, 100 );
   this.sizer.add( buttons );

   this.onHide = function()
   {
      self.timer.stop();
      saveParameters( self.p );
      closeTempWindows();
   };

   this.autoSelectViews();
   this.updateControls();
   this.adjustToContents();
}

SHORGBMixDialog.prototype = new Dialog;

SHORGBMixDialog.prototype.safe = function( fn )
{
   if ( this.busy )
      return;
   this.busy = true;
   this.enabled = false;
   try
   {
      fn();
   }
   catch ( e )
   {
      console.criticalln( TITLE + " : " + e.message );
      ( new MessageBox( e.message, TITLE, StdIcon_Error, StdButton_Ok ) ).execute();
   }
   finally
   {
      var n = closeTempWindows();
      if ( n > 0 )
         console.warningln( TITLE + " : " + n + " image(s) temporaire(s) fermee(s) par securite." );
      this.enabled = true;
      this.busy = false;
   }
};

SHORGBMixDialog.prototype.makeNC = function( parent, text, min, max, prec, tip, labelW, onChange )
{
   var c = new NumericControl( parent );
   c.label.text = text;
   c.label.minWidth = labelW;
   c.setRange( min, max );
   c.slider.setRange( 0, Math.round( ( max - min ) * Math.pow( 10, Math.min( prec, 2 ) ) ) );
   c.slider.scaledMinWidth = 140;
   c.setPrecision( prec );
   c.edit.minWidth = this.font.width( "00.000" ) + 12;
   c.toolTip = tip;
   c.onValueUpdated = onChange;
   return c;
};

SHORGBMixDialog.prototype.makeViewRow = function( parent, text, list, labelW )
{
   var r = new HorizontalSizer;
   r.spacing = 6;
   r.add( rowLabel( parent, text, labelW ) );
   r.add( list, 100 );
   return r;
};

SHORGBMixDialog.prototype.makeLayerPage = function( i, labelW )
{
   var self = this;
   var L = function() { return self.p.layers[i]; };
   var ui = {};

   ui.page = new Control( this.tabs );
   ui.group = new GroupBox( ui.page );
   ui.group.title = "Utiliser " + this.p.layers[i].label;
   ui.group.titleCheckBox = true;
   ui.group.onCheck = function( c ) { L().enabled = c; self.changed(); };

   ui.view = new ViewList( ui.group );
   ui.view.getMainViews();
   ui.view.onViewSelected = function( view ) { L().viewId = view.isNull ? "" : view.id; self.changed(); };

   ui.weight = this.makeNC( ui.group, "Poids :", 0, 3, 2,
      "<p>Intensite de la couche dans le melange. 0 = couche ignoree.</p>", labelW,
      function( v ) { L().weight = v; self.changed(); } );

   ui.bg = this.makeNC( ui.group, "Fond (x med.) :", 0, 3, 2,
      "<p>Fond retire avant le melange, en multiples de la mediane de la couche " +
      "(apres soustraction du continuum).<br/>0 = rien retire, 1 = mediane retiree (le fond du ciel " +
      "n'est plus colore), >1 = ne garde que le signal fort.</p>", labelW,
      function( v ) { L().bg = v; self.changed(); } );

   ui.gamma = this.makeNC( ui.group, "Gamma :", 0.2, 5, 2,
      "<p>1 = lineaire. &gt;1 releve les faibles signaux (extensions, filaments) sans changer le pic. " +
      "&lt;1 concentre le signal sur les zones brillantes.</p>", labelW,
      function( v ) { L().gamma = v; self.changed(); } );

   // Couleur de projection
   ui.map = [];
   var mapSizer = new HorizontalSizer;
   mapSizer.spacing = 4;
   mapSizer.add( rowLabel( ui.group, "Couleur :", labelW ) );
   var chn = [ "R", "V", "B" ];
   for ( var c = 0; c < 3; ++c )
   {
      ( function( c )
      {
         var e = new NumericEdit( ui.group );
         e.label.text = chn[c];
         e.setRange( 0, 2 );
         e.setPrecision( 2 );
         e.edit.minWidth = self.font.width( "0.000" ) + 10;
         e.toolTip = "<p>Part de la couche envoyee dans le canal " + chn[c] + ". " +
                     "Ignore avec la palette Foraxx.</p>";
         e.onValueUpdated = function( v )
         {
            L().map[c] = v;
            if ( !self.updatingUI )
            {
               self.p.preset = CUSTOM_PRESET;
               self.presetCombo.currentItem = self.p.preset;
            }
            self.changed();
         };
         ui.map.push( e );
         mapSizer.add( e );
      } )( c );
   }
   mapSizer.addStretch();

   // Continuum
   ui.cs = new CheckBox( ui.group );
   ui.cs.text = "Soustraire le continuum";
   ui.cs.toolTip = "<p>Retire le continuum (etoiles, poussieres) mesure dans le RVB, pour ne garder " +
                   "que l'emission. Formule de NBRGBCombination.</p>";
   ui.cs.onCheck = function( c ) { L().cs = c; self.updateEnabled(); self.changed(); };

   ui.bw = new NumericEdit( ui.group );
   ui.bw.label.text = "Bande (nm) :";
   ui.bw.setRange( 1, 50 );
   ui.bw.setPrecision( 1 );
   ui.bw.toolTip = "<p>Largeur de bande du filtre bande etroite.</p>";
   ui.bw.onValueUpdated = function( v ) { L().bw = v; self.changed(); };

   ui.ch = new ComboBox( ui.group );
   for ( var k = 0; k < CHANNEL_NAMES.length; ++k )
      ui.ch.addItem( CHANNEL_NAMES[k] );
   ui.ch.toolTip = "<p>Canal RVB qui contient la meme longueur d'onde (R pour Ha et SII, V ou (V+B)/2 pour OIII).</p>";
   ui.ch.onItemSelected = function( idx ) { L().ch = idx; self.changed(); };

   var csCheckRow = new HorizontalSizer;
   csCheckRow.addSpacing( labelW + 6 );
   csCheckRow.add( ui.cs );
   csCheckRow.addStretch();

   var csRow = new HorizontalSizer;
   csRow.spacing = 6;
   csRow.addSpacing( labelW + 6 );
   csRow.add( ui.bw );
   csRow.add( rowLabel( ui.group, "Canal :" ) );
   csRow.add( ui.ch );
   csRow.addStretch();

   ui.csAmount = this.makeNC( ui.group, "Intensite :", 0, 2, 2,
      "<p>Force de la soustraction du continuum. 1 = valeur theorique, a ajuster si les etoiles " +
      "laissent un trou (trop fort) ou un halo (trop faible).</p>", labelW,
      function( v ) { L().csAmount = v; self.changed(); } );

   ui.group.sizer = new VerticalSizer;
   ui.group.sizer.margin = 6;
   ui.group.sizer.spacing = 4;
   ui.group.sizer.add( this.makeViewRow( ui.group, "Image :", ui.view, labelW ) );
   ui.group.sizer.add( ui.weight );
   ui.group.sizer.add( ui.bg );
   ui.group.sizer.add( ui.gamma );
   ui.group.sizer.add( mapSizer );
   ui.group.sizer.addSpacing( 4 );
   ui.group.sizer.add( csCheckRow );
   ui.group.sizer.add( csRow );
   ui.group.sizer.add( ui.csAmount );

   ui.page.sizer = new VerticalSizer;
   ui.page.sizer.margin = 4;
   ui.page.sizer.add( ui.group );
   ui.page.sizer.addStretch();
   return ui;
};

SHORGBMixDialog.prototype.makeLumPage = function( labelW )
{
   var self = this;
   var ui = {};

   ui.page = new Control( this.tabs );
   ui.group = new GroupBox( ui.page );
   ui.group.title = "Utiliser une luminance";
   ui.group.titleCheckBox = true;
   ui.group.onCheck = function( c ) { self.p.lum.enabled = c; self.changed(); };

   ui.view = new ViewList( ui.group );
   ui.view.getMainViews();
   ui.view.onViewSelected = function( view ) { self.p.lum.viewId = view.isNull ? "" : view.id; self.changed(); };

   ui.amount = this.makeNC( ui.group, "Force :", 0, 1, 2,
      "<p>Part de la luminance appliquee. 0 = sans effet, 1 = luminance completement remplacee.</p>", labelW,
      function( v ) { self.p.lum.amount = v; self.changed(); } );

   ui.keep = this.makeNC( ui.group, "Gain NB garde :", 0, 2, 2,
      "<p>Part de la luminosite apportee par les couches NB que l'on garde par-dessus la luminance.<br/>" +
      "0 = la luminance seule decide de la luminosite (le NB ne fait que colorer), " +
      "1 = le gain du NB est conserve (equivalent a injecter le NB dans L).</p>", labelW,
      function( v ) { self.p.lum.keepNB = v; self.changed(); } );

   ui.fit = new CheckBox( ui.group );
   ui.fit.text = "Recaler L sur la luminance du RVB";
   ui.fit.toolTip = "<p>Aligne le fond et le contraste de L sur ceux du RVB (mediane et MAD), " +
                    "pour que le remplacement ne change ni le fond ni la luminosite generale.</p>";
   ui.fit.onCheck = function( c ) { self.p.lum.fit = c; self.changed(); };

   var fitRow = new HorizontalSizer;
   fitRow.addSpacing( labelW + 6 );
   fitRow.add( ui.fit );
   fitRow.addStretch();

   var info = new Label( ui.group );
   info.wordWrapping = true;
   info.text = "La luminance est appliquee apres le melange et le masque, par la methode du rapport " +
               "(compatible donnees lineaires, conserve les couleurs).";

   ui.group.sizer = new VerticalSizer;
   ui.group.sizer.margin = 6;
   ui.group.sizer.spacing = 4;
   ui.group.sizer.add( this.makeViewRow( ui.group, "Luminance :", ui.view, labelW ) );
   ui.group.sizer.add( ui.amount );
   ui.group.sizer.add( ui.keep );
   ui.group.sizer.add( fitRow );
   ui.group.sizer.add( info );

   ui.page.sizer = new VerticalSizer;
   ui.page.sizer.margin = 4;
   ui.page.sizer.add( ui.group );
   ui.page.sizer.addStretch();
   return ui;
};

SHORGBMixDialog.prototype.makeMaskPage = function( labelW )
{
   var self = this;
   var ui = {};

   ui.page = new Control( this.tabs );
   ui.group = new GroupBox( ui.page );
   ui.group.title = "Utiliser un masque";
   ui.group.titleCheckBox = true;
   ui.group.onCheck = function( c ) { self.p.mask.enabled = c; self.changed(); };

   ui.view = new ViewList( ui.group );
   ui.view.getMainViews();
   ui.view.onViewSelected = function( view ) { self.p.mask.viewId = view.isNull ? "" : view.id; self.changed(); };

   ui.invert = new CheckBox( ui.group );
   ui.invert.text = "Inverser le masque";
   ui.invert.onCheck = function( c ) { self.p.mask.invert = c; self.changed(); };

   var invRow = new HorizontalSizer;
   invRow.addSpacing( labelW + 6 );
   invRow.add( ui.invert );
   invRow.addStretch();

   ui.weight = this.makeNC( ui.group, "Poids :", 0, 1, 2,
      "<p>Opacite du masque. 1 = le NB est injecte a 100 % dans le blanc, " +
      "0.5 = a moitie, 0 = masque sans effet (pas de NB).</p>", labelW,
      function( v ) { self.p.mask.weight = v; self.changed(); } );

   ui.expand = this.makeNC( ui.group, "Etendre (px) :", 0, 100, 0,
      "<p>Elargit les zones blanches du masque de N pixels (disque), pour que le NB deborde " +
      "un peu au-dela des bords de la nebuleuse.</p>", labelW,
      function( v ) { self.p.mask.expand = Math.round( v ); self.changed(); } );

   ui.feather = this.makeNC( ui.group, "Fondu (px) :", 0, 100, 1,
      "<p>Adoucit la frontiere par un flou gaussien de sigma N pixels. " +
      "Plus la valeur est grande, plus la transition est progressive.<br/>" +
      "Astuce : etendre d'environ 2x le fondu garde le coeur de la zone a pleine intensite.</p>", labelW,
      function( v ) { self.p.mask.feather = v; self.changed(); } );

   var info = new Label( ui.group );
   info.wordWrapping = true;
   info.text = "Le NB n'est injecte que dans les zones blanches du masque ; le noir garde le RVB " +
               "d'origine. Ordre : inversion, extension, fondu, poids. Un masque couleur est converti " +
               "en niveaux de gris. Il doit avoir les dimensions de l'image RVB.";

   ui.group.sizer = new VerticalSizer;
   ui.group.sizer.margin = 6;
   ui.group.sizer.spacing = 4;
   ui.group.sizer.add( this.makeViewRow( ui.group, "Masque :", ui.view, labelW ) );
   ui.group.sizer.add( invRow );
   ui.group.sizer.add( ui.weight );
   ui.group.sizer.add( ui.expand );
   ui.group.sizer.add( ui.feather );
   ui.group.sizer.add( info );

   ui.page.sizer = new VerticalSizer;
   ui.page.sizer.margin = 4;
   ui.page.sizer.add( ui.group );
   ui.page.sizer.addStretch();
   return ui;
};

SHORGBMixDialog.prototype.updateEnabled = function()
{
   var fx = isForaxx( this.p );
   for ( var i = 0; i < 3; ++i )
   {
      var on = this.p.layers[i].cs;
      this.layerUI[i].bw.enabled = on;
      this.layerUI[i].ch.enabled = on;
      this.layerUI[i].csAmount.enabled = on;
      for ( var c = 0; c < 3; ++c )
         this.layerUI[i].map[c].enabled = !fx;
   }
};

function selectView( list, id )
{
   if ( !id )
      return false;
   var v = View.viewById( id );
   if ( v == null || v.isNull )
      return false;
   list.currentView = v;
   return true;
}

// Pre-selection : ids enregistres, sinon devinette sur le nom des vues.
SHORGBMixDialog.prototype.autoSelectViews = function()
{
   var wins = ImageWindow.windows;
   var guess = function( re, mono )
   {
      for ( var i = 0; i < wins.length; ++i )
      {
         var v = wins[i].mainView;
         if ( v.isNull || v.id.indexOf( TMP ) == 0 )
            continue;
         if ( ( v.image.numberOfChannels == 1 ) != mono )
            continue;
         if ( re.test( v.id ) )
            return v.id;
      }
      return "";
   };
   var pick = function( list, holder, re, mono )
   {
      if ( selectView( list, holder.viewId ) )
         return;
      holder.viewId = re ? guess( re, mono ) : "";
      if ( !selectView( list, holder.viewId ) )
         holder.viewId = "";
   };

   var rgbHolder = { viewId: this.p.rgbId };
   pick( this.rgbList, rgbHolder, /rgb|rvb|osc|color/i, false );
   this.p.rgbId = rgbHolder.viewId;

   var res = [ /h_?a(lpha)?(?![a-z])|halpha/i, /o_?iii|o3/i, /s_?ii(?!i)|s2/i ];
   for ( var i = 0; i < 3; ++i )
      pick( this.layerUI[i].view, this.p.layers[i], res[i], true );
   pick( this.lumUI.view, this.p.lum, /(^|_)l(um(inance)?)?($|_)/i, true );
   pick( this.maskUI.view, this.p.mask, /mask|masque/i, true );
};

SHORGBMixDialog.prototype.updateControls = function()
{
   this.updatingUI = true;
   var p = this.p;
   this.rgbBw.setValue( p.rgbBw );
   this.presetCombo.currentItem = p.preset;
   this.modeCombo.currentItem = p.mode;
   this.rescaleCheck.checked = p.rescale;
   this.previewCombo.currentItem = p.previewIndex;
   this.stretchCombo.currentItem = p.stretch;
   this.autoCheck.checked = p.autoPreview;
   for ( var i = 0; i < 3; ++i )
   {
      var L = p.layers[i], ui = this.layerUI[i];
      ui.group.checked = L.enabled;
      ui.weight.setValue( L.weight );
      ui.bg.setValue( L.bg );
      ui.gamma.setValue( L.gamma );
      for ( var c = 0; c < 3; ++c )
         ui.map[c].setValue( L.map[c] );
      ui.cs.checked = L.cs;
      ui.bw.setValue( L.bw );
      ui.ch.currentItem = L.ch;
      ui.csAmount.setValue( L.csAmount );
   }
   this.lumUI.group.checked = p.lum.enabled;
   this.lumUI.amount.setValue( p.lum.amount );
   this.lumUI.keep.setValue( p.lum.keepNB );
   this.lumUI.fit.checked = p.lum.fit;
   this.maskUI.group.checked = p.mask.enabled;
   this.maskUI.invert.checked = p.mask.invert;
   this.maskUI.weight.setValue( p.mask.weight );
   this.maskUI.expand.setValue( p.mask.expand );
   this.maskUI.feather.setValue( p.mask.feather );
   this.updateEnabled();
   this.updatingUI = false;
};

SHORGBMixDialog.prototype.updatePreview = function()
{
   var src = collectSources( this.p );
   var factor = PREVIEW_ZOOM[this.p.previewIndex];
   var r = null;
   try
   {
      r = computeMix( this.p, src, factor, null, true );
      if ( this.p.stretch != 2 )
      {
         applySTF( r.win, r.stf );
         applySTF( r.before, r.stf );
      }
      var after = r.win.mainView.image.render();
      var before = r.before.mainView.image.render();
      this.preview.setBitmaps( after, before );
   }
   finally
   {
      if ( r != null )
      {
         if ( r.win != null && !r.win.isNull )
            r.win.forceClose();
         if ( r.before != null && !r.before.isNull )
            r.before.forceClose();
      }
   }
};

SHORGBMixDialog.prototype.createFinal = function()
{
   var src = collectSources( this.p );
   var r = computeMix( this.p, src, 1, "final", false );
   var win = r.win;
   try
   {
      // L'image finale prend un vrai nom (hors prefixe temporaire).
      var base = ( "SHORGB_" + src.rgb.id ).replace( /[^A-Za-z0-9_]/g, "_" );
      var id = base;
      for ( var n = 1; !View.viewById( id ).isNull; ++n )
         id = base + "_" + n;
      win.mainView.id = id;
      if ( win.mainView.id.indexOf( TMP ) == 0 )
         throw new Error( "Impossible de renommer l'image finale." );
      win.mainView.stf = r.stf;
      win.mainView.setPropertyValue( "SHORGBMix:parameters", JSON.stringify( this.p ) );
      win.keywords = win.keywords.concat( [ new FITSKeyword( "HISTORY", "", TITLE + " " + VERSION ) ] );
   }
   catch ( e )
   {
      win.forceClose();
      throw e;
   }
   win.show();
   win.zoomToOptimalFit();
   saveParameters( this.p );
   console.writeln( TITLE + " : image finale creee : " + win.mainView.id );
};

/* ------------------------------------------------------------------------ */

function main()
{
   console.show();
   if ( ImageWindow.windows.length < 2 )
   {
      ( new MessageBox( "Ouvre au moins une image RVB et une image bande etroite.",
                        TITLE, StdIcon_Warning, StdButton_Ok ) ).execute();
      return;
   }
   try
   {
      var dialog = new SHORGBMixDialog( loadParameters() );
      dialog.execute();
   }
   finally
   {
      // Filet de securite : aucune image de travail ne doit survivre au script.
      closeTempWindows();
   }
}

main();
