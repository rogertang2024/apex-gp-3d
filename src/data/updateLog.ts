export interface UpdateLogDay {
  date: string; // e.g. '2026-12-27'
  label: string; // Human-readable day header
  updates: string[];
}

/**
 * Chronological update log (newest day first).
 * Days with no updates are skipped automatically.
 * Whenever a new update is pushed, add it to that day's entry here.
 */
export const UPDATE_LOG_ENTRIES: UpdateLogDay[] = [
  {
    date: '2026-12-28',
    label: 'December 28, 2026',
    updates: [
      'Moved the 50% off Pit Stop button directly into the main menu top navigation bar next to Garage.',
      'Added a Pit Stop button inside the Garage (2× cheaper than trackside pit stops), carried car damage over from race to race alongside fuel, tires, and DRS/ERS boost, and added a rear exhaust flame & spark boost jet while ERS Boost is active.',
      'Made higher difficulties and Championship rounds significantly tougher (Expert 1.28×, Championship +10% bonus, much faster AI corner speeds) and made road snow clearly visible at night with moonlight-lit snow sheen.',
      'Boosted token rewards for Championship rounds (1.6×) and Multiplayer races (1.5×, stackable), and increased Championship AI race pace (+7%) for tougher title rounds.',
      'Extended both Fuel and Tires to last 3.0 laps (10,200m) so you pit less often, and made DRS/ERS boost charge carry over from race to race alongside fuel and tire health.',
      'Added a 20-token tow truck penalty when dispatched, and made pit stop servicing mandatory (cannot refuse or skip) for any item at 0% after being towed.',
      'Matched garage showroom lighting and IBL reflection intensity to the race track so car paint, metallic flake, and liveries look equally vibrant in the garage.',
      'Tow truck now actively scans ahead and steers out of the way of AI and multiplayer cars, and real car/truck collision deflection, sparks, and damage remain active while being towed.',
      'Lowered pit stop service prices even further (Fuel 1–6 TOK, Tires 1–6 TOK, Repair 2–8 TOK, DRS/ERS 1–4 TOK) and added an emergency Tow Assistance grant that gives you tokens to cover needed pit services whenever you are towed to a pit stop.',
      'Improved frame rate & reduced lag: disabled heavy GTAO pass below Ultra, lowered shadow map to 1024×1024 on Low–High, capped pixel ratio at 1.5×, and simplified skybox cloud FBM from 5 to 3 octaves.',
      'Switched all speed displays across the HUD speedometer, home hero KPIs, garage stats, and tow truck toast from KM/H to MPH.',
      'Improved cornering grip, yaw turn-in authority, and ground-effect downforce while heavily reducing barrier launch lift so cars carve tight turns smoothly without flying off the road.',
      'Decreased collision damage levels for both player and AI cars (~45% less damage per hit, higher graze threshold) so cars last much longer before smoking or catching fire.',
      'Added powdery snow accumulation on top of all grandstand roofs and on upward-facing bodywork of player, AI, and multiplayer cars during Snow weather.',
      'Removed the remaining rocky brown/yellow photo texture and yellow tint on desert circuits (including Sakhir) so all outdoor circuits now feature lush mowed green F1 turf and green trees.',
      'Fixed Snow weather so the entire outside terrain is covered in a bright powdery snow blanket instead of staying dark green.',
      'Replaced rocky brown circuit ground with lush mowed F1 green turf across European and Alpine tracks.',
      'Improved engine fire flipbook shape and velocity cohesion so flames form a full, natural plume in top view as well as chase and cockpit views.',
      'AAA Visual, Lighting & UI Overhaul: richer natural colors & selective vibrance, crisp S-curve micro-contrast, brighter sunlight & deeper azure skies, clear-day fog pushed far back to remove haze, restrained bloom, lower cinematic chase camera perspective, and upgraded carbon-glass motorsport HUD/menu styling.',
      'Made pit stop repairs, fuel, new tires, and DRS/ERS recharge much cheaper (repairs now 4–18 TOK max instead of 12–65 TOK).',
      'Removed the /100 display and cap from Acceleration, Braking, Handling, Downforce, and Tire Grip so all 10 upgrade levels scale cleanly beyond 100.',
      'Expanded Garage car upgrades to 10 levels per feature (Lv 0/10 → Lv 10/10), with both token balance and per-car upgrades saved permanently across sessions.',
      'Added Token Economy: earn tokens after every race scaled by finishing position out of all cars and AI difficulty (higher place + harder difficulty = more tokens). Spend tokens in the Garage to upgrade all 6 car features (Top Speed, Acceleration, Braking, Handling, Downforce, Tire Grip) up to Lv 10, and pay for Pit Stop fuel, new tires, repairs, and DRS/ERS recharge.',
      'Upgraded smoke and engine fire to animated 4×4 (16-frame) flipbook sprite shaders with curling flames, billowing smoke rotation, frame crossfading, and stronger wet-asphalt reflection sheen in Rain/Thunderstorm.',
      'Added full atmospheric Skybox & IBL reflection system with distinct clear day, sunrise/sunset, cloudy/overcast, snow, thunderstorm, and night starfield skies baked directly into car clearcoat and wet-track reflections.',
      'Replaced wavy sine-wave car damage with realistic localized impact crumpling, exposed matte carbon-composite scuffs, subtle primer edge chips, and organic blotchy soot/ember scoring (zero repeating stripes).',
      'Added Track Realism Pack: 150m / 100m / 50m corner braking marker boards, darkened rubbered braking zones on asphalt, stacked red/white/black corner tire walls, straightaway sponsor wall banners, and grandstand roof fascia & pillar collars.',
    ],
  },
  {
    date: '2026-12-27',
    label: 'December 27, 2026',
    updates: [
      'Upgraded Watch Replay with smooth frame interpolation, true forward continuous wheel spin (no backwards aliasing), live clouds/atmosphere, and ◀ Car / Car ▶ buttons to watch any car’s perspective.',
      'Redesigned the recovery tow truck with smooth beveled ExtrudeGeometry curves (aerodynamic cab, sloped hood, flared wheel arches, twin exhausts, hydraulic boom & winch), tuned tires to 1.5 laps & fuel to 2.0 laps with race-to-race carryover, and expanded Replays to keep the last 5 races.',
      'Moved the volume dial up out of the bottom-right corner whenever touch controls are active so it no longer covers the green GAS button.',
      'Fixed 310+ km/h wall/barrier crashes that were swallowed by Rapier before damage ran, and added dramatic high-speed crash launch, spin kick, sparks, and catastrophic impact scaling.',
      'Added full phone & tablet multi-touch controls: Left/Right steering, Gas, Brake/Reverse, Boost (Space), DRS, Camera, Racing Line, Map, Reset, Shift Q−/E+, and Pause buttons (auto-shown on touch devices).',
      'Upgraded thunderstorm lightning to thick glowing 3D branching bolts (fog-piercing HDR core + electric-blue halo + sky flash) that strike visibly ahead while staying clear of the road, spectators, garages, and cars.',
      'Fixed oval wobbling wheels when the car is on fire/worn (wheels stay round while keeping worn rubber color/roughness) and added a MAX DRS / ERS (100%) pit stop service option.',
      'Upgraded the recovery tow truck with a more detailed 3D body (sloped hood, chrome grille, mirrors, exhaust stacks, toolboxes, dual rear wheels, alloy rims, hydraulic boom & winch), and removed standing roadside people outside grandstands.',
      'Added new Thunderstorm weather: very dark storm sky, heavy rain, flash lighting, and distant 3D lightning bolts kept safely away from the road, spectators, garages, and cars.',
      'Added this Update Log panel in the top navigation bar (between Replays and RACE), grouped by day.',
      'Added snow coverage across the asphalt road, shoulders, and terrain, constant wrap-around snowfall, and stronger visual wear/deflation on damaged tires.',
      'Synced remote tire wear visuals and the recovery tow truck across online multiplayer.',
      'Removed the line of water spray behind cars in rain, added the new Snow weather option, made rain slippery, and added snow rolling friction.',
      'Added the 100 km/h recovery tow truck rescue when fuel or tire health reaches 0%, plus progressive visual tire wear.',
      'Fixed Watch Replay so wheels stay attached, damage matches live racing, and smoke, fire, and shadows play back.',
      'Slightly boosted AI race pace and eased AI smoke/fire slowdowns for tighter races.',
      'Eased player smoke and fire penalties and removed constant one-sided steering pull.',
      'Made the player car 1.1× harder to damage and slightly easier to control on smoke and fire.',
      'Turned all four pit-crew mechanics in every pit stop to face directly toward the car.',
    ],
  },
  {
    date: '2026-12-24',
    label: 'December 24, 2026',
    updates: [
      'Set all pit stop services to 1.0s, paused AI during offline pit stops, and extended fuel capacity to 2.5 laps.',
      'Scaled 200+ km/h car collisions for real impact shock and locked player/AI damage in exact lockstep.',
      'Added a Main Pit Stop at the start/finish straight with a multi-select service menu (Fuel, Tires, Repair), 2-lap tires, and HUD bars.',
      'Balanced player and AI damage curves so ~5 solid bumps trigger smoke and catching fire takes much longer.',
      'Fixed high-speed AI collision damage loss, boosted spark showers, and sped up AI smoke/damage feedback.',
      'Gave AI cars equal collision damage parity and added barrier-push damage for AI.',
      'Stabilized AI race starts to hold grid lanes cleanly without left-right lane weaving.',
      'Replaced flat black plate debris with sculpted, livery-colored F1 car parts (endplates, aero flaps, shards, suspension struts).',
      'Restored additive glowing fire and wrapped auto-fitted team brand lettering onto the 3D rear-wing flap.',
      'Localized damage smoke and fire to actual impact zones (front nose, sidepods, or rear) with dynamic flickering firelight.',
      'Added visible 3D car damage: vertex dents, crumpled nose/tail, metallic scratches, scorch marks, broken aero, and bent wheel camber.',
    ],
  },
  {
    date: '2026-12-23',
    label: 'December 23, 2026',
    updates: [
      'Tuned auto-repair checkpoints to +15% repair and made smoking/burning cars harder to control.',
      'Tuned auto-repair checkpoints to +25% partial repair with progressive smoke/fire handling degradation.',
      'Added auto-repair checkpoints at 25%, 50%, and 75% of the lap with overhead arches, popups, and minimap markers.',
      'Added drive-in trackside Repair Stop bays with animated pit crew and full 3-second repair.',
      'Added glowing engine fire, embers, and ON FIRE alert when car integrity drops below 15%.',
      'Made race car damage permanent (unrepairable by resetting) and added engine smoke on heavy damage.',
      'Synced 3D wing/bodywork damage, engine smoke, and reverse motion across online multiplayer.',
      'Removed team radio and added barricade/car collision physics with 3D wing and bodywork damage.',
      'Streamlined the bottom racing HUD, removed the bottom-left trace graph, and upgraded the F1 broadcast minimap.',
      'Hid speed wind lines in top camera view and enabled brake-to-reverse driving.',
      'Matched car model, ride height, IBL reflections, and lighting between the garage showroom and race track.',
      'Added 4-player online WebRTC multiplayer, Vite code-splitting, and Rapier RigidBody compatibility fix.',
    ],
  },
  {
    date: '2026-12-17',
    label: 'December 17, 2026',
    updates: [
      'Initial GitHub release: Apex GP 3D Formula 1 Racing Simulator.',
      'Added sponsor decals, curved tire sidewall branding, multi-coat metallic micro-flake paint, and balanced garage/track lighting.',
      'Added AgX tone mapping, GTAO contact ambient occlusion, 1K Poly Haven PBR asphalt/grass textures, and wet puddles/racing groove.',
      'Brightened skies, fixed cloud appearance (clear sunny sky), upgraded background mountains/pyramids, and sped up AI cars.',
    ],
  },
  {
    date: '2026-12-16',
    label: 'December 16, 2026',
    updates: [
      'Rebuilt the home page into a 3D F1 garage showroom and fixed garage load errors.',
      'Fixed floating wheels so tires sit cleanly mounted on the wheel hubs.',
      'Expanded to 18 distinct real-world-inspired F1 circuits.',
      'Moved spectators safely back from the track and cleared road obstructions.',
    ],
  },
  {
    date: '2026-12-12',
    label: 'December 12, 2026',
    updates: [
      'Overhauled F1 car controls inspired by LibreCorsa with smoother turning and higher steering sensitivity.',
      'Added strict wrong-direction detection with warning sign and 5-second automatic turn-around.',
      'Added automatic stuck-car recovery back onto the track.',
      'Added solid car-to-car collision blocking so cars never overlap and tuned passing to feel smoother.',
      'Upgraded car visuals, removed wheel patterns, fixed blocked camera view, and redesigned the racing HUD & home page UI.',
      'Upgraded F1 engine sound effects and added an interactive rotary volume dial.',
    ],
  },
  {
    date: '2026-12-03',
    label: 'December 3, 2026',
    updates: [
      'Core game built: Apex GP 3D foundation with TypeScript + Vite + Three.js + Rapier3D 60 Hz physics, Formula 1 PBR car & cockpit dash, initial circuit, cameras (Cockpit/Front/Top), grandstands & spectators, 6 cars with garage customization, AI racers, game modes (Practice, Time Trial, Grand Prix, Qualifying, Championship), weather & time of day, procedural V6 engine audio, replay scrubbing, and unit tests.',
      'Upgraded trackside barricades to fully block leaving the track and removed grass and hills from the middle of the road.',
      'Improved car turning physics and braking behavior.',
      'Improved sky clouds and made grandstand spectators look more like real people.',
      'Fixed UI text formatting and textbox sizing.',
    ],
  },
];
