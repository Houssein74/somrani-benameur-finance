// « À faire une fois » : les réglages que seule la famille peut faire, chacun avec son état réel, lu dans la base.
// Rien n'est coché à la main : une étape est faite quand la donnée est là.
import { eq, sql } from 'drizzle-orm'
import type { BD } from './db'
import * as s from './db/schema'
import { lireCle } from './ia/cle'
import { lireCleCours } from './documents/cours'
import { gardesALire } from './documents/pieces'
import { lieuxAAttribuer } from './documents/factures'
import { rapportAirbnb, tauxMarginal } from './chalet-impot'
import { construireBase } from './simulateur/base'
import { etatMiseEnRoute } from './mise-en-route'
import { aRevoir } from './parametres-annuels'
import { lirePlan } from './aujourdhui/sources-plan'
import { dateCourte } from './format'

export type Etape = { cle: string; titre: string; fait: boolean; etat: string; pourquoi: string; lien: string; action: string }

export function etapesAFaire(t: BD): Etape[] {
  const cle = lireCle() != null
  const pieces = gardesALire(t, 'pieces').length
  const positions = gardesALire(t, 'positions').length
  const lieux = lieuxAAttribuer(t).length
  const chalet = t.select().from(s.bien).where(eq(s.bien.id, 'chalet')).get()
  const usage = chalet?.usageLocatifPct ?? 0
  const taux = tauxMarginal(t)
  const airbnb = rapportAirbnb(t)
  const cours = lireCleCours() != null
  const b = construireBase(t)
  const mer = etatMiseEnRoute(t, b)
  const budgets = t.select({ n: sql<number>`count(*)` }).from(s.budget).get()?.n ?? 0
  const revoir = aRevoir(t).length
  const biens = t.select().from(s.bien).where(eq(s.bien.actif, true)).all()
  const sansValeur = biens.filter((x) => !t.select().from(s.evaluation).where(eq(s.evaluation.bienId, x.id)).get()).map((x) => x.nom)
  const plan = lirePlan(t)
  const pluriel = (n: number, un: string, plusieurs: string) => `${n} ${n > 1 ? plusieurs : un}`
  return [
    { cle: 'claude', titre: 'Entrer la clé Claude', fait: cle, etat: cle ? 'Clé enregistrée.' : 'Aucune clé : relevés lus sans Claude, documents non lus.', pourquoi: 'Lire les relevés et les documents, classer les marchands.', lien: '/reglages/claude', action: 'Entrer la clé' },
    { cle: 'gardes', titre: 'Lire les documents gardés', fait: pieces + positions === 0, etat: pieces + positions === 0 ? 'Tous lus.' : `${pluriel(pieces, 'document', 'documents')} et ${pluriel(positions, 'relevé de placement', 'relevés de placement')} pas encore lus.`, pourquoi: 'Factures, polices, comptes de taxes et positions des placements. Ils se lisent seuls au démarrage avec une clé ; sinon, ici.', lien: '/transactions/factures', action: 'Lire les documents gardés' },
    { cle: 'lieux', titre: 'Relier chaque adresse à un bien', fait: lieux === 0, etat: lieux === 0 ? 'Rien à relier.' : `${pluriel(lieux, 'lieu', 'lieux')} à relier, une seule fois chacun.`, pourquoi: 'Une facture ou une police va au chalet, au duplex ou à la famille ; l’adresse n’est jamais gardée.', lien: '/transactions/factures', action: 'Relier' },
    { cle: 'usage', titre: 'Régler l’usage locatif du chalet', fait: usage > 0, etat: usage > 0 ? `${usage} % de l’année en location.` : 'Pas encore réglé : l’impôt du chalet ne peut pas être estimé.', pourquoi: 'La part des frais du chalet que vous déduisez. À confirmer avec votre fiscaliste.', lien: '/analyses/immeubles?bien=chalet#impot', action: 'Régler' },
    { cle: 'taux', titre: 'Entrer votre taux marginal d’impôt', fait: taux != null, etat: taux != null ? `${String(taux).replace('.', ',')} %.` : 'Pas encore entré.', pourquoi: 'Pour estimer l’impôt du chalet. Il figure sur votre avis de cotisation, ou demandez-le à votre fiscaliste.', lien: '/analyses/immeubles?bien=chalet#impot', action: 'Entrer' },
    { cle: 'airbnb', titre: 'Ajouter le rapport des transactions d’Airbnb', fait: airbnb != null, etat: airbnb ? `Ajouté le ${airbnb.importeLe}, ${pluriel(airbnb.lignes.length, 'réservation', 'réservations')}.` : 'Pas encore ajouté : les frais Airbnb manquent, et les revenus du chalet sont nets.', pourquoi: 'Airbnb verse net de ses frais. Son rapport CSV les reconstitue.', lien: '/analyses/immeubles?bien=chalet#impot', action: 'Ajouter le rapport' },
    { cle: 'cours', titre: 'Entrer la clé Twelve Data', fait: cours, etat: cours ? 'Clé enregistrée : cours chaque soir de semaine.' : 'Sans clé : les placements restent à la valeur du dernier relevé.', pourquoi: 'Les cours de clôture de vos titres, gratuits jusqu’à 800 appels par jour.', lien: '/patrimoine/placements', action: 'Entrer la clé' },
    { cle: 'mise-en-route', titre: `Terminer la mise en route (${mer.faites} sur ${mer.total})`, fait: !!b && mer.faites === mer.total, etat: !b ? 'Pas encore de relevés.' : mer.faites === mer.total ? 'Les six étapes sont faites.' : `Prochaine étape : ${mer.etapes.find((e) => !e.fait)!.titre}.`, pourquoi: 'Naissances, paies, rentes, dettes, études, ce qui s’en vient : l’app propose ce qu’elle a trouvé, vous confirmez. Sans cela, la projection n’est pas juste.', lien: '/reglages/mise-en-route', action: 'Continuer' },
    { cle: 'budgets', titre: 'Fixer vos budgets', fait: budgets > 0, etat: budgets > 0 ? `${pluriel(budgets, 'budget', 'budgets')}.` : 'Aucun budget.', pourquoi: 'Le scénario « Vos mesures » du simulateur les prend.', lien: '/analyses/budget#proposer', action: 'Fixer' },
    { cle: 'valeurs', titre: 'Donner la valeur de chaque bien', fait: sansValeur.length === 0, etat: sansValeur.length === 0 ? 'Chaque bien a sa valeur.' : `Sans valeur : ${sansValeur.join(', ')}.`, pourquoi: 'La valeur nette et la vente du chalet dans le simulateur.', lien: '/patrimoine/valeur-nette', action: 'Entrer' },
    { cle: 'parametres', titre: 'Revoir les paramètres annuels', fait: revoir === 0, etat: revoir === 0 ? 'À jour.' : `${pluriel(revoir, 'paramètre', 'paramètres')} à revoir pour la nouvelle année.`, pourquoi: 'Plafonds CELI et REER, SCEE, seuil de la PSV.', lien: '/reglages/parametres', action: 'Revoir' },
    { cle: 'plan', titre: 'Figer le plan', fait: plan != null, etat: plan ? `Figé le ${dateCourte(plan.figeLe)}, scénario « ${plan.nom} ».` : 'Pas encore figé : aucun mois n’est suivi.', pourquoi: 'Une cible par mois, saisons comprises, à laquelle chaque mois clos et complet est comparé.', lien: '/analyses/plan', action: 'Figer' },
  ]
}
