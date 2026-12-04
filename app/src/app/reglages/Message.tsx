export function Message({ ok, erreur }: { ok?: string; erreur?: string }) {
  if (erreur) return <p className="err-msg" role="alert">{erreur}</p>
  if (ok) return <p className="ok-msg" role="status">{ok}</p>
  return null
}
