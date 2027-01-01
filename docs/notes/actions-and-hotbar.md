# Actions, the hotbar and combat

## Hotbar and book of actions
- Modelled on Baldur's Gate 3: a grid of adjustable size, folders, draggable dividers, and a book of every action to drag from, with a tab per kind, divided by source, with search.
- **Everything the Actions tab does, the hotbar does too.** One list feeds both: `src/ui/acts.tsx`. The grid is `src/engine/hotbar.ts`, the screens `src/ui/hotbar/`.
- Layout: actions above the squares at the left, class resources above them at the right with spell slots in their own box left of those, movement beside the squares on the right with New turn and turn-based mode, spell save DC and to hit beside the slots.
- Normal spell slots are blue and pact slots purple. For a Warlock, give the resource `pact: true` beside `slot`.
- Icon buttons rather than words. The fold-away button is a small one on the bar's bottom edge. Folders show no spare empty square.
- Contents are in `char.settings.hotbarSlots`. Place and size are per browser. Styles start with `hot-`; `hb-` is the Homebrew page's. `actionBar` is the older action tracker's setting.
- It can replace the sheet's own actions (`hotbarOnly`, off by default), and pop out to another window (`src/popout.ts`). Browsers allow one always-in-front window per tab, so opening a second closes the first. Its title strip and background can't be removed by a site.
- The panels it opens (Active spells, Extras, Form) move by their title bar and change size from their corner (`src/ui/hotbar/Float.tsx`). Where they are and their size are kept in this browser (`panels` in the hotbar's settings), not online; ⟲ puts one back. The empty space around the hotbar and its panels lets clicks through to the sheet.
- Using something asks first, with a setting to skip that.
- What a square opens is a menu over the page, the same size as the Spells tab's, not a small card by the bar. The bar stays above it and can be used: clicking another square opens that instead, and clicking the page around it closes it. In a popped-out bar it stays beside the bar. It ends above the bar and the boxes over its squares until it's moved. It moves by a strip across its top with the move icon, and changes size from any corner; both are kept in this browser with the panels' (`panels.menu` in the hotbar's preferences), and ⟲ on the strip puts it back. It has no scroll bar unless its contents don't fit. Its heading starts with the square's icon, or the spell's spell writing.
- Dragging from the book and on the bar: a press on an entry or a square is never a text selection or the browser's own drag. What's carried under the pointer takes no pointer events (`.hot-ghost`), or the drop lands on it instead of the square.
- Not confirmed: on by default but folded to a small tab; hidden on phone-sized screens; folders one level deep.

## Taking actions
- Clicking any combat action uses it up. The target is optional.
- Dash can be taken several times in a turn, adding Speed each time.
- Things you've used can be clicked to get them back, but not marked as used by hand.
- Item actions, spells and features on others start from something the character has, never a general "cast on" menu.
- `target` (`TargetUse` in `src/engine/types.ts`) and `src/ui/UseOn.tsx` handle others. Look effects up with `effectDef(reg, id)`, as ids can carry more, such as `helped:skill.athletics`.
- **Half your Speed is always rounded up to 5 ft** (`halfSpeed`, and `ceil(speed / 10) * 5` in content): 25 ft gives 15. 3Questionmarks chose this over the 2024 rule's round down, so a 5 ft Speed can't stand up for free and every half Speed is the same.
- Stand Up (`src/engine/standUp.ts`) takes half your Speed before any Dash and ends Prone. It can't while something else keeps you Prone (Unconscious, a spell's effect), and in turn-based mode only with that much movement left. On the sheet it shows among the combat actions only while Prone; the hotbar's book always has it.
- Help on a check lists only what the helper is proficient with. Distracting an enemy targets no player: it puts a "Distracting" effect on the helper as a reminder.

## Attacking
- The Attack menu (`src/ui/AttackMenu.tsx`) is in two columns, the weapons and what they fire on the left and how it's rolled on the right, and becomes one column where there's no room. On the hotbar its card is as wide. The result goes under both, in the same menu, brought into sight.
- A spell's casting menu looks the same once it's rolled, as 3Questionmarks asked: its damage line, description, Roll and Add stay, and the rolls go in a box of their own under them (`src/ui/spells/SpellResult.tsx`), not in a pop-up. Rerolls use Roll and Add as they are (all of it, or only the damage); what's typed in Add after the roll is offered as "Add … to this roll"; Bardic Inspiration; up to five earlier rolls to go back to. Any spell that rolls damage stays open (Fireball too). Reroll has Attack only (damage stays unless the new roll turns a hit into a miss or a critical hit), and every die, d20s included, rerolls on its own. To hit + takes dice as well as numbers ("1d4", for Bless and the like), and Damage + takes plain numbers. The dice log and quick dice stay clickable while the menu is open, to roll something to add. Done closes it. Rerolling isn't another attack.
- Both results can have a number added to hit, or more damage, once the roll has been seen.

## Ready
- Ready gives a real readied action to use, with a visible reminder. An effect with `readies: true` asks what to ready; the choice is in `char.settings.readied`. Code: `src/engine/readied.ts`, `src/ui/ReadyAsk.tsx`, `src/ui/useReadied.tsx`.
- A readied spell is cast at once, spends its slot, and is held with Concentration.
- Not confirmed: the trigger is optional text; using it needs a Reaction.

## Concentration
- Damage while concentrating opens a menu of its own (`src/ui/Concentration.tsx`) with what could influence the roll. Failing ends the effect.
- Whatever would end Concentration shows `ConcWarning` (`src/ui/ConcWarning.tsx`), an obvious warning rather than a line of small text.
- Everything being concentrated on is listed with the active spells (above the hotbar and at the top of Spells), each with an End button, even with nothing else to do on later turns. That includes Concentration from a feature or an ally's cast. Ending one goes through `endEarly` (`src/engine/ongoing.ts`).
- Not confirmed: only Concentration can be ended there, as the 2024 rules allow; other lasting spells (Mage Hand, Fire Shield) have no End button, and can still be taken off in Conditions.
- A feature that changes a save after the roll (Indomitable, Lucky) should get a button in that menu. Today only Heroic and Bardic Inspiration have one.

## Taking damage
- The ▾ beside Damage opens damage by type, so Resistance, saves for half and Evasion apply: `src/ui/DamageMenu.tsx`, `src/engine/damageTaken.ts`.
- Anything that lowers damage needs a `lessDamage` effect. Damage from anywhere goes through `src/ui/useDamage.tsx`.
- Use `rollHit` in `src/engine/dice.ts` for a hit's damage: a hit deals at least 1.
- Not confirmed: half damage rounds down once, on the total; a flat reduction comes off the least resisted type first.
