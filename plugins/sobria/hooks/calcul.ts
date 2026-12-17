// Calcul pur : tokens d'un tour → énergie (Wh), puis CO₂e et eau, en trois hypothèses
// (basse, centrale, haute), et part du budget numérique sur 24 h glissantes.
// Sources et hypothèses : METHODE.md.

import type { Bilan, Cumul, Etat, Fourchette, Jours, MoisBilan, Palier, Scenario, Tour } from '../types'

export const SCENARIOS: readonly Scenario[] = ['bas', 'centre', 'haut']

// Budget : 2 t CO₂e/an/personne (Accord de Paris, repère ADEME) × 4,4 % pour le numérique
// (ADEME-Arcep, janvier 2025) ÷ 218 jours (forfait jours, art. L3121-64 du Code du travail).
export const BUDGET_ANNUEL_G = 2_000_000
export const PART_NUMERIQUE = 0.044
export const JOURS_OUVRES = 218
export const BUDGET_NUMERIQUE_ANNUEL_G = BUDGET_ANNUEL_G * PART_NUMERIQUE
export const BUDGET_NUMERIQUE_MOIS_G = BUDGET_NUMERIQUE_ANNUEL_G / 12
export const BUDGET_JOUR_G = BUDGET_NUMERIQUE_ANNUEL_G / JOURS_OUVRES

// Énergie d'un token de sortie d'un modèle de la taille de Sonnet, surcoût du data center compris (Wh).
// bas : Epoch AI (2025), 0,3 Wh pour une requête de 500 tokens de sortie.
// haut : Jegham et al. (2025), Claude 3.7 Sonnet : 2,989 Wh pour 1 000 tokens d'entrée et 1 000 de sortie,
// 5,671 Wh pour 10 000 et 1 500 ; ces deux mesures donnent 2,85 mWh par token de sortie.
// centre : moyenne géométrique des deux.
export const WH_PAR_TOKEN_SORTIE: Fourchette = { bas: 0.0006, centre: 0.0013, haut: 0.0028 }

// Poids d'un token d'entrée par rapport à un token de sortie.
// bas : Jegham et al., les deux mesures ci-dessus donnent 0,05. centre : grille tarifaire Claude (1/5).
// haut : Epoch AI, 10 000 tokens d'entrée ajoutent ≈ 2,1 Wh à une requête de 0,3 Wh (0,35).
export const POIDS_ENTREE: Fourchette = { bas: 0.05, centre: 0.2, haut: 0.35 }
// L'écriture du cache refait le calcul de l'entrée et le stocke : 1,25 × l'entrée (grille tarifaire).
const POIDS_CACHE_ECRIT_PAR_ENTREE = 1.25
// La lecture du cache ne refait pas ce calcul. Aucune source ne chiffre son énergie : on suit la grille
// tarifaire (0,1 × l'entrée) dans les trois hypothèses.
const POIDS_CACHE_LU_PAR_ENTREE = 0.1
export const POIDS_CACHE_LU: Fourchette = { bas: 0.005, centre: 0.02, haut: 0.035 }

// Intensité carbone de l'électricité (g CO₂e par Wh).
// bas : Google 2024, parc entier, électricité verte achetée comprise (0,03 g pour 0,24 Wh).
// centre : Jegham et al., régions AWS d'inférence (Electricity Maps), 0,287 kg/kWh.
// haut : Ember, moyenne des États-Unis 2024, 384 g/kWh.
export const G_CO2_PAR_WH: Fourchette = { bas: 0.125, centre: 0.287, haut: 0.384 }
// Fabrication du matériel : 11 % des émissions dans l'ACV de Mistral Large 2.
export const FABRICATION = 1.11

// Eau consommée (L par Wh).
// bas : AWS 2024, sur site seulement, 0,15 L/kWh. centre : Google 2024, parc entier (0,26 mL pour 0,24 Wh).
// haut : Jegham et al., AWS, sur site (0,18) et production de l'électricité (5,11 L/kWh).
export const L_EAU_PAR_WH: Fourchette = { bas: 0.00015, centre: 0.0011, haut: 0.00529 }

// Taille relative des modèles, d'après le rapport de leurs prix ; Sonnet = 1.
export function facteurModele(modele: string): number {
  const m = modele.toLowerCase()
  if (m.includes('opus')) return 5 / 3
  if (m.includes('haiku')) return 1 / 3
  return 1
}

export type UsageTour = {
  input_tokens: number
  output_tokens: number
  cache_read_input_tokens: number
  cache_creation_input_tokens: number
  model: string
}

