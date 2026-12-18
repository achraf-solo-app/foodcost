'use strict';

/* ============ helpers ============ */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));

const state = { ingredients: [], recipes: [] };

const fmt = (n) => (Number(n) || 0).toFixed(2).replace('.', ',');
const money = (n) => `<span class="num">${fmt(n)}</span> د.م`;
const fmtQty = (n) => {
  const v = Number(n) || 0;
  return Math.abs(v - Math.round(v)) < 0.005 ? String(Math.round(v)) : fmt(v);
};
const pctTxt = (n) => `<span class="num">${(Number(n) || 0).toFixed(1).replace('.', ',')}</span>%`;
const esc = (s) =>
  String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const UNIT_LABEL = { kg: 'كغ', L: 'لتر', unit: 'وحدة' };
const QTY_LABEL = { kg: 'غ', L: 'مل', unit: 'وحدة' };
const CATEGORIES = ['سلطات', 'مقبلات', 'أطباق رئيسية', 'ساندويتش وبرغر', 'باستا', 'حلويات', 'مشروبات', 'فطور'];

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), 2200);
}

async function api(path, method = 'GET', body) {
  const res = await fetch('/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'وقع مشكل ف الاتصال');
  return data;
}

async function reload() {
  const d = await api('/state');
  state.ingredients = d.ingredients;
  state.recipes = d.recipes;
}

/* ============ client-side cost math (mirror of server) ============ */
function compute(recipe) {
  const ingMap = {};
  state.ingredients.forEach((g) => { ingMap[g.id] = g; });
  const div = (u) => (u === 'kg' || u === 'L' ? 1000 : 1);
  const lines = (recipe.items || []).map((it) => {
    const ing = ingMap[it.ingredient_id];
    const unit = ing ? ing.unit : it.unit;
    const price = ing ? Number(ing.price) : Number(it.unit_price) || 0;
    const cost = ((Number(it.qty) || 0) * price) / div(unit);
    return {
      ...it,
      unit,
      price,
      name: ing ? ing.name : it.name,
      cost,
      qty_label: QTY_LABEL[unit] || 'وحدة',
      unit_label: UNIT_LABEL[unit] || 'وحدة'
    };
  });
  const materials = lines.reduce((s, l) => s + l.cost, 0);
  lines.forEach((l) => { l.share = materials > 0 ? (l.cost / materials) * 100 : 0; });

  const portions = Math.max(1, Number(recipe.portions) || 1);
  const wastePct = Number(recipe.waste_pct) || 0;
  const overheadPct = Number(recipe.overhead_pct) || 0;
  const tvaPct = Number(recipe.tva_pct) || 0;
  const marginPct = Number(recipe.margin_pct) || 0;
  const override = recipe.price_override === null || recipe.price_override === undefined || recipe.price_override === ''
    ? null : Number(recipe.price_override);

  const waste = (materials * wastePct) / 100;
  const overhead = (materials * overheadPct) / 100;
  const total = materials + waste + overhead;
  const pvHT = override && override > 0
    ? override / (1 + tvaPct / 100)
    : (marginPct >= 100 ? 0 : total / (1 - marginPct / 100));
  const pvTTC = pvHT * (1 + tvaPct / 100);
  const marge = pvHT - total;

  return {
    lines, materials, waste, overhead, total,
    portions,
    materials_per_portion: materials / portions,
    cost_per_portion: total / portions,
    pv_ht: pvHT, pv_ttc: pvTTC,
    pv_ht_per_portion: pvHT / portions, pv_ttc_per_portion: pvTTC / portions,
    marge,
    marge_per_portion: marge / portions,
    marge_pct: pvHT > 0 ? (marge / pvHT) * 100 : 0,
    manual: !!(override && override > 0)
  };
}

/* ============ routing ============ */
function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const parts = raw.split('/').filter(Boolean);
  if (!parts.length) return { name: 'recipes', id: null };
  if (parts[0] === 'recipe' && parts[1]) return { name: 'recipe', id: Number(parts[1]) };
  if (['ingredients', 'recipes', 'backup'].includes(parts[0])) return { name: parts[0], id: null };
  return { name: 'recipes', id: null };
}

