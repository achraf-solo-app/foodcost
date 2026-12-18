'use strict';

// أسعار تقديرية بالمغرب (دجنبر 2026) — يمكن تعديلها من داخل التطبيق
const INGREDIENTS = [
  ['صدر الدجاج (بلان دي بولي)', 'kg', 65],
  ['لحم البقر المفروم', 'kg', 95],
  ['لحم الغنم', 'kg', 110],
  ['سمك لوت', 'kg', 130],
  ['سمك سردين', 'kg', 25],
  ['طماطم', 'kg', 7],
  ['بصلة', 'kg', 6],
  ['ثوم', 'kg', 45],
  ['بطاطا', 'kg', 5],
  ['جزر', 'kg', 6],
  ['فلفل أخضر', 'kg', 12],
  ['ليمون', 'unit', 2.5],
  ['أفوكادو', 'unit', 12],
  ['زيت الزيتون', 'L', 120],
  ['زيت المائدة', 'L', 22],
  ['زبدة', 'kg', 90],
  ['حليب', 'L', 9],
  ['كريمة طازجة (crème fraîche)', 'L', 45],
  ['جبن بارميزان', 'kg', 260],
  ['جبن شيدر', 'kg', 110],
  ['بيض', 'unit', 1.8],
  ['دقيق (فرينة)', 'kg', 8],
  ['سكر', 'kg', 9],
  ['شوكولاتة (couverture)', 'kg', 110],
  ['أرز', 'kg', 14],
  ['معكرونة (باستا)', 'kg', 12],
  ['خبز برغر', 'unit', 2.5],
  ['ريحان طازج', 'kg', 30],
  ['حب الصنوبر (زريعة الصنوبر)', 'kg', 900],
  ['عسل', 'kg', 100],
  ['ملح', 'kg', 3],
  ['خميرة كيميائية', 'kg', 60]
];

async function seedIfEmpty(store) {
  const c = await store.count();
  if (c.ingredients > 0 || c.recipes > 0) return false;

  const map = {};
  for (const [name, unit, price] of INGREDIENTS) {
    const g = await store.createIngredient({ name, unit, price });
    map[name] = g;
  }

  const recipe = await store.createRecipe({
    name: 'سلطة أفوكادو بالدجاج',
    category: 'سلطات',
    portions: 2,
    waste_pct: 5,
    overhead_pct: 15,
    tva_pct: 10,
    margin_pct: 70,
    notes: 'طبق بارد، يتحضر ف 10 دقايق. مثال: بدلو أو حيدوه من بعد ما تصاوبو وصفاتكم.'
  });

  const lines = [
    ['صدر الدجاج (بلان دي بولي)', 250],
    ['أفوكادو', 2],
    ['طماطم', 150],
    ['بصلة', 50],
    ['ليمون', 1],
    ['زيت الزيتون', 20],
    ['ملح', 3]
  ];
  for (const [name, qty] of lines) {
    const g = map[name];
    await store.addItem(recipe.id, {
      ingredient_id: g.id,
      name: g.name,
      qty,
      unit: g.unit,
      unit_price: g.price
    });
  }
  return true;
}

module.exports = { seedIfEmpty, INGREDIENTS };
