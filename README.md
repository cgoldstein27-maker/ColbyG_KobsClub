# LUMEN motion control

Use a phone as a wireless motion controller for a 3D craft on the computer. The computer is the cockpit. The phone is the stick. Tilt it, and the ship follows.

**Live app:** https://cgoldstein27-maker.github.io/ColbyG_KobsClub/

**What this site does:** https://cgoldstein27-maker.github.io/ColbyG_KobsClub/about.html

Open the app on the computer. Scan the code on the dashboard with your phone, tap Connect, and tilt the phone.

1. Open the dashboard on a computer. It shows the craft, the connection, and live pitch, roll, and yaw.
2. Scan the code and tap Connect so the phone can share its motion.
3. Lean to dive, bank, and turn. Level the phone and the ship settles.

Control modes:

- **Attitude** matches the phone and stays on the pad.
- **Pilot** banks and flies inside the arena.
- **Hover** slides up, down, and sideways.
- **Free fly** leaves the pad and flies through space. A slider sets speed.

To run it on this machine instead:

```bash
npm install
npm start
```

Then open http://localhost:3000. The one-page explanation is at http://localhost:3000/about.html.
