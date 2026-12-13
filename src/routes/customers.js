const express = require('express');
const crypto = require('crypto');

const customerSessions = new Map(); // token -> customerId

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, expected] = stored.split(':');
  const actual = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(actual, 'hex'), Buffer.from(expected, 'hex'));
}

function extractCustomerToken(req) {
  const tok = req.headers['x-customer-token'];
  return tok ? String(tok).trim() : '';
}

function getAuthenticatedCustomerId(req) {
  const tok = extractCustomerToken(req);
  if (!tok) return null;
  return customerSessions.get(tok) || null;
}

function sanitizeCustomer(row) {
  if (!row) return null;
  const copy = { ...row };
  delete copy.password_hash;
  return copy;
}

function createCustomersRouter(db) {
  const router = express.Router();

  function requireCustomer(req, res, next) {
    const cid = getAuthenticatedCustomerId(req);
    if (!cid) {
      return res.status(401).json({ error: 'Please sign in to your Tula Shringar account.' });
    }
    const customer = db.get('SELECT * FROM customers WHERE id = ?', [cid]);
    if (!customer) {
      return res.status(401).json({ error: 'Customer account not found.' });
    }
    req.customerId = cid;
    req.customer = customer;
    next();
  }

  router.post('/register', (req, res) => {
    try {
      const { name, phone, email, address, city, pincode, password } = req.body || {};
      const cleanName = String(name || '').trim();
      const cleanPhone = String(phone || '').trim();
      const cleanEmail = String(email || '').trim().toLowerCase();
      const cleanAddress = String(address || '').trim();
      const cleanCity = String(city || '').trim();
      const cleanPincode = String(pincode || '').trim();
      const cleanPass = String(password || '');

      if (!cleanName || !cleanPhone || !cleanEmail || cleanPass.length < 4) {
        return res.status(400).json({
          error: 'Name, contact number, email ID, and a password (min 4 characters) are required.',
        });
      }

      const dupPhone = db.get('SELECT id FROM customers WHERE phone = ?', [cleanPhone]);
      if (dupPhone) {
        return res.status(409).json({ error: 'An account with this contact number already exists. Please sign in.' });
      }
      const dupEmail = db.get('SELECT id FROM customers WHERE LOWER(email) = LOWER(?)', [cleanEmail]);
      if (dupEmail) {
        return res.status(409).json({ error: 'An account with this email ID already exists. Please sign in.' });
      }

      const passwordHash = hashPassword(cleanPass);
      const info = db.run(
        `INSERT INTO customers (name, phone, email, address, city, pincode, password_hash)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [cleanName, cleanPhone, cleanEmail, cleanAddress, cleanCity, cleanPincode, passwordHash]
      );

      const created = db.get('SELECT * FROM customers WHERE id = ?', [info.lastInsertRowid]);
      const token = crypto.randomBytes(24).toString('hex');
      customerSessions.set(token, created.id);

      res.status(201).json({ token, customer: sanitizeCustomer(created) });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/login', (req, res) => {
    const { identifier, password } = req.body || {};
    const idClean = String(identifier || '').trim();
    if (!idClean || !password) {
      return res.status(400).json({ error: 'Please enter your email/phone and password.' });
    }

    const customer = db.get(
      'SELECT * FROM customers WHERE phone = ? OR LOWER(email) = LOWER(?)',
      [idClean, idClean]
    );
    if (!customer || !verifyPassword(password, customer.password_hash)) {
      return res.status(401).json({ error: 'Invalid credentials. Please check your email/phone and password.' });
    }

    const token = crypto.randomBytes(24).toString('hex');
    customerSessions.set(token, customer.id);
    res.json({ token, customer: sanitizeCustomer(customer) });
  });

  router.post('/logout', (req, res) => {
    const tok = extractCustomerToken(req);
    if (tok) customerSessions.delete(tok);
    res.json({ ok: true });
  });

  router.get('/me', requireCustomer, (req, res) => {
    res.json({ customer: sanitizeCustomer(req.customer) });
  });

  router.patch('/me', requireCustomer, (req, res) => {
    const { name, phone, email, address, city, pincode } = req.body || {};
    const updates = [];
    const params = [];

    if (name !== undefined && String(name).trim()) {
      updates.push('name = ?');
      params.push(String(name).trim());
    }
    if (phone !== undefined && String(phone).trim()) {
      updates.push('phone = ?');
      params.push(String(phone).trim());
    }
    if (email !== undefined && String(email).trim()) {
      updates.push('email = ?');
      params.push(String(email).trim().toLowerCase());
    }
    if (address !== undefined) {
      updates.push('address = ?');
      params.push(String(address).trim());
    }
    if (city !== undefined) {
      updates.push('city = ?');
      params.push(String(city).trim());
    }
    if (pincode !== undefined) {
      updates.push('pincode = ?');
      params.push(String(pincode).trim());
    }

    if (updates.length > 0) {
      params.push(req.customerId);
      try {
        db.run(`UPDATE customers SET ${updates.join(', ')} WHERE id = ?`, params);
      } catch (err) {
        return res.status(409).json({ error: 'Phone or email is already used by another account.' });
      }
    }

    const updated = db.get('SELECT * FROM customers WHERE id = ?', [req.customerId]);
    res.json({ customer: sanitizeCustomer(updated) });
  });

  router.get('/orders', requireCustomer, (req, res) => {
    const orders = db.all('SELECT * FROM orders WHERE customer_id = ? ORDER BY id DESC', [req.customerId]);
    const withItems = orders.map((o) => {
      const items = db.all(
        'SELECT id, order_id, product_id, sku, title, unit_price, quantity, line_total FROM order_items WHERE order_id = ? ORDER BY id ASC',
        [o.id]
      );
      return { ...o, items };
    });
    res.json(withItems);
  });

  return router;
}

module.exports = { createCustomersRouter, getAuthenticatedCustomerId };
