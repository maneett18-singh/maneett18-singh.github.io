# Maneet Singh, portfolio

Live at https://maneett18-singh.github.io. Every push to `main` rebuilds and publishes it.

Static site built with Vite and three.js.

```bash
npm install
npm run dev      # http://localhost:5178
npm run build    # writes dist/, ready for any static host
```

| What | Where |
|---|---|
| All text and links | `index.html` |
| Colours, type, layout | `src/style.css` (colours are at the top) |
| Episode timing, bin colours, table heights | `src/scene/episode.js` |
| G2 joints and inverse kinematics | `src/scene/kinematics.js` |
| Rendering, lights, robot cameras | `src/scene/hero.js` |
| CV download | `public/Maneet_Singh_CV.pdf` |

The G2 geometry is from [AgibotTech/genie_sim_robot_model](https://github.com/AgibotTech/genie_sim_robot_model)
(commit fb6de335, Apache-2.0), converted by `tools/build_g2.py`. Keep `public/models/G2-LICENSE.txt`,
`public/models/G2-THIRD_PARTY_NOTICES.txt` and the footer credit when you publish.
