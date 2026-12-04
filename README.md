# Send It

A physics bouldering game for phone browsers. Puppet a ragdoll climber up graded boulder problems (V0–V7) on a gym wall.

## Play

Open `index.html` in any browser. It's a single file with no build step. It's made for touch, but a mouse works too.

- **Climb with your feet.** Drag a foot onto a higher hold and the climber stands up onto it.
- **Reach.** Drag a hand toward a hold. White circles show which holds are in reach. Drag past them and the body leans after the hand.
- **Drag the body** for big pushes. Flick it and let go to dyno.
- **Send** by matching both hands on the TOP hold.

## Physics

- Each hand and foot measures the real force going through it. The ring around it shows how close it is to slipping.
- Holds have a pull direction. Jugs work from almost any angle. Crimps and slopers only hold when you pull down, underclings when you pull up, and sidepulls when you lean away.
- Feet hold when you push down on them and pop off when your leg pulls them up.
- Your legs carry your weight. Your arms keep your balance and pull only when your feet can't hold you.
- Hanging on your arms pumps your forearms. Crimps pump you fastest.

Best attempts are saved in the browser's localStorage.
