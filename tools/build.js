#!/usr/bin/env node
/*
 * Construit, à partir de assets/js/data.js et de scripts/<id>/ :
 *   - downloads/<id>.zip           archive manuelle du site (dossier <id>/…)
 *   - repo/<id>-<version>.zip      paquet PixInsight (src/scripts/AstrOlivier/<id>/…)
 *   - repo/updates.xri             index du dépôt de mises à jour PixInsight
 *
 * Un paquet n'est reconstruit (et sa date de publication changée) que si le
 * contenu de son dossier a changé : PixInsight ne propose donc une mise à jour
 * que pour les scripts réellement modifiés.
 *
 * Utilisation :  node tools/build.js
 * Après :        signer repo/updates.xri avec Script › Development › CodeSign
 *                (voir tools/PUBLIER.md), puis commit et push.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const SRC = path.join(ROOT, "scripts");
const DL = path.join(ROOT, "downloads");
const REPO = path.join(ROOT, "repo");
const MANIFEST = path.join(REPO, "manifest.json");
const INSTALL_DIR = "src/scripts/AstrOlivier";
const SITE = "https://johnpetrucci28.github.io/pixinsight-scripts/";
// Plage par défaut ; « pi » dans data.js la restreint (ex. build de signature).
const PI_VERSIONS = "1.9.6:1.9.99";
// Le tar de Windows (bsdtar) sait produire des zip avec des chemins « / ».
const TAR = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe");
const SKIP = new Set(["__pycache__", ".venv", "venv", ".git", "Thumbs.db", "desktop.ini"]);

// --- catalogue ---------------------------------------------------------------
const ctx = {};
new Function("ctx", fs.readFileSync(path.join(ROOT, "assets/js/data.js"), "utf8") +
  "\nctx.SCRIPTS = SCRIPTS;")(ctx);
const scripts = ctx.SCRIPTS.filter(s => !s.soon);

// --- utilitaires -------------------------------------------------------------
function listFiles(dir, base = dir) {
  let out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name) || e.name.endsWith(".pyc")) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out = out.concat(listFiles(p, base));
    else out.push(path.relative(base, p).split(path.sep).join("/"));
  }
  return out.sort();
}
function contentHash(dir) {
  const h = crypto.createHash("sha1");
  for (const f of listFiles(dir)) {
    h.update(f + "\0");
    h.update(fs.readFileSync(path.join(dir, f)));
  }
  return h.digest("hex");
}
function sha1File(f) { return crypto.createHash("sha1").update(fs.readFileSync(f)).digest("hex"); }
function today() { const d = new Date(); return d.getFullYear() + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0"); }
function xml(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
function rmrf(p) { fs.rmSync(p, { recursive: true, force: true }); }

// Copie le dossier du script dans <stage>/<prefix> puis zippe <stage>.
function makeZip(id, prefix, zipPath) {
  const stage = fs.mkdtempSync(path.join(require("os").tmpdir(), "astrolivier-"));
  try {
    const dest = path.join(stage, ...prefix.split("/"));
    for (const f of listFiles(path.join(SRC, id))) {
      const to = path.join(dest, ...f.split("/"));
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(path.join(SRC, id, ...f.split("/")), to);
    }
    rmrf(zipPath);
    execFileSync(TAR, ["-a", "-c", "-f", zipPath, "-C", stage, prefix.split("/")[0]], { stdio: "inherit" });
  } finally { rmrf(stage); }
}

// --- construction ------------------------------------------------------------
fs.mkdirSync(DL, { recursive: true });
fs.mkdirSync(REPO, { recursive: true });
const manifest = fs.existsSync(MANIFEST) ? JSON.parse(fs.readFileSync(MANIFEST, "utf8")) : {};
const next = {};
const keep = new Set(["updates.xri", "manifest.json"]);

for (const s of scripts) {
  const dir = path.join(SRC, s.id);
  if (!fs.existsSync(dir)) throw new Error("Dossier manquant : scripts/" + s.id);
  // « noRepo » dans data.js : zip du site seulement, pas de paquet dans le dépôt PixInsight
  if (s.noRepo) {
    makeZip(s.id, s.id, path.join(DL, s.id + ".zip"));
    console.log("site seul  downloads/" + s.id + ".zip  (hors dépôt PixInsight)");
    continue;
  }
  const hash = contentHash(dir);
  const fileName = `${s.id}-${s.version}.zip`;
  const pkg = path.join(REPO, fileName);
  const prev = manifest[s.id];
  const unchanged = prev && prev.hash === hash && prev.fileName === fileName && fs.existsSync(pkg);

  if (!unchanged) {
    makeZip(s.id, `${INSTALL_DIR}/${s.id}`, pkg);
    makeZip(s.id, s.id, path.join(DL, s.id + ".zip"));
  } else if (!fs.existsSync(path.join(DL, s.id + ".zip"))) {
    makeZip(s.id, s.id, path.join(DL, s.id + ".zip"));
  }
  next[s.id] = {
    fileName, hash,
    sha1: sha1File(pkg),
    releaseDate: unchanged ? prev.releaseDate : today()
  };
  keep.add(fileName);
  console.log(`${unchanged ? "inchangé " : "construit"}  ${fileName}  ${next[s.id].releaseDate}`);
}

// Paquets obsolètes (anciennes versions, scripts retirés)
for (const f of fs.readdirSync(REPO)) if (!keep.has(f)) { rmrf(path.join(REPO, f)); console.log("supprimé  " + f); }
for (const f of fs.readdirSync(DL)) if (!scripts.some(s => s.id + ".zip" === f)) { rmrf(path.join(DL, f)); console.log("supprimé  downloads/" + f); }

// --- updates.xri ---------------------------------------------------------------
const pkgXml = s => {
  const m = next[s.id];
  const files = listFiles(path.join(SRC, s.id)).filter(f => /\.(js|jsh|xsgn)$/i.test(f) && !f.includes("/"));
  const remove = files.map(f => `${INSTALL_DIR}/${s.id}/${f}`).join(",");
  return `      <package fileName="${xml(m.fileName)}" sha1="${m.sha1}" type="script" releaseDate="${m.releaseDate}" remove="${xml(remove)}">
         <title>${xml(s.name)} ${xml(s.version)}</title>
         <description>
            <p>${xml(s.summary)}</p>
            <p>Menu : ${xml(s.menu)}. Licence : ${xml(s.license)}. Requis : ${xml(s.requires)}.</p>
            <p>${xml(SITE)}#${xml(s.id)}</p>
         </description>
      </package>`;
};
// Un élément <platform> par plage de versions (« pi » dans data.js, sinon PI_VERSIONS).
const groups = {};
for (const s of scripts.filter(x => !x.noRepo)) (groups[s.pi || PI_VERSIONS] = groups[s.pi || PI_VERSIONS] || []).push(s);
const platforms = Object.keys(groups).map(v =>
  `   <platform os="all" arch="noarch" version="${v}">\n${groups[v].map(pkgXml).join("\n")}\n   </platform>`
).join("\n");

const xri = `<?xml version="1.0" encoding="UTF-8"?>
<xri version="1.0">
   <description>
      <p>AstrOlivier : scripts PixInsight gratuits. Ils s'installent dans le menu Script &gt; AstrOlivier.</p>
      <p>${xml(SITE)}</p>
   </description>
${platforms}
</xri>
`;
fs.writeFileSync(path.join(REPO, "updates.xri"), xri, "utf8");
fs.writeFileSync(MANIFEST, JSON.stringify(next, null, 2) + "\n", "utf8");
console.log(`\nrepo/updates.xri : ${scripts.filter(x => !x.noRepo).length} paquets.`);
console.log("À faire ensuite : signer repo/updates.xri (CodeSign), puis commit + push.");
