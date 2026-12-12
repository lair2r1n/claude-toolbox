import { expect, test } from 'claude-code/testing'

import {
  BUDGET_JOUR_G, BUDGET_NUMERIQUE_ANNUEL_G, BUDGET_NUMERIQUE_MOIS_G, FENETRE_MS, ZERO, ajouterJour, bilanAnnee, cleJour, etatPour,
  facteurModele, formatEcart, formatGrammes, formatLitres, formatPourcents, grammesPour, joursDepuisTours, litresPour, palierPour,
  whDepuisAncien, whTour,
} from '../hooks/calcul'
import { jaugeTexte } from '../hooks/dessin'
import type { Fourchette } from '../types'

const SONNET = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, model: 'claude-sonnet-5-5' }

// L'énergie qui donne g grammes de CO₂e en hypothèse centrale, pour fabriquer des données.
function whPourGrammes(g: number): Fourchette {
  const wh = g / grammesPour({ bas: 1, centre: 1, haut: 1 }).centre
  return { bas: wh, centre: wh, haut: wh }
}

test('budget numérique du jour : 2 t × 4,4 % ÷ 218 jours', () => {
  expect(Math.round(BUDGET_JOUR_G)).toBe(404)
})

test('énergie : les bornes reprennent Epoch AI et Jegham et al.', () => {
  // Epoch AI : 0,3 Wh pour 500 tokens de sortie.
  expect(whTour({ ...SONNET, output_tokens: 500 }).bas.toFixed(2)).toBe('0.30')
  // Jegham et al., Claude 3.7 Sonnet : 2,989 Wh (1 000 / 1 000) et 5,671 Wh (10 000 / 1 500), à 5 % près
  // avec l'énergie haute et le poids d'entrée bas.
  const jegham = (entree: number, sortie: number) => (sortie + 0.05 * entree) * 0.0028
  expect(Math.abs(jegham(1000, 1000) - 2.989) / 2.989 < 0.05).toBe(true)
  expect(Math.abs(jegham(10_000, 1500) - 5.671) / 5.671 < 0.05).toBe(true)
})

test('la fourchette est ordonnée, et la taille du modèle s\'applique', () => {
  const u = { ...SONNET, input_tokens: 2000, output_tokens: 1000, cache_read_input_tokens: 3_000_000, model: 'claude-opus-5-5' }
  const g = grammesPour(whTour(u))
  expect(g.bas < g.centre && g.centre < g.haut).toBe(true)
  expect(facteurModele('claude-haiku-5-5') < 1).toBe(true)
  // Le tour agentique type, ≈ 290 g dans l'ancien calcul : ≈ 42 g en hypothèse centrale.
  expect(Math.round(g.centre)).toBe(42)
  // La lecture du cache pèse cinquante fois moins qu'un token de sortie en hypothèse centrale.
  const cache = whTour({ ...SONNET, cache_read_input_tokens: 50 })
  const sortie = whTour({ ...SONNET, output_tokens: 1 })
  expect(cache.centre.toFixed(6)).toBe(sortie.centre.toFixed(6))
})

test('eau : de l\'énergie aux litres', () => {
  // Google 2024 : 0,26 mL pour 0,24 Wh.
  expect(Math.round(litresPour({ bas: 0.24, centre: 0.24, haut: 0.24 }).centre * 1e5) / 100).toBe(0.26)
})

test('conversion des grammes de l\'ancien calcul', () => {
  // 1,14 g = 400 tokens de sortie équivalents dans l'ancien calcul ; 400 × 1,3 mWh = 0,52 Wh.
  expect(whDepuisAncien(1.14).centre.toFixed(2)).toBe('0.52')
  // En bas, le cache pèse quatre fois moins que dans l'ancien calcul : 400 × 0,6 mWh ÷ 4.
  expect(whDepuisAncien(1.14).bas.toFixed(2)).toBe('0.06')
})

test('paliers en part du plafond', () => {
  expect([10, 25, 40, 60, 90, 100, 101].map(palierPour))
    .toEqual(['fleur', 'fleur', 'feuillue', 'jaunit', 'fanee', 'fanee', 'dessechee'])
})

