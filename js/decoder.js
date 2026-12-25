// Helper thread: unpacks shapes, so that the picture on screen never has to wait for it
import { inflate, shape } from './codec.js';
onmessage = async ({ data: { id, buf, list, model } }) => { try { const u8 = await inflate(buf), out = list.map(e => shape(u8, e, model)); postMessage({ id, out }, [...new Set(out.flatMap(o => Object.values(o).map(v => v[0].buffer)))]); } catch (e) { postMessage({ id, err: e.message }); } };
