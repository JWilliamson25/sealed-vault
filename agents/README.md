# The Sealed Vault team

| Agent | Charter | Runs | Picks up issues labeled |
|---|---|---|---|
| Elowyn, project manager | `elowyn-pm.md` | When the owner chats with her, and after security reviews | `team-meeting` |
| Market analyst | `market-analyst.md` | Daily, ~8:20 pm Central | `agent:analyst` |
| Auditor | `auditor.md` | Daily, ~9:20 pm Central | `agent:auditor` |
| Product scout | `product-scout.md` | Weekly (phase 2) | `agent:scout` |
| Developer | `developer.md` | Weekly (phase 2) | `agent:dev` + `approved` |
| Security reviewer | `security.md` | After each dev PR (phase 2) | `agent:security` |
| Research check (analyst's field work) | scheduled-task prompt | Daily, 6:23 am Central | gates buys via `data/reviews.json`, `data/card_facts.json` |
| Reprint check (analyst's field work) | scheduled-task prompt | Mondays, 8:36 am Central | print status in `config.json` → `setOverrides` |

The research check and reprint check existed before the team and keep running as they are. The market analyst reads their output; the auditor checks it.

## How work moves

```
Owner idea ──► Elowyn ──► issue labeled agent:<who>
Scout ──► issue labeled proposed ──► owner (or Elowyn on owner's say) adds approved
Developer ──► branch + pull request ──► Security reviewer approves ──► Elowyn reviews and merges
                                       (workflows / tokens / private repo ──► needs-owner)
Analyst ──► reports/market/<date>.md ──► Auditor ──► reports/audit/<date>.md
Auditor finds an app bug ──► issue labeled agent:dev + bug
```

## Labels

`agent:analyst`, `agent:auditor`, `agent:scout`, `agent:dev`, `agent:security`, `proposed`, `approved`, `bug`, `needs-owner`, `team-meeting`.

## Daily price data

The sync Actions finish by about 7:15 pm Central: `sync.yml` (prices), `grading-gaps.yml`, `collection-graded.yml`, `set-values.yml`. Agents that judge prices run after that.
