# The sheet and everything on screen

## Style
- Work on one page at a time until it's right. The sheet and Builder follow D&D Beyond: submenus with full descriptions, features laid out by level, and every choice explained.
- Selected choices are filled red, unselected ones white. Things you can click look like buttons, not text.
- The phone layout needs work and is waiting for its turn.

## Wording
- Too much text on screen was a repeated complaint. Don't explain what's obvious or learnt after one use, restate a label, or describe how a feature was designed.
- Keep: the book's rules text, the numbers of a homebrew rule, why something is blocked, and warnings about undoing, privacy or lost data.
- Short, standard game terms that read naturally: "Resets on", "Free casts", "Default". Say "in D&D 2024", not "in the book".
- No "…" on buttons. Loading states and "Choose one…" lists keep it.
- Counters shown as boxes don't also say "x of y left", but do say when they reset.
- No "Click to remove" in tooltips.

## Pop-ups and notices
- Use `ask()` and `tell()` from `src/ui/Ask.tsx`. Deleting a character or campaign needs its name typed; other warnings don't.
- All notices go through `notify()` in `src/notices.ts`, styled, and grouped when there are many.

## Colours and themes
- Every meaningful colour can be changed by the player. Themes: `THEMES` in `src/ui/theme.ts`. Others: `UI_COLOURS` in `src/ui/uiColours.ts`, used in CSS as `--c-<id>`. Don't write hex colours in `index.css`.
- Built-in colours are darkened on light themes. Colours a player picked are left alone. Check a light and a dark theme.
- Healing has its own colour everywhere its dice or totals show, as damage types do (`Heals` in `src/ui/DmgText.tsx`).
- Use `src/ui/ColorInput.tsx` for picking colours. A plain colour input was very laggy.
- Inventory containers can have a colour that tints their whole section. The main list's is `inventoryTint` in the character's settings.

## Settings pages
- Display is only for looks. Rolling, gifts, sound and music are under Gameplay. Both are in the general settings and on each character's Settings tab (`SETTINGS_PARTS` in `src/ui/SettingsTab.tsx`).
- Display's order: Theme, Sheet and rolling, Character, Combat and rolls, Items, History and messages.
- Resets are subtle, one per card, with jump buttons at the top (`ResetHead`, `JumpTo`).
- A new page with no obvious place goes in the top bar's Other menu (`src/ui/TopNav.tsx`).

## Icons and art
- **No AI-generated art. That includes pictures Claude draws in code.** The d20 logo stays, as it's plain geometry.
- Icons are by people, from game-icons.net (CC BY 3.0), all in `src/ui/Icon.tsx`: use `<Icon name>`, not emoji. Each needs a line in `src/ui/iconCredits.ts` saying who made it. The npm package `game-icons-transparent` has them in a folder per artist.
- Only where they help, so it doesn't feel bloated.
- Action, spell and item icons are coloured by what they are: `<Icon tint>`, `src/ui/iconTint.ts`.
- Weapons need the right icon: `src/ui/weaponIcon.ts` picks one by name.
- Never put the books' art or pictures of cards in the repository.

## Sheet layout
- Players can move, resize and hide every section. Sections: `src/engine/sheetLayout.ts`, drawn by `src/ui/SheetBoard.tsx`, edited in `src/ui/LayoutEditor.tsx`.
- With no saved layout, or a window under 1100 px, the fixed layout in `src/ui/SheetTab.tsx` is used. **A new section goes in both.** Check changes in a custom layout too.
- Taste: contents centred, no big boxes with dead space, normal gaps, edges that line up with the boxes above and below.
- Matching a width is done once; matching a height stays linked (`hAs`).
- Sections get the classes `sb-<id>` and `sb-<kind>` in custom layouts. Never use `sb-` for anything else.
- Someone looking at another player's sheet sees it in their own layout.
- The main tabs are one section and can't be placed separately yet.

## Advantage and Disadvantage tags
- Use `.roll-box` around a roll button with its `RollTags`. The tags sit centred below ability scores and saves, centred above an attack's Hit / DC, to the left for skills and tools, and in the bottom right corner otherwise.
- Advantage or Disadvantage on saves against only some things (Fey Ancestry) is listed inside the Saving throws box, as D&D Beyond does, not in Reminders: the effect `saveWhen`. The same one from several things is one line, with what gives it on hover.
- Corner tags are 3 letters and the same width. Two or more become one MOD tag with a tooltip listing them.

## Condition tags and the party bar
- A tag shows only the condition; time left is on hover. A setting switches between icon and word (`conditionLook`). Hovering always gives the name and what it does.
- The Conditions editor shows only the effects that are on, and adds others from a menu with a search, by section: General, Features (an effect some content `applies`), Spells by level, and Automatic. Spells are listed by the spell's name, one with a choice (Guidance) as one entry with a list, and one with a number (Heroism) asks for it. Left out: spells that change your form or are used with their caster's numbers (Polymorph, Dragon's Breath), and item and card effects, which come from using them (`src/engine/effectList.ts`).
- A new built-in condition or effect needs an icon in `src/ui/conditionIcons.ts` (a test checks).
- The caster's own tag for a spell on someone else ("Haste - Caster") has the icon of what it gives, else the spell's (`effectIcon`). Its border is dashed, so it isn't taken for being Hasted. Not confirmed: the dashed border.
- Party bar: AC on its shield, HP on its bar, one thin row of tags. Gold is one small value, with the coins on hover. No raw ability scores.
- Show other players' pictures with `showPicture` in `src/online/pictures.ts`, which tries again. `lendImage` directly made portraits vanish.
- Not confirmed: words are the default.

## Tooltips for calculated numbers
- Every calculated number says exactly what adds up to it: Strength, Proficiency, the feature by name. Rolls also show average, spread and range.
- `comp.explain(stat)` and `comp.explainF(formula)` give the parts (`src/engine/explain.ts`); `src/ui/calcTip.ts` makes the tooltip.
- A new bonus in `compute.ts` must be added to its parts, or it shows as "Other" (`tests/explain.test.ts`). Pass a roll's own Advantage to `rollTip` or `hitTip`, or its average is wrong.

## History
- Opening an entry says what caused the change, such as another character's Mass Cure Wounds.
- It compares the sheet with its last look, so whatever changes Hit Points, Temporary Hit Points, death saves, conditions or effects must wrap its result in `because(before, after, name, { by, more, max })` (`src/engine/why.ts`).
- Causes stay in the browser, in `char.why`. Changes the DM makes on a player's sheet are in the party's history, not the character's.
- Not confirmed: changes typed in say "Entered by hand".
