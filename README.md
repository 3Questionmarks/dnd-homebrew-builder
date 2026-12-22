# Homebrew Character Builder

A D&D 5e / 5.5e character builder where **all game content and core rules live in editable YAML files**.
Classes, subclasses, species, backgrounds, feats, items, and even the formulas for AC, HP, proficiency
bonus, skills and attacks are data, so homebrew can replace whole mechanics, not just add options.

## Note If you have stumbled upon this
Note this instead for private use, if you have found this randomly, (since for the website to be run without github pro it needs to be public) it probably is not that useful yet since it is in very early stages of development. You welcome to clone it and whatever and build upon it - its all ai assisted code anyway so I really don't care

## Run it

```bash
npm install
npm run dev      # http://localhost:5173, reloads when you edit content files
npm test         # rules-engine tests
npm run build    # static site in dist/
```

Characters and browser homebrew are saved in your browser's localStorage. Use **Export** to back up a character as JSON.

## Adding content

Drop a file in `content/` and it's loaded automatically (on the next dev reload or build):

| Path | Loaded as |
|---|---|
| `content/rules.yaml` | Core rules: abilities, skills, and every derived-stat formula |
| `content/classes/<class>/class.yaml` | A class |
| `content/classes/<class>/<anything>.yaml` | A subclass of that class |
| `content/species/*.yaml` | Species |
| `content/backgrounds/*.yaml` | Backgrounds |
| `content/feats/*.yaml` | Feats |
| `content/items/*.yaml` | Items (weapons, armor, gear, magic items) |

A new class is just a new folder: `content/classes/blood_hunter/class.yaml`.
A file can hold one entry or a YAML list of entries. See [content/README.md](content/README.md) for the full format.

Each character has a **Settings** tab: milestone or XP, average or rolled HP, ability score method, optional rules (declared under `options` in `content/rules.yaml`, so you can add your own) and source books (set `book:` on any entry).

The tabs at the top are **My Characters**, **My Campaigns**, **Rules**, **Homebrew**, **Settings** and your profile (`src/ui/TopNav.tsx`). Which page is open is kept in the address after `#/` (`src/route.ts`). Outside a character, the look comes from the general settings.

The **Homebrew** page lets you paste YAML in the browser to try things without touching the repo, and shows any errors in your content files. The **Rules** page lists everything loaded: homebrew in full, and anything from a book with a `url` in `rules.yaml` as a link to it.

## Deploying

`.github/workflows/deploy.yml` builds, tests and publishes to GitHub Pages on every push to `main`
once Pages is enabled (Settings → Pages → Source: GitHub Actions).

## Online saves

Players can make an account (**Sign in**, top right) to open their characters on other computers. Accounts,
characters and pictures are stored in Supabase. The database setup is in `supabase/migrations`, and the app's side is
in `src/online`. Without an account the app works as before, in one browser.

For the site's owner, in Supabase's SQL Editor:

```sql
select private.set_signup_code('a-long-code');        -- players need this to sign up (at least 8 characters)
select private.set_signup_code(null);                 -- close sign-ups; existing accounts carry on
select private.reset_player_password('username');     -- gives a new password to pass on, and signs them out everywhere
```

Send players `<site address>/?join=a-long-code` to fill the code in for them.

## Where a rule shows up

Each option in `content/rules.yaml` has a `group`, which picks its card on the rules page; `RULE_GROUPS` in `src/engine/campaignRules.ts` lists the cards and headings. Options with `showIf` sit under the rule they depend on, whatever their order in the file. One without a group goes under "Other rules".

## Campaigns

**My Campaigns**. A DM starts a campaign and gives out its invite code; each player joins with a character, which is saved online if it wasn't.

- **Rules:** every rule starts as required, and the DM can leave any to the players. Required rules go over a character's own while it's in the campaign and are never written into it (`src/engine/campaignRules.ts`).
- **Homebrew:** a character in a campaign uses the campaign's approved homebrew instead of its player's own. Players send entries in and the DM approves them.
- **Who sees what:** the database takes hidden sections out before it sends a sheet to anyone (`private.redact`). A new saved field is hidden from everyone else until it's added to `private.section_of` in a new migration (who sees each section to begin with is `private.section_default`) and, if it can be hidden, to `src/online/sections.ts`. `tests/campaignDb.test.ts` fails until it is.
- **Party inventory and gold:** each thing is carried by a character (and counts toward their load, through `reg.party`), kept at a base the DM adds, or with nobody. Moving something between a character and the party is one step in the database, so it's never in both or in neither. Going back to an older version of a character doesn't undo what it gave or took.
- **Roles:** the DM decides which roles there are and what each allows (`private.may`; `src/online/stash.ts` does the same for the pages). If nobody has a role for something, everyone can do it, except handing out roles.
- **Casting on others:** the effects with `cast` in `content/rules.yaml` (its options are in `EffectDef`), healing, temporary hit points and conditions. A cast waits in the database until the ally's app takes it, and only one of their browsers gets to (`src/online/casts.ts`). Help goes on by itself with an Undo; conditions, and effects marked `harmful`, ask first. When a saved sheet is no longer concentrating on a cast, the database ends it (`private.casts_follow`) and each ally's app takes it off. An effect someone else also cast, or that was on by hand already, stays.
- **Party time:** off until the DM starts it on the campaign's Time page. The clock moves in numbered steps, and each character saves the last one it's been through (`partyTime`), so its own app catches it up in order, once (`src/engine/partyTime.ts`, `src/online/time.ts`). A party rest is a step that waits for the player's answer. New turn counts down that player's effects and notes the seconds, which are left out when the clock next moves. While it's on, everyone uses the campaign's calendar and first day.
- **Party quests** are a list of their own in the database, apart from each character's. Two people changing the same quest are merged field by field (`src/online/quests.ts`). Pins stay in each player's browser.
- **The DM's edits** are sent field by field, keep the version from before, and win over the player's own except for hit points and coins, where changes from both add up.
- **Live updates:** the database sends an empty "changed" message and each page fetches what it may see. Without live updates, pages check every 15 seconds.
