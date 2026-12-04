#!/bin/sh
# Point d'entrée de l'image Boussole (module Home Assistant ou « docker run --init »).
# 1. Lit les options : /data/options.json (écrit par Home Assistant) ou, à défaut, l'environnement.
# 2. Démarre Tailscale avec containerboot : mode userspace, état dans /data/tailscale,
#    « tailscale serve » en HTTPS:443 vers 127.0.0.1:3000, qui ajoute les en-têtes Tailscale-User-*.
# 3. Lance l'app (CMD), qui n'écoute que sur 127.0.0.1, et relaie l'arrêt à l'app puis à Tailscale.
# Sans apt ni jq : le JSON est lu avec node, présent dans l'image.
set -eu

DATA_DIR="${DATA_DIR:-/data}"
OPTIONS="$DATA_DIR/options.json"
log() { echo "[demarrer] $*"; }

# opt CLE DEFAUT : valeur d'une option de options.json (une liste est jointe par des virgules)
opt() {
  node -e '
    const o = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    const v = o[process.argv[2]];
    process.stdout.write(v === undefined || v === null ? process.argv[3] : Array.isArray(v) ? v.join(",") : String(v));
  ' "$OPTIONS" "$1" "$2"
}

if [ -f "$OPTIONS" ]; then
  log "options lues dans $OPTIONS (Home Assistant)"
  TS_AUTHKEY="$(opt tailscale_authkey '')"
  TS_HOSTNAME="$(opt tailscale_hostname boussole)"
  MEMBRES="$(opt membres '')"
  TZ="$(opt fuseau America/Toronto)"
  WEBHOOK_URL="$(opt webhook_url '')"
else
  log "pas de $OPTIONS : options lues dans l'environnement"
fi

export TS_HOSTNAME="${TS_HOSTNAME:-boussole}" MEMBRES="${MEMBRES:-}" TZ="${TZ:-America/Toronto}" WEBHOOK_URL="${WEBHOOK_URL:-}"
# Repli documenté (ADR-2) : TS_USERSPACE=false exige NET_ADMIN et /dev/net/tun dans config.yaml.
export TS_USERSPACE="${TS_USERSPACE:-true}"
export TS_STATE_DIR="$DATA_DIR/tailscale" TS_SOCKET=/tmp/tailscaled.sock TS_SERVE_CONFIG=/etc/boussole/serve.json
export TS_AUTH_ONCE=true TS_ACCEPT_DNS=false   # la clé ne sert qu'au premier enregistrement
if [ "$TS_USERSPACE" = true ]; then export BOUSSOLE_TAILSCALE_MODE=userspace; else export BOUSSOLE_TAILSCALE_MODE=noyau; fi

mkdir -p "$TS_STATE_DIR"
[ -z "$MEMBRES" ] && log "ATTENTION : aucun membre configuré, toutes les requêtes seront refusées (403)"

TS_PID=""
APP_PID=""
arreter() {
  log "arrêt demandé"
  [ -n "$APP_PID" ] && kill -TERM "$APP_PID" 2>/dev/null && wait "$APP_PID" 2>/dev/null || true
  [ -n "$TS_PID" ] && kill -TERM "$TS_PID" 2>/dev/null && wait "$TS_PID" 2>/dev/null || true
  exit 0
}
trap arreter TERM INT

if [ "${BOUSSOLE_SANS_TAILSCALE:-false}" = true ]; then
  log "BOUSSOLE_SANS_TAILSCALE=true : Tailscale n'est pas démarré (test local)"
  export BOUSSOLE_TAILSCALE_MODE=absent
else
  if [ -z "${TS_AUTHKEY:-}" ] && [ ! -s "$TS_STATE_DIR/tailscaled.state" ]; then
    log "ATTENTION : ni clé Tailscale ni état existant ; collez une clé dans l'onglet Configuration"
  fi
  log "démarrage de Tailscale ($BOUSSOLE_TAILSCALE_MODE), machine « $TS_HOSTNAME »"
  TS_AUTHKEY="${TS_AUTHKEY:-}" /usr/local/bin/containerboot &
  TS_PID=$!

  i=0
  etat=""
  attente="${BOUSSOLE_ATTENTE_TAILSCALE:-90}"
  while [ "$i" -lt "$attente" ]; do
    kill -0 "$TS_PID" 2>/dev/null || { log "Tailscale s'est arrêté au démarrage (clé expirée ou déjà utilisée ?) : voir les lignes « boot: » ci-dessus"; exit 1; }
    etat="$(tailscale --socket="$TS_SOCKET" status --json 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const j=JSON.parse(s);process.stdout.write((j.BackendState||"")+" "+((j.Self&&j.Self.DNSName)||"").replace(/\.$/,""))}catch{}})' || true)"
    case "$etat" in Running*) break ;; esac
    i=$((i + 1)); sleep 1 & wait $! || true
  done
  case "$etat" in
    Running*) log "Boussole publiée sur https://${etat#Running }" ;;
    *) log "Tailscale n'est pas prêt après $attente s (état : ${etat:-inconnu}) ; l'app démarre quand même" ;;
  esac
fi
unset TS_AUTHKEY   # l'app n'en a pas besoin

log "démarrage de l'app : $*"
"$@" &
APP_PID=$!

# Si l'app ou Tailscale s'arrête seul, le module s'arrête : Home Assistant le signale (et le relance si le chien de garde est actif).
while kill -0 "$APP_PID" 2>/dev/null && { [ -z "$TS_PID" ] || kill -0 "$TS_PID" 2>/dev/null; }; do
  sleep 2 & wait $! || true
done
log "l'app ou Tailscale s'est arrêté : arrêt du module"
kill -TERM "$APP_PID" "$TS_PID" 2>/dev/null || true
exit 1
