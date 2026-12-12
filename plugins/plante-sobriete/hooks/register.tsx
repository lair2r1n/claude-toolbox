import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Bilan, Etat, Jours, Tour } from '../types'
import {
  BUDGET_JOUR_G, BUDGET_NUMERIQUE_ANNUEL_G, BUDGET_NUMERIQUE_MOIS_G, PLAFOND_JOUR_G, ajouterJour, bilanAnnee, elaguer, etatPour,
  formatGrammes, formatLitres, grammesTour, joursDepuisTours, litresPour,
} from './calcul'
import { COULEURS, LIBELLES, jaugeTexte, plantSvg } from './dessin'

const etat = atom({ plugin: 'plante-sobriete', key: 'etat' } as const, null)
// Détail mois par mois de l'année en cours, lu par le panneau.
const bilan = atom({ plugin: 'plante-sobriete', key: 'bilan' } as const, null)

const PANNEAU = 'plante-sobriete-bilan'
const TITRE = 'Sobriété IA'

// Toutes sessions confondues : $.store est commun aux sessions.
// Tours des dernières 24 h, pour la plante ; cumul par jour, pour le mois et l'année.
const CLE_TOURS = 'tours'
const CLE_JOURS = 'jours'

// Les tours sortent de la fenêtre avec le temps : la plante reverdit sans nouveau tour.
const PERIODE_MS = 60_000

async function lireTours($: EngineInterface): Promise<Tour[]> {
  const brut = await $.store.get(CLE_TOURS)
  return Array.isArray(brut) ? (brut as Tour[]) : []
}

// Avant la version qui cumulait par jour, seuls les tours existaient : on part d'eux.
async function lireJours($: EngineInterface, tours: readonly Tour[]): Promise<Jours> {
  const brut = await $.store.get(CLE_JOURS)
  return brut !== null && typeof brut === 'object' && !Array.isArray(brut) ? (brut as Jours) : joursDepuisTours(tours)
}

async function rafraichir($: EngineInterface) {
  const tours = await lireTours($)
  const jours = await lireJours($, tours)
  const maintenant = await $.clock.now()
  const suivant = etatPour(tours, jours, maintenant)
  const detail = bilanAnnee(jours, maintenant)
  // Ne redessine le panneau que si un chiffre arrondi a bougé.
  await update($, bilan, avant => (avant !== null && signature(avant) === signature(detail) ? avant : detail))
  await update($, etat, avant =>
    estComplet(avant) && avant.pourcentPlafond === suivant.pourcentPlafond
      && avant.pourcentBudget === suivant.pourcentBudget && avant.palier === suivant.palier
      && avant.mois.pourcentBudget === suivant.mois.pourcentBudget
      && avant.annee.pourcentBudget === suivant.annee.pourcentBudget
      ? avant
      : suivant,
  )
}

function signature(b: Bilan): string {
  return JSON.stringify([b.annee, b.total.pourcentBudget, Math.round(b.total.grammes), b.anneePrecedente?.pourcentBudget ?? null,
    b.mois.map(m => [m.pourcentBudget, Math.round(m.grammes)])])
}

async function ouvrirPanneau($: EngineInterface) {
  return $.ui.open({ id: PANNEAU, title: TITRE, columns: 56 })
}

// Le détail en texte, pour une surface qui ne place pas de panneau.
function bilanTexte(b: Bilan): string {
  const lignes = b.mois.map(m => `${m.libelle} : ${formatGrammes(m.grammes)} CO₂e, ${formatLitres(litresPour(m.grammes))}, ${m.pourcentBudget} % du mois ; cumul ${formatGrammes(m.cumulGrammes)}, ${m.cumulPourcentAnnee} % de l'année`)
  lignes.push(`Total ${b.annee} : ${formatGrammes(b.total.grammes)} CO₂e, ${b.total.pourcentBudget} % du budget de l'année`)
  if (b.anneePrecedente !== null) lignes.push(`Total ${b.anneePrecedente.annee} : ${formatGrammes(b.anneePrecedente.grammes)} CO₂e, ${b.anneePrecedente.pourcentBudget} %`)
  return lignes.join('\n')
}

