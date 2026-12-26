# Midnight Carrom

A 3D carrom game for the browser, on computer and phone.

![Midnight Carrom](store/itch-cover.png)

**Play Live :**(https://whenwillitwork.itch.io/midnight-carrom)

## Ways to play
- **Alone:** 12 boards a night. Sink coins to reach the target, buy charms, and beat a boss on every third board. There is also a daily board.
- **Two players, same screen:** the board turns round after each turn.
- **Two players, online:** one player makes a table and shares the five-letter code.

Two-player matches use carrom rules: the queen must be covered, sinking the striker is a foul, and a double foul returns two coins.

## Run it
Needs Node 22.

```
npm install
npm run dev
```

Then open http://localhost:5173

- `npm run zip` builds a zip for itch.io
- `npm test` checks the rules and physics
- `npm run check` checks the types

## Built with
TypeScript, Three.js, PeerJS, Web Audio and esbuild.
