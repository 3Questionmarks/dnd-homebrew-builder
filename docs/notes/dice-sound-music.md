# 3D dice, sounds and music

## 3D dice
- Results come from `src/engine/dice.ts`, never from the animation. `src/dice3d/tumble.ts` works out the throw first, then turns each die so the result is on top.
- Any roll through `roller.push` or `roller.roll` shows dice. A new place that shows a result at once must be added to `.dice-rolling` in `index.css`, or it gives the result away before they land.
- Looks and styles: `src/engine/diceLook.ts`; settings: `src/ui/DiceSettings.tsx`. A new look option must also be in `TemplateLook` and `readLook` (`src/engine/diceShare.ts`), or it's lost in templates and for other players.
- A new effect needs an id in `EFFECTS`, a maker in `src/dice3d/effects.ts`, a name in `DiceSettings.tsx`, a sound and a credit. Each effect has its own colour, and their order is their layers, with the die as one of them.
- Dice hit the edges of the screen. Physics sliders have a lowest and highest, and every die picks its own values between them.
- Other players' dice show on your screen for rolls that aren't private, and can be switched off for each player.
- Not confirmed: on by default; dragon on 20 and skull on 1; pips only on the d6 and off; uploaded face pictures aren't sent to others.

- What a death save leads to waits until the dice have stopped (`afterDice`), so the sheet doesn't give it away.

## Sounds
- **No AI or code-generated sounds.** Real recordings beat built-up ones. Happy sounds climb and end on a major chord. Offer a few takes, as Claude can't hear them.
- `src/sound/` plays them, and `tools/make-sounds.mjs` mixes the files (needs ffmpeg). Each needs its maker in `src/sound/credits.ts`.
- Check every recording's licence on its own page. A package that says everything in it is CC0 was wrong about at least one.
- Not confirmed: on by default at 50%; others' dice quieter; alerts for notices, requests, your turn, level up and trading, but not for rolls, damage or conditions.

## Jukebox
- Uploads and YouTube. **Spotify was taken out** as its player is too limited; don't offer it again.
- YouTube's video must stay visible, at least 200 by 200 pixels, uncovered. Playlists give at most 200 videos without a key.
- It isn't at the bottom of the screen: keep that edge free. An icon to the right of Quests opens it, it can be dragged and resized, and it pops out to its own window (`src/popout.ts`).
- Each control has its own permission: play, skip, queue, pick, edit. No role has any to begin with.
- A page that starts a song late stays late (`src/music/deck.ts`). Jumping to the shared clock made songs skip.
- Players have playlists of their own for when the DM isn't playing anything. Not confirmed: the DM's music pauses theirs, which goes on after.
- Songs are dragged into order, only when sorted by hand, so sorting never loses that order.
