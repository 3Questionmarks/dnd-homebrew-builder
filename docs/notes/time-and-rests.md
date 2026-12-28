# Rests, time, crafting and downtime

## Homebrew rests
All are rules that start off.
- **Limited Short Rests:** 2 per Long Rest to begin with, as in Baldur's Gate 3.
- **Full Rest:** about 2 days, with small interruptions allowed. At most 5 Long Rests per Full Rest. A Long Rest then restores 50% of Hit Points and Hit Dice and a Full Rest 100%. During a Long Rest you can spend the Hit Dice it gives back.
- **Food:** a Long Rest needs 10 food a person, a Full Rest twice that. Rations are worth 10. "Food is provided" rests without using supplies.
- **Short on food** gives a partial rest: the share of food is a budget of points. A Long Rest ability costs 1, a Short Rest one ½, and the player picks. A Full Rest needs all its food.
- **Hour by hour:** a Long Rest is 8 hours and a Full Rest 48. Points are spread over the hours in an order the player sets, with 25% of maximum Hit Points costing 1. Exhaustion, counters and effects change at the end. An interruption keeps what was recovered; going on adds an hour. A Full Rest stopped after 8 hours counts as a Long Rest.

## Rests from spells
- A Short Rest a spell gives (Prayer of Healing) opens the usual Short Rest menu, with no time passing, no food, no projects or attuning, and not counted among the limited Short Rests. Closing it lets the rest go. `given` in `src/ui/RestPanel.tsx`.

## Party time
- Turns pass from creature to creature. Your actions come back when your own turn starts, and 6 seconds pass when the round moves on. End turn can be undone until the next creature uses something, and by the DM always. Turn order never locks a sheet.
- Only Timekeepers move party time or start party rests. If every holder of a permission has split off, the main party can all do it. In a split group, roles don't matter for time. Resting alone is only for your own split group.
- Someone who misses the rest request counts as away, not declined, and chooses what they recover when they're back.
- `newTurn` moves only that character's own clock, so a shared clock mustn't follow it.
- Not confirmed: a group rejoins at once when the clocks match; nobody can join a group whose clock is earlier; people who were away eat only their own food; downtime can be joined, left and changed part-way.

## Time requests
- What takes time (attuning, identifying, recovering arrows) waits in a menu the whole party sees, and the timekeeper passes it with one press. Different players' requests run together; one player's add up. `src/engine/busy.ts`, `src/online/timeAsks.ts`, `src/ui/TimeAsks.tsx`.
- To make something take time, add a kind of `TimeTask` and what comes of it in `finish`.
- Not confirmed: shorter things go first; no passing time from the menu during a fight or rest.
- Putting armor on or off isn't timed.

## Day length
- Hours in a day, and dawn and dusk per month, are set in the calendar rules. Use `dayOf`, `dayLength`, `sunIn` and `dawnsFrom` in `src/engine/calendar.ts`, never 86400 or a fixed dawn.
- Not confirmed: days are 2 to 100 whole hours; an hour stays an hour, so a Long Rest is still 8.

## Projects: crafting, training and the rest
- Proficiency and tools are enforced, for helpers too, and can be changed per project (a druid's item might take Nature). Everything is a rule to switch or set, showing the 2024 and Xanathar's values. `src/engine/projects.ts`, `src/ui/Projects.tsx`.
- An optimal place is ×2 and up to the DM. There's a helper limit and optional diminishing returns, which one project can leave out.
- Materials are needed for each day's progress, with an override. They're used in proportion to the work done.
- The thing being made is an item in the inventory with a weight, once work has begun, and holds its project (`entry.project`), so someone else can be given it and go on. Materials can be linked to items there, but aren't put there by themselves.
- An item can have its own time (`craftHours`), used only with the rule `itemTimes`. The app's times in `src/engine/craftTimes.ts` are guesses.
- Custom training has times and costs per kind of proficiency, and an option for Expertise. A trainer's skill changes both. Apart from about 500 hours for a language and 200 for a weapon, the numbers are guesses.
- Features can set the stat `workSpeed`.
- Not confirmed: everyone's speeds add up; a half-made item gains weight as materials go in; complications are only written down.
- Xanathar's values are second-hand and its scroll table is from memory, so check them against the book if they matter.
