# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/xufan06/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/xufan06/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar for make.fun's "Build the best token launch radar" bounty. The program reads the sealed DefiLlama snapshot, screens out every protocol that already records a token and every wrapped, staked or bridged product of one that trades, and ranks the remaining 198 pre-token protocols by an implied launch value priced off the market itself: each protocol's TVL times the median market-cap-to-TVL multiple of its live category peers (shrunk toward the market median when the peer group is thin), adjusted for its seven-day TVL growth and for how long it has run with no token. Every row carries a six-step farm plan with costs and times, and the static dashboard shows the ranked board, a detail view for every protocol with the model's full arithmetic, a live-token view of the peers it priced from, and the model stated in full. No network, no dependencies: Node 22 and the standard library only.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/snapshot.json
```

The program writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and `dossier.json` (built with `vendor/makefun-board.ts`) into the output directory. In the grader it reads `/input/snapshot.json` and writes `/output` with no arguments.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
