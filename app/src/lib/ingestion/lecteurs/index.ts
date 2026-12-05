// Les lecteurs connus, du plus précis au plus général. Un format inconnu va dans « À vérifier ».
import type { Contenu, Lecteur } from '../types'
import { bnBancaire } from './bn-bancaire'
import { bnMastercard } from './bn-mastercard'
import { rbcCheques } from './rbc-cheques'
import { rbcVisa } from './rbc-visa'
import { tableur } from './tableur'

export const LECTEURS: Lecteur[] = [bnMastercard, bnBancaire, rbcCheques, rbcVisa, tableur]

export const reconnaitre = (c: Contenu): Lecteur | null => LECTEURS.find((l) => l.reconnait(c)) ?? null
