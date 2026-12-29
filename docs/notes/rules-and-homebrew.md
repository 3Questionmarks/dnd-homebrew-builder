# Rules, homebrew, classes and feature texts

## Rules and settings
- Defaults match the 2024 books (`tests/standard.test.ts`). 3Questionmarks' own house rules are choices in their saved rules, not the app's defaults.
- There are general settings and rules, which a character can override with its own. Anything that affects mechanics belongs in Rules, not Settings.
- Every rule says `shared: true` or `false`: on the option in `content/rules.yaml`, or in `PARTS` in `src/engine/campaignRules.ts`. A test fails otherwise. Shared rules are the same for a whole campaign. Left to the DM: ability score method, Hit Point type, multiclassing, Origin feats, feats at ability score improvements, dice randomness. Everything else is shared.
- Cards on the rules page follow `RULE_GROUPS`. Within a card, the order is the one in `content/rules.yaml`.
- Concentration: 3Questionmarks plays with only the damage past Temporary Hit Points counting for the DC, and no save if they absorb it all. That's an option.
- Automate as much as possible. "Reminders" only list what the sheet can't do.
- Breaking a rule usually warns and lets the player go on.
- Values set by hand show in italics with a `*`.

## Homebrew and books, on and off
- Homebrew can be switched off as a whole, by category, and one thing at a time, in its own part of the rules page, not inside Sources.
- `homebrewOff` and `sourcesOff` hold only what's off, so new homebrew is on. Switched-off things stay on characters that have them, marked `switchedOff`. A new list to choose from must use `offered(...)`. Code: `src/engine/sources.ts`, `src/ui/Sources.tsx`.
- The Homebrew page is becoming a visual editor like D&D Beyond's, one category at a time. Feats are done (`src/ui/brew/`, `src/engine/brew/feat.ts`); the other kinds still open a YAML template. Each form writes the same YAML the content files use, so anything it doesn't know is kept, and YAML stays there for the rest.
- A feat made with the form is a file of its own in this browser's homebrew. A feat inside a file with other things is edited in place; the rest of the file stays as it was.
- **Download for the site** gives the file for `content/<kind>/`, to add it for everyone through a pull request. Site content goes in the code, not the database, so it's tested and works without an account. While the repository is public, only SRD text or 3Questionmarks' own goes in; text from the books stays personal or campaign homebrew.

## Rule templates
- Rules can be saved, used on other characters and campaigns, and shared as a file, with homebrew if chosen. Code: `src/engine/templates.ts`, `src/ui/Templates.tsx`.
- A new rule that's a whole setting needs an entry in `PARTS`, its short text in `src/ui/ruleText.ts`, and one in `CHECKS` in `src/engine/templateFile.ts`, or it's lost on import. Imported files are untrusted, so everything is checked.
- A template's homebrew goes straight into a DM's own campaign. For a player's character in a campaign it only goes to their own homebrew and still needs approval.
- Not confirmed: using a template fills the unsaved draft; all templates together are at most 1 MB.

## Classes and levels
- Fighter, Barbarian and Rogue exist. **Spellcasting classes wait until 3Questionmarks asks for them.** What they need is in [spells.md](spells.md).
- Code: `src/engine/classes.ts`. `classId` and `subclassId` are the starting class; `levelClasses`, `classSubclass` and `hitDiceSpent` in the character's settings hold the rest.
- In a class's formulas `level` is the level in that class and `level.total` the character's. For a feature's text or formulas use `comp.at(key)` or `<AtFeature k={key}>`.
- A new class needs `multiclass:` and `startingOnly: true` on its Proficiencies feature.
- With XP, prompt when there's enough to level up, never do it automatically, and pick the class there. Changing XP or rules never moves a level.
- Which level is in which class shows as a compact grid: a row per class, a box per level.
- Not confirmed: adding a class gains a level, or converts the last one at the maximum; the highest level can be set up to 100.

## Feature texts
- The sheet and tooltips show a short version: only what matters when using it, no flavour, no "you gain more uses later". The side panel has the book's full text, in paragraphs.
- A long description needs `short:` (a test checks). A feature that changes another uses `improves:`, so the other's text changes by itself. How to write both: `content/README.md`.
- The source says the level: "1st-level Fighter feature".
- A feature that's listed as its own action isn't repeated in the one it improves. No "Use it: …" line in tooltips; one that toggles says a grey "Toggleable" at the bottom.
- Code: `src/engine/featureText.ts`, `src/ui/RichTip.tsx`, `src/ui/hotbar/EntryTip.tsx`.
- Not confirmed: improvements also stay listed as features of their own; items keep their full text in tooltips.

## New characters
- The Create a character menu asks for name, species and class first, with a random name button. Any species can have `names: { first, last }`.
- The built-in names are original. fantasynamegenerators.com is only linked: its terms don't allow copying its content.
