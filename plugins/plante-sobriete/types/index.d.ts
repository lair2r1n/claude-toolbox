// Les trois hypothèses du calcul : basse, centrale, haute (METHODE.md).
export type Scenario = 'bas' | 'centre' | 'haut'
export type Fourchette = Record<Scenario, number>

// Un tour compté : instant (ms) et énergie estimée (Wh) selon chaque hypothèse.
export type Tour = { t: number; wh: Fourchette }

export type Palier = 'fleur' | 'feuillue' | 'jaunit' | 'fanee' | 'dessechee'

// Énergie consommée par jour (Wh), sous la clé AAAA-MM-JJ (heure locale).
export type Jours = Record<string, Fourchette>

export type Cumul = { grammes: Fourchette; litres: Fourchette; pourcentBudget: Fourchette }

export type Etat = {
  // Les dernières 24 h, rapportées au budget numérique du jour.
  jour: Cumul
  // Part du plafond (dix fois le budget du jour), en hypothèse centrale : l'état de la plante.
  pourcentPlafond: number
  palier: Palier
  mois: Cumul
  annee: Cumul
}

// Un mois de l'année en cours, et le cumul de l'année à sa fin.
export type MoisBilan = Cumul & { cle: string; libelle: string; cumulGrammes: Fourchette; cumulPourcentAnnee: Fourchette }

export type Bilan = {
  annee: number
  mois: MoisBilan[]
  total: Cumul
  anneePrecedente: (Cumul & { annee: number }) | null
}

declare module 'claude-code' {
  interface PluginState {
    'plante-sobriete': {
      etat: Etat | null
      bilan: Bilan | null
    }
  }
}
