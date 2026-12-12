# Méthode — plante-sobriete

Comment la plante passe des tokens consommés à un état. Toutes les constantes sont dans [`hooks/calcul.ts`](hooks/calcul.ts) ; aucune n'est réglable par l'utilisateur.

## 1. Le repère : le budget numérique du jour

| Terme | Valeur | Source |
|---|---|---|
| Budget carbone individuel compatible avec l'Accord de Paris | 2 t CO₂e par personne et par an | Repère utilisé par l'ADEME |
| Part du numérique dans l'empreinte carbone française | 4,4 % (29,5 Mt CO₂e, données 2022) | ADEME-Arcep, mise à jour de janvier 2025 |
| Jours travaillés dans l'année | 218 | Forfait jours, article L3121-64 du Code du travail |
| **Budget numérique du jour** | **2 000 000 g × 4,4 % ÷ 218 ≈ 404 g CO₂e** | |

C'est le budget de **tout** le numérique d'une personne : terminaux, réseaux, vidéo, cloud et IA. La plante mesure quelle part de ce budget l'IA consomme à elle seule. Elle reste en fleur tant que l'IA tient dans tout le budget numérique du jour (100 %), seul seuil qui ne soit pas une convention.

## 2. Des tokens à l'énergie, puis aux grammes et à l'eau

Anthropic ne publie pas l'empreinte de Claude. Le calcul passe donc par l'**énergie** (Wh), la grandeur que les études mesurent, et donne trois chiffres : une hypothèse **basse**, une **centrale** et une **haute**. Le chiffre affiché est le central ; la fourchette va de la combinaison des hypothèses basses à celle des hautes, ce qui la rend volontairement large.

**Énergie d'un tour** = (sortie + entrée × *e* + écriture du cache × 1,25 *e* + lecture du cache × 0,1 *e*) × énergie d'un token de sortie × taille du modèle

| Paramètre | Bas | Central | Haut | Sources |
|---|---|---|---|---|
| Énergie d'un token de sortie (Sonnet, data center compris) | 0,6 mWh | 1,3 mWh | 2,8 mWh | Bas : Epoch AI, 0,3 Wh pour une requête GPT-4o de 500 tokens de sortie, surcoût des serveurs et du data center compris. Haut : Jegham et al., Claude 3.7 Sonnet, 2,989 Wh (1 000 tokens d'entrée, 1 000 de sortie) et 5,671 Wh (10 000, 1 500), PUE compris. Central : moyenne géométrique |
| Poids *e* d'un token d'entrée | 0,05 | 0,2 | 0,35 | Bas : les deux mesures de Jegham et al. Central : grille tarifaire Claude (1/5). Haut : Epoch AI, 10 000 tokens d'entrée portent la requête à ≈ 2,4 Wh |
| Écriture et lecture du cache | 1,25 *e* et 0,1 *e* | | | Grille tarifaire Claude. **Aucune étude ne chiffre l'énergie d'une lecture du cache** : c'est l'hypothèse la plus fragile, et c'est elle qui pèse le plus dans Claude Code |
| Taille du modèle | Haiku 1/3, Sonnet 1, Opus 5/3 | | | Rapport des prix entre gammes |
| Intensité carbone de l'électricité | 125 g/kWh | 287 g/kWh | 384 g/kWh | Bas : Google 2024, parc entier, électricité verte achetée comprise (0,03 g pour 0,24 Wh). Central : Jegham et al., régions AWS d'inférence (Electricity Maps). Haut : Ember, moyenne des États-Unis en 2024 |
| Fabrication du matériel | + 11 % | | | ACV de Mistral Large 2 : 11 % des émissions viennent de la fabrication du matériel |
| Eau consommée | 0,15 L/kWh | 1,08 L/kWh | 5,29 L/kWh | Bas : AWS 2024, sur site. Central : Google 2024, sur site (0,26 mL pour 0,24 Wh). Haut : Jegham et al., AWS, sur site (0,18) et production de l'électricité (5,11) |

Trois repères pour situer ces chiffres :
- Google mesure 0,24 Wh pour la requête texte médiane de Gemini (mai 2025), tout compris, et 0,10 Wh en ne comptant que les puces.
- OpenAI annonce environ 0,34 Wh pour une requête ChatGPT moyenne.
- L'ACV de Mistral Large 2 donne 1,14 g CO₂e et 45 mL d'eau pour une réponse de 400 tokens. C'est la base qu'utilisait ce mod jusqu'à la version 0.7.

### Pourquoi la méthode a changé (version 0.8)

Jusqu'à la 0.7, un token de sortie valait 2,85 mg CO₂e (ACV de Mistral). Ce facteur inclut une part de l'entraînement et reste élevé face aux mesures récentes. Rapporté à l'énergie, il équivaut à environ 3 mWh par token, soit la borne haute actuelle, et il s'appliquait sans fourchette. L'hypothèse centrale de la 0.8 donne environ sept fois moins.

### L'historique d'avant la 0.8

Le mod ne gardait que des grammes, pas les tokens. Pour les convertir, il revient aux tokens équivalents de l'ancien calcul (grammes ÷ 2,85 mg), les corrige du poids du cache de chaque hypothèse (0,25, 1 et 1,75 fois l'ancien, puisque la lecture du cache fait l'essentiel des tours de Claude Code), puis applique l'énergie de chaque hypothèse. C'est une approximation. Les anciennes données restent dans le stockage du mod, sous leurs clés d'origine.