function setTab(name) {
  $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
}

/* ============ views ============ */
function render() {
  const r = parseHash();
  setTab(r.name === 'recipe' ? 'recipes' : r.name);
  const view = $('#view');
  if (r.name === 'ingredients') { view.innerHTML = viewIngredients(); bindIngredients(); }
  else if (r.name === 'backup') { view.innerHTML = viewBackup(); bindBackup(); }
  else if (r.name === 'recipe') { view.innerHTML = viewRecipe(r.id); bindRecipe(r.id); }
  else { view.innerHTML = viewRecipes(); bindRecipes(); }
  window.scrollTo({ top: 0 });
}

/* ---------- ingredients ---------- */
function viewIngredients() {
  const q = (viewIngredients._q || '').trim().toLowerCase();
  const list = state.ingredients.filter((g) => !q || g.name.toLowerCase().includes(q));
  const rows = list.map((g) => `
    <li class="ing-row" data-id="${g.id}">
      <div class="ing-name">${esc(g.name)}<span class="ing-unit">/ ${UNIT_LABEL[g.unit]}</span></div>
      <div class="ing-price">${money(g.price)}<small> / ${UNIT_LABEL[g.unit]}</small></div>
    </li>`).join('');
  return `
    <div class="section-head">
      <h2>المكونات</h2><span class="count">${state.ingredients.length} مكون</span>
    </div>
    <div class="card" style="padding:10px 12px">
      <input class="input" id="ingSearch" placeholder="قلب على مكون…" value="${esc(viewIngredients._q || '')}">
    </div>
    <div class="card">
      ${list.length ? `<ul class="list">${rows}</ul>` : `<div class="empty">ما كاين حتى مكون.<br>زيد الأول بالزر الأخضر.</div>`}
    </div>
    <p class="hint" style="text-align:center">دق على أي مكون باش تبدل الاسم ولا الثمن.</p>
    <button class="fab" id="addIng" aria-label="زيد مكون">+</button>`;
}

function bindIngredients() {
  const search = $('#ingSearch');
  if (search) {
    search.addEventListener('input', (e) => {
      viewIngredients._q = e.target.value;
      const caret = e.target.selectionStart;
      render();
      const s2 = $('#ingSearch');
      if (s2) { s2.focus(); try { s2.setSelectionRange(caret, caret); } catch (err) {} }
    });
  }
  $$('.ing-row').forEach((row) => {
    row.addEventListener('click', () => {
      const g = state.ingredients.find((x) => x.id === Number(row.dataset.id));
      if (g) ingredientModal(g);
    });
  });
  const add = $('#addIng');
  if (add) add.addEventListener('click', () => ingredientModal(null));
}

function ingredientModal(g) {
  const isNew = !g;
  const unit = g ? g.unit : 'kg';
  openModal(`
    <h3>${isNew ? 'مكون جديد' : 'تعديل المكون'}</h3>
    <div class="field">
      <label>الاسم</label>
      <input class="input" id="fName" value="${g ? esc(g.name) : ''}" placeholder="مثلا: صدر الدجاج">
    </div>
    <div class="grid-2">
      <div class="field">
        <label>الوحدة</label>
        <select id="fUnit">
          <option value="kg" ${unit === 'kg' ? 'selected' : ''}>كيلوغرام (كغ)</option>
          <option value="L" ${unit === 'L' ? 'selected' : ''}>لتر (L)</option>
          <option value="unit" ${unit === 'unit' ? 'selected' : ''}>وحدة / حبة</option>
        </select>
      </div>
      <div class="field">
        <label>الثمن (د.م)</label>
        <input class="input" id="fPrice" type="number" inputmode="decimal" step="0.01" min="0" value="${g ? g.price : ''}" placeholder="0,00">
      </div>
    </div>
    <p class="hint">الثمن هو ثمن الشراء ديال هاد الوحدة: مثلا 65 د.م للكيلو، ولا 12 د.م للحبة.</p>
    <div class="modal-actions">
      ${isNew ? '' : '<button class="btn danger" id="fDel">حيد</button>'}
      <button class="btn primary" id="fSave">سجل</button>
    </div>`);

  $('#fSave').addEventListener('click', async () => {
    const name = $('#fName').value.trim();
    if (!name) { toast('كتب الاسم'); return; }
    const body = { name, unit: $('#fUnit').value, price: Number($('#fPrice').value) || 0 };
    try {
      if (isNew) await api('/ingredients', 'POST', body);
      else await api('/ingredients/' + g.id, 'PUT', body);
      closeModal();
      await reload();
      render();
      toast(isNew ? 'تزاد المكون' : 'تسجل التعديل');
    } catch (e) { toast(e.message); }
  });

  if (!isNew) {
    $('#fDel').addEventListener('click', async () => {
      if (!confirm('تحيد هاد المكون؟ الوصفات اللي فيه غادي يتحيد منها.')) return;
      try {
        await api('/ingredients/' + g.id, 'DELETE');
        closeModal();
        await reload();
        render();
        toast('تحيد');
      } catch (e) { toast(e.message); }
    });
  }
}