export function fourchette(f: (s: Scenario) => number): Fourchette {
  return { bas: f('bas'), centre: f('centre'), haut: f('haut') }
}

export const ZERO: Fourchette = { bas: 0, centre: 0, haut: 0 }

export function somme(a: Fourchette, b: Fourchette): Fourchette {
  return fourchette(s => a[s] + b[s])
}

export function whTour(u: UsageTour): Fourchette {
  return fourchette(s => {
    const equivalentSortie = u.output_tokens
      + POIDS_ENTREE[s] * u.input_tokens
      + POIDS_ENTREE[s] * POIDS_CACHE_ECRIT_PAR_ENTREE * u.cache_creation_input_tokens
      + POIDS_ENTREE[s] * POIDS_CACHE_LU_PAR_ENTREE * u.cache_read_input_tokens
    return equivalentSortie * WH_PAR_TOKEN_SORTIE[s] * facteurModele(u.model)
  })
}

export function grammesPour(wh: Fourchette): Fourchette {
  return fourchette(s => wh[s] * G_CO2_PAR_WH[s] * FABRICATION)
}

export function litresPour(wh: Fourchette): Fourchette {
  return fourchette(s => wh[s] * L_EAU_PAR_WH[s])
}

// Jusqu'à la 0.7, le mod gardait des grammes calculés avec l'ACV de Mistral (2,85 mg par token
// de sortie équivalent, lecture du cache à 0,02). Faute des tokens d'origine, on revient aux tokens
// équivalents ; comme la lecture du cache en fait l'essentiel dans Claude Code, on les corrige du
// rapport entre le poids du cache de chaque hypothèse et l'ancien. C'est une approximation.
const ANCIEN_G_PAR_TOKEN = 1.14 / 400
const ANCIEN_POIDS_CACHE_LU = 0.02

export function whDepuisAncien(g: number): Fourchette {
  return fourchette(s => (g / ANCIEN_G_PAR_TOKEN) * (POIDS_CACHE_LU[s] / ANCIEN_POIDS_CACHE_LU) * WH_PAR_TOKEN_SORTIE[s])
}

export const FENETRE_MS = 24 * 60 * 60 * 1000

// Ne garde que les tours des dernières 24 h.
export function elaguer(tours: readonly Tour[], maintenant: number): Tour[] {
  return tours.filter(t => maintenant - t.t < FENETRE_MS)
}

// Plafond de la plante : dix fois le budget numérique du jour. Elle est desséchée au-delà.
export const PLAFOND_JOUR_G = BUDGET_JOUR_G * 10

// Seuils en part du plafond, par quarts.
const PALIERS: readonly [number, Palier][] = [
  [25, 'fleur'], [50, 'feuillue'], [75, 'jaunit'], [100, 'fanee'],
]

export function palierPour(pourcent: number): Palier {
  for (const [seuil, palier] of PALIERS) if (pourcent <= seuil) return palier
  return 'dessechee'
}

function deuxChiffres(n: number): string {
  return String(n).padStart(2, '0')
}

// AAAA-MM-JJ en heure locale.
export function cleJour(t: number): string {
  const d = new Date(t)
  return `${d.getFullYear()}-${deuxChiffres(d.getMonth() + 1)}-${deuxChiffres(d.getDate())}`
}

// Ajoute l'énergie d'un tour au cumul de son jour ; ne garde que l'année en cours et la précédente.
export function ajouterJour(jours: Jours, t: number, wh: Fourchette): Jours {
  const cle = cleJour(t)
  const anneeMin = new Date(t).getFullYear() - 1
  const suivant: Jours = {}
  for (const [k, v] of Object.entries(jours)) if (Number(k.slice(0, 4)) >= anneeMin) suivant[k] = v
  suivant[cle] = somme(suivant[cle] ?? ZERO, wh)
  return suivant
}

// Reconstitue les cumuls par jour à partir des tours, quand le cumul n'existe pas encore.
export function joursDepuisTours(tours: readonly Tour[]): Jours {
  return tours.reduce<Jours>((j, t) => ajouterJour(j, t.t, t.wh), {})
}

function pourcents(grammes: Fourchette, budget: number): Fourchette {
  return fourchette(s => Math.round((grammes[s] / budget) * 100))
}

function cumulDe(wh: Fourchette, budget: number): Cumul {
  const grammes = grammesPour(wh)
  return { grammes, litres: litresPour(wh), pourcentBudget: pourcents(grammes, budget) }
}

