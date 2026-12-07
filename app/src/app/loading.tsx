// Écran de chargement commun (audit UI, lot 1) : la forme de la page s'affiche dès le toucher, puis les chiffres.
export default function Chargement() {
  return (
    <div className="b-chargement" role="status" aria-label="Chargement de l’écran">
      <div className="b-skel" style={{ width: 96, height: 14, marginTop: 14 }} />
      <div className="b-skel" style={{ width: '72%', height: 30, margin: '22px 0 10px' }} />
      <div className="b-skel" style={{ width: '48%', height: 16, marginBottom: 24 }} />
      <div className="b-chargement-cartes">
        {[0, 1, 2].map((i) => (
          <div key={i} className="b-card b-chargement-carte">
            <div className="b-skel" style={{ width: '40%', height: 12 }} />
            <div className="b-skel" style={{ width: '85%', height: 18 }} />
            <div className="b-skel" style={{ width: '60%', height: 14 }} />
          </div>
        ))}
      </div>
      <span className="b-sr">Chargement…</span>
    </div>
  )
}