/* ---------- recipes ---------- */
function viewRecipes() {
  const cards = state.recipes.map((r) => {
    const c = compute(r);
    return `
      <div class="rec-card" data-id="${r.id}">
        <div class="rec-top">
          <div class="rec-name">${esc(r.name)}</div>
          ${r.category ? `<div class="rec-cat">${esc(r.category)}</div>` : ''}
        </div>
        <div class="rec-meta">
          <div>الحصص<b>${c.portions}</b></div>
          <div>ثمن الحصة<b>${money(c.cost_per_portion)}</b></div>
          <div class="pv">ثمن البيع/الحصة<b>${money(c.pv_ttc_per_portion)}</b></div>
        </div>
      </div>`;
  }).join('');

  return `
    <div class="section-head">
      <h2>الوصفات</h2><span class="count">${state.recipes.length} وصفة</span>
    </div>
    ${state.recipes.length ? cards : `<div class="empty">ما كاين حتى وصفة.<br>صاوب الأول بالزر الأخضر.</div>`}
    <button class="fab" id="addRec" aria-label="زيد وصفة">+</button>`;
}

function bindRecipes() {
  $$('.rec-card').forEach((el) => {
    el.addEventListener('click', () => { location.hash = '#/recipe/' + el.dataset.id; });
  });
  const add = $('#addRec');
  if (add) add.addEventListener('click', () => recipeModal(null));
}

function recipeModal(r) {
  const isNew = !r;
  openModal(`
    <h3>${isNew ? 'وصفة جديدة' : 'تعديل الوصفة'}</h3>
    <div class="field">
      <label>سمية الطبق</label>
      <input class="input" id="fName" value="${r ? esc(r.name) : ''}" placeholder="مثلا: طاجين كفتة">
    </div>
    <div class="grid-2">
      <div class="field">
        <label>الفئة</label>
        <input class="input" id="fCat" list="cats" value="${r ? esc(r.category) : ''}" placeholder="سلطات…">
        <datalist id="cats">${CATEGORIES.map((c) => `<option value="${c}">`).join('')}</datalist>
      </div>
      <div class="field">
        <label>عدد الحصص</label>
        <input class="input" id="fPortions" type="number" inputmode="numeric" min="1" step="1" value="${r ? r.portions : 4}">
      </div>
    </div>
    <div class="modal-actions">
      <button class="btn primary" id="fSave">${isNew ? 'صاوب الوصفة' : 'سجل'}</button>
    </div>`);

  $('#fSave').addEventListener('click', async () => {
    const name = $('#fName').value.trim();
    if (!name) { toast('كتب سمية الطبق'); return; }
    const body = {
      name,
      category: $('#fCat').value.trim(),
      portions: Math.max(1, Number($('#fPortions').value) || 1),
      waste_pct: r ? r.waste_pct : 5,
      overhead_pct: r ? r.overhead_pct : 15,
      tva_pct: r ? r.tva_pct : 10,
      margin_pct: r ? r.margin_pct : 70,
      price_override: r ? r.price_override : null,
      notes: r ? r.notes : ''
    };
    try {
      if (isNew) {
        const created = await api('/recipes', 'POST', body);
        closeModal();
        await reload();
        location.hash = '#/recipe/' + created.id;
      } else {
        await api('/recipes/' + r.id, 'PUT', body);
        closeModal();
        await reload();
        render();
      }
      toast('تسجل');
    } catch (e) { toast(e.message); }
  });
}

