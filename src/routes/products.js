const express = require('express');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { adminAuth } = require('./admin');

function createProductsRouter(db, uploadsDir) {
  const router = express.Router();
  const productsImgDir = path.join(uploadsDir, 'products');
  const modelsDir = path.join(uploadsDir, 'models');
  fs.mkdirSync(productsImgDir, { recursive: true });
  fs.mkdirSync(modelsDir, { recursive: true });

  const storage = multer.diskStorage({
    destination: (req, file, cb) => {
      if (file.fieldname === 'model3d') {
        cb(null, modelsDir);
      } else {
        cb(null, productsImgDir);
      }
    },
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const base = path
        .basename(file.originalname, ext)
        .replace(/[^a-zA-Z0-9_-]/g, '-')
        .toLowerCase()
        .slice(0, 40);
      cb(null, `${Date.now()}-${base || 'asset'}${ext}`);
    },
  });

  const upload = multer({
    storage,
    limits: { fileSize: 30 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      if (file.fieldname === 'model3d') {
        if (ext === '.glb' || ext === '.gltf') return cb(null, true);
        return cb(new Error('3D model must be a .glb or .gltf file.'));
      }
      if (['.png', '.jpg', '.jpeg', '.webp', '.svg'].includes(ext)) {
        return cb(null, true);
      }
      return cb(new Error('Product photo must be PNG, JPG, WEBP, or SVG.'));
    },
  });

  const maybeUpload = (req, res, next) => {
    const contentType = req.headers['content-type'] || '';
    if (contentType.includes('multipart/form-data')) {
      upload.fields([
        { name: 'image', maxCount: 1 },
        { name: 'model3d', maxCount: 1 },
      ])(req, res, (err) => {
        if (err) return res.status(400).json({ error: err.message });
        next();
      });
    } else {
      next();
    }
  };

  function enrichProduct(p, { includeCost = false } = {}) {
    if (!p) return null;
    const effectivePrice = p.discounted_price && Number(p.discounted_price) > 0 ? Number(p.discounted_price) : Number(p.price);
    let availability = 'In Stock';
    if (Number(p.stock) <= 0) {
      availability = Number(p.made_to_order) === 1 ? 'Made to Order' : 'Out of Stock';
    } else if (Number(p.stock) <= 2) {
      availability = `Only ${p.stock} Left`;
    }
    const base = {
      ...p,
      weight_grams:
        p.weight_grams !== null && p.weight_grams !== undefined && p.weight_grams !== '' && Number(p.weight_grams) > 0
          ? Number(p.weight_grams)
          : null,
      price: Number(p.price),
      discounted_price: p.discounted_price ? Number(p.discounted_price) : null,
      effective_price: effectivePrice,
      stock: Number(p.stock),
      made_to_order: Number(p.made_to_order) === 1,
      availability_label: availability,
      in_stock: Number(p.stock) > 0,
      purchasable: Number(p.stock) > 0 || Number(p.made_to_order) === 1,
    };
    if (includeCost) {
      base.purchase_cost =
        p.purchase_cost !== null && p.purchase_cost !== undefined && p.purchase_cost !== '' && Number(p.purchase_cost) > 0
          ? Number(p.purchase_cost)
          : null;
    } else {
      delete base.purchase_cost;
    }
    return base;
  }

  // Public catalog list with filters
  router.get('/', (req, res) => {
    const { category, minPrice, maxPrice, availability, search } = req.query;
    const conditions = [];
    const params = [];

    if (category && category !== 'All') {
      conditions.push('LOWER(category) = LOWER(?)');
      params.push(category);
    }

    if (minPrice !== undefined && minPrice !== '') {
      conditions.push('COALESCE(NULLIF(discounted_price, 0), price) >= ?');
      params.push(Number(minPrice));
    }

    if (maxPrice !== undefined && maxPrice !== '') {
      conditions.push('COALESCE(NULLIF(discounted_price, 0), price) <= ?');
      params.push(Number(maxPrice));
    }

    if (availability === 'in_stock') {
      conditions.push('stock > 0');
    } else if (availability === 'made_to_order') {
      conditions.push('made_to_order = 1');
    } else if (availability === 'out_of_stock') {
      conditions.push('stock <= 0 AND made_to_order = 0');
    }

    if (search && search.trim()) {
      const q = `%${search.trim()}%`;
      conditions.push('(LOWER(title) LIKE LOWER(?) OR LOWER(sku) LIKE LOWER(?) OR LOWER(material) LIKE LOWER(?) OR LOWER(category) LIKE LOWER(?))');
      params.push(q, q, q, q);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = db.all(`SELECT * FROM products ${whereClause} ORDER BY id DESC`, params);
    res.json(rows.map(enrichProduct));
  });

  // Public single product detail
  router.get('/:id', (req, res) => {
    const row = db.get('SELECT * FROM products WHERE id = ?', [Number(req.params.id)]);
    if (!row) return res.status(404).json({ error: 'Jewelry item not found.' });
    res.json(enrichProduct(row));
  });

  // Admin: Add new jewelry product
  router.post('/', adminAuth, maybeUpload, (req, res) => {
    try {
      const body = req.body || {};
      const title = String(body.title || '').trim();
      const sku = String(body.sku || '').trim().toUpperCase();
      const category = String(body.category || 'Necklaces').trim();
      const description = String(body.description || '').trim();
      const material = String(body.material || '22K Gold Plated Heritage Craft').trim();
      const weight_grams =
        body.weight_grams !== undefined &&
        body.weight_grams !== '' &&
        body.weight_grams !== null &&
        Number(body.weight_grams) > 0
          ? Number(body.weight_grams)
          : null;
      const price = Number(body.price);
      const discounted_price =
        body.discounted_price !== undefined && body.discounted_price !== '' && body.discounted_price !== null
          ? Number(body.discounted_price)
          : null;
      const purchase_cost =
        body.purchase_cost !== undefined &&
        body.purchase_cost !== '' &&
        body.purchase_cost !== null &&
        Number(body.purchase_cost) > 0
          ? Number(body.purchase_cost)
          : null;
      const stock = body.stock !== undefined && body.stock !== '' ? Math.max(0, parseInt(body.stock, 10)) : 1;
      const made_to_order =
        body.made_to_order === true || body.made_to_order === 'true' || body.made_to_order === '1' || body.made_to_order === 1
          ? 1
          : 0;

      if (!title || !sku || Number.isNaN(price) || price <= 0) {
        return res.status(400).json({ error: 'Title, SKU, and a positive selling price are required.' });
      }

      const existingSku = db.get('SELECT id FROM products WHERE LOWER(sku) = LOWER(?)', [sku]);
      if (existingSku) {
        return res.status(409).json({ error: `SKU "${sku}" already exists.` });
      }

      const imageFile = req.files?.image?.[0];
      const modelFile = req.files?.model3d?.[0];

      const image_url = imageFile
        ? `/uploads/products/${imageFile.filename}`
        : String(body.image_url || '/uploads/products/maharani-haar.jpg');
      const model_3d_url = modelFile
        ? `/uploads/models/${modelFile.filename}`
        : String(body.model_3d_url || '');

      const info = db.run(
        `INSERT INTO products (
          sku, title, category, description, material, weight_grams,
          price, discounted_price, purchase_cost, stock, made_to_order, image_url, model_3d_url
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          sku,
          title,
          category,
          description,
          material,
          weight_grams,
          price,
          discounted_price,
          purchase_cost,
          stock,
          made_to_order,
          image_url,
          model_3d_url,
        ]
      );

      const created = db.get('SELECT * FROM products WHERE id = ?', [info.lastInsertRowid]);
      res.status(201).json(enrichProduct(created, { includeCost: true }));
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Admin: Inline or full update
  router.patch('/:id', adminAuth, maybeUpload, (req, res) => {
    const id = Number(req.params.id);
    const existing = db.get('SELECT * FROM products WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Product not found.' });

    const body = req.body || {};
    const updates = [];
    const params = [];

    const setField = (col, val) => {
      updates.push(`${col} = ?`);
      params.push(val);
    };

    if (body.title !== undefined) setField('title', String(body.title).trim());
    if (body.sku !== undefined) setField('sku', String(body.sku).trim().toUpperCase());
    if (body.category !== undefined) setField('category', String(body.category).trim());
    if (body.description !== undefined) setField('description', String(body.description).trim());
    if (body.material !== undefined) setField('material', String(body.material).trim());
    if (body.weight_grams !== undefined) {
      setField(
        'weight_grams',
        body.weight_grams === '' || body.weight_grams === null || Number(body.weight_grams) <= 0
          ? null
          : Number(body.weight_grams)
      );
    }
    if (body.price !== undefined) setField('price', Number(body.price));
    if (body.discounted_price !== undefined) {
      setField(
        'discounted_price',
        body.discounted_price === '' || body.discounted_price === null ? null : Number(body.discounted_price)
      );
    }
    if (body.purchase_cost !== undefined) {
      setField(
        'purchase_cost',
        body.purchase_cost === '' || body.purchase_cost === null || Number(body.purchase_cost) <= 0
          ? null
          : Number(body.purchase_cost)
      );
    }
    if (body.stock !== undefined) setField('stock', Math.max(0, parseInt(body.stock, 10)));
    if (body.made_to_order !== undefined) {
      const mto =
        body.made_to_order === true || body.made_to_order === 'true' || body.made_to_order === '1' || body.made_to_order === 1
          ? 1
          : 0;
      setField('made_to_order', mto);
    }

    const imageFile = req.files?.image?.[0];
    const modelFile = req.files?.model3d?.[0];
    if (imageFile) setField('image_url', `/uploads/products/${imageFile.filename}`);
    else if (body.image_url !== undefined) setField('image_url', String(body.image_url));

    if (modelFile) setField('model_3d_url', `/uploads/models/${modelFile.filename}`);
    else if (body.model_3d_url !== undefined) setField('model_3d_url', String(body.model_3d_url));

    if (updates.length === 0) {
      return res.json(enrichProduct(existing));
    }

    updates.push("updated_at = datetime('now')");
    params.push(id);

    try {
      db.run(`UPDATE products SET ${updates.join(', ')} WHERE id = ?`, params);
      const updated = db.get('SELECT * FROM products WHERE id = ?', [id]);
      res.json(enrichProduct(updated, { includeCost: true }));
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // Admin: Delete product
  router.delete('/:id', adminAuth, (req, res) => {
    const id = Number(req.params.id);
    const existing = db.get('SELECT * FROM products WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Product not found.' });

    db.run('DELETE FROM products WHERE id = ?', [id]);
    res.json({ ok: true, deletedId: id });
  });

  return router;
}

module.exports = { createProductsRouter };
