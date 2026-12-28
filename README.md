# 3Qs House Rules

A D&D 5e / 5.5e character builder where **all game content and core rules live in editable YAML files**.
Classes, subclasses, species, backgrounds, feats, items, and even the formulas for AC, HP, proficiency
bonus, skills and attacks are data, so homebrew can replace whole mechanics, not just add options.

## If you've stumbled upon this

This was made for private use with friends, and it's public because free GitHub Pages needs that. You're welcome to clone it and build on it; it's all AI-assisted code anyway.

Making an account on our site needs a code, so that the free database plan it runs on doesn't get overwhelmed, but everything except online saves and campaigns works without one. To have those for your own group, **[host your own copy](HOSTING.md)**: it goes through every step, and has a prompt for an AI assistant to help you.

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
| `content/loot.yaml` | The loot generator's treasure tables |

A new class is just a new folder: `content/classes/blood_hunter/class.yaml`.
A file can hold one entry or a YAML list of entries. See [content/README.md](content/README.md) for the full format.

Each character has a **Settings** tab: milestone or XP, average or rolled HP, ability score method, optional rules (declared under `options` in `content/rules.yaml`, so you can add your own) and which books and homebrew can be used: all of it, a category, or one thing at a time (set `book:` on any entry).

**Settings → Sheet layout** moves, resizes and hides the sheet's sections. The sections and their limits are in `src/engine/sheetLayout.ts`; a new section needs an entry there and in `sections` in `src/ui/SheetTab.tsx`. Each section either grows with its content or scrolls at a set height (`full`), and can stay as tall as another one (`hAs`).

The tabs at the top are **My Characters**, **My Campaigns**, **Rules**, **Homebrew**, **Settings** and your profile (`src/ui/TopNav.tsx`). Which page is open is kept in the address after `#/` (`src/route.ts`). Outside a character, the look comes from the general settings.

The **Homebrew** page lets you paste YAML in the browser to try things without touching the repo, and shows any errors in your content files. The **Rules** page lists everything loaded: homebrew in full, and anything from a book with a `url` in `rules.yaml` as a link to it.

## Settings for this copy of the site

`site.config.ts` holds the site's name, its Supabase project and its web address. The build stops with an explanation if something in it is wrong (`configProblems` in `src/site.ts`), including a secret key. With no database in it, the site has no accounts or campaigns.

## Deploying

`.github/workflows/deploy.yml` builds, tests and publishes to GitHub Pages on every push to `main`
once Pages is enabled (Settings → Pages → Source: GitHub Actions). It works under any account and repository name.

`HOSTING.md` is also the site's `#/host` page (`src/ui/HostPage.tsx`), so write it with the Markdown listed in `src/guide.ts`. New files in `supabase/migrations` go into its setup script by themselves.

## Online saves

Players can make an account (**Sign in**, top right) to open their characters on other computers. Accounts,
characters and pictures are stored in Supabase. The database setup is in `supabase/migrations`, and the app's side is
in `src/online`. Without an account the app works as before, in one browser.

For the site's owner, in Supabase's SQL Editor:

```sql
select private.set_signup_code('a-long-code');        -- players need this to sign up (at least 8 characters)
select private.set_signup_code(null);                 -- close sign-ups; existing accounts carry on
select private.reset_player_password('username');     -- gives a new password to pass on, and signs them out everywhere
select private.set_site_owner('username');            -- can read what players send with the Feedback button (add `, false` to undo)
```

Send players `<site address>/?join=a-long-code` to fill the code in for them.

## Changing the code

[CLAUDE.md](CLAUDE.md) has the rules for working on this with others and with the live database, and `docs/notes` has what was decided about each part and why. AI assistants should read it first, and add to the notes when something new is decided.

## Where a rule shows up

Each option in `content/rules.yaml` has a `group`, which picks its card on the rules page; `RULE_GROUPS` in `src/engine/campaignRules.ts` lists the cards and headings. Options with `showIf` sit under the rule they depend on, whatever their order in the file. One without a group goes under "Other rules".

`shared` says who decides it in a campaign: `true` is always the campaign's, the same for every player (also in campaigns from before the rule existed), and `false` lets the DM leave it to the players. Rules made of whole settings say it in `PARTS` in the same file. `tests/campaignRules.test.ts` fails for a rule that doesn't say. As a guide, what's decided while making a character, and a player's own dice, are left open; anything the party meets together (time, rests, items, money, combat) is shared.

## Campaigns

**My Campaigns**. A DM starts a campaign and gives out its invite code; each player joins with a character, which is saved online if it wasn't.

