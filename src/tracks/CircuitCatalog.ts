import * as THREE from 'three';

export type CircuitBiome = 'desert' | 'street_harbor' | 'alpine' | 'european';

export interface CircuitDefinition {
  id: string;
  name: string;
  country: string;
  lengthLabel: string;
  turns: number;
  inspiration: string;
  biome: CircuitBiome;
  controlPoints: THREE.Vector3[];
}

const p = (x: number, z: number): THREE.Vector3 => new THREE.Vector3(x, 0, z);

/**
 * 18 distinct Formula 1 circuits sculpted after the iconic real-world F1 calendar silhouettes
 * (Bahrain, Jeddah, Melbourne, Suzuka, Shanghai, Imola, Monaco, Montreal, Barcelona,
 * Spielberg, Silverstone, Hungaroring, Spa, Zandvoort, Monza, Baku, COTA, Interlagos).
 *
 * Opening control points form each circuit's start/finish straight.
 * Every non-adjacent corridor maintains >= 26m clearance so barriers never overlap.
 */
export const CIRCUIT_CATALOG: CircuitDefinition[] = [
  // 1. BAHRAIN (Sakhir) — Flat bottom straight, tall left Turn 1-4 peak, deep inner V-valley, angled right peak
  {
    id: 'bahrain-sakhir',
    name: 'Sakhir Desert Circuit',
    country: 'Bahrain',
    lengthLabel: '5.41 km',
    turns: 15,
    inspiration: 'Bahrain (Sakhir)',
    biome: 'desert',
    controlPoints: [
      p(260, 180), p(40, 180), p(-240, 180), p(-280, 145), p(-230, -30),
      p(-205, -175), p(-145, -185), p(-65, -75), p(-135, 10), p(-80, 85),
      p(45, 95), p(120, 40), p(25, -35), p(70, -145), p(145, -135),
      p(225, 10), p(300, 130),
    ],
  },

  // 2. SAUDI ARABIA (Jeddah) — Ultra-long diagonal coastal ribbon with fast sweeping kinks & end hairpins
  {
    id: 'jeddah-corniche',
    name: 'Red Sea Corniche',
    country: 'Saudi Arabia',
    lengthLabel: '6.17 km',
    turns: 27,
    inspiration: 'Jeddah Corniche',
    biome: 'desert',
    controlPoints: [
      p(-330, 210), p(-180, 135), p(-30, 50), p(110, -25), p(245, -110),
      p(365, -195), p(415, -245), p(375, -275), p(260, -195), p(150, -120),
      p(65, -110), p(-20, -30), p(-115, 25), p(-195, 50), p(-275, 115),
      p(-375, 170), p(-405, 225),
    ],
  },

  // 3. AUSTRALIA (Albert Park) — Wide rounded top-left lakeside lobe, flowing waist, squared right stadium
  {
    id: 'melbourne-lakeside',
    name: 'Melbourne Lakeside Park',
    country: 'Australia',
    lengthLabel: '5.28 km',
    turns: 14,
    inspiration: 'Melbourne (Albert Park)',
    biome: 'street_harbor',
    controlPoints: [
      p(-160, 150), p(15, 165), p(185, 190), p(265, 150), p(295, 65),
      p(245, 5), p(155, 25), p(85, -15), p(-10, -35), p(-65, -120),
      p(-140, -195), p(-255, -190), p(-315, -115), p(-275, -20), p(-295, 75),
      p(-245, 140),
    ],
  },

  // 4. JAPAN (Suzuka) — Sweeping diagonal S-ribbon from bottom-left up to top-right Spoon hook
  {
    id: 'suzuka-sakura',
    name: 'Sakura Grand Prix Circuit',
    country: 'Japan',
    lengthLabel: '5.81 km',
    turns: 18,
    inspiration: 'Suzuka',
    biome: 'alpine',
    controlPoints: [
      p(-310, 200), p(-170, 185), p(-35, 160), p(55, 110), p(35, 20),
      p(100, -45), p(195, -90), p(285, -155), p(375, -225), p(405, -270),
      p(345, -280), p(245, -210), p(145, -155), p(55, -110), p(-20, -35),
      p(-60, 45), p(-160, 95), p(-275, 115), p(-370, 155),
    ],
  },

  // 5. CHINA (Shanghai) — Iconic "上" silhouette: long flat bottom straight, tall spine to snail, wide upper-right arm
  {
    id: 'shanghai-orient',
    name: 'Shanghai International',
    country: 'China',
    lengthLabel: '5.45 km',
    turns: 16,
    inspiration: 'Shanghai',
    biome: 'european',
    controlPoints: [
      p(-330, 195), p(-90, 195), p(185, 195), p(295, 195), p(315, 155),
      p(255, 125), p(145, 125), p(90, 50), p(120, -40), p(265, -45),
      p(295, -95), p(165, -115), p(75, -115), p(35, -195), p(-45, -215),
      p(-95, -155), p(-65, -55), p(-135, 55), p(-235, 130), p(-345, 150),
    ],
  },

  // 6. ITALY (Imola) — Tilted boot pointing up-right: long sweeping top straight to narrow Tosa toe, chunky heel
  {
    id: 'imola-santerno',
    name: 'Autodromo Santerno',
    country: 'Italy',
    lengthLabel: '4.91 km',
    turns: 19,
    inspiration: 'Imola',
    biome: 'alpine',
    controlPoints: [
      p(-220, -85), p(-45, -115), p(145, -125), p(315, -175), p(370, -145),
      p(305, -65), p(195, -15), p(110, 10), p(45, 5), p(-25, 35),
      p(-80, 115), p(-135, 165), p(-255, 160), p(-320, 135), p(-275, 65),
      p(-255, -20),
    ],
  },

  // 7. MONACO (Monte Carlo) — Narrow curving harbor S-hook from bottom-left up through Casino & right along seafront
  {
    id: 'monaco-harbor',
    name: 'Monte Carlo Harbor',
    country: 'Monaco',
    lengthLabel: '3.34 km',
    turns: 19,
    inspiration: 'Monaco',
    biome: 'street_harbor',
    controlPoints: [
      p(-265, 220), p(-280, 100), p(-245, -25), p(-160, -70), p(-60, -45),
      p(50, -45), p(165, -105), p(275, -175), p(315, -150), p(250, -70),
      p(145, -15), p(30, 35), p(-70, 35), p(-155, 15), p(-200, 85),
      p(-195, 195), p(-235, 245),
    ],
  },

  // 8. CANADA (Montreal) — Long horizontal island spindle: rounded left lobe tapering to sharp right hairpin
  {
    id: 'montreal-island',
    name: 'Montreal Island Circuit',
    country: 'Canada',
    lengthLabel: '4.36 km',
    turns: 14,
    inspiration: 'Montreal (Gilles Villeneuve)',
    biome: 'street_harbor',
    controlPoints: [
      p(-165, -135), p(10, -85), p(180, -15), p(330, 85), p(395, 135),
      p(355, 165), p(225, 105), p(75, 55), p(-80, 30), p(-215, 0),
      p(-335, -35), p(-385, -80), p(-325, -130), p(-250, -155),
    ],
  },

  // 9. SPAIN (Barcelona) — Wide shoe silhouette: long flat bottom straight, tall left bend, top-right notch
  {
    id: 'barcelona-catalunya',
    name: 'Catalunya GP Circuit',
    country: 'Spain',
    lengthLabel: '4.66 km',
    turns: 14,
    inspiration: 'Barcelona-Catalunya',
    biome: 'european',
    controlPoints: [
      p(260, 145), p(30, 145), p(-210, 145), p(-310, 105), p(-335, 20),
      p(-275, -75), p(-165, -135), p(-55, -125), p(-25, -45), p(40, -10),
      p(105, -75), p(165, -145), p(265, -135), p(325, -55), p(275, 20),
      p(315, 90),
    ],
  },

  // 10. AUSTRIA (Spielberg / Red Bull Ring) — Sharp 3-straight alpine triangle with deep middle V-notch
  {
    id: 'spielberg-styria',
    name: 'Styria Alpine Ring',
    country: 'Austria',
    lengthLabel: '4.32 km',
    turns: 10,
    inspiration: 'Red Bull Ring (Austria)',
    biome: 'alpine',
    controlPoints: [
      p(215, 175), p(0, 175), p(-265, 175), p(-295, 145), p(-180, 35),
      p(-65, -95), p(5, -155), p(50, -110), p(-15, -5), p(20, 60),
      p(95, 10), p(175, -130), p(265, -195), p(305, -145), p(275, 10),
      p(255, 145),
    ],
  },

  // 11. UNITED KINGDOM (Silverstone) — Angular arrowhead polygon pointing down-right (Hangar straight bottom-right)
  {
    id: 'silverstone-apex',
    name: 'Apex International Circuit',
    country: 'United Kingdom',
    lengthLabel: '5.89 km',
    turns: 18,
    inspiration: 'Silverstone',
    biome: 'european',
    controlPoints: [
      p(-255, -135), p(-95, -185), p(75, -190), p(180, -120), p(295, -35),
      p(345, 55), p(255, 165), p(155, 215), p(65, 125), p(-15, 25),
      p(-75, -55), p(-150, -35), p(-135, 65), p(-195, 155), p(-275, 130),
      p(-315, 20), p(-305, -80),
    ],
  },

  // 12. HUNGARY (Hungaroring) — Tall vertical wrench/boot: flat bottom straight, tall vertical left spine, wavy right
  {
    id: 'hungaroring-danube',
    name: 'Danube Valley Circuit',
    country: 'Hungary',
    lengthLabel: '4.38 km',
    turns: 14,
    inspiration: 'Hungaroring',
    biome: 'european',
    controlPoints: [
      p(165, 240), p(-5, 240), p(-175, 240), p(-205, 195), p(-125, 140),
      p(-115, 25), p(-125, -105), p(-195, -195), p(-150, -255), p(-55, -240),
      p(35, -165), p(145, -125), p(180, -45), p(105, 15), p(165, 95),
      p(195, 185),
    ],
  },

  // 13. BELGIUM (Spa-Francorchamps) — Iconic pistol silhouette: pointed Kemmel barrel down-left, curved grip right
  {
    id: 'spa-ardennes',
    name: 'Ardennes GP Circuit',
    country: 'Belgium',
    lengthLabel: '7.00 km',
    turns: 19,
    inspiration: 'Spa-Francorchamps',
    biome: 'alpine',
    controlPoints: [
      p(-345, 165), p(-225, 25), p(-85, -75), p(65, -145), p(235, -195),
      p(350, -155), p(375, -90), p(275, -60), p(175, -55), p(235, 25),
      p(345, 115), p(325, 175), p(215, 160), p(105, 85), p(-15, 55),
      p(-155, 85), p(-280, 150), p(-365, 200),
    ],
  },

  // 14. NETHERLANDS (Zandvoort) — Iconic tall narrow seahorse / question-mark
  {
    id: 'zandvoort-dunes',
    name: 'North Sea Dunes Circuit',
    country: 'Netherlands',
    lengthLabel: '4.26 km',
    turns: 14,
    inspiration: 'Zandvoort',
    biome: 'desert',
    controlPoints: [
      p(165, 240), p(-10, 240), p(-185, 240), p(-210, 195), p(-115, 155),
      p(-65, 55), p(-95, -60), p(-155, -175), p(-130, -255), p(-40, -255),
      p(15, -210), p(-35, -155), p(-5, -65), p(45, 25), p(145, 100),
      p(205, 185),
    ],
  },

  // 15. ITALY (Monza) — Iconic hockey-stick / axe: long diagonal handle down-left, sweeping head top-right
  {
    id: 'monza-veloce',
    name: 'Autodromo Veloce',
    country: 'Italy',
    lengthLabel: '5.79 km',
    turns: 11,
    inspiration: 'Monza',
    biome: 'european',
    controlPoints: [
      p(-145, 255), p(-75, 95), p(-5, -75), p(55, -215), p(145, -245),
      p(255, -205), p(305, -125), p(245, -55), p(135, -65), p(85, -15),
      p(45, 95), p(-10, 210), p(-95, 285), p(-165, 290),
    ],
  },

  // 16. AZERBAIJAN (Baku) — Iconic key / frying-pan: rounded Old Town loop left, twin neck, long boulevard right
  {
    id: 'baku-caspian',
    name: 'Caspian Street Circuit',
    country: 'Azerbaijan',
    lengthLabel: '6.00 km',
    turns: 20,
    inspiration: 'Baku City Circuit',
    biome: 'street_harbor',
    controlPoints: [
      p(355, 165), p(195, 100), p(45, 35), p(-95, -20), p(-185, 25),
      p(-315, 10), p(-365, -80), p(-315, -175), p(-210, -185), p(-135, -110),
      p(-35, -70), p(110, -10), p(265, 50), p(385, 100), p(395, 145),
    ],
  },

  // 17. USA (Austin / COTA) — Sharp diagonal dagger pointing up-right: needle Turn 1 peak, jagged Esses, bottom stadium
  {
    id: 'cota-lonestar',
    name: 'Lone Star GP Circuit',
    country: 'United States',
    lengthLabel: '5.51 km',
    turns: 20,
    inspiration: 'Austin (COTA)',
    biome: 'european',
    controlPoints: [
      p(-235, 170), p(-125, 120), p(-15, 65), p(120, -15), p(265, -115),
      p(365, -205), p(335, -235), p(220, -180), p(120, -115), p(45, -135),
      p(-20, -70), p(-85, -90), p(-145, -25), p(-230, -5), p(-335, 55),
      p(-345, 115), p(-275, 130), p(-270, 215), p(-215, 225),
    ],
  },

  // 18. BRAZIL (Interlagos) — Compact sweeping kidney/snail: fast outer oval & deep curling infield hook
  {
    id: 'interlagos-paulista',
    name: 'Autódromo Paulista',
    country: 'Brazil',
    lengthLabel: '4.31 km',
    turns: 15,
    inspiration: 'Interlagos (São Paulo)',
    biome: 'european',
    controlPoints: [
      p(165, 195), p(-20, 200), p(-205, 165), p(-295, 65), p(-280, -85),
      p(-220, -175), p(-145, -155), p(-145, -45), p(-185, 45), p(-115, 105),
      p(-15, 70), p(-45, -35), p(-5, -145), p(115, -175), p(245, -95),
      p(295, 25), p(260, 145),
    ],
  },
];
