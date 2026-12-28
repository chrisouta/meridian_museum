// Where every tree and shrub stands: [x, y, z, turn, size]. greenery.js plants them, the scene builder makes the trunks solid (tools/build/scene.mjs) and tools/dev/plants.mjs checks them.
export const rnd = s => { let a = s * 7919 + 13; return () => (a = (a * 16807) % 2147483647) / 2147483647; };
export function trees() {
  // oaks beside the pools and on the lawns of the forecourt; everything else in the valley grows by land.js. The place in the front row on the right belongs to the statue of Washington
  const oak = [[-24.4, -1.55, 43.6, .8, .94], [41.6, -1.6, 45.4, 2.2, 1.02]], oak2 = [[30.4, -1.55, 43.4, 4.1, .92], [-30.6, -1.55, 43.9, 5.2, .9], [-41.4, -1.6, 45.8, 1.4, 1.05]];
  const fern = [], rf = rnd(9); for (const [x, z] of [[8.5, -33.9], [11.3, -34.0], [7.2, -25.0], [8.8, -25.2], [6.7, -41.0], [5.2, -39.9], [9.9, -42.3], [12.4, -42.9], [3.4, -25.7], [5.2, -27.8], [12.4, -28.7], [12.6, -30.4], [3.0, -45.6], [9.2, -45.4], [6.2, -21.4], [12.3, -20.9]]) fern.push([x, -.11, z, rf() * 6.28, .55 + rf() * .4]);
  return { oak, oak2, cedar: [], fern,
    maple: [[8.3, -.12, -26.2, .8, 1.06], [6.6, -.12, -44.3, 2.4, .74], [-11.4, -.12, -44.6, 4.1, .7]], pine: [[9.6, -.14, -39.6, 1.2, 1.08], [11.3, -.14, -22.0, 3.6, .84], [-12.0, -.14, -35.2, 5.2, .82]],
    shrub: [[11.8, -.12, -33.0, .5, .62], [8.7, -.12, -23.0, 1.7, .5], [3.2, -.12, -42.6, 2.8, .52], [12.3, -.12, -45.2, 4.4, .66]], shrubb: [[10.7, -.12, -36.9, 2.2, .6], [5.4, -.12, -28.4, .4, .55], [-10.9, -.12, -39.0, 3.3, .5], [2.6, -.12, -22.3, 5.1, .5]], pachira: [[-3.2, .93, 20.25, .6, .95], [3.2, .93, 20.25, 3.4, .95]] }; }
// how thick a trunk is where people walk, for size 1
export const TRUNK = { oak: .24, oak2: .24, cedar: .35, maple: .18, pine: .16 };