/* ---------- recipe detail ---------- */
function viewRecipe(id) {
  const r = state.recipes.find((x) => x.id === id);
  if (!r) return `<div class="empty">ما لقيتش هاد الوصفة.<br><a href="#/recipes">رجع للوصفات</a></div>`;
  const c = compute(r);

  const itemRows = c.lines.map((l) => `
    <li class="item-row" data-item="${l.id}">
      <div class="item-name">${esc(l.name)}</div>
      <div class="item-cost">${money(l.cost)}</div>
      <div class="item-ctrl">
        <input class="qty" type="number" inputmode="decimal" step="any" min="0" value="${l.qty}" data-item="${l.id}">
        <span class="u">${l.qty_label}</span>
        <span class="share">${pctTxt(l.share)} من الطبق</span>
        <button class="item-del" data-del="${l.id}" aria-label="حيد">×</button>
      </div>
    </li>`).join('');

  return `
    <div class="rd-head">
      <button class="back" id="backBtn" aria-label="رجوع">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>
      </button>
      <div>
        <div class="rd-title">${esc(r.name)}</div>
        <div class="rd-sub">${r.category ? esc(r.category) + ' · ' : ''}${c.portions} حصة</div>
      </div>
      <button class="btn sm ghost" id="editRec" style="margin-inline-start:auto">تعديل</button>
    </div>

    <div class="results">
      <div class="res big">
        <div class="l">ثمن البيع المقترح للحصة (PV TTC)</div>
        <div class="v">${fmt(c.pv_ttc_per_portion)} <small>د.م</small></div>
        <div class="s">${c.manual ? 'الثمن اللي دخّلت' : 'محسوب على نسبة ربح ' + fmt(r.margin_pct) + '%'} · الطبق كامل ${fmt(c.pv_ttc)} د.م</div>
      </div>
      <div class="res">
        <div class="l">ثمن الحصة (coût de revient)</div>
        <div class="v">${money(c.cost_per_portion)}</div>
        <div class="s">المواد ${fmt(c.materials_per_portion)} د.م</div>
      </div>
      <div class="res">
        <div class="l">الربح ف الحصة</div>
        <div class="v">${money(c.marge_per_portion)}</div>
        <div class="s">${pctTxt(c.marge_pct)} من ثمن البيع</div>
      </div>
    </div>

    <div class="card">
      <div class="card-title">المكونات (بالغرام / المليلتر / الوحدة)</div>
      ${c.lines.length ? `<ul class="items">${itemRows}</ul>` : `<div class="empty" style="margin-bottom:10px">زيد المكونات باش يتحسب الثمن.</div>`}
      <button class="btn ghost block" id="addItem" style="margin-top:10px">+ زيد مكون</button>
    </div>

    <div class="card">
      <div class="card-title">سلسلة التكلفة (Coût → PV)</div>
      <div class="chain">
        <div class="chain-row"><span class="lbl">مجموع المواد — Coût matières</span><span class="val" id="vMat">${money(c.materials)}</span></div>
        <div class="chain-row"><span class="lbl">المواد لكل حصة</span><span class="val" id="vMatP">${money(c.materials_per_portion)}</span></div>
        <div class="chain-row"><span class="lbl">الهدر — Pertes <span id="lWaste">${fmt(r.waste_pct)}%</span></span><span class="val" id="vWaste">${money(c.waste)}</span></div>
        <div class="chain-row"><span class="lbl">المصاريف — Charges <span id="lOver">${fmt(r.overhead_pct)}%</span></span><span class="val" id="vOver">${money(c.overhead)}</span></div>
        <div class="chain-row total"><span class="lbl">ثمن التكلفة الإجمالي</span><span class="val" id="vTotal">${money(c.total)}</span></div>
        <div class="chain-row"><span class="lbl">الثمن بلا ضريبة — PV HT (الطبق كامل)</span><span class="val" id="vHt">${money(c.pv_ht)}</span></div>
        <div class="chain-row"><span class="lbl">الضريبة — TVA <span id="lTva">${fmt(r.tva_pct)}%</span></span><span class="val" id="vTva">${money(c.pv_ttc - c.pv_ht)}</span></div>
        <div class="chain-row"><span class="lbl">الثمن مع الضريبة — PV TTC (الطبق كامل)</span><span class="val" id="vTtc">${money(c.pv_ttc)}</span></div>
        <div class="chain-row"><span class="lbl">PV TTC للحصة</span><span class="val" id="vTtcP">${money(c.pv_ttc_per_portion)}</span></div>
        <div class="chain-row"><span class="lbl">الربح — Marge brute HT</span><span class="val" id="vMarge">${money(c.marge)} (${fmt(c.marge_pct)}%)</span></div>
      </div>

      <div class="pct-grid">
        <div class="pct"><label>Pertes / الهدر %</label><div class="inp"><input type="number" inputmode="decimal" step="0.5" min="0" id="pWaste" value="${r.waste_pct}"><span class="pc">%</span></div></div>
        <div class="pct"><label>Charges / المصاريف %</label><div class="inp"><input type="number" inputmode="decimal" step="0.5" min="0" id="pOver" value="${r.overhead_pct}"><span class="pc">%</span></div></div>
        <div class="pct"><label>TVA / الضريبة %</label><div class="inp"><input type="number" inputmode="decimal" step="0.5" min="0" id="pTva" value="${r.tva_pct}"><span class="pc">%</span></div></div>
        <div class="pct"><label>Marge / نسبة الربح %</label><div class="inp"><input type="number" inputmode="decimal" step="1" min="0" max="99" id="pMargin" value="${r.margin_pct}"><span class="pc">%</span></div></div>
      </div>
      <div class="field" style="margin-top:12px;margin-bottom:0">
        <label>ثمن البيع بيدك (TTC) — خليه خالي باش يتحسب من نسبة الربح</label>
        <input class="input" id="pPrice" type="number" inputmode="decimal" step="0.5" min="0" value="${r.price_override ?? ''}" placeholder="تلقائي">
      </div>
    </div>

    <div class="row-btns" style="margin-bottom:10px">
      <button class="btn primary" id="printBtn" style="flex:1">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V3h12v6"/><path d="M6 18H4a2 2 0 01-2-2v-4a2 2 0 012-2h16a2 2 0 012 2v4a2 2 0 01-2 2h-2"/><path d="M6 14h12v7H6z"/></svg>
        طباعة Fiche Technique
      </button>
    </div>
    <button class="btn danger block" id="delRec">حيد الوصفة</button>`;
}

