// Посадкові сторінки під пошукові запити:
//  • підбірки (теплі сукні, одяг з ангори…) — з catalog.collections, фільтр за тегами/категоріями;
//  • сторінки розмірів (сукні 56 розміру…) — автоматично для категорій з size_pages: true.
// Сторінка створюється лише коли в ній достатньо товарів — порожні й «тонкі» сторінки шкодять SEO.
const { availableSizes, sizeNums, inStock } = require('./render');

const MIN_COLLECTION = 2;
const MIN_SIZE_PAGE = 3;
const SIZE_RANGE = [48, 50, 52, 54, 56, 58, 60, 62];

// Тег → матеріал (для фіду Merchant і характеристик)
const TAG_MATERIAL = {
  flis: { uk: 'фліс', ru: 'флис' },
  angora: { uk: 'ангора', ru: 'ангора' },
  krep: { uk: 'креп-дайвінг', ru: 'креп-дайвинг' },
  makhra: { uk: 'махра', ru: 'махра' },
  mikrovelvet: { uk: 'мікровельвет', ru: 'микровельвет' },
};

function matchCollection(p, f) {
  if (f.categories && !f.categories.includes(p.category)) return false;
  if (f.gender && p.gender !== f.gender) return false;
  if (f.tags && !f.tags.some((t) => (p.tags || []).includes(t))) return false;
  if (f.allTags && !f.allTags.every((t) => (p.tags || []).includes(t))) return false;
  return true;
}

// Стандартні заміри українських жіночих розмірів (половина обхвату грудей = розмір)
const measures = (n) => ({ chest: n * 2, waist: n * 2 - 18, hips: n * 2 + 8 });

function sizePageMeta(cat, n, items, cfg) {
  const min = Math.min(...items.map((p) => p.price));
  const m = measures(n);
  const nameUk = `${cat.name.uk} ${n} розміру`;
  const nameRu = `${cat.name.ru} ${n} размера`;
  return {
    id: `${cat.id}-${n}`, slug: `${cat.slug}-${n}-rozmiru`, sizePage: n, parent: cat.id,
    name: { uk: nameUk, ru: nameRu },
    h1: { uk: nameUk, ru: nameRu },
    seo_title: {
      uk: `${nameUk} — купити, ціни від ${min} грн`,
      ru: `${nameRu} — купить, цены от ${min} грн`,
    },
    seo_desc: {
      uk: `${nameUk} в наявності: ${items.length} моделей від ${min} грн. Заміри до кожної моделі, оплата при отриманні, обмін ${cfg.returnDays} днів.`,
      ru: `${nameRu} в наличии: ${items.length} моделей от ${min} грн. Замеры к каждой модели, оплата при получении, обмен ${cfg.returnDays} дней.`,
    },
    intro: {
      uk: `Моделі, які є в наявності у ${n} розмірі. Ціни від ${min} грн.`,
      ru: `Модели, которые есть в наличии в ${n} размере. Цены от ${min} грн.`,
    },
    text: {
      uk: `<h2>Як зрозуміти, що вам підходить ${n} розмір</h2><p>${n} розмір зазвичай відповідає обхвату грудей близько ${m.chest} см, талії — ${m.waist} см, стегон — ${m.hips} см. Фасони сідають по-різному, тому перед замовленням звірте свої заміри з таблицею на сторінці моделі: там вказані заміри готового виробу.</p><p>Якщо ви між розмірами, для вільних фасонів підійде менший, для приталених — більший. Сумніваєтесь — напишіть нам свої заміри, підкажемо. Оплата при отриманні, обмін і повернення ${cfg.returnDays} днів.</p>`,
      ru: `<h2>Как понять, что вам подходит ${n} размер</h2><p>${n} размер обычно соответствует обхвату груди около ${m.chest} см, талии — ${m.waist} см, бедер — ${m.hips} см. Фасоны садятся по-разному, поэтому перед заказом сверьте свои замеры с таблицей на странице модели: там указаны замеры готового изделия.</p><p>Если вы между размерами, для свободных фасонов подойдет меньший, для приталенных — больший. Сомневаетесь — напишите нам свои замеры, подскажем. Оплата при получении, обмен и возврат ${cfg.returnDays} дней.</p>`,
    },
  };
}

// Усі посадкові сторінки: [{ meta, products }]
function buildLandingPages(catalog, cfg) {
  const live = catalog.products.filter(inStock);
  const pages = [];
  for (const c of catalog.collections || []) {
    const items = live.filter((p) => matchCollection(p, c.filter || {}));
    if (items.length >= MIN_COLLECTION) pages.push({ meta: c, products: items });
  }
  for (const cat of catalog.categories.filter((c) => c.size_pages)) {
    for (const n of SIZE_RANGE) {
      const items = live.filter((p) => p.category === cat.id && availableSizes(p).flatMap(sizeNums).includes(n));
      if (items.length >= MIN_SIZE_PAGE) pages.push({ meta: sizePageMeta(cat, n, items, cfg), products: items });
    }
  }
  return pages;
}

module.exports = { buildLandingPages, TAG_MATERIAL, measures };