test('24 h glissantes : les vieux tours sortent de la fenêtre', () => {
  const maintenant = FENETRE_MS * 3
  const recent = whPourGrammes(BUDGET_JOUR_G * 0.3)
  const tours = [{ t: maintenant - FENETRE_MS - 1, wh: whPourGrammes(1000) }, { t: maintenant - 1000, wh: recent }]
  const s = etatPour(tours, {}, maintenant)
  expect(s.jour.pourcentBudget.centre).toBe(30)
  expect(s.pourcentPlafond).toBe(3)
  expect(s.palier).toBe('fleur')
})

test('mois et année civils : cumul par jour rapporté au budget numérique', () => {
  const maintenant = new Date(2026, 9, 28, 15).getTime()
  let jours = ajouterJour({}, new Date(2026, 9, 2).getTime(), whPourGrammes(BUDGET_NUMERIQUE_MOIS_G * 0.1))
  jours = ajouterJour(jours, maintenant, whPourGrammes(BUDGET_NUMERIQUE_MOIS_G * 0.15))
  jours = ajouterJour(jours, new Date(2026, 0, 5).getTime(), whPourGrammes(BUDGET_NUMERIQUE_ANNUEL_G * 0.05))
  jours = ajouterJour(jours, new Date(2025, 11, 31).getTime(), whPourGrammes(1_000_000))
  const s = etatPour([], jours, maintenant)
  expect(s.mois.pourcentBudget.centre).toBe(25)
  // 25 % d'un mois = 25/12 % de l'année, plus les 5 % de janvier ; décembre 2025 n'entre pas.
  expect(s.annee.pourcentBudget.centre).toBe(7)
  expect(cleJour(maintenant)).toBe('2026-10-28')
  // Les années de plus d'un an sont oubliées.
  expect(Object.keys(ajouterJour({ '2024-03-01': ZERO }, maintenant, ZERO))).toEqual(['2026-10-28'])
  const unWh = { bas: 1, centre: 1, haut: 1 }
  expect(joursDepuisTours([{ t: maintenant, wh: unWh }, { t: maintenant + 1, wh: unWh }])['2026-10-28']?.centre).toBe(2)
})

test('bilan : mois par mois jusqu\'au mois en cours, cumul de l\'année à la fin de chaque mois', () => {
  const maintenant = new Date(2026, 11, 12, 18).getTime()
  const mois = whPourGrammes(BUDGET_NUMERIQUE_MOIS_G)
  const fois = (k: number) => ({ bas: mois.bas * k, centre: mois.centre * k, haut: mois.haut * k })
  const jours = {
    '2025-12-30': whPourGrammes(5_000),
    '2026-10-28': fois(2),
    '2026-11-03': fois(1),
    '2026-11-30': fois(1),
    '2026-12-01': fois(0.5),
  }
  const b = bilanAnnee(jours, maintenant)
  expect(b.annee).toBe(2026)
  expect(b.mois.map(m => m.libelle)).toEqual(['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'])
  expect(b.mois.map(m => m.pourcentBudget.centre).slice(8)).toEqual([0, 200, 200, 50])
  // Fin novembre : 4 mois de budget sur 12 ; fin décembre : 4,5 sur 12.
  expect(b.mois[10]?.cumulPourcentAnnee.centre).toBe(33)
  expect(b.mois[11]?.cumulPourcentAnnee.centre).toBe(38)
  expect(b.total.pourcentBudget.centre).toBe(38)
  expect(b.anneePrecedente?.annee).toBe(2025)
  expect(Math.round(b.anneePrecedente?.grammes.centre ?? 0)).toBe(5000)
  // En mars, le bilan s'arrête à mars, et sans année précédente il n'y a pas de ligne.
  expect(bilanAnnee({ '2026-03-02': ZERO }, new Date(2026, 2, 5).getTime()).mois.length).toBe(3)
  expect(bilanAnnee({ '2026-03-02': ZERO }, new Date(2026, 2, 5).getTime()).anneePrecedente).toBe(null)
})

test('affichage', () => {
  expect(formatGrammes(38.4)).toBe('38 g')
  expect(formatGrammes(1250)).toBe('1,3 kg')
  expect(formatGrammes(1_500_000)).toBe('1,5 t')
  expect(formatLitres(0.26)).toBe('260 mL')
  expect(formatLitres(4.5)).toBe('4,5 L')
  expect(formatLitres(107.4)).toBe('107 L')
  expect(formatLitres(1250)).toBe('1,3 m³')
  expect(formatEcart({ bas: 200, centre: 900, haut: 3100 }, formatGrammes)).toBe('200 g – 3,1 kg')
  expect(formatPourcents({ bas: 35, centre: 350, haut: 2000 })).toBe('350 % (35 – 2 000 %)')
  expect(jaugeTexte(38)).toBe('▰▰▰▰▱▱▱▱▱▱')
  expect(jaugeTexte(250)).toBe('▰▰▰▰▰▰▰▰▰▰')
})