function bindRecipe(id) {
  const r = state.recipes.find((x) => x.id === id);
  if (!r) return;

  $('#backBtn').addEventListener('click', () => { location.hash = '#/recipes'; });
  $('#editRec').addEventListener('click', () => recipeModal(r));
  $('#addItem').addEventListener('click', () => itemPicker(r));
  $('#printBtn').addEventListener('click', () => printFiche(r));
  $('#delRec').addEventListener('click', async () => {
    if (!confirm('تحيد هاد الوصفة نهائيا؟')) return;
    try {
      await api('/recipes/' + r.id, 'DELETE');
      await reload();
      location.hash = '#/recipes';
      toast('تحيدت');
    } catch (e) { toast(e.message); }
  });

  // qty inputs
  $$('.qty').forEach((inp) => {
    inp.addEventListener('change', async () => {
      const itemId = Number(inp.dataset.item);
      const qty = Math.max(0, Number(inp.value) || 0);
      try {
        await api('/items/' + itemId, 'PUT', { qty });
        await reload();
        render();
      } catch (e) { toast(e.message); }
    });
  });
  $$('.item-del').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await api('/items/' + Number(btn.dataset.del), 'DELETE');
        await reload();
        render();
        toast('تحيد');
      } catch (e) { toast(e.message); }
    });
  });

  // percentage inputs: live recompute, persist on change
  const pcts = [['pWaste', 'waste_pct'], ['pOver', 'overhead_pct'], ['pTva', 'tva_pct'], ['pMargin', 'margin_pct']];
  const draft = {
    ...r,
    items: r.items
  };
  const refreshNumbers = () => {
    const c = compute(draft);
    const set = (sel, html) => { const el = $(sel); if (el) el.innerHTML = html; };
    set('#vMat', money(c.materials));
    set('#vMatP', money(c.materials_per_portion));
    set('#vWaste', money(c.waste));
    set('#vOver', money(c.overhead));
    set('#vTotal', money(c.total));
    set('#vHt', money(c.pv_ht));
    set('#vTva', money(c.pv_ttc - c.pv_ht));
    set('#vTtc', money(c.pv_ttc));
    set('#vTtcP', money(c.pv_ttc_per_portion));
    set('#vMarge', `${money(c.marge)} (${fmt(c.marge_pct)}%)`);
    set('#lWaste', `${fmt(draft.waste_pct)}%`);
    set('#lOver', `${fmt(draft.overhead_pct)}%`);
    set('#lTva', `${fmt(draft.tva_pct)}%`);
    const big = $('.res.big .v');
    if (big) big.innerHTML = `${fmt(c.pv_ttc_per_portion)} <small>د.م</small>`;
    const bigSub = $('.res.big .s');
    if (bigSub) bigSub.textContent = `${c.manual ? 'الثمن اللي دخّلت' : 'محسوب على نسبة ربح ' + fmt(draft.margin_pct) + '%'} · الطبق كامل ${fmt(c.pv_ttc)} د.م`;
    const res = $$('.res');
    if (res[1]) { const v = res[1].querySelector('.v'); if (v) v.innerHTML = money(c.cost_per_portion); const s = res[1].querySelector('.s'); if (s) s.textContent = 'المواد ' + fmt(c.materials_per_portion) + ' د.م'; }
    if (res[2]) { const v = res[2].querySelector('.v'); if (v) v.innerHTML = money(c.marge_per_portion); const s = res[2].querySelector('.s'); if (s) s.textContent = pctTxt(c.marge_pct).replace(/<[^>]+>/g, '') + ' من ثمن البيع'; }
  };

  pcts.forEach(([sel, key]) => {
    const inp = $('#' + sel);
    if (!inp) return;
    inp.addEventListener('input', () => {
      draft[key] = Number(inp.value) || 0;
      refreshNumbers();
    });
    inp.addEventListener('change', async () => {
      try {
        await api('/recipes/' + r.id, 'PUT', {
          name: r.name, category: r.category, portions: r.portions,
          waste_pct: Number($('#pWaste').value) || 0,
          overhead_pct: Number($('#pOver').value) || 0,
          tva_pct: Number($('#pTva').value) || 0,
          margin_pct: Number($('#pMargin').value) || 0,
          price_override: $('#pPrice').value === '' ? null : Number($('#pPrice').value),
          notes: r.notes
        });
        await reload();
        toast('تسجل');
      } catch (e) { toast(e.message); }
    });
  });

  const priceInp = $('#pPrice');
  if (priceInp) {
    priceInp.addEventListener('input', () => {
      draft.price_override = priceInp.value === '' ? null : Number(priceInp.value);
      refreshNumbers();
    });
    priceInp.addEventListener('change', async () => {
      try {
        await api('/recipes/' + r.id, 'PUT', {
          name: r.name, category: r.category, portions: r.portions,
          waste_pct: Number($('#pWaste').value) || 0,
          overhead_pct: Number($('#pOver').value) || 0,
          tva_pct: Number($('#pTva').value) || 0,
          margin_pct: Number($('#pMargin').value) || 0,
          price_override: priceInp.value === '' ? null : Number(priceInp.value),
          notes: r.notes
        });
        await reload();
        toast('تسجل');
      } catch (e) { toast(e.message); }
    });
  }
}

