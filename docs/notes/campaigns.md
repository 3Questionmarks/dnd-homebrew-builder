# Campaigns and online play

README's "Campaigns" section says how each part works. This is what was decided.

**Most campaign features have only been tried with a test database or a made-up party.** Say so in a pull request, and don't take them as proven.

## Accounts and saves
- Made-up usernames, no email. The app makes the password; choosing your own comes after a warning, as there's no "forgot password". Hold as little about people as possible.
- Each online character can have 20 MB of pictures, only the cropped version. Pictures tied to no character have a limit of 5 MB.
- 10 automatic backups, hourly, and 10 made by hand that stay until deleted.
- On the Profile page it must be obvious that each switch decides whether a character is saved online.
- Supabase's free plan is a choice. Space and traffic matter.

## Who may do what
- The DM can always act. Nobody holds a role to begin with; one everyone has sets the base permissions. Roles are fully customisable (`private.may`, `src/online/stash.ts`).
- Check with `may()`, `is_dm` and `mine`, send changes through `act()` in `src/online/party.ts`, and use `useOwnCampaigns()` on a character's own sheet. Then the DM's "View as" works. As their own character the DM's actions are real; as another player they only look. The database still sees the DM, so it doesn't test the database's checks.
- What a player hides from the DM stays hidden. The DM sees personal quests unless the player hides them; other players never do.
- Notes, journal, quests, personality, organizations and allies start as DM only.
- Players send in homebrew, and once the DM approves it, everyone has it.
- The DM can give effects to one character or everyone. Not confirmed: those go straight on with an Undo, while another player's conditions ask first.

## Items and gold between players
- Clicking an item moves it between containers, to the party or to another player, who has to accept. Their settings can accept by themselves, per giving player, with rules that still ask, and kinds always accepted such as gold.
- While an offer waits, the giver sees how much is held and how much is offered.
- Gifts open in one menu, not a stack of cards.
- Putting a party item on another player's character asks them first, except for the DM.

## Quests
- With party quests on, a character's own quests are only personal, and the party's only main or side. Joining warns before main and side quests are removed.
- Rewards divide into shares, with party shares. Coins are divided by hand, with a button that evens them out; items by hand only. Coins stay as the quest pays them.
- Not confirmed: rewards can be handed out only once; an item with no price counts as 0.

## Rolls and requests
- Players hear when others roll and what for, and choose who gets theirs. The DM always sees them. Not confirmed: players start with Everyone, the DM with Only you.
- The DM can ask for a check or save. Players press one button, or open the bonuses first. A failure can bring damage, a condition or both. `src/ui/RollAsks.tsx`, `src/ui/RollAsked.tsx`. A feature that changes a roll afterwards needs a `rollHelp` effect.
- Not confirmed: only the DM can ask; the DC is hidden unless shown; players apply the result themselves.

- Private death saves (rule `privateDeathSaves`, off to start): the roll and the history lines go to the DM only, the party card shows Stable as Dying, and the sheet others open shows no saves until three failures (`settings.deathSavesHidden`, read by `private.redact`). Dead still shows, as the body is there to see.

## Pictures
- Roles can have icons, the site's or uploaded. Only the DM changes them (not confirmed).
- A new place that keeps campaign pictures must be added to `stashPictures()` in `src/online/pictures.ts`, or saving a DM note deletes them as unused, and to `private.may_see_picture`, or players can't load them.

## Trying it for real
`tests/support/db.ts` behind a small HTTP server for `/rest/v1/rpc/*`, with `VITE_SUPABASE_URL` pointing at it and a made-up session in the localStorage key `dndb.auth`, lets several browsers play together without the live database.
