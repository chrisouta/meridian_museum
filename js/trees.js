// Where every tree and shrub stands: [x, y, z, turn, size]. greenery.js plants them, the scene builder makes the trunks solid (tools/build/scene.mjs) and tools/dev/plants.mjs checks them.
export const rnd = s => { let a = s * 7919 + 13; return () => (a = (a * 16807) % 2147483647) / 2147483647; };
export function trees() {
  // two rows of oaks on each side of the pools, free-standing trees on the lawns; the first place of the inner row on the right belongs to the statue of Washington
  const r = rnd(5), oak = [], oak2 = []; for (const s of [-1, 1]) for (let i = 0; i < 5; i++) for (const x of [24.2, 30.4]) { const L = r() > .5 ? oak : oak2, t = [s * (x + r() * .3), -1.55, 44.5 + i * 9.2 + r() * .4, r() * 6.28, .88 + r() * .16]; if (s > 0 && !i && x < 25) continue; L.push(t); }
  for (const [x, z, s] of [[41, 47, 1.2], [50, 60, 1.35], [40, 68, 1.1], [54, 76, 1.3], [44, 82, 1.1], [-42, 49, 1.25], [-52, 58, 1.1], [-41, 66, 1.3], [-50, 74, 1.2], [-43, 83, 1.05]]) (r() > .5 ? oak : oak2).push([x, -1.6, z, r() * 6.28, s]);
  const fern = [], rf = rnd(9); for (const [x, z] of [[8.5, -33.9], [11.3, -34.0], [7.2, -25.0], [8.8, -25.2], [6.7, -41.0], [5.2, -39.9], [9.9, -42.3], [12.4, -42.9], [3.4, -25.7], [5.2, -27.8], [12.4, -28.7], [12.6, -30.4], [3.0, -45.6], [9.2, -45.4], [6.2, -21.4], [12.3, -20.9]]) fern.push([x, -.11, z, rf() * 6.28, .55 + rf() * .4]);
  return { oak, oak2, cedar: [[56, -1.6, 34, 1, 1.0], [-56, -1.6, 35, 2, 1.05], [61, -1.6, 46, 3, .9], [-61, -1.6, 47, .4, .95]], fern,
    maple: [[8.3, -.12, -26.2, .8, 1.06], [6.6, -.12, -44.3, 2.4, .74], [-11.4, -.12, -44.6, 4.1, .7]], pine: [[9.6, -.14, -39.6, 1.2, 1.08], [11.3, -.14, -22.0, 3.6, .84], [-12.0, -.14, -35.2, 5.2, .82]],
    shrub: [[11.8, -.12, -33.0, .5, .62], [8.7, -.12, -23.0, 1.7, .5], [3.2, -.12, -42.6, 2.8, .52], [12.3, -.12, -45.2, 4.4, .66]], shrubb: [[10.7, -.12, -36.9, 2.2, .6], [5.4, -.12, -28.4, .4, .55], [-10.9, -.12, -39.0, 3.3, .5], [2.6, -.12, -22.3, 5.1, .5]], pachira: [[-3.1, .93, 14.1, .6, 1.12], [3.1, .93, 14.1, 3.4, 1.12]] }; }
// how thick a trunk is where people walk, for size 1
export const TRUNK = { oak: .24, oak2: .24, cedar: .35, maple: .18, pine: .16 };