function itemPicker(r) {
  openModal(`
    <h3>زيد مكون للوصفة</h3>
    <div class="field">
      <input class="input" id="pickSearch" placeholder="قلب على مكون…">
    </div>
    <ul class="list" id="pickList"></ul>
    <div class="modal-actions"><button class="btn" id="pickCancel">سد</button></div>`);

  const draw = (q = '') => {
    const list = state.ingredients.filter((g) => !q || g.name.toLowerCase().includes(q.toLowerCase()));
    $('#pickList').innerHTML = list.map((g) => `
      <li class="ing-row" data-id="${g.id}">
        <div class="ing-name">${esc(g.name)}<span class="ing-unit">/ ${UNIT_LABEL[g.unit]}</span></div>
        <div class="ing-price">${money(g.price)}</div>
      </li>`).join('') || `<li class="empty" style="border:none">ما كاين حتى مكون</li>`;
    $$('#pickList .ing-row').forEach((row) => {
      row.addEventListener('click', async () => {
        const g = state.ingredients.find((x) => x.id === Number(row.dataset.id));
        const qty = g.unit === 'unit' ? 1 : 100;
        try {
          await api('/recipes/' + r.id + '/items', 'POST', { ingredient_id: g.id, qty });
          closeModal();
          await reload();
          render();
          toast('تزاد: ' + g.name);
        } catch (e) { toast(e.message); }
      });
    });
  };
  draw();
  $('#pickSearch').addEventListener('input', (e) => draw(e.target.value));
  $('#pickCancel').addEventListener('click', closeModal);
}