// $.state survit au rechargement du mod : un état écrit par une version précédente peut
// manquer de champs (mois et année avant la 0.2, plafond avant la 0.3). On le tient pour absent.
function estComplet(s: Etat | null): s is Etat {
  return s !== null && typeof s.pourcentPlafond === 'number' && typeof s.mois === 'object' && s.mois !== null && typeof s.annee === 'object' && s.annee !== null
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
      const g = grammesTour(e.usage)
      const anciens = await lireTours($)
      const jours = await lireJours($, anciens)
      const tours = elaguer(anciens, maintenant)
      tours.push({ t: maintenant, g })
      await $.store.set(CLE_TOURS, tours)
      await $.store.set(CLE_JOURS, ajouterJour(jours, maintenant, g))
    }
    await rafraichir($)

    return fin
  })

  on('command.run', { command: 'sobriete' }, async $ => {
    const { isPlaced } = await ouvrirPanneau($)
    if (isPlaced) return { text: 'Panneau Sobriété IA ouvert.' }
    const b = await read($, bilan)
    return { text: b === null ? 'Pas encore de consommation enregistrée.' : bilanTexte(b) }
  })

  on('ui.render', { component: 'Pane', requestId: PANNEAU }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const b = await read($, bilan)
    if (b === null) return <Text dimColor>Pas encore de consommation enregistrée.</Text>
    const colonnes = [12, 9, 8, 7, 9, 7]
    const ligne = (cellules: string[]) => cellules.map((c, i) => (i === 0 ? c.padEnd(colonnes[i] ?? 0) : c.padStart(colonnes[i] ?? 0))).join('')
    return (
      <Box flexDirection="column">
        <Text bold>{`Consommation de l'IA en ${b.annee}`}</Text>
        <Text dimColor>{`Budget numérique : ${formatGrammes(BUDGET_NUMERIQUE_MOIS_G)} par mois, ${formatGrammes(BUDGET_NUMERIQUE_ANNUEL_G)} par an`}</Text>
        <Text> </Text>
        <Text dimColor>{ligne(['Mois', 'CO₂e', 'Eau', 'Mois', 'Cumul', 'Année'])}</Text>
        {b.mois.map(m => (
          <Text key={m.cle} dimColor={m.grammes === 0}>
            {ligne([m.libelle, formatGrammes(m.grammes), formatLitres(litresPour(m.grammes)), `${m.pourcentBudget} %`, formatGrammes(m.cumulGrammes), `${m.cumulPourcentAnnee} %`])}
          </Text>
        ))}
        <Text dimColor>{'─'.repeat(colonnes.reduce((a, c) => a + c, 0))}</Text>
        <Text bold>
          {ligne([`Total ${b.annee}`, formatGrammes(b.total.grammes), formatLitres(litresPour(b.total.grammes)), '', '', `${b.total.pourcentBudget} %`])}
        </Text>
        {b.anneePrecedente !== null && (
          <Text dimColor>
            {ligne([`Total ${b.anneePrecedente.annee}`, formatGrammes(b.anneePrecedente.grammes), formatLitres(litresPour(b.anneePrecedente.grammes)), '', '', `${b.anneePrecedente.pourcentBudget} %`])}
          </Text>
        )}
        <Text> </Text>
        <Text dimColor>« Mois » : part du budget du mois. « Cumul » et « Année » : depuis le 1er janvier, rapportés au budget de l'année. Remise à zéro le 1er de chaque mois et le 1er janvier.</Text>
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
    const infobulle = `Plante ${LIBELLES[s.palier]} : l'IA a émis environ ${formatGrammes(s.grammes24h)} CO₂e et consommé ${formatLitres(litresPour(s.grammes24h))} d'eau en 24 h, `
      + `soit ${s.pourcentBudget} % du budget numérique du jour (${formatGrammes(BUDGET_JOUR_G)}, Accord de Paris, ADEME-Arcep). `
      + `La plante se dessèche au-delà de dix fois ce budget (${formatGrammes(PLAFOND_JOUR_G)}) : ${s.pourcentPlafond} % atteint. `
      + `Ce mois-ci : ${formatGrammes(s.mois.grammes)} et ${formatLitres(litresPour(s.mois.grammes))} d'eau, ${s.mois.pourcentBudget} % du budget du mois (${formatGrammes(BUDGET_NUMERIQUE_MOIS_G)}). `
      + `Cette année : ${formatGrammes(s.annee.grammes)} et ${formatLitres(litresPour(s.annee.grammes))} d'eau, ${s.annee.pourcentBudget} % du budget de l'année (${formatGrammes(BUDGET_NUMERIQUE_ANNUEL_G)}). `
      + 'Facteurs : ACV Mistral Large 2 (CO₂e et eau).'
    const impact = `☁️ ${formatGrammes(s.grammes24h)} CO₂e · 💧 ${formatLitres(litresPour(s.grammes24h))}`
    const cumuls = `mois ${s.mois.pourcentBudget} % · année ${s.annee.pourcentBudget} %`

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
                  <Text color={COULEURS[s.palier]} bold>{`${s.pourcentBudget} %`}</Text>
                  <Text>{impact}</Text>
                  <Text dimColor>{cumuls}</Text>
                </Box>
              )
            : (
                <Text>
                  <Text color={COULEURS[s.palier]}>{`${jaugeTexte(s.pourcentPlafond)} ${s.pourcentBudget} %`}</Text>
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
