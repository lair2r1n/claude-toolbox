// Un tour compté : instant (ms) et émissions estimées (g CO₂e).
export type Tour = { t: number; g: number }

export type Palier = 'fleur' | 'feuillue' | 'jaunit' | 'fanee' | 'dessechee'

// Grammes émis par jour, sous la clé AAAA-MM-JJ (heure locale).
export type Jours = Record<string, number>

export type Cumul = { grammes: number; pourcentBudget: number }

export type Etat = {
  grammes24h: number
  pourcentBudget: number
  // Part du plafond (dix fois le budget du jour) : le chiffre affiché à côté de la plante.
  pourcentPlafond: number
  palier: Palier
  mois: Cumul
  annee: Cumul
}

// Un mois de l'année en cours, et le cumul de l'année à sa fin.
export type MoisBilan = Cumul & { cle: string; libelle: string; cumulGrammes: number; cumulPourcentAnnee: number }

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