/* ============ print ============ */
function printFiche(r) {
  const c = compute(r);
  const today = new Date().toLocaleDateString('fr-MA', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const rows = c.lines.map((l) => `
    <tr>
      <td>${esc(l.name)}</td>
      <td class="n">${fmtQty(l.qty)} ${l.qty_label}</td>
      <td class="n">${fmt(l.price)} / ${l.unit_label}</td>
      <td class="n">${fmt(l.cost)}</td>
      <td class="n">${(l.share || 0).toFixed(1).replace('.', ',')}%</td>
    </tr>`).join('');

  $('#printArea').innerHTML = `
    <div class="fiche">
      <div class="fiche-head">
        <div>
          <div class="t1">Fiche Technique</div>
          <div class="t2">بطاقة تقنية — Production Culinaire</div>
        </div>
        <div class="brand2"><b>Food Cost</b>حساب تكلفة الأطباق</div>
      </div>
      <div class="fiche-meta">
        <div><span>الطبق / Plat</span><b>${esc(r.name)}</b></div>
        <div><span>الفئة / Catégorie</span><b>${esc(r.category || '—')}</b></div>
        <div><span>الحصص / Portions</span><b>${c.portions}</b></div>
        <div><span>التاريخ / Date</span><b>${today}</b></div>
        <div><span>Pertes</span><b>${fmt(r.waste_pct)}%</b></div>
        <div><span>Charges</span><b>${fmt(r.overhead_pct)}%</b></div>
      </div>
      <table class="ft">
        <thead>
          <tr><th style="width:38%">المكون / Ingrédient</th><th>الكمية / Quantité</th><th>ثمن الوحدة</th><th>الثمن / Coût</th><th>%</th></tr>
        </thead>
        <tbody>${rows || '<tr><td colspan="5">—</td></tr>'}</tbody>
        <tfoot>
          <tr><td colspan="3">مجموع المواد — Coût matières</td><td class="n">${fmt(c.materials)}</td><td class="n">100%</td></tr>
        </tfoot>
      </table>
      <div class="fiche-cost">
        <div class="box">
          <h4>Coût de revient</h4>
          <div class="line"><span>Coût matières</span><b>${fmt(c.materials)}</b></div>
          <div class="line"><span>Pertes ${fmt(r.waste_pct)}%</span><b>${fmt(c.waste)}</b></div>
          <div class="line"><span>Charges ${fmt(r.overhead_pct)}%</span><b>${fmt(c.overhead)}</b></div>
          <div class="line"><span>Coût total</span><b>${fmt(c.total)}</b></div>
          <div class="line hi"><span>Coût / portion</span><b>${fmt(c.cost_per_portion)}</b></div>
        </div>
        <div class="box">
          <h4>Prix de vente (par portion)</h4>
          <div class="line"><span>PV HT / portion</span><b>${fmt(c.pv_ht_per_portion)}</b></div>
          <div class="line"><span>TVA ${fmt(r.tva_pct)}%</span><b>${fmt(c.pv_ttc_per_portion - c.pv_ht_per_portion)}</b></div>
          <div class="line hi"><span>PV TTC / portion</span><b>${fmt(c.pv_ttc_per_portion)}</b></div>
          <div class="line"><span>PV TTC plat entier</span><b>${fmt(c.pv_ttc)}</b></div>
          <div class="line"><span>Marge brute / portion</span><b>${fmt(c.marge_per_portion)}</b></div>
          <div class="line"><span>Marge %</span><b>${fmt(c.marge_pct)}%</b></div>
        </div>
      </div>
      <div class="fiche-notes"><b>ملاحظات / Remarques:</b> ${esc(r.notes || '')}</div>
      <div class="fiche-foot"><span>Food Cost — fiche technique</span><span>${today}</span></div>
    </div>`;
  window.print();
}

/* ============ backup ============ */
function viewBackup() {
  return `
    <div class="section-head"><h2>نسخة احتياطية</h2></div>
    <div class="card">
      <div class="card-title">البيانات ديالك</div>
      <p style="font-size:14px;color:var(--muted);margin-bottom:12px">
        المكونات والوصفات كيتسجلو ف قاعدة البيانات، وما كيتوضوش ملي تسد التطبيق.
        هاد النسخة كتنزّل ملف JSON فيه كولشي، باش تقدر ترجعو ف أي وقت ولا ف جهاز آخر.
      </p>
      <div class="row-btns">
        <a class="btn primary" href="/api/export" download="food-cost-backup.json" style="flex:1;text-decoration:none">نزّل نسخة (JSON)</a>
      </div>
    </div>
    <div class="card">
      <div class="card-title">رجّع نسخة</div>
      <p style="font-size:14px;color:var(--muted);margin-bottom:12px">
        اختار ملف النسخة الاحتياطية. <b style="color:var(--red)">رد بالك:</b> الرجوع كيعوض كولشي اللي كاين دابا.
      </p>
      <input type="file" id="importFile" accept="application/json,.json" class="input">
      <div style="height:10px"></div>
      <button class="btn danger block" id="doImport">رجّع النسخة</button>
    </div>
    <div class="card">
      <div class="card-title">حساب سريع</div>
      <div class="chain">
        <div class="chain-row"><span class="lbl">عدد المكونات</span><span class="val">${state.ingredients.length}</span></div>
        <div class="chain-row"><span class="lbl">عدد الوصفات</span><span class="val">${state.recipes.length}</span></div>
      </div>
    </div>`;
}

function bindBackup() {
  const btn = $('#doImport');
  if (!btn) return;
  btn.addEventListener('click', async () => {
    const f = $('#importFile').files[0];
    if (!f) { toast('اختار الملف الأول'); return; }
    if (!confirm('هادشي غادي يعوض كولشي اللي كاين. متأكد؟')) return;
    try {
      const text = await f.text();
      const data = JSON.parse(text);
      const out = await api('/import', 'POST', data);
      await reload();
      render();
      toast('رجعت النسخة: ' + out.ingredients + ' مكون، ' + out.recipes + ' وصفة');
    } catch (e) { toast(e.message || 'الملف ماشي صحيح'); }
  });
}

/* ============ modal ============ */
function openModal(html) {
  const root = $('#modalRoot');
  root.innerHTML = `<div class="modal-bg"><div class="modal">${html}</div></div>`;
  root.querySelector('.modal-bg').addEventListener('click', (e) => {
    if (e.target.classList.contains('modal-bg')) closeModal();
  });
  const first = root.querySelector('input,select,textarea');
  if (first) setTimeout(() => first.focus(), 60);
}

function closeModal() {
  $('#modalRoot').innerHTML = '';
}

/* ============ boot ============ */
async function boot() {
  try {
    await reload();
  } catch (e) {
    $('#view').innerHTML = `<div class="empty">ما قدرتش نوصل للسيرفر.<br>${esc(e.message)}<br><br><button class="btn" onclick="location.reload()">عاود جرب</button></div>`;
    return;
  }
  render();
}

window.addEventListener('hashchange', render);
boot();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