function whPrefixe(jours: Jours, prefixe: string): Fourchette {
  return Object.entries(jours).reduce((s, [k, v]) => (k.startsWith(prefixe) ? somme(s, v) : s), ZERO)
}

export function etatPour(tours: readonly Tour[], jours: Jours, maintenant: number): Etat {
  const wh24h = elaguer(tours, maintenant).reduce((s, t) => somme(s, t.wh), ZERO)
  const jour = cumulDe(wh24h, BUDGET_JOUR_G)
  // La plante suit l'hypothèse centrale.
  const pourcentPlafond = Math.round((jour.grammes.centre / PLAFOND_JOUR_G) * 100)
  const aujourdhui = cleJour(maintenant)
  return {
    jour,
    pourcentPlafond,
    palier: palierPour(pourcentPlafond),
    // Mois et année civils en cours, rapportés au budget numérique du mois (1/12) et de l'année.
    mois: cumulDe(whPrefixe(jours, aujourdhui.slice(0, 7)), BUDGET_NUMERIQUE_MOIS_G),
    annee: cumulDe(whPrefixe(jours, aujourdhui.slice(0, 4)), BUDGET_NUMERIQUE_ANNUEL_G),
  }
}

const NOMS_MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']

// Le détail de l'année civile en cours, mois par mois jusqu'au mois en cours, avec le cumul
// de l'année à la fin de chaque mois ; l'année précédente en un total, si elle a des jours.
export function bilanAnnee(jours: Jours, maintenant: number): Bilan {
  const aujourdhui = cleJour(maintenant)
  const annee = Number(aujourdhui.slice(0, 4))
  const moisEnCours = Number(aujourdhui.slice(5, 7))
  const mois: MoisBilan[] = []
  let cumulWh = ZERO
  for (let m = 1; m <= moisEnCours; m++) {
    const prefixe = `${annee}-${deuxChiffres(m)}`
    const wh = whPrefixe(jours, prefixe)
    cumulWh = somme(cumulWh, wh)
    const cumulGrammes = grammesPour(cumulWh)
    mois.push({
      cle: prefixe,
      libelle: NOMS_MOIS[m - 1] ?? prefixe,
      ...cumulDe(wh, BUDGET_NUMERIQUE_MOIS_G),
      cumulGrammes,
      cumulPourcentAnnee: pourcents(cumulGrammes, BUDGET_NUMERIQUE_ANNUEL_G),
    })
  }
  const precedente = String(annee - 1)
  const aDesJours = Object.keys(jours).some(k => k.startsWith(precedente))
  return {
    annee,
    mois,
    total: cumulDe(whPrefixe(jours, String(annee)), BUDGET_NUMERIQUE_ANNUEL_G),
    anneePrecedente: aDesJours ? { annee: annee - 1, ...cumulDe(whPrefixe(jours, precedente), BUDGET_NUMERIQUE_ANNUEL_G) } : null,
  }
}

const ESPACE_FINE = ' '

function virgule(n: number, decimales: number): string {
  return n.toFixed(decimales).replace('.', ',')
}

// 38 g · 1,2 kg · 1,5 t
export function formatGrammes(g: number): string {
  if (g < 1000) return `${Math.round(g)}${ESPACE_FINE}g`
  if (g < 1_000_000) return `${virgule(g / 1000, 1)}${ESPACE_FINE}kg`
  return `${virgule(g / 1_000_000, 1)}${ESPACE_FINE}t`
}

// 450 mL · 4,5 L · 107 L · 1,2 m³
export function formatLitres(l: number): string {
  if (l < 1) return `${Math.round(l * 1000)}${ESPACE_FINE}mL`
  if (l < 10) return `${virgule(l, 1)}${ESPACE_FINE}L`
  if (l < 1000) return `${Math.round(l)}${ESPACE_FINE}L`
  return `${virgule(l / 1000, 1)}${ESPACE_FINE}m³`
}

// « 0,2 – 3,1 kg » : les bornes basse et haute.
export function formatEcart(f: Fourchette, format: (n: number) => string): string {
  return `${format(f.bas)} – ${format(f.haut)}`
}

// « 350 % (35 – 2 000 %) »
export function formatPourcents(f: Fourchette): string {
  return `${entier(f.centre)} % (${entier(f.bas)} – ${entier(f.haut)} %)`
}

export function entier(n: number): string {
  return Math.round(n).toLocaleString('fr-FR').replace(/\s/g, ESPACE_FINE)
}
