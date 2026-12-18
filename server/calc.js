'use strict';

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function baseDivisor(unit) {
  return unit === 'kg' || unit === 'L' ? 1000 : 1;
}

function qtyLabel(unit) {
  if (unit === 'kg') return 'غ';
  if (unit === 'L') return 'مل';
  return 'وحدة';
}

function unitLabel(unit) {
  if (unit === 'kg') return 'كغ';
  if (unit === 'L') return 'لتر';
  return 'وحدة';
}

// recipe: {portions, waste_pct, overhead_pct, tva_pct, margin_pct, price_override}
// items: [{id, ingredient_id, name, qty, unit}]  qty in g / ml / units
// ingMap: {id: {name, unit, price}}
function computeRecipe(recipe, items, ingMap) {
  const portions = Math.max(1, Number(recipe.portions) || 1);
  const wastePct = Number(recipe.waste_pct) || 0;
  const overheadPct = Number(recipe.overhead_pct) || 0;
  const tvaPct = Number(recipe.tva_pct) || 0;
  const marginPct = Number(recipe.margin_pct) || 0;
  const override = recipe.price_override === null || recipe.price_override === undefined || recipe.price_override === ''
    ? null
    : Number(recipe.price_override);

  const lines = (items || []).map((it) => {
    const ing = ingMap[it.ingredient_id];
    const unit = ing ? ing.unit : it.unit;
    const price = ing ? Number(ing.price) : Number(it.unit_price) || 0;
    const name = ing ? ing.name : it.name;
    const perBase = price / baseDivisor(unit);
    const cost = (Number(it.qty) || 0) * perBase;
    return {
      id: it.id,
      ingredient_id: it.ingredient_id,
      name,
      qty: Number(it.qty) || 0,
      unit,
      qty_label: qtyLabel(unit),
      price: round2(price),
      unit_label: unitLabel(unit),
      cost: round2(cost),
      share: 0
    };
  });

  const materials = lines.reduce((s, l) => s + l.cost, 0);
  lines.forEach((l) => {
    l.share = materials > 0 ? round2((l.cost / materials) * 100) : 0;
  });

  const waste = materials * (wastePct / 100);
  const overhead = materials * (overheadPct / 100);
  const total = materials + waste + overhead;

  const pvHT = override !== null && override > 0
    ? override / (1 + tvaPct / 100)
    : (marginPct >= 100 ? 0 : total / (1 - marginPct / 100));
  const pvTTC = pvHT * (1 + tvaPct / 100);
  const marge = pvHT - total;
  const margePct = pvHT > 0 ? (marge / pvHT) * 100 : 0;

  return {
    lines,
    materials: round2(materials),
    waste: round2(waste),
    overhead: round2(overhead),
    total: round2(total),
    materials_per_portion: round2(materials / portions),
    cost_per_portion: round2(total / portions),
    pv_ht: round2(pvHT),
    pv_ttc: round2(pvTTC),
    pv_ht_per_portion: round2(pvHT / portions),
    pv_ttc_per_portion: round2(pvTTC / portions),
    marge: round2(marge),
    marge_per_portion: round2(marge / portions),
    marge_pct: round2(margePct),
    price_mode: override !== null && override > 0 ? 'manual' : 'margin',
    suggested_ttc: round2(Math.ceil(pvTTC))
  };
}

module.exports = { computeRecipe, round2, qtyLabel, unitLabel };
