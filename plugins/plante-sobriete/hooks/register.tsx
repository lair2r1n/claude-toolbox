import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Bilan, Cumul, Etat, Fourchette, Jours, Tour } from '../types'
import {
  BUDGET_JOUR_G, BUDGET_NUMERIQUE_ANNUEL_G, BUDGET_NUMERIQUE_MOIS_G, PLAFOND_JOUR_G, ajouterJour, bilanAnnee, elaguer, entier,
  etatPour, formatEcart, formatGrammes, formatLitres, formatPourcents, joursDepuisTours, whDepuisAncien, whTour,
} from './calcul'
import { COULEURS, LIBELLES, jaugeTexte, plantSvg } from './dessin'

const etat = atom({ plugin: 'plante-sobriete', key: 'etat' } as const, null)
// Détail mois par mois de l'année en cours, lu par le panneau.
const bilan = atom({ plugin: 'plante-sobriete', key: 'bilan' } as const, null)

const PANNEAU = 'plante-sobriete-bilan'
const TITRE = 'Sobriété IA'

// Toutes sessions confondues : $.store est commun aux sessions.
// Tours des dernières 24 h, pour la plante ; énergie par jour, pour le mois et l'année.
const CLE_TOURS = 'toursWh'
const CLE_JOURS = 'joursWh'
// Les grammes des versions jusqu'à la 0.7, lus une fois pour la conversion et jamais effacés.
const ANCIENNE_CLE_TOURS = 'tours'
const ANCIENNE_CLE_JOURS = 'jours'

// Les tours sortent de la fenêtre avec le temps : la plante reverdit sans nouveau tour.
const PERIODE_MS = 60_000

function estFourchette(v: unknown): v is Fourchette {
  return v !== null && typeof v === 'object' && ['bas', 'centre', 'haut'].every(s => typeof (v as Record<string, unknown>)[s] === 'number')
}

async function lireTours($: EngineInterface): Promise<Tour[]> {
  const brut = await $.store.get(CLE_TOURS)
  if (Array.isArray(brut)) return (brut as unknown[]).filter((t): t is Tour => estFourchette((t as Tour | null)?.wh))
  const ancien = await $.store.get(ANCIENNE_CLE_TOURS)
  if (!Array.isArray(ancien)) return []
  return (ancien as { t?: unknown; g?: unknown }[])
    .filter(t => typeof t.t === 'number' && typeof t.g === 'number')
    .map(t => ({ t: t.t as number, wh: whDepuisAncien(t.g as number) }))
}

async function lireJours($: EngineInterface, tours: readonly Tour[]): Promise<Jours> {
  const brut = await $.store.get(CLE_JOURS)
  if (brut !== null && typeof brut === 'object' && !Array.isArray(brut)) return brut as Jours
  const ancien = await $.store.get(ANCIENNE_CLE_JOURS)
  if (ancien !== null && typeof ancien === 'object' && !Array.isArray(ancien)) {
    const jours: Jours = {}
    for (const [k, g] of Object.entries(ancien as Record<string, unknown>)) if (typeof g === 'number') jours[k] = whDepuisAncien(g)
    return jours
  }
  return joursDepuisTours(tours)
}

function memesChiffres(a: Fourchette, b: Fourchette): boolean {
  return a.bas === b.bas && a.centre === b.centre && a.haut === b.haut
}

async function rafraichir($: EngineInterface) {
  const tours = await lireTours($)
  const jours = await lireJours($, tours)
  const maintenant = await $.clock.now()
  const suivant = etatPour(tours, jours, maintenant)
  const detail = bilanAnnee(jours, maintenant)
  // Ne redessine que si un chiffre arrondi a bougé.
  await update($, bilan, avant => (estBilan(avant) && signature(avant) === signature(detail) ? avant : detail))
  await update($, etat, avant =>
    estComplet(avant) && avant.pourcentPlafond === suivant.pourcentPlafond && avant.palier === suivant.palier
      && memesChiffres(avant.jour.pourcentBudget, suivant.jour.pourcentBudget)
      && memesChiffres(avant.mois.pourcentBudget, suivant.mois.pourcentBudget)
      && memesChiffres(avant.annee.pourcentBudget, suivant.annee.pourcentBudget)
      ? avant
      : suivant,
  )
}

function signature(b: Bilan): string {
  const c = (x: Cumul) => [x.pourcentBudget, Math.round(x.grammes.centre)]
  return JSON.stringify([b.annee, c(b.total), b.anneePrecedente ? c(b.anneePrecedente) : null, b.mois.map(c)])
}

