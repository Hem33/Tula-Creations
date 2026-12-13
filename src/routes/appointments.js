const express = require('express');
const { adminAuth } = require('./admin');

function createAppointmentsRouter(db) {
  const router = express.Router();

  function formatAppointment(row) {
    if (!row) return null;
    let items = [];
    try {
      items = JSON.parse(row.shortlisted_items || '[]');
    } catch (_) {
      items = [];
    }
    return { ...row, shortlisted_items: items };
  }

  // Public: Book a Home Boutique visit or Live Video Call (max 3 items)
  router.post('/', (req, res) => {
    const {
      customer_name,
      customer_phone,
      visit_type,
      appointment_date,
      time_slot,
      shortlisted_ids,
      notes,
    } = req.body || {};

    if (!customer_name || !customer_phone || !appointment_date || !time_slot) {
      return res.status(400).json({ error: 'Name, phone, preferred date, and time slot are required.' });
    }

    const ids = Array.isArray(shortlisted_ids) ? shortlisted_ids.map(Number).filter(Boolean) : [];
    if (ids.length === 0 || ids.length > 3) {
      return res.status(400).json({ error: 'Please select 1 to 3 jewelry pieces to preview.' });
    }

    const shortlisted = [];
    for (const pid of ids) {
      const p = db.get('SELECT id, sku, title, image_url FROM products WHERE id = ?', [pid]);
      if (p) shortlisted.push(p);
    }

    const bookingCode = `TS-APT-${Math.floor(1000 + Math.random() * 9000)}`;
    const type = visit_type === 'Live Video Call' ? 'Live Video Call' : 'Home Studio Visit';

    const info = db.run(
      `INSERT INTO appointments (
        booking_code, customer_name, customer_phone, visit_type,
        appointment_date, time_slot, shortlisted_items, notes, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Scheduled')`,
      [
        bookingCode,
        String(customer_name).trim(),
        String(customer_phone).trim(),
        type,
        String(appointment_date).trim(),
        String(time_slot).trim(),
        JSON.stringify(shortlisted),
        String(notes || '').trim(),
      ]
    );

    const created = db.get('SELECT * FROM appointments WHERE id = ?', [info.lastInsertRowid]);
    res.status(201).json(formatAppointment(created));
  });

  // Admin: List appointments
  router.get('/', adminAuth, (req, res) => {
    const rows = db.all('SELECT * FROM appointments ORDER BY appointment_date ASC, id DESC');
    res.json(rows.map(formatAppointment));
  });

  // Admin: Update appointment status
  router.patch('/:id/status', adminAuth, (req, res) => {
    const allowed = ['Scheduled', 'Confirmed', 'Completed', 'Cancelled'];
    const { status } = req.body || {};
    if (!allowed.includes(status)) {
      return res.status(400).json({ error: `Status must be one of: ${allowed.join(', ')}` });
    }
    const id = Number(req.params.id);
    const existing = db.get('SELECT * FROM appointments WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Appointment not found.' });

    db.run('UPDATE appointments SET status = ? WHERE id = ?', [status, id]);
    const updated = db.get('SELECT * FROM appointments WHERE id = ?', [id]);
    res.json(formatAppointment(updated));
  });

  return router;
}

module.exports = { createAppointmentsRouter };