## 3. Le rythme : 24 heures glissantes

Chaque fin de tour, sous-agents compris et dans n'importe quelle session, ajoute son énergie (trois hypothèses) à un journal commun (stockage du mod, partagé entre les sessions). Seuls les tours des 24 dernières heures comptent. Il n'y a pas de remise à zéro à heure fixe : la plante reverdit au fur et à mesure que les anciens tours sortent de la fenêtre.

## 4. Le mois et l'année

Chaque tour s'ajoute aussi au cumul de son jour (heure locale). On affiche la part déjà consommée par l'IA :

| Période | Budget numérique de référence |
|---|---|
| Mois civil en cours | 2 t × 4,4 % ÷ 12 ≈ 7,3 kg CO₂e |
| Année civile en cours | 2 t × 4,4 % = 88 kg CO₂e |

Ce sont des cumuls depuis le début du mois et de l'année, pas des rythmes : ils ne font que monter, puis repartent de zéro le 1er du mois et le 1er janvier. Seuls l'année en cours et la précédente sont conservées.

## 5. Les paliers

Le chiffre affiché à côté de la plante est la part du **budget numérique du jour** consommée par l'IA, en hypothèse centrale ; l'infobulle donne la fourchette. La plante est graduée sur un **plafond** fixé à dix fois ce budget (≈ 4,04 kg CO₂e), découpé en quarts. Dans le terminal, la jauge suit le plafond.

| Palier | Part du plafond | Part du budget numérique du jour |
|---|---|---|
| En fleur | ≤ 25 % | ≤ 250 % |
| Feuillue | ≤ 50 % | ≤ 500 % |
| Jaunit | ≤ 75 % | ≤ 750 % |
| Fanée | ≤ 100 % | ≤ 1 000 % |
| Desséchée | > 100 % | > 1 000 % |

Le plafond et les paliers sont une **convention de design**, et non une donnée. Une première version plaçait la plante desséchée à 100 % du budget : un usage agentique d'Opus (150 à 250 g par tour) la faisait mourir en trois ou quatre tours, ce qui la rendait inutilisable comme repère. Le plafond a été porté à dix fois le budget, puis découpé en quarts pour que la plante ne fane qu'au dernier quart.

## Limites

- Anthropic ne publie ni l'énergie de ses modèles, ni leur taille, ni l'emplacement de ses data centers. Les chiffres viennent d'études externes sur Claude (Jegham et al.) ou sur d'autres modèles (Epoch AI, Google).
- Aucune source ne mesure le coût d'une lecture du cache. Le mod suit la grille tarifaire, qui le surestime peut-être.
- L'entraînement des modèles n'est pas compté, ni le terminal de l'utilisateur.
- Entre la borne basse et la borne haute, l'écart dépasse un facteur 50 : l'indice compare des usages entre eux, il ne remplace pas un bilan carbone.

## Sources

- [Google Cloud, « Measuring the environmental impact of AI inference » (août 2025)](https://cloud.google.com/blog/products/infrastructure/measuring-the-environmental-impact-of-ai-inference) et [l'article associé, arXiv:2508.15734](https://arxiv.org/abs/2508.15734)
- [Epoch AI, « How much energy does ChatGPT use? » (février 2025)](https://epoch.ai/gradient-updates/how-much-energy-does-chatgpt-use)
- [Jegham et al., « How Hungry is AI? Benchmarking Energy, Water, and Carbon Footprint of LLM Inference », arXiv:2505.09598 (v6, novembre 2025)](https://arxiv.org/abs/2505.09598)
- [AWS, Sustainability : PUE 1,15 et WUE 0,15 L/kWh en 2024](https://sustainability.aboutamazon.com/2024-amazon-sustainability-report-aws-summary.pdf)
- [Ember, US Electricity 2025 : 384 g CO₂/kWh en 2024](https://ember-energy.org/latest-insights/us-electricity-2025-special-report/insight-4-rising-demand-pushes-up-emissions-slight/)
- [Mistral AI, « Our contribution to a global environmental standard for AI » (juillet 2025)](https://mistral.ai/news/our-contribution-to-a-global-environmental-standard-for-ai)

- [ADEME-Arcep, Observatoire des impacts environnementaux du numérique](https://www.arcep.fr/la-regulation/grands-dossiers-thematiques-transverses/observatoire-impacts-environnementaux-numerique-arcep-ademe.html)
- [Maire-info, « L'impact environnemental du numérique de plus en plus important en France » (janvier 2025)](https://www.maire-info.com/numerique/limpact-environnemental-du-numerique-de-plus-en-plus-important-en-france-art26-29270)
- [The Decoder, « Mistral AI publishes the first comprehensive life cycle assessment of a large language model »](https://the-decoder.com/mistral-ai-publishes-the-first-comprehensive-life-cycle-assessment-of-a-large-language-model/)
- [DeepLearning.AI, *The Batch* : ACV de Mistral Large 2](https://www.deeplearning.ai/the-batch/french-ai-startup-discloses-full-lifecycle-consumption-and-emissions-for-mistral-large-2)
