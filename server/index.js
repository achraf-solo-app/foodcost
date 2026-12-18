'use strict';

const path = require('path');
const express = require('express');
const store = require('./store');
const { computeRecipe } = require('./calc');
const { seedIfEmpty } = require('./seed');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '4mb' }));
app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'] }));

function withComputed(state) {
  const ingMap = {};
  state.ingredients.forEach((g) => { ingMap[g.id] = g; });
  const recipes = state.recipes.map((r) => {
    const items = state.items.filter((it) => it.recipe_id === r.id);
    return { ...r, ...computeRecipe(r, items, ingMap), items };
  });
  return { ingredients: state.ingredients, recipes };
}

app.get('/api/health', (req, res) => {
  res.json({ ok: true, db: store.USE_PG ? 'postgres' : 'file' });
});

app.get('/api/state', async (req, res, next) => {
  try {
    res.json(withComputed(await store.getState()));
  } catch (e) { next(e); }
});

/* ---- ingredients ---- */
app.post('/api/ingredients', async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'الاسم خاصو يكون' });
    const unit = ['kg', 'L', 'unit'].includes(req.body.unit) ? req.body.unit : 'kg';
    const price = Math.max(0, Number(req.body.price) || 0);
    const g = await store.createIngredient({ name, unit, price });
    res.json(g);
  } catch (e) { next(e); }
});

app.put('/api/ingredients/:id', async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'الاسم خاصو يكون' });
    const unit = ['kg', 'L', 'unit'].includes(req.body.unit) ? req.body.unit : 'kg';
    const price = Math.max(0, Number(req.body.price) || 0);
    const g = await store.updateIngredient(req.params.id, { name, unit, price });
    if (!g) return res.status(404).json({ error: 'ما لقيتش' });
    res.json(g);
  } catch (e) { next(e); }
});

app.delete('/api/ingredients/:id', async (req, res, next) => {
  try {
    const ok = await store.deleteIngredient(req.params.id);
    res.json({ deleted: ok });
  } catch (e) { next(e); }
});

/* ---- recipes ---- */
app.post('/api/recipes', async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'سمية الطبق خاصها تكون' });
    const r = await store.createRecipe({ ...req.body, name });
    res.json(r);
  } catch (e) { next(e); }
});

app.put('/api/recipes/:id', async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'سمية الطبق خاصها تكون' });
    const r = await store.updateRecipe(req.params.id, { ...req.body, name });
    if (!r) return res.status(404).json({ error: 'ما لقيتش' });
    res.json(r);
  } catch (e) { next(e); }
});

app.delete('/api/recipes/:id', async (req, res, next) => {
  try {
    const ok = await store.deleteRecipe(req.params.id);
    res.json({ deleted: ok });
  } catch (e) { next(e); }
});

/* ---- recipe items ---- */
app.post('/api/recipes/:id/items', async (req, res, next) => {
  try {
    const state = await store.getState();
    const ing = state.ingredients.find((g) => Number(g.id) === Number(req.body.ingredient_id));
    if (!ing) return res.status(400).json({ error: 'المكون ما كاينش' });
    const qty = Math.max(0, Number(req.body.qty) || 0);
    const item = await store.addItem(req.params.id, {
      ingredient_id: ing.id,
      name: ing.name,
      qty,
      unit: ing.unit,
      unit_price: ing.price
    });
    res.json(item);
  } catch (e) { next(e); }
});

app.put('/api/items/:id', async (req, res, next) => {
  try {
    const item = await store.updateItem(req.params.id, req.body);
    if (!item) return res.status(404).json({ error: 'ما لقيتش' });
    res.json(item);
  } catch (e) { next(e); }
});

app.delete('/api/items/:id', async (req, res, next) => {
  try {
    const ok = await store.deleteItem(req.params.id);
    res.json({ deleted: ok });
  } catch (e) { next(e); }
});

/* ---- backup ---- */
app.get('/api/export', async (req, res, next) => {
  try {
    const state = await store.getState();
    res.setHeader('Content-Disposition', 'attachment; filename="food-cost-backup.json"');
    res.json({ app: 'food-cost', version: 1, exported_at: new Date().toISOString(), ...state });
  } catch (e) { next(e); }
});

app.post('/api/import', async (req, res, next) => {
  try {
    const body = req.body || {};
    if (!Array.isArray(body.ingredients) || !Array.isArray(body.recipes)) {
      return res.status(400).json({ error: 'الملف ماشي نسخة احتياطية صحيحة' });
    }
    await store.replaceAll(body);
    res.json({ ok: true, ...(await store.count()) });
  } catch (e) { next(e); }
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'وقع مشكل ف السيرفر' });
});

(async () => {
  try {
    await store.init();
    const seeded = await seedIfEmpty(store);
    console.log(`[food-cost] db=${store.USE_PG ? 'postgres' : 'file'} seeded=${seeded}`);
  } catch (e) {
    console.error('[food-cost] init failed', e);
  }
  app.listen(PORT, () => console.log(`[food-cost] listening on ${PORT}`));
})();