// Le moteur sous le mod pour les tests d'affichage : dessin vide, horloge et stockage fixes.
type CorpsDeTest = Extract<Parameters<typeof test>[1], (...args: never[]) => unknown>
function moteur(on: Parameters<CorpsDeTest>[1], maintenant: number, store: Record<string, unknown>) {
  on('ui.render', ($$, e) => {
    const { Box } = $$.ui.resolve(e)
    return h(Box, {}) as never
  })
  on('clock.now', () => ({ value: maintenant }) as never)
  on('clock.every', () => ({ value: undefined }) as never)
  on('command.register', () => ({ value: { command: 'sobriete' } }) as never)
  on('ui.open', () => ({ value: { isPlaced: true } }) as never)
  on('store.get', (_$, e) => ({ value: store[e.key] }) as never)
  on('session.start', () => ({ cwd: '/' }) as never)
}

const BANDEAU = { component: 'AbovePrompt', props: { hasSurvey: false, isWorking: false, maxRows: 10, bodyColumns: 120 } }

for (const surface of ['terminal', 'desktop'] as const) {
  test(`la plante se dessine sur ${surface}`, async ($, on) => {
    const maintenant = FENETRE_MS * 2
    moteur(on, maintenant, { toursWh: [{ t: maintenant - 1000, wh: whPourGrammes(BUDGET_JOUR_G * 5.68) }] })
    await $.session.start({ cwd: '/' } as never)
    const bandeau = await $.ui.mount({ plugin: 'plante-sobriete', surface, ...BANDEAU } as never)
    const arbre = JSON.stringify(await (bandeau as unknown as { drawn: () => Promise<unknown> }).drawn())
    expect(arbre.includes('568 %')).toBe(true)
    expect(arbre.includes('mois ')).toBe(true)
    expect(arbre.includes('☁️')).toBe(true)
    expect(arbre.includes('💧')).toBe(true)
    expect(arbre.includes('année ')).toBe(true)
    if (surface === 'terminal') expect(arbre.includes('jaunit')).toBe(true)
    expect((await bandeau.find({ type: 'Button', key: 'plante-detail' }))?.text).toBe('Détail')
  })

  test(`l'historique de l'ancien calcul est converti, et le panneau donne la fourchette sur ${surface}`, async ($, on) => {
    // Les grammes enregistrés par la 0.7 (ACV Mistral) : 1 687 kg en novembre, 577 kg en décembre.
    moteur(on, new Date(2026, 11, 12, 18).getTime(), { jours: { '2026-11-15': 1_687_000, '2026-12-03': 577_000 }, tours: [] })
    await $.session.start({ cwd: '/' } as never)

    const panneau = await $.ui.mount({
      plugin: 'plante-sobriete', surface, component: 'Pane', requestId: 'plante-sobriete-bilan',
      props: { title: 'Sobriété IA', isFocused: false, bodyColumns: 64, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
    } as never)
    const novembre = (await panneau.find({ type: 'Text', text: /^novembre/ }))?.text ?? ''
    // 1 687 kg ÷ 2,85 mg = 592 M tokens équivalents × 1,3 mWh × 0,287 g/Wh × 1,11 ≈ 245 kg.
    expect(novembre.includes('245,1 kg')).toBe(true)
    // Fourchette : cache ÷ 4, 0,6 mWh, 0,125 g/Wh ; cache × 1,75, 2,8 mWh, 0,384 g/Wh.
    expect(novembre.includes('12,3 kg – 1,2 t')).toBe(true)
    const total = (await panneau.find({ type: 'Text', text: /^Total 2026/ }))?.text ?? ''
    expect(total.includes('329,0 kg')).toBe(true)
    expect((await panneau.find({ type: 'Text', text: /soit .* du budget de l'année/ }))?.text).toBe('  soit 374 % (19 – 1 885 %) du budget de l\'année')
    await panneau.unmount()
  })
}
