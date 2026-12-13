const express = require('express');
const { adminAuth } = require('./admin');
const { getAuthenticatedCustomerId } = require('./customers');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const ONLINE_PAYMENT_METHODS = ['DM on 9898001776', 'UPI QR Scan'];
const TEJAL_DM_PHONE = '9898001776';
const TEJAL_WHATSAPP_INTL = '919898001776';
const TEJAL_UPI_ID = 'patel.147709@okaxis';
const TEJAL_QR_IMAGE = '/images/tejal-upi-qr.jpg';

function generateOrderNumber(db, prefix) {
  for (let i = 0; i < 10; i++) {
    const rand = Math.floor(1000 + Math.random() * 9000);
    const code = `${prefix}-${rand}`;
    const exists = db.get('SELECT id FROM orders WHERE order_number = ?', [code]);
    if (!exists) return code;
  }
  return `${prefix}-${Date.now().toString().slice(-5)}`;
}

function buildWhatsappUrl(order) {
  const itemsSummary = order.items
    .map((i) => `• ${i.title} (${i.sku}) x${i.quantity} — ₹${Number(i.line_total).toLocaleString('en-IN')}`)
    .join('\n');
  const whatsappMessage = encodeURIComponent(
    `Namaste Tejal ji! 🙏\nOrder at *Tula Shringar*:\n\n*Order ID:* ${order.order_number}\n*Status:* ${order.status}\n*Name:* ${order.customer_name}\n*Phone:* ${order.customer_phone}\n*Payment Method:* ${order.payment_method}\n*Payment Status:* ${order.payment_status || 'Awaiting Payment'}\n*Items:*\n${itemsSummary}\n\n*Total Payable:* ₹${Number(order.total_amount).toLocaleString('en-IN')}\n*Delivery Address:* ${order.shipping_address}`
  );
  return `https://wa.me/${TEJAL_WHATSAPP_INTL}?text=${whatsappMessage}`;
}

function buildPaymentInstructions(order) {
  const amount = Number(order.total_amount || 0).toFixed(2);
  const upiDeepLink = `upi://pay?pa=${encodeURIComponent(TEJAL_UPI_ID)}&pn=${encodeURIComponent(
    'Tejal Patel'
  )}&am=${amount}&cu=INR&tn=${encodeURIComponent(`Tula Shringar ${order.order_number}`)}`;
  return {
    dmPhone: TEJAL_DM_PHONE,
    whatsappUrl: buildWhatsappUrl(order),
    upiId: TEJAL_UPI_ID,
    qrImageUrl: TEJAL_QR_IMAGE,
    upiDeepLink,
  };
}

