'use strict';

const fs = require('fs');
const path = require('path');

const DATABASE_URL = process.env.DATABASE_URL || '';
const USE_PG = /^postgres(ql)?:\/\//.test(DATABASE_URL);
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, '..', 'data', 'db.json');

let pool = null;
if (USE_PG) {
  const { Pool } = require('pg');
  const sslOff = /sslmode=disable/.test(DATABASE_URL) || /localhost|127\.0\.0\.1/.test(DATABASE_URL);
  pool = new Pool({
    connectionString: DATABASE_URL,
    ssl: sslOff ? false : { rejectUnauthorized: false },
    max: 5
  });
}

/* ---------------- file backend ---------------- */

const EMPTY = () => ({ seq: { ing: 1, rec: 1, item: 1 }, ingredients: [], recipes: [], items: [] });
let file = null;

function loadFile() {
  if (file) return file;
  try {
    file = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    if (!file.seq) file.seq = { ing: 1, rec: 1, item: 1 };
  } catch (e) {
    file = EMPTY();
  }
  return file;
}

function saveFile() {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify(file, null, 2));
}

function nextId(kind) {
  const db = loadFile();
  const id = db.seq[kind]++;
  return id;
}

/* ---------------- schema / init ---------------- */

async function init() {
  if (USE_PG) {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS ingredients (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        unit TEXT NOT NULL DEFAULT 'kg',
        price NUMERIC(12,2) NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS recipes (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT '',
        portions INTEGER NOT NULL DEFAULT 1,
        waste_pct NUMERIC(6,2) NOT NULL DEFAULT 5,
        overhead_pct NUMERIC(6,2) NOT NULL DEFAULT 15,
        tva_pct NUMERIC(6,2) NOT NULL DEFAULT 10,
        margin_pct NUMERIC(6,2) NOT NULL DEFAULT 70,
        price_override NUMERIC(12,2),
        notes TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS recipe_items (
        id SERIAL PRIMARY KEY,
        recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
        ingredient_id INTEGER REFERENCES ingredients(id) ON DELETE SET NULL,
        name TEXT NOT NULL DEFAULT '',
        qty NUMERIC(12,3) NOT NULL DEFAULT 0,
        unit TEXT NOT NULL DEFAULT 'kg',
        unit_price NUMERIC(12,2) NOT NULL DEFAULT 0,
        position INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS recipe_items_recipe_idx ON recipe_items(recipe_id);
    `);
    return;
  }
  loadFile();
}

/* ---------------- reads ---------------- */

function normIngredient(r) {
  return { id: Number(r.id), name: r.name, unit: r.unit, price: Number(r.price) };
}

function normRecipe(r) {
  return {
    id: Number(r.id),
    name: r.name,
    category: r.category || '',
    portions: Number(r.portions),
    waste_pct: Number(r.waste_pct),
    overhead_pct: Number(r.overhead_pct),
    tva_pct: Number(r.tva_pct),
    margin_pct: Number(r.margin_pct),
    price_override: r.price_override === null || r.price_override === undefined ? null : Number(r.price_override),
    notes: r.notes || ''
  };
}

function normItem(r) {
  return {
    id: Number(r.id),
    recipe_id: Number(r.recipe_id),
    ingredient_id: r.ingredient_id === null || r.ingredient_id === undefined ? null : Number(r.ingredient_id),
    name: r.name || '',
    qty: Number(r.qty),
    unit: r.unit || 'kg',
    unit_price: Number(r.unit_price) || 0,
    position: Number(r.position) || 0
  };
}

async function getState() {
  if (USE_PG) {
    const [i, r, it] = await Promise.all([
      pool.query('SELECT id,name,unit,price FROM ingredients ORDER BY name ASC'),
      pool.query('SELECT * FROM recipes ORDER BY id DESC'),
      pool.query('SELECT * FROM recipe_items ORDER BY position ASC, id ASC')
    ]);
    return {
      ingredients: i.rows.map(normIngredient),
      recipes: r.rows.map(normRecipe),
      items: it.rows.map(normItem)
    };
  }
  const db = loadFile();
  return {
    ingredients: db.ingredients.map(normIngredient),
    recipes: db.recipes.map(normRecipe),
    items: db.items.map(normItem)
  };
}

/* ---------------- ingredients ---------------- */

async function createIngredient({ name, unit, price }) {
  if (USE_PG) {
    const res = await pool.query(
      'INSERT INTO ingredients (name, unit, price) VALUES ($1,$2,$3) RETURNING id,name,unit,price',
      [name, unit, price]
    );
    return normIngredient(res.rows[0]);
  }
  const db = loadFile();
  const row = { id: nextId('ing'), name, unit, price };
  db.ingredients.push(row);
  saveFile();
  return normIngredient(row);
}

async function updateIngredient(id, { name, unit, price }) {
  if (USE_PG) {
    const res = await pool.query(
      'UPDATE ingredients SET name=$2, unit=$3, price=$4 WHERE id=$1 RETURNING id,name,unit,price',
      [id, name, unit, price]
    );
    return res.rows[0] ? normIngredient(res.rows[0]) : null;
  }
  const db = loadFile();
  const row = db.ingredients.find((x) => Number(x.id) === Number(id));
  if (!row) return null;
  Object.assign(row, { name, unit, price });
  saveFile();
  return normIngredient(row);
}

async function deleteIngredient(id) {
  if (USE_PG) {
    const res = await pool.query('DELETE FROM ingredients WHERE id=$1 RETURNING id', [id]);
    return res.rowCount > 0;
  }
  const db = loadFile();
  const before = db.ingredients.length;
  db.ingredients = db.ingredients.filter((x) => Number(x.id) !== Number(id));
  saveFile();
  return db.ingredients.length < before;
}

/* ---------------- recipes ---------------- */

const RECIPE_COLS = ['name', 'category', 'portions', 'waste_pct', 'overhead_pct', 'tva_pct', 'margin_pct', 'price_override', 'notes'];

function recipeValues(body) {
  return {
    name: String(body.name || '').trim(),
    category: String(body.category || '').trim(),
    portions: Math.max(1, Math.round(Number(body.portions) || 1)),
    waste_pct: Number(body.waste_pct ?? 5),
    overhead_pct: Number(body.overhead_pct ?? 15),
    tva_pct: Number(body.tva_pct ?? 10),
    margin_pct: Number(body.margin_pct ?? 70),
    price_override: body.price_override === '' || body.price_override === null || body.price_override === undefined
      ? null
      : Number(body.price_override),
    notes: String(body.notes || '')
  };
}

async function createRecipe(body) {
  const v = recipeValues(body);
  if (USE_PG) {
    const res = await pool.query(
      `INSERT INTO recipes (name,category,portions,waste_pct,overhead_pct,tva_pct,margin_pct,price_override,notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [v.name, v.category, v.portions, v.waste_pct, v.overhead_pct, v.tva_pct, v.margin_pct, v.price_override, v.notes]
    );
    return normRecipe(res.rows[0]);
  }
  const db = loadFile();
  const row = { id: nextId('rec'), ...v };
  db.recipes.push(row);
  saveFile();
  return normRecipe(row);
}

async function updateRecipe(id, body) {
  const v = recipeValues(body);
  if (USE_PG) {
    const res = await pool.query(
      `UPDATE recipes SET name=$2,category=$3,portions=$4,waste_pct=$5,overhead_pct=$6,tva_pct=$7,margin_pct=$8,price_override=$9,notes=$10
       WHERE id=$1 RETURNING *`,
      [id, v.name, v.category, v.portions, v.waste_pct, v.overhead_pct, v.tva_pct, v.margin_pct, v.price_override, v.notes]
    );
    return res.rows[0] ? normRecipe(res.rows[0]) : null;
  }
  const db = loadFile();
  const row = db.recipes.find((x) => Number(x.id) === Number(id));
  if (!row) return null;
  Object.assign(row, v);
  saveFile();
  return normRecipe(row);
}

async function deleteRecipe(id) {
  if (USE_PG) {
    const res = await pool.query('DELETE FROM recipes WHERE id=$1 RETURNING id', [id]);
    return res.rowCount > 0;
  }
  const db = loadFile();
  const before = db.recipes.length;
  db.recipes = db.recipes.filter((x) => Number(x.id) !== Number(id));
  db.items = db.items.filter((x) => Number(x.recipe_id) !== Number(id));
  saveFile();
  return db.recipes.length < before;
}

async function addItem(recipeId, body) {
  const name = String(body.name || '').trim();
  const qty = Number(body.qty) || 0;
  const unit = body.unit === 'L' || body.unit === 'unit' ? body.unit : 'kg';
  const ingredientId = body.ingredient_id ? Number(body.ingredient_id) : null;
  const unitPrice = Number(body.unit_price) || 0;
  if (USE_PG) {
    const pos = await pool.query('SELECT COALESCE(MAX(position),0)+1 AS p FROM recipe_items WHERE recipe_id=$1', [recipeId]);
    const res = await pool.query(
      `INSERT INTO recipe_items (recipe_id,ingredient_id,name,qty,unit,unit_price,position)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [recipeId, ingredientId, name, qty, unit, unitPrice, Number(pos.rows[0].p)]
    );
    return normItem(res.rows[0]);
  }
  const db = loadFile();
  const row = {
    id: nextId('item'),
    recipe_id: Number(recipeId),
    ingredient_id: ingredientId,
    name,
    qty,
    unit,
    unit_price: unitPrice,
    position: db.items.filter((x) => Number(x.recipe_id) === Number(recipeId)).length + 1
  };
  db.items.push(row);
  saveFile();
  return normItem(row);
}

async function updateItem(id, body) {
  if (USE_PG) {
    const res = await pool.query(
      'UPDATE recipe_items SET qty=$2, name=COALESCE($3,name) WHERE id=$1 RETURNING *',
      [id, Number(body.qty) || 0, body.name ? String(body.name) : null]
    );
    return res.rows[0] ? normItem(res.rows[0]) : null;
  }
  const db = loadFile();
  const row = db.items.find((x) => Number(x.id) === Number(id));
  if (!row) return null;
  row.qty = Number(body.qty) || 0;
  if (body.name) row.name = String(body.name);
  saveFile();
  return normItem(row);
}

async function deleteItem(id) {
  if (USE_PG) {
    const res = await pool.query('DELETE FROM recipe_items WHERE id=$1 RETURNING id', [id]);
    return res.rowCount > 0;
  }
  const db = loadFile();
  const before = db.items.length;
  db.items = db.items.filter((x) => Number(x.id) !== Number(id));
  saveFile();
  return db.items.length < before;
}

/* ---------------- bulk ---------------- */

async function replaceAll(payload) {
  const ings = Array.isArray(payload.ingredients) ? payload.ingredients : [];
  const recs = Array.isArray(payload.recipes) ? payload.recipes : [];
  const items = Array.isArray(payload.items) ? payload.items : [];

  if (USE_PG) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM recipe_items');
      await client.query('DELETE FROM recipes');
      await client.query('DELETE FROM ingredients');
      for (const g of ings) {
        await client.query('INSERT INTO ingredients (name,unit,price) VALUES ($1,$2,$3)', [g.name, g.unit, Number(g.price) || 0]);
      }
      for (const r of recs) {
        const res = await client.query(
          `INSERT INTO recipes (name,category,portions,waste_pct,overhead_pct,tva_pct,margin_pct,price_override,notes)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
          [r.name, r.category || '', Number(r.portions) || 1, Number(r.waste_pct ?? 5), Number(r.overhead_pct ?? 15),
            Number(r.tva_pct ?? 10), Number(r.margin_pct ?? 70), r.price_override ?? null, r.notes || '']
        );
        const newId = res.rows[0].id;
        const mine = items.filter((x) => Number(x.recipe_id) === Number(r.id));
        for (const it of mine) {
          await client.query(
            `INSERT INTO recipe_items (recipe_id,ingredient_id,name,qty,unit,unit_price,position)
             VALUES ($1,NULL,$2,$3,$4,$5,$6)`,
            [newId, it.name || '', Number(it.qty) || 0, it.unit || 'kg', Number(it.unit_price) || 0, Number(it.position) || 0]
          );
        }
      }
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
    return;
  }

  const db = EMPTY();
  ings.forEach((g) => db.ingredients.push({ id: nextId('ing'), name: g.name, unit: g.unit, price: Number(g.price) || 0 }));
  recs.forEach((r) => {
    const id = nextId('rec');
    db.recipes.push({ id, ...recipeValues(r) });
    items.filter((x) => Number(x.recipe_id) === Number(r.id)).forEach((it) => {
      db.items.push({
        id: nextId('item'), recipe_id: id, ingredient_id: null, name: it.name || '',
        qty: Number(it.qty) || 0, unit: it.unit || 'kg', unit_price: Number(it.unit_price) || 0,
        position: Number(it.position) || 0
      });
    });
  });
  file = db;
  saveFile();
}

async function count() {
  if (USE_PG) {
    const [i, r] = await Promise.all([
      pool.query('SELECT count(*)::int AS c FROM ingredients'),
      pool.query('SELECT count(*)::int AS c FROM recipes')
    ]);
    return { ingredients: i.rows[0].c, recipes: r.rows[0].c };
  }
  const db = loadFile();
  return { ingredients: db.ingredients.length, recipes: db.recipes.length };
}

module.exports = {
  USE_PG, init, getState, createIngredient, updateIngredient, deleteIngredient,
  createRecipe, updateRecipe, deleteRecipe, addItem, updateItem, deleteItem,
  replaceAll, count
};
