// Boussole « Bonjour » : module vide de l'étape 0.
// Prouve : identité Tailscale (en-tête), liste des membres, écriture dans /data,
// sauvegarde/restauration (compteur), version (mise à jour / retour arrière), MCP par mcp-remote.
// Aucune dépendance. N'écoute que sur 127.0.0.1 : seul « tailscale serve » la joint.
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = process.env.DATA_DIR || '/data';
const VERSION = process.env.BOUSSOLE_VERSION || 'dev';
const MODE_TS = process.env.BOUSSOLE_TAILSCALE_MODE || 'inconnu';
const ETAT = path.join(DATA_DIR, 'bonjour.json');
const SECRETS = path.join(DATA_DIR, 'secrets.json');

// MEMBRES="login@exemple=houssein,login2@exemple=ferdaous" (même format que la piste B)
const MEMBRES = new Map(
  (process.env.MEMBRES || '')
    .split(',').map((s) => s.trim()).filter(Boolean)
    .map((e) => { const [login, cle] = e.split('='); return [login.trim().toLowerCase(), (cle || login).trim()]; })
);

function lireJson(f, defaut) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return defaut; } }
function ecrireJson(f, v, mode = 0o644) {
  const tmp = f + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(v, null, 2), { mode });
  fs.renameSync(tmp, f);
}

fs.mkdirSync(DATA_DIR, { recursive: true });
const etat = lireJson(ETAT, null) || { premier_demarrage: new Date().toISOString(), visites: 0, demarrages: 0, versions: [] };
etat.demarrages += 1;
if (etat.versions[etat.versions.length - 1] !== VERSION) etat.versions.push(VERSION);
ecrireJson(ETAT, etat);

function identite(req) {
  const login = (req.headers['tailscale-user-login'] || '').toString().trim();
  if (!login) return { ok: false, raison: 'aucune identité Tailscale (machine étiquetée, ou requête hors de « tailscale serve »)' };
  const cle = MEMBRES.get(login.toLowerCase());
  if (!cle) return { ok: false, raison: `« ${login} » n'est pas dans la liste des membres`, login };
  const nom = decoderNom((req.headers['tailscale-user-name'] || '').toString()) || login;
  return { ok: true, login, nom, membre: cle };
}

// Tailscale encode les noms non ASCII en RFC 2047 (=?utf-8?q?...?=).
function decoderNom(v) {
  const m = /^=\?utf-8\?q\?(.*)\?=$/i.exec(v);
  if (!m) return v;
  return Buffer.from(m[1].replace(/_/g, ' ').replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))), 'latin1').toString('utf8');
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function page(titre, corps, statut = 200, res) {
  res.writeHead(statut, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'x-frame-options': 'DENY',
    'referrer-policy': 'same-origin', // sinon le navigateur envoie « Origin: null » au formulaire
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'",
  });
  res.end(`<!doctype html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(titre)}</title>
<style>
:root{color-scheme:light dark;--ink:#14181f;--muted:#5b6472;--line:#dfe3e8;--bg:#fbfbf8;--ok:#00786c;--pb:#b42318}
@media (prefers-color-scheme:dark){:root{--ink:#eef1f4;--muted:#a3acb9;--line:#2c333d;--bg:#11151b;--ok:#2fbfa5;--pb:#ff8a7a}}
body{margin:0;font:16px/1.5 system-ui,sans-serif;color:var(--ink);background:var(--bg)}
main{max-width:34rem;margin:0 auto;padding:2rem 1.25rem}
h1{font-size:1.9rem;line-height:1.2;margin:0 0 .25rem}
.sous{color:var(--muted);margin:0 0 1.5rem}
dl{display:grid;grid-template-columns:auto 1fr;gap:.5rem 1rem;margin:0 0 1.5rem;padding:1rem;border:1px solid var(--line);border-radius:12px}
dt{color:var(--muted)}dd{margin:0;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.ok{color:var(--ok)}.pb{color:var(--pb)}
button{font:inherit;padding:.7rem 1rem;border-radius:10px;border:0;background:var(--ink);color:var(--bg);min-height:44px}
code,pre{font-family:ui-monospace,monospace;font-size:.9rem}
pre{white-space:pre-wrap;overflow-wrap:anywhere;padding:1rem;border:1px solid var(--line);border-radius:12px}
</style></head><body><main>${corps}</main></body></html>`);
}