async function ouvrirPanneau($: EngineInterface) {
  return $.ui.open({ id: PANNEAU, title: TITRE, columns: 64 })
}

const kg = (f: Fourchette) => formatGrammes(f.centre)
const ecartKg = (f: Fourchette) => formatEcart(f, formatGrammes)

// Le détail en texte, pour une surface qui ne place pas de panneau.
function bilanTexte(b: Bilan): string {
  const lignes = b.mois.map(m => `${m.libelle} : ${kg(m.grammes)} CO₂e (${ecartKg(m.grammes)}), ${formatLitres(m.litres.centre)} d'eau, `
    + `${formatPourcents(m.pourcentBudget)} du mois ; cumul ${kg(m.cumulGrammes)}, ${formatPourcents(m.cumulPourcentAnnee)} de l'année`)
  lignes.push(`Total ${b.annee} : ${kg(b.total.grammes)} CO₂e (${ecartKg(b.total.grammes)}), ${formatPourcents(b.total.pourcentBudget)} du budget de l'année`)
  if (b.anneePrecedente !== null) lignes.push(`Total ${b.anneePrecedente.annee} : ${kg(b.anneePrecedente.grammes)} CO₂e, ${formatPourcents(b.anneePrecedente.pourcentBudget)}`)
  return lignes.join('\n')
}

// $.state survit au rechargement du mod : un état écrit par une version précédente peut
// avoir une autre forme (des nombres là où il y a maintenant des fourchettes). On le tient pour absent.
function estComplet(s: Etat | null): s is Etat {
  return s !== null && typeof s.pourcentPlafond === 'number'
    && [s.jour, s.mois, s.annee].every(c => typeof c === 'object' && c !== null && estFourchette(c.grammes) && estFourchette(c.pourcentBudget))
}

