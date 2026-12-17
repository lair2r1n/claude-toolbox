# claude-toolbox

Mods, skills et plugins maison pour [Claude Code](https://claude.com/claude-code).

## Plugins

| Plugin | Type | Rôle |
|---|---|---|
| [`barre-tokens`](plugins/barre-tokens) | mod | Barre au-dessus du champ de saisie : projet et branche git, remplissage du contexte, tokens du dernier tour (entrée ↑, sortie ↓, part du cache), total et coût de la session, limites de débit 5 h / 7 j |
| [`sobria`](plugins/sobria) (SobrIA) | mod | Plante qui fane quand l'usage de l'IA dépasse, sur 24 h glissantes, la part du budget numérique compatible avec l'Accord de Paris (ADEME-Arcep, ACV Mistral) |
| [`suivi-legifrance`](plugins/suivi-legifrance) | mod | Panneau « Sources officielles » qui s'ouvre au premier appel aux MCP Légifrance, BODACC, RNE ou BOFiP et liste, par source, les appels de la session et les liens récupérés ; `/legifrance` le rouvre, `/legifrance effacer` vide la liste |

## Installation

Dans un terminal, à l'invite de Claude Code :

```
/plugin install barre-tokens --marketplace lair2r1n/claude-toolbox
/plugin install sobria --marketplace lair2r1n/claude-toolbox
/plugin install suivi-legifrance --marketplace lair2r1n/claude-toolbox
```

Répondre `y` pour ajouter la marketplace, puis choisir la portée (utilisateur par défaut).

Depuis un shell :

```bash
claude plugin install barre-tokens --marketplace lair2r1n/claude-toolbox
```

### Sans git

La marketplace GitHub se récupère par un clone git. Sur un PC sans git, ajouter plutôt la version en archives, servie depuis `dist/` :

```bash
claude plugin marketplace add https://raw.githubusercontent.com/lair2r1n/claude-toolbox/main/dist/marketplace.json
claude plugin install sobria@claude-toolbox
```

Elle porte le même nom, `claude-toolbox` : n'ajouter que l'une des deux sur une même machine. Les mises à jour passent par `claude plugin marketplace update claude-toolbox`, comme avec git.

### App desktop

Dans l'app desktop, où `/plugin` ne fonctionne pas : cliquer sur **+** à côté du champ de saisie, puis **Plugins**, **Add marketplace** avec `lair2r1n/claude-toolbox`, puis **Add plugin**.

## Ajouter un plugin

Chaque plugin vit dans `plugins/<nom>/` avec son `.claude-plugin/plugin.json`, et se déclare dans `.claude-plugin/marketplace.json`. Un plugin peut contenir des hooks (mods), des skills (`skills/<nom>/SKILL.md`), des commandes, des agents ou des serveurs MCP.

```bash
claude plugin validate plugins/<nom>
```

Puis reconstruire la marketplace en archives (`dist/`), que le hook `pre-commit` vérifie :

```bash
python3 scripts/build_dist.py
git config core.hooksPath .githooks   # une fois par clone
```

## Licence

MIT