function accueil(req, res, id) {
  etat.visites += 1;
  etat.derniere_visite = { date: new Date().toISOString(), par: id.membre };
  ecrireJson(ETAT, etat);
  const jeton = lireJson(SECRETS, {}).mcp_jeton_sha256 ? 'oui (créé le ' + esc(lireJson(SECRETS, {}).mcp_jeton_cree) + ')' : 'non';
  page('Boussole', `
<h1>Bonjour, ${esc(id.nom)}</h1>
<p class="sous">Boussole est installée. Ce module est vide : il sert à prouver le socle.</p>
<dl>
<dt>Identité Tailscale</dt><dd>${esc(id.login)} <span class="ok">✓ membre reconnu (${esc(id.membre)})</span></dd>
<dt>Version</dt><dd>${esc(VERSION)}</dd>
<dt>Tailscale</dt><dd>mode ${esc(MODE_TS)}</dd>
<dt>Visites</dt><dd>${etat.visites}</dd>
<dt>Démarrages</dt><dd>${etat.demarrages}</dd>
<dt>Premier démarrage</dt><dd>${esc(etat.premier_demarrage)}</dd>
<dt>Versions vues</dt><dd>${esc(etat.versions.join(' → '))}</dd>
<dt>Jeton MCP</dt><dd>${jeton}</dd>
</dl>
<p class="sous">Pour le test de restauration : notez le nombre de visites, faites la sauvegarde, visitez encore, restaurez. Le nombre doit revenir à celui noté (+1 pour la visite qui l'affiche).</p>
<form method="post" action="/jeton"><button type="submit">Créer un nouveau jeton MCP</button></form>
<p class="sous">Le jeton s'affiche une seule fois. En créer un nouveau annule l'ancien.</p>`, 200, res);
}

function creerJeton(req, res, id) {
  const jeton = 'bsl_' + crypto.randomBytes(32).toString('base64url');
  ecrireJson(SECRETS, {
    ...lireJson(SECRETS, {}),
    mcp_jeton_sha256: crypto.createHash('sha256').update(jeton).digest('hex'),
    mcp_jeton_cree: new Date().toISOString(),
    mcp_jeton_par: id.membre,
  }, 0o600);
  fs.chmodSync(SECRETS, 0o600);
  console.log(`[bonjour] nouveau jeton MCP créé par ${id.membre}`);
  page('Jeton MCP', `
<h1>Votre jeton MCP</h1>
<p class="sous">Copiez-le maintenant : il ne sera plus jamais affiché.</p>
<pre>${esc(jeton)}</pre>
<p class="sous">Collez-le dans le fichier d'en-têtes de Claude Desktop, sur la ligne <code>Authorization: Bearer …</code>.</p>
<p><a href="/">Retour</a></p>`, 200, res);
}

function jetonValide(req) {
  const h = (req.headers.authorization || '').toString();
  const m = /^Bearer\s+(\S+)$/i.exec(h);
  const attendu = lireJson(SECRETS, {}).mcp_jeton_sha256;
  if (!m || !attendu) return false;
  const recu = crypto.createHash('sha256').update(m[1]).digest();
  return crypto.timingSafeEqual(recu, Buffer.from(attendu, 'hex'));
}

// --- MCP minimal (HTTP « streamable », réponses JSON) ---
const VERSIONS_MCP = ['2025-11-25', '2025-06-18', '2025-03-26'];
const OUTILS = [{
  name: 'qui_suis_je',
  description: "Dit quel membre de la famille Boussole reconnaît pour cette connexion, et l'état du module (étape 0).",
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true },
}];