function estBilan(b: Bilan | null): b is Bilan {
  return b !== null && typeof b === 'object' && estFourchette(b.total?.grammes) && Array.isArray(b.mois) && b.mois.every(m => estFourchette(m.cumulGrammes))
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'sobriete', description: 'Ouvre le détail de la consommation de l\'IA, mois par mois et cumul de l\'année' })
      // Sans la commande, la plante doit continuer de vivre.
      .catch(() => undefined)
    await rafraichir($)
    $.clock.every(PERIODE_MS, () => rafraichir($))

    return next(e)
  })

  // Tours des sous-agents compris : ils consomment autant que la session principale.
  on('turn.complete', async ($, e, next) => {
    const fin = await next(e)
    if (e.usage !== undefined) {
      const maintenant = await $.clock.now()
      const wh = whTour(e.usage)
      const anciens = await lireTours($)
      const jours = await lireJours($, anciens)
      const tours = elaguer(anciens, maintenant)
      tours.push({ t: maintenant, wh })
      await $.store.set(CLE_TOURS, tours)
      await $.store.set(CLE_JOURS, ajouterJour(jours, maintenant, wh))
    }
    await rafraichir($)

    return fin
  })

  on('command.run', { command: 'sobriete' }, async $ => {
    const { isPlaced } = await ouvrirPanneau($)
    if (isPlaced) return { text: 'Panneau Sobriété IA ouvert.' }
    const b = await read($, bilan)
    return { text: !estBilan(b) ? 'Pas encore de consommation enregistrée.' : bilanTexte(b) }
  })

  on('ui.render', { component: 'Pane', requestId: PANNEAU }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const b = await read($, bilan)
    if (!estBilan(b)) return <Text dimColor>Pas encore de consommation enregistrée.</Text>
    const colonnes = [11, 9, 16, 8, 8, 9]
    const ligne = (cellules: string[]) => cellules.map((c, i) => (i === 0 ? c.padEnd(colonnes[i] ?? 0) : c.padStart(colonnes[i] ?? 0))).join('')
    const pct = (f: Fourchette) => `${entier(f.centre)} %`
    const total = (titre: string, c: Cumul) => ligne([titre, kg(c.grammes), ecartKg(c.grammes), formatLitres(c.litres.centre), '', pct(c.pourcentBudget)])
    return (
      <Box flexDirection="column">
        <Text bold>{`Consommation de l'IA en ${b.annee}`}</Text>
        <Text dimColor>{`Budget numérique : ${formatGrammes(BUDGET_NUMERIQUE_MOIS_G)} par mois, ${formatGrammes(BUDGET_NUMERIQUE_ANNUEL_G)} par an`}</Text>
        <Text> </Text>
        <Text dimColor>{ligne(['Mois', 'CO₂e', 'fourchette', 'Eau', 'Mois', 'Année'])}</Text>
        {b.mois.map(m => (
          <Text key={m.cle} dimColor={m.grammes.centre === 0}>
            {ligne([m.libelle, kg(m.grammes), m.grammes.centre === 0 ? '' : ecartKg(m.grammes), formatLitres(m.litres.centre), pct(m.pourcentBudget), pct(m.cumulPourcentAnnee)])}
          </Text>
        ))}
        <Text dimColor>{'─'.repeat(colonnes.reduce((a, c) => a + c, 0))}</Text>
        <Text bold>{total(`Total ${b.annee}`, b.total)}</Text>
        <Text dimColor>{`  soit ${formatPourcents(b.total.pourcentBudget)} du budget de l'année`}</Text>
        {b.anneePrecedente !== null && <Text dimColor>{total(`Total ${b.anneePrecedente.annee}`, b.anneePrecedente)}</Text>}
        <Text> </Text>
        <Text dimColor>Chiffres en hypothèse centrale ; la fourchette va de la combinaison des hypothèses basses à celle des hautes (METHODE.md). « Mois » : part du budget du mois. « Année » : cumul depuis le 1er janvier, rapporté au budget de l'année. Remise à zéro le 1er de chaque mois et le 1er janvier.</Text>
      </Box>
    )
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const dessous = await next(e)
    if (e.props.hasSurvey) return dessous
    const s = await read($, etat)
    if (!estComplet(s)) return dessous

    const elements = $.ui.resolve(e)
    const { Box, Button, Text } = elements
    // Le terminal connaît l'élément Svg mais n'en dessine rien : il garde la version texte.
    const Svg = e.surface !== 'terminal' && 'Svg' in elements ? elements.Svg : undefined
    const j = s.jour
    const infobulle = `Plante ${LIBELLES[s.palier]} : en 24 h, l'IA a émis environ ${kg(j.grammes)} CO₂e (entre ${ecartKg(j.grammes)}) `
      + `et consommé ${formatLitres(j.litres.centre)} d'eau (entre ${formatEcart(j.litres, formatLitres)}), `
      + `soit ${formatPourcents(j.pourcentBudget)} du budget numérique du jour (${formatGrammes(BUDGET_JOUR_G)}, Accord de Paris, ADEME-Arcep). `
      + `La plante se dessèche au-delà de dix fois ce budget (${formatGrammes(PLAFOND_JOUR_G)}) : ${s.pourcentPlafond} % atteint. `
      + `Ce mois-ci : ${kg(s.mois.grammes)}, ${formatPourcents(s.mois.pourcentBudget)} du budget du mois. `
      + `Cette année : ${kg(s.annee.grammes)}, ${formatPourcents(s.annee.pourcentBudget)} du budget de l'année. `
      + 'Hypothèse centrale, fourchette entre parenthèses ; sources dans METHODE.md.'
    const impact = `☁️ ${kg(j.grammes)} CO₂e · 💧 ${formatLitres(j.litres.centre)}`
    const cumuls = `mois ${entier(s.mois.pourcentBudget.centre)} % · année ${entier(s.annee.pourcentBudget.centre)} %`
    const pourcent = `${entier(j.pourcentBudget.centre)} %`

    // Une barre à elle, la plante calée à droite ; le séparateur la tient à l'écart
    // de la barre des tokens, que barre-tokens ajoute en dessous.
    return (
      <Box flexDirection="column">
        {dessous}
        <Box flexDirection="row" justifyContent="flex-end" alignItems="center" columnGap={1}>
          <Text dimColor>Sobriété IA</Text>
          {Svg
            ? (
                <Box flexDirection="row" columnGap={1} alignItems="center">
                  <Svg key="plante" {...plantSvg(s.palier, infobulle)} isInteractive alt={infobulle} />
                  <Text color={COULEURS[s.palier]} bold>{pourcent}</Text>
                  <Text>{impact}</Text>
                  <Text dimColor>{cumuls}</Text>
                </Box>
              )
            : (
                <Text>
                  <Text color={COULEURS[s.palier]}>{`${jaugeTexte(s.pourcentPlafond)} ${pourcent}`}</Text>
                  <Text dimColor>{` ${LIBELLES[s.palier]} · `}</Text>
                  <Text>{impact}</Text>
                  <Text dimColor>{` · ${cumuls}`}</Text>
                </Text>
              )}
          <Button key="plante-detail" label="Détail" variant="secondary" onPress={() => { void ouvrirPanneau($) }} />
        </Box>
        <Text dimColor wrap="truncate">{'─'.repeat(Math.max(20, e.props.bodyColumns))}</Text>
      </Box>
    )
  })
}
