// Helper thread: prints cards, signs and banners, so that walking up to a work never has to wait for its label
import { Cards } from './cards.js';
const FACES = { Marcellus: 'marcellus', 'Noto Sans JP': 'sans-jp', 'Noto Sans SC': 'sans-sc', 'Noto Serif JP': 'serif-jp', 'Noto Serif SC': 'serif-sc' }, at = p => new URL(p, import.meta.url).href; let cards;
async function begin({ small, content, man }) {
  if (!self.fonts) throw new Error('no fonts on a helper thread');
  // Standalone card checks can still start the worker without a museum page.
  if (!content) [content, man] = await Promise.all(['content', 'manifest'].map(async f =>
    (await fetch(at('../data/' + f + '.json'))).json()));
  await Promise.all(Object.entries(FACES).map(async ([name, f]) => {
    const url = at('../fonts/' + f + '.woff2');
    self.fonts.add(await new FontFace(name, 'url("' + url + '")').load());
  }));
  return new Cards(content, man, small);
}
onmessage = async ({ data }) => {
  const { id, k, bb, lang, item } = data;
  if (!id) {
    cards = begin(data);
    cards.catch(e => postMessage({ dead: e.message }));
    return;
  }
  try {
    const printer = await cards;
    if (item) printer.ix[item.id] = item;
    const cv = await printer.draw(k, bb, lang);
    const out = cv?.transferToImageBitmap();
    postMessage({ id, out }, out ? [out] : []);
  } catch (e) {
    postMessage({ id, err: e.message });
  }
};