function rpc(msg, id) {
  const r = (result) => ({ jsonrpc: '2.0', id: msg.id, result });
  const e = (code, message) => ({ jsonrpc: '2.0', id: msg.id ?? null, error: { code, message } });
  switch (msg.method) {
    case 'initialize': {
      const demande = msg.params && msg.params.protocolVersion;
      return r({
        protocolVersion: VERSIONS_MCP.includes(demande) ? demande : VERSIONS_MCP[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'boussole', version: VERSION },
        instructions: 'Boussole, étape 0 : un seul outil de test, qui_suis_je.',
      });
    }
    case 'ping': return r({});
    case 'tools/list': return r({ tools: OUTILS });
    case 'tools/call': {
      if (!msg.params || msg.params.name !== 'qui_suis_je') return e(-32602, 'Outil inconnu');
      const texte = `Vous êtes ${id.nom} (${id.login}), membre « ${id.membre} ». Boussole ${VERSION}, Tailscale en mode ${MODE_TS}, ${etat.visites} visites, premier démarrage ${etat.premier_demarrage}.`;
      return r({ content: [{ type: 'text', text: texte }], isError: false });
    }
    default:
      if (msg.id === undefined) return null; // notification
      return e(-32601, 'Méthode inconnue');
  }
}

function mcp(req, res, id) {
  const json = (statut, corps) => { res.writeHead(statut, { 'content-type': 'application/json' }); res.end(JSON.stringify(corps)); };
  if (req.method !== 'POST') { res.writeHead(405, { allow: 'POST' }); return res.end(); }
  // 403 et non 401 : un 401 lancerait un parcours OAuth inutile dans mcp-remote.
  if (!jetonValide(req)) { console.log(`[bonjour] MCP refusé pour ${id.membre} : jeton absent ou invalide`); return json(403, { error: 'jeton MCP absent ou invalide' }); }
  let corps = '';
  req.on('data', (c) => { corps += c; if (corps.length > 1e6) req.destroy(); });
  req.on('end', () => {
    let msg;
    try { msg = JSON.parse(corps); } catch { return json(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON invalide' } }); }
    const lot = Array.isArray(msg) ? msg : [msg];
    const reponses = lot.map((m) => rpc(m, id)).filter(Boolean);
    if (!reponses.length) { res.writeHead(202); return res.end(); }
    if (lot.some((m) => m.method === 'tools/call')) console.log(`[bonjour] MCP qui_suis_je appelé par ${id.membre}`);
    json(200, Array.isArray(msg) ? reponses : reponses[0]);
  });
}

// Une erreur dans une requête ne doit jamais arrêter le module : on répond 500 et on continue.
const serveur = http.createServer((req, res) => {
  try { traiter(req, res); } catch (err) {
    console.error(`[bonjour] erreur sur ${req.method} ${req.url} :`, err);
    if (!res.headersSent) { res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' }); res.end('Erreur interne'); }
  }
});

function traiter(req, res) {
  const url = new URL(req.url, 'http://x');
  const id = identite(req);
  if (!id.ok) {
    console.log(`[bonjour] 403 ${req.method} ${url.pathname} : ${id.raison}`);
    if (url.pathname === '/mcp') { res.writeHead(403, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ error: 'accès refusé' })); }
    return page('Accès refusé', `<h1 class="pb">Accès refusé</h1><p class="sous">${esc(id.raison)}.</p>`, 403, res);
  }
  if (url.pathname === '/' && req.method === 'GET') return accueil(req, res, id);
  if (url.pathname === '/jeton' && req.method === 'POST') {
    // Protection contre une page tierce qui soumettrait le formulaire à votre place.
    const origine = req.headers.origin;
    let memeOrigine = !origine; // pas d'en-tête Origin : requête directe, acceptée
    if (origine) { try { memeOrigine = new URL(origine).host === req.headers.host; } catch { memeOrigine = false; } }
    if (!memeOrigine) return page('Refusé', '<h1 class="pb">Refusé</h1><p class="sous">Le formulaire ne vient pas de Boussole.</p>', 403, res);
    return creerJeton(req, res, id);
  }
  if (url.pathname === '/mcp') return mcp(req, res, id);
  page('Introuvable', '<h1>Introuvable</h1><p><a href="/">Retour</a></p>', 404, res);
}

serveur.listen(PORT, HOST, () => {
  console.log(`[bonjour] Boussole ${VERSION} écoute sur ${HOST}:${PORT} ; membres : ${[...MEMBRES.values()].join(', ') || 'aucun'}`);
});
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { console.log(`[bonjour] arrêt (${s})`); serveur.close(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); });