function createOrdersRouter(db) {
  const router = express.Router();

  function attachOrderItems(order, { includeCost = false } = {}) {
    if (!order) return null;
    const items = db.all('SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC', [order.id]).map((it) => {
      if (includeCost) return it;
      const copy = { ...it };
      delete copy.unit_cost;
      return copy;
    });
    return { ...order, items };
  }

  function assertCustomerCanModifyOrder(req, order) {
    if (!order || order.channel !== 'online') {
      throw new HttpError(404, 'Online order not found.');
    }
    const authCid = getAuthenticatedCustomerId(req);
    if (order.customer_id && authCid === order.customer_id) {
      return;
    }
    const reqPhone = String(req.headers['x-order-phone'] || req.body?.customer_phone || req.query?.phone || '').trim();
    if (reqPhone && reqPhone === String(order.customer_phone).trim()) {
      return;
    }
    throw new HttpError(403, 'You do not have permission to modify this order.');
  }

  function processOrder({
    channel,
    prefix,
    customer_id,
    customer_name,
    customer_phone,
    shipping_address,
    payment_method,
    payment_status,
    items,
    discount_type,
    discount_value,
    status,
    notes,
  }) {
    if (!customer_name || !customer_phone) {
      throw new HttpError(400, 'Customer name and phone number are required.');
    }
    if (!Array.isArray(items) || items.length === 0) {
      throw new HttpError(400, 'At least one jewelry item is required.');
    }

    return db.transaction(() => {
      let subtotal = 0;
      const lineItems = [];

      for (const reqItem of items) {
        const productId = Number(reqItem.product_id);
        const qty = parseInt(reqItem.quantity, 10);
        if (!productId || Number.isNaN(qty) || qty <= 0) {
          throw new HttpError(400, 'Invalid item or quantity.');
        }

        const product = db.get('SELECT * FROM products WHERE id = ?', [productId]);
        if (!product) {
          throw new HttpError(404, `Product #${productId} no longer exists.`);
        }

        const currentStock = Number(product.stock);
        const isMadeToOrder = Number(product.made_to_order) === 1;

        if (currentStock < qty && !isMadeToOrder) {
          if (currentStock <= 0) {
            throw new HttpError(409, `"${product.title}" (${product.sku}) is Out of Stock and cannot be purchased.`);
          }
          throw new HttpError(
            409,
            `Only ${currentStock} unit(s) left for "${product.title}" (${product.sku}).`
          );
        }

        const deductQty = Math.min(currentStock, qty);
        if (deductQty > 0) {
          const upd = db.run(
            "UPDATE products SET stock = stock - ?, updated_at = datetime('now') WHERE id = ? AND stock >= ?",
            [deductQty, productId, deductQty],
            { skipPersist: true }
          );
          if (upd.changes === 0) {
            throw new HttpError(409, `Stock changed concurrently for "${product.title}". Please try again.`);
          }
        }

        const unitPrice =
          product.discounted_price && Number(product.discounted_price) > 0
            ? Number(product.discounted_price)
            : Number(product.price);
        const unitCost =
          product.purchase_cost !== null && product.purchase_cost !== undefined && Number(product.purchase_cost) > 0
            ? Number(product.purchase_cost)
            : null;
        const lineTotal = unitPrice * qty;
        subtotal += lineTotal;

        lineItems.push({
          product_id: product.id,
          sku: product.sku,
          title: product.title,
          unit_price: unitPrice,
          unit_cost: unitCost,
          quantity: qty,
          line_total: lineTotal,
        });
      }

      let discountAmount = 0;
      let discountLabel = '';
      const rawDiscount = Number(discount_value || 0);
      if (rawDiscount > 0) {
        if (discount_type === 'percent') {
          const pct = Math.min(100, Math.max(0, rawDiscount));
          discountAmount = Math.round((subtotal * pct) / 100);
          discountLabel = `${pct}% Festive / Studio Discount`;
        } else {
          discountAmount = Math.min(subtotal, Math.max(0, rawDiscount));
          discountLabel = `₹${discountAmount.toLocaleString('en-IN')} Negotiation Discount`;
        }
      }

      const totalAmount = Math.max(0, subtotal - discountAmount);
      const orderNumber = generateOrderNumber(db, prefix);

      const orderRes = db.run(
        `INSERT INTO orders (
          order_number, channel, customer_id, customer_name, customer_phone, shipping_address,
          payment_method, payment_status, subtotal, discount_amount, discount_label, total_amount, status, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          orderNumber,
          channel,
          customer_id || null,
          String(customer_name).trim(),
          String(customer_phone).trim(),
          String(shipping_address || '').trim(),
          String(payment_method).trim(),
          String(payment_status || 'Awaiting Payment'),
          subtotal,
          discountAmount,
          discountLabel,
          totalAmount,
          status,
          String(notes || '').trim(),
        ],
        { skipPersist: true }
      );

      for (const li of lineItems) {
        db.run(
          `INSERT INTO order_items (order_id, product_id, sku, title, unit_price, unit_cost, quantity, line_total)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [orderRes.lastInsertRowid, li.product_id, li.sku, li.title, li.unit_price, li.unit_cost, li.quantity, li.line_total],
          { skipPersist: true }
        );
      }

      const created = db.get('SELECT * FROM orders WHERE id = ?', [orderRes.lastInsertRowid]);
      return attachOrderItems(created, { includeCost: false });
    });
  }

  // Public: Payment Options Metadata
  router.get('/payment-options', (req, res) => {
    res.json({
      methods: ONLINE_PAYMENT_METHODS,
      dmPhone: TEJAL_DM_PHONE,
      upiId: TEJAL_UPI_ID,
      qrImageUrl: TEJAL_QR_IMAGE,
    });
  });

  // Public: Online Checkout (Strictly "DM on 9898001776" or "UPI QR Scan"; stays Pending until payment completed)
  router.post('/online', (req, res) => {
    try {
      const { customer_name, customer_phone, shipping_address, payment_method, items, notes } = req.body || {};
      if (!shipping_address || !String(shipping_address).trim()) {
        return res.status(400).json({ error: 'Shipping address is required for online orders.' });
      }
      const chosenPayment = String(payment_method || '').trim();
      if (!ONLINE_PAYMENT_METHODS.includes(chosenPayment)) {
        return res.status(400).json({
          error: `Invalid payment method. Only "${ONLINE_PAYMENT_METHODS.join('" or "')}" are available.`,
        });
      }

      const customerId = getAuthenticatedCustomerId(req);
      const order = processOrder({
        channel: 'online',
        prefix: 'TS-ONL',
        customer_id: customerId,
        customer_name,
        customer_phone,
        shipping_address,
        payment_method: chosenPayment,
        payment_status: 'Awaiting Payment',
        items,
        discount_type: 'flat',
        discount_value: 0,
        status: 'Pending',
        notes,
      });

      res.status(201).json({
        order,
        whatsappUrl: buildWhatsappUrl(order),
        paymentInstructions: buildPaymentInstructions(order),
      });
    } catch (err) {
      res.status(err.status || 500).json({ error: err.message });
    }
  });

  // Public: Guest Order Lookup by Order Number + Phone
  router.get('/online/lookup', (req, res) => {
    const orderNumber = String(req.query.order_number || '').trim().toUpperCase();
    const phone = String(req.query.phone || '').trim();
    if (!orderNumber || !phone) {
      return res.status(400).json({ error: 'Order ID and phone number are required.' });
    }
    const order = db.get(
      "SELECT * FROM orders WHERE channel = 'online' AND UPPER(order_number) = ? AND customer_phone = ?",
      [orderNumber, phone]
    );
    if (!order) return res.status(404).json({ error: 'No matching online order found.' });
    const full = attachOrderItems(order, { includeCost: false });
    res.json({
      order: full,
      whatsappUrl: buildWhatsappUrl(full),
      paymentInstructions: buildPaymentInstructions(full),
    });
  });

  // Public / Customer: Modify a Pending Online Order
  router.patch('/online/:id', (req, res) => {
    try {
      const orderId = Number(req.params.id);
      const existing = db.get('SELECT * FROM orders WHERE id = ?', [orderId]);
      assertCustomerCanModifyOrder(req, existing);

      if (existing.status !== 'Pending' || existing.payment_status === 'Paid') {
        return res.status(409).json({
          error: `Order ${existing.order_number} is already ${existing.status} and cannot be modified.`,
        });
      }

      const body = req.body || {};
      const nextName = body.customer_name !== undefined ? String(body.customer_name).trim() : existing.customer_name;
      const nextPhone = body.customer_phone !== undefined ? String(body.customer_phone).trim() : existing.customer_phone;
      const nextAddress =
        body.shipping_address !== undefined ? String(body.shipping_address).trim() : existing.shipping_address;
      const nextPayment =
        body.payment_method !== undefined ? String(body.payment_method).trim() : existing.payment_method;
      const nextNotes = body.notes !== undefined ? String(body.notes).trim() : existing.notes;

      if (!nextName || !nextPhone || !nextAddress) {
        return res.status(400).json({ error: 'Name, phone, and shipping address cannot be empty.' });
      }
      if (!ONLINE_PAYMENT_METHODS.includes(nextPayment)) {
        return res.status(400).json({
          error: `Payment method must be "${ONLINE_PAYMENT_METHODS.join('" or "')}".`,
        });
      }

      const updatedOrder = db.transaction(() => {
        if (Array.isArray(body.items)) {
          if (body.items.length === 0) {
            throw new HttpError(400, 'Order must contain at least one item. Use Delete to cancel the order.');
          }
          const oldItems = db.all('SELECT * FROM order_items WHERE order_id = ?', [orderId]);
          for (const old of oldItems) {
            if (old.product_id) {
              db.run(
                "UPDATE products SET stock = stock + ?, updated_at = datetime('now') WHERE id = ?",
                [Number(old.quantity), old.product_id],
                { skipPersist: true }
              );
            }
          }
          db.run('DELETE FROM order_items WHERE order_id = ?', [orderId], { skipPersist: true });

          let newSubtotal = 0;
          for (const reqItem of body.items) {
            const productId = Number(reqItem.product_id);
            const qty = parseInt(reqItem.quantity, 10);
            if (!productId || Number.isNaN(qty) || qty <= 0) {
              throw new HttpError(400, 'Invalid item or quantity.');
            }
            const product = db.get('SELECT * FROM products WHERE id = ?', [productId]);
            if (!product) throw new HttpError(404, `Product #${productId} not found.`);

            const currentStock = Number(product.stock);
            const isMadeToOrder = Number(product.made_to_order) === 1;
            if (currentStock < qty && !isMadeToOrder) {
              throw new HttpError(
                409,
                currentStock <= 0
                  ? `"${product.title}" is Out of Stock.`
                  : `Only ${currentStock} left for "${product.title}".`
              );
            }

            const deductQty = Math.min(currentStock, qty);
            if (deductQty > 0) {
              db.run(
                "UPDATE products SET stock = stock - ?, updated_at = datetime('now') WHERE id = ? AND stock >= ?",
                [deductQty, productId, deductQty],
                { skipPersist: true }
              );
            }

            const unitPrice =
              product.discounted_price && Number(product.discounted_price) > 0
                ? Number(product.discounted_price)
                : Number(product.price);
            const unitCost =
              product.purchase_cost !== null && product.purchase_cost !== undefined && Number(product.purchase_cost) > 0
                ? Number(product.purchase_cost)
                : null;
            const lineTotal = unitPrice * qty;
            newSubtotal += lineTotal;

            db.run(
              `INSERT INTO order_items (order_id, product_id, sku, title, unit_price, unit_cost, quantity, line_total)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
              [orderId, product.id, product.sku, product.title, unitPrice, unitCost, qty, lineTotal],
              { skipPersist: true }
            );
          }

          db.run(
            `UPDATE orders
             SET customer_name = ?, customer_phone = ?, shipping_address = ?, payment_method = ?, payment_status = 'Awaiting Payment',
                 subtotal = ?, total_amount = ?, notes = ?
             WHERE id = ?`,
            [nextName, nextPhone, nextAddress, nextPayment, newSubtotal, newSubtotal, nextNotes, orderId],
            { skipPersist: true }
          );
        } else {
          db.run(
            `UPDATE orders
             SET customer_name = ?, customer_phone = ?, shipping_address = ?, payment_method = ?, payment_status = 'Awaiting Payment', notes = ?
             WHERE id = ?`,
            [nextName, nextPhone, nextAddress, nextPayment, nextNotes, orderId],
            { skipPersist: true }
          );
        }

        return attachOrderItems(db.get('SELECT * FROM orders WHERE id = ?', [orderId]), { includeCost: false });
      });

      res.json({
        order: updatedOrder,
        whatsappUrl: buildWhatsappUrl(updatedOrder),
        paymentInstructions: buildPaymentInstructions(updatedOrder),
      });
    } catch (err) {
      res.status(err.status || 500).json({ error: err.message });
    }
  });

  // Public / Customer: Delete a Pending Online Order & Restore Inventory
  router.delete('/online/:id', (req, res) => {
    try {
      const orderId = Number(req.params.id);
      const existing = db.get('SELECT * FROM orders WHERE id = ?', [orderId]);
      assertCustomerCanModifyOrder(req, existing);

      if (existing.status !== 'Pending' || existing.payment_status === 'Paid') {
        return res.status(409).json({
          error: `Order ${existing.order_number} is already ${existing.status} and cannot be deleted.`,
        });
      }

      const restoredCount = db.transaction(() => {
        const items = db.all('SELECT * FROM order_items WHERE order_id = ?', [orderId]);
        for (const item of items) {
          if (item.product_id) {
            db.run(
              "UPDATE products SET stock = stock + ?, updated_at = datetime('now') WHERE id = ?",
              [Number(item.quantity), item.product_id],
              { skipPersist: true }
            );
          }
        }
        db.run('DELETE FROM orders WHERE id = ?', [orderId], { skipPersist: true });
        return items.length;
      });

      res.json({ ok: true, deletedOrderNumber: existing.order_number, restoredItems: restoredCount });
    } catch (err) {
      res.status(err.status || 500).json({ error: err.message });
    }
  });

  // Public / Customer: Confirm Order ONLY After Payment (DM on 9898001776 or UPI QR Scan)
  router.post('/online/:id/confirm', (req, res) => {
    try {
      const orderId = Number(req.params.id);
      const existing = db.get('SELECT * FROM orders WHERE id = ?', [orderId]);
      assertCustomerCanModifyOrder(req, existing);

      const { payment_confirmed, payment_method, payment_reference } = req.body || {};
      if (!payment_confirmed) {
        return res.status(400).json({
          error: 'Order can only be confirmed after completing payment via DM (9898001776) or UPI QR Scan.',
        });
      }

      const finalMethod = payment_method ? String(payment_method).trim() : existing.payment_method;
      if (!ONLINE_PAYMENT_METHODS.includes(finalMethod)) {
        return res.status(400).json({
          error: `Payment method must be "${ONLINE_PAYMENT_METHODS.join('" or "')}".`,
        });
      }

      const cleanRef = String(payment_reference || '').trim();
      if (finalMethod === 'UPI QR Scan' && !cleanRef) {
        return res.status(400).json({
          error: 'Please enter your UPI Transaction / UTR Reference ID after scanning the QR code.',
        });
      }

      const nextNotes = cleanRef
        ? [existing.notes, `Payment Ref (${finalMethod}): ${cleanRef}`].filter(Boolean).join(' | ')
        : existing.notes;

      db.run(
        "UPDATE orders SET status = 'Confirmed', payment_method = ?, payment_status = 'Paid', razorpay_payment_id = ?, notes = ? WHERE id = ?",
        [finalMethod, cleanRef || `DM-${TEJAL_DM_PHONE}`, nextNotes, orderId]
      );
      const updated = attachOrderItems(db.get('SELECT * FROM orders WHERE id = ?', [orderId]), { includeCost: false });
      res.json({
        order: updated,
        whatsappUrl: buildWhatsappUrl(updated),
      });
    } catch (err) {
      res.status(err.status || 500).json({ error: err.message });
    }
  });

  // Admin: Offline Home-Boutique POS Sale
  router.post('/offline', adminAuth, (req, res) => {
    try {
      const {
        customer_name,
        customer_phone,
        payment_method,
        items,
        discount_type,
        discount_value,
        notes,
      } = req.body || {};

      const order = processOrder({
        channel: 'offline',
        prefix: 'TS-OFF',
        customer_id: null,
        customer_name,
        customer_phone,
        shipping_address: 'Tula Shringar Home Boutique (In-Person POS)',
        payment_method: payment_method || 'Cash',
        payment_status: 'Paid',
        items,
        discount_type: discount_type || 'flat',
        discount_value: discount_value || 0,
        status: 'Completed',
        notes,
      });

      res.status(201).json({ order });
    } catch (err) {
      res.status(err.status || 500).json({ error: err.message });
    }
  });

  // Admin: Unified Ledger
  router.get('/', adminAuth, (req, res) => {
    const { channel, status, search } = req.query;
    const conditions = [];
    const params = [];

    if (channel && channel !== 'all') {
      conditions.push('channel = ?');
      params.push(channel);
    }
    if (status && status !== 'all') {
      conditions.push('status = ?');
      params.push(status);
    }
    if (search && search.trim()) {
      const q = `%${search.trim()}%`;
      conditions.push('(LOWER(order_number) LIKE LOWER(?) OR LOWER(customer_name) LIKE LOWER(?) OR LOWER(customer_phone) LIKE LOWER(?))');
      params.push(q, q, q);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const orders = db.all(`SELECT * FROM orders ${whereClause} ORDER BY id DESC`, params);
    res.json(orders.map((o) => attachOrderItems(o, { includeCost: false })));
  });

  // Admin: Single Order / Invoice
  router.get('/:id', adminAuth, (req, res) => {
    const order = db.get('SELECT * FROM orders WHERE id = ?', [Number(req.params.id)]);
    if (!order) return res.status(404).json({ error: 'Order not found.' });
    res.json(attachOrderItems(order, { includeCost: false }));
  });

  // Admin: Update Order Status
  router.patch('/:id/status', adminAuth, (req, res) => {
    const allowed = ['Pending', 'Confirmed', 'Packed', 'Shipped', 'Delivered', 'Completed'];
    const { status } = req.body || {};
    if (!allowed.includes(status)) {
      return res.status(400).json({ error: `Status must be one of: ${allowed.join(', ')}` });
    }
    const id = Number(req.params.id);
    const existing = db.get('SELECT * FROM orders WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Order not found.' });

    db.run('UPDATE orders SET status = ? WHERE id = ?', [status, id]);
    const updated = db.get('SELECT * FROM orders WHERE id = ?', [id]);
    res.json(attachOrderItems(updated, { includeCost: false }));
  });

  return router;
}

module.exports = { createOrdersRouter };