- **Rules:** shared rules are always the campaign's; every other rule starts as required, and the DM can leave it to the players. The campaign's rules go over a character's own while it's in the campaign and are never written into it (`src/engine/campaignRules.ts`).
- **Homebrew:** a character in a campaign uses the campaign's approved homebrew instead of its player's own. Players send entries in and the DM approves them.
- **Who sees what:** the database takes hidden sections out before it sends a sheet to anyone (`private.redact`). A new saved field is hidden from everyone else until it's added to `private.section_of` in a new migration (who sees each section to begin with is `private.section_default`) and, if it can be hidden, to `src/online/sections.ts`. `tests/campaignDb.test.ts` fails until it is.
- **Party inventory and gold:** each thing is carried by a character (and counts toward their load, through `reg.party`), kept in storage, or with nobody. Storage (`campaign_bases`, `src/ui/PartyStorage.tsx`) is a place, vehicle, mount, magic space, container or a kind of the group's own, with its own reach, and can have a picture and a sheet (`src/ui/StorageSheet.tsx`): a vehicle or creature, which can join a fight, or a location. What things weigh depends on the rules and homebrew, so the app keeps to a weight limit (`roomAt` in `src/ui/PartyStash.tsx`), not the database. Moving something between a character and the party is one step in the database, so it's never in both or in neither. Going back to a backup of a character doesn't undo what it gave or took.
- **Loot and custom items:** the DM fills lists (`loot_lists`, `src/ui/PartyLoot.tsx`) that aren't sent to players until they're shown, so anything that sends the party's things has to leave the hidden ones out. A custom item keeps its id wherever it goes, so the DM can swap it for a proper one everywhere at once (`public.edit_custom`).
- **Gifts between players:** an item or coins offered to another character stay with the giver until they're accepted, then move in one step (`public.send_gift`, `public.answer_gift`). What's accepted without asking is worked out in the receiving player's browser, from their settings, the campaign's choice for each player and their load (`src/engine/gifts.ts`, `src/online/gifts.ts`), so a gift to someone offline waits until they next open the app.
- **Roles:** the DM decides which roles there are and what each allows (`private.may`; `src/online/stash.ts` does the same for the pages). Every character always has the role called Everyone, the DM can always do everything, and whoever carries something for the party can always take it back.
- **View as:** the DM can see the campaign as a player would (`src/online/view.ts`). The pages get the campaign with `is_dm` off and only that player's characters marked `mine`, so check permissions through `may`, `is_dm` and `mine`. As another player the DM only looks. The database still treats them as the DM.
- **Casting on others:** actions and features with a `target` (`TargetUse` in `src/engine/types.ts`) ask who to use them on, and the DM can give any effect, condition, healing or temporary hit points to one character or everyone. Each waits in the database until the ally's app takes it, and only one of their browsers gets to (`src/online/casts.ts`). What helps goes on by itself with an Undo; conditions, and effects marked `harmful`, ask first unless they're from the DM. When a saved sheet is no longer concentrating on a cast, the database ends it (`private.casts_follow`) and each ally's app takes it off. An effect someone else also cast, or that was on by hand already, stays.
- **Party time:** on in a new campaign, and the DM switches it on or off on the campaign's Settings page. The clock moves in numbered steps, and each character saves the last one it's been through (`partyTime`), so its own app catches it up in order, once (`src/engine/partyTime.ts`, `src/online/time.ts`). A rest is asked for first (`party_rests`, `rest_answers`, `src/ui/Rest.tsx`): players accept, pick what they recover (`src/engine/restPlan.ts`), and press Ready, and then it's a step that carries what each picked. Anyone away is asked when they're back. Hour-by-hour rests are several steps. Downtime goes the same way, a day or more at a time (`src/ui/Downtime.tsx`, `src/engine/downtime.ts`): every stretch carries what each player picked, so they can change it on the way, and it waits on the day someone's food or money runs out. Each character keeps a log of it with notes for each day (`downtimes`) until the player has put them somewhere. With party time off, rests still come as steps, but move each character's own clock. Turn-based mode is one fight for each group (`fights`, `fight_entries`, `src/online/fights.ts`, `src/ui/Fight.tsx`): the database passes the turn along and moves the clock 6 seconds a round, and each sheet follows in its own app, getting its actions back and counting the rounds since when its turn has started (`src/engine/turns.ts`). Characters can split off into groups with their own clock (`party_groups`): each step says who it's for (`who`), and a `gap` step is the time someone lives through when they join people whose clock is further on, which they can spend resting. While it's on, everyone uses the campaign's calendar and first day.
- **Time requests** (`src/engine/busy.ts`, `src/online/timeAsks.ts`, `src/ui/TimeAsks.tsx`): everything a character needs time for (attuning, identifying, recovering ammunition, project work, anything the player types) waits in one list on the sheet, `settings.attuning`, and is worked through in order as its clock moves. With party time on, the list goes out with the party card, so the database needs nothing for it. Whoever moves the clock lets the time pass from the menu: one character's requests add up, different characters' run side by side. For an away player, what has gone by since their card was sent is taken off when it's shown. To make something else take time, add a kind of `TimeTask` and what comes of it in `finish`.
- **Day length and daylight** (Rules → Calendar, `src/engine/calendar.ts`): a calendar can have days of 2 to 100 hours, and a dawn and dusk for each month. Times are kept in seconds since day 1, so changing the day's length moves them all to the same day and time: `fitDay` (`src/engine/clock.ts`) for a character, whose clock says which length it's counted with (`clock.len`), and the trigger `day_changed` for party time in the database. Use `dayOf` or `dayLength`, never 86400. An hour is always an hour, so rests and spells take as long as before.
- **Projects** (Notes → Projects, `src/engine/projects.ts`, `src/ui/Projects.tsx`): crafting, enchanting, training and other work, with a base time, helpers, conditions, a cost and materials. The proficiencies and tools an item takes come from the tools' `craft` lists (`bookNeeds`); times, costs, limits and complications come from the options under Rules → Downtime. Where the rule `itemTimes` is on, an item's own time (`craftHours`, or the list in `src/engine/craftTimes.ts` for the app's items) goes before the books'. Something being made is an inventory entry once work on it has begun, with its project on it (`entry.project`, `src/engine/unfinished.ts`), so it's carried, stored and given like any item and whoever has it goes on with the work; `projectsOf` finds those and the ones in the character's list. A linked material stays in the inventory, and `setProject` takes out what the work has used. Complications are worked out from the project's id rather than rolled, so going over the same days again gives the same ones. Hours go into them from downtime, from a rest's hours that aren't slept, or by hand. What's worked on is part of what a player picks for downtime or a rest (`work`), so the database only passes it along.
- **Party quests** are a list of their own in the database, apart from each character's. Two people changing the same quest are merged field by field (`src/online/quests.ts`). Pins stay in each player's browser. A hidden quest, or a personal one for a single character, is only sent to those who may see it (`private.sees_quest`), so anything that mentions quests has to ask that first. Main and side quests are only the party's and a character's own are only personal (`src/engine/questKinds.ts`), unless the DM lets players have their own; a personal quest the DM gives out is kept with the campaign but shown among that player's own. What a quest pays is divided in `src/engine/rewards.ts` and handed out in one step (`public.give_rewards`); each share waits in the party inventory as a gift from nobody.
- **The DM's notes** (`dm_notes`, `src/online/notes.ts`) are only ever sent to the DM, when a page asks for them. They're kept in memory rather than in the browser's storage, apart from what hasn't been sent yet.
- **Campaign pictures**, in storage and in the DM's notes, are kept under `<user>/<campaign>/` (`src/online/pictures.ts`). Others can only fetch the ones storage mentions (`private.may_see_picture`).
- **The DM's edits** are sent field by field, keep the version from before, and win over the player's own except for hit points and coins, where changes from both add up.
- **The jukebox:** what plays, and since when, is decided in the database (`now_playing`), and each page plays it for itself and keeps in step (`src/music/deck.ts`, with a player each for uploads and YouTube in `src/music/players.ts`). Playlists and the queue only go to those whose role lets them choose what plays, manage the queue or edit playlists. Playlists can fade from one song into the next, and a song can loop between two points: uploads are taken round by the browser's sound clock (`src/music/looper.ts`), YouTube by jumping back. When a song ends, every listener's page says so and the first counts (`step_music`). Uploads are in the `music` bucket under `<campaign>/`: 20 MB each, 100 MB a campaign and 400 MB in all. YouTube needs its video in sight, at least 200 by 200 pixels, for as long as it plays, so don't shrink or cover it. The jukebox and the hotbar can each be popped out into a window of their own (`src/popout.ts`), which this tab goes on running, and one of them pinned in front of everything. The `jukebox` setting (Settings > Gameplay, or a character's own) turns it off for one person.
- **A player's own music:** the same playlists without a campaign (`src/music/own.ts`), kept in their account but played only on their device. `src/music/shelf.ts` gives the pages both kinds the same way. While the campaign's music plays, theirs waits. Thumbs are only ever sent as totals.
- **Live updates:** the database sends an empty "changed" message and each page fetches what it may see. Without live updates, pages check every 15 seconds.
- **Sounds** (`src/sound`): each file is fetched when it's first needed, and nothing plays before the first click, as browsers don't allow it. Dice knock when the worked-out throw has them hit something (`hits` in `src/dice3d/tumble.ts`). A new effect or alert needs a file and a line in `credits.ts`. Volume and switches are kept in each browser.

## Credits

The icons are by [Lorc](https://lorcblog.blogspot.com), [Delapouite](https://delapouite.com) and Skoll, from [game-icons.net](https://game-icons.net), under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), recoloured. The foot of the homepage lists each icon with its artist and a link to its page, from `src/ui/iconCredits.ts`. Keep the credits if you host your own copy.

The sounds are mixed from recordings by [Kenney](https://kenney.nl), and others, released under [CC0](https://creativecommons.org/publicdomain/zero/1.0/), except the confetti's pop by EZduzziteh, which is under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). The homepage lists what each is made from and by whom, from `src/sound/credits.ts`; `tools/make-sounds.mjs` makes the files.
