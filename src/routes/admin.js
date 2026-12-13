const express = require('express');
const crypto = require('crypto');
const path = require('path');
const multer = require('multer');
const XLSX = require('xlsx');

const excelUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (['.xlsx', '.xls', '.csv'].includes(ext)) return cb(null, true);
    return cb(new Error('Please upload an Excel (.xlsx, .xls) or CSV file.'));
  },
});

const activeSessions = new Map(); // token -> { costUnlocked: boolean }

function extractToken(req) {
  const headerToken = req.headers['x-admin-token'];
  if (headerToken) return String(headerToken).trim();
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  return '';
}

function adminAuth(req, res, next) {
  const token = extractToken(req);
  const session = token ? activeSessions.get(token) : null;
  if (!session) {
    return res.status(401).json({ error: 'Unauthorized. Please log in with Tejal Admin PIN.' });
  }
  req.adminToken = token;
  req.adminSession = session;
  next();
}

function createAdminRouter(db) {
  const router = express.Router();

  router.post('/login', (req, res) => {
    const { pin } = req.body || {};
    const row = db.get("SELECT value FROM settings WHERE key = 'admin_pin'");
    const expectedPin = row ? row.value : '1234';

    if (!pin || String(pin).trim() !== expectedPin) {
      return res.status(401).json({ error: 'Invalid Admin PIN. Please try again.' });
    }

    const token = crypto.randomBytes(24).toString('hex');
    activeSessions.set(token, { costUnlocked: false });
    res.json({ token, costUnlocked: false, message: 'Welcome back, Tejal Patel!' });
  });

  router.post('/logout', adminAuth, (req, res) => {
    activeSessions.delete(req.adminToken);
    res.json({ ok: true });
  });

  router.get('/verify', adminAuth, (req, res) => {
    res.json({ ok: true, costUnlocked: Boolean(req.adminSession.costUnlocked) });
  });

  // Unlock Admin-restricted Purchase Cost & Profit view with password
  router.post('/cost-unlock', adminAuth, (req, res) => {
    const { password } = req.body || {};
    const costRow = db.get("SELECT value FROM settings WHERE key = 'cost_password'");
    const pinRow = db.get("SELECT value FROM settings WHERE key = 'admin_pin'");
    const expectedPwd = costRow ? costRow.value : pinRow ? pinRow.value : '1234';

    if (!password || String(password).trim() !== expectedPwd) {
      return res.status(403).json({ error: 'Invalid Cost & Profit Password.' });
    }
    req.adminSession.costUnlocked = true;
    res.json({ ok: true, costUnlocked: true });
  });

  router.post('/cost-lock', adminAuth, (req, res) => {
    req.adminSession.costUnlocked = false;
    res.json({ ok: true, costUnlocked: false });
  });

  router.post('/cost-password', adminAuth, (req, res) => {
    const { currentPassword, newPassword } = req.body || {};
    const costRow = db.get("SELECT value FROM settings WHERE key = 'cost_password'");
    const pinRow = db.get("SELECT value FROM settings WHERE key = 'admin_pin'");
    const expectedPwd = costRow ? costRow.value : pinRow ? pinRow.value : '1234';

    if (String(currentPassword || '').trim() !== expectedPwd) {
      return res.status(400).json({ error: 'Current Cost Password is incorrect.' });
    }
    const cleanNew = String(newPassword || '').trim();
    if (cleanNew.length < 4 || cleanNew.length > 24) {
      return res.status(400).json({ error: 'New password must be 4 to 24 characters.' });
    }
    db.run("INSERT OR REPLACE INTO settings (key, value) VALUES ('cost_password', ?)", [cleanNew]);
    res.json({ ok: true, message: 'Cost & Profit Password updated successfully.' });
  });

  router.post('/pin', adminAuth, (req, res) => {
    const { currentPin, newPin } = req.body || {};
    const row = db.get("SELECT value FROM settings WHERE key = 'admin_pin'");
    const expectedPin = row ? row.value : '1234';

    if (String(currentPin || '').trim() !== expectedPin) {
      return res.status(400).json({ error: 'Current PIN is incorrect.' });
    }
    const cleanNew = String(newPin || '').trim();
    if (cleanNew.length < 4 || cleanNew.length > 16) {
      return res.status(400).json({ error: 'New PIN must be 4 to 16 characters.' });
    }

    db.run("INSERT OR REPLACE INTO settings (key, value) VALUES ('admin_pin', ?)", [cleanNew]);
    res.json({ ok: true, message: 'Admin PIN updated successfully.' });
  });

  // Admin-only product list (includes purchase_cost ONLY when costUnlocked is true)
  router.get('/products', adminAuth, (req, res) => {
    const includeCost = Boolean(req.adminSession.costUnlocked);
    const rows = db.all('SELECT * FROM products ORDER BY id DESC');
    const enriched = rows.map((p) => {
      const effectivePrice =
        p.discounted_price && Number(p.discounted_price) > 0 ? Number(p.discounted_price) : Number(p.price);
      let availability = 'In Stock';
      if (Number(p.stock) <= 0) {
        availability = Number(p.made_to_order) === 1 ? 'Made to Order' : 'Out of Stock';
      } else if (Number(p.stock) <= 2) {
        availability = `Only ${p.stock} Left`;
      }
      const item = {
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
        item.purchase_cost =
          p.purchase_cost !== null && p.purchase_cost !== undefined && Number(p.purchase_cost) > 0
            ? Number(p.purchase_cost)
            : null;
      } else {
        delete item.purchase_cost;
      }
      return item;
    });

    res.json({ costUnlocked: includeCost, products: enriched });
  });

  router.get('/kpis', adminAuth, (req, res) => {
    const onlineRev = db.get(
      "SELECT COALESCE(SUM(total_amount), 0) AS revenue, COUNT(*) AS count FROM orders WHERE channel = 'online'"
    );
    const offlineRev = db.get(
      "SELECT COALESCE(SUM(total_amount), 0) AS revenue, COUNT(*) AS count FROM orders WHERE channel = 'offline'"
    );
    const lowStock = db.all(
      'SELECT id, sku, title, stock, made_to_order, category FROM products WHERE stock <= 2 ORDER BY stock ASC, id ASC'
    );
    const upcomingAppointments = db.get(
      "SELECT COUNT(*) AS count FROM appointments WHERE status IN ('Scheduled', 'Confirmed')"
    );
    const totalProducts = db.get('SELECT COUNT(*) AS count FROM products');

    res.json({
      onlineRevenue: Number(onlineRev?.revenue || 0),
      onlineOrders: Number(onlineRev?.count || 0),
      offlineRevenue: Number(offlineRev?.revenue || 0),
      offlineOrders: Number(offlineRev?.count || 0),
      totalOrders: Number(onlineRev?.count || 0) + Number(offlineRev?.count || 0),
      lowStockCount: lowStock.length,
      lowStockItems: lowStock,
      upcomingAppointments: Number(upcomingAppointments?.count || 0),
      totalProducts: Number(totalProducts?.count || 0),
    });
  });

  function buildReportsPayload(from, to, { includeCost = false } = {}) {
    const orderConditions = [];
    const orderParams = [];
    if (from) {
      orderConditions.push('date(created_at) >= date(?)');
      orderParams.push(from);
    }
    if (to) {
      orderConditions.push('date(created_at) <= date(?)');
      orderParams.push(to);
    }
    const orderWhere = orderConditions.length ? `WHERE ${orderConditions.join(' AND ')}` : '';
    const joinedOrderWhere = orderConditions.length
      ? `WHERE ${orderConditions.map((c) => c.replace('created_at', 'o.created_at')).join(' AND ')}`
      : '';

    // 1. Channel-wise Sales Summary
    const channelRows = db.all(
      `SELECT channel,
              COUNT(*) AS orderCount,
              COALESCE(SUM(subtotal), 0) AS grossSubtotal,
              COALESCE(SUM(discount_amount), 0) AS totalDiscounts,
              COALESCE(SUM(total_amount), 0) AS netRevenue
       FROM orders
       ${orderWhere}
       GROUP BY channel`,
      orderParams
    );

    const totalNet = channelRows.reduce((s, r) => s + Number(r.netRevenue || 0), 0);
    const channelMap = { online: null, offline: null };
    for (const r of channelRows) {
      const net = Number(r.netRevenue || 0);
      const count = Number(r.orderCount || 0);
      channelMap[r.channel] = {
        channel: r.channel,
        label: r.channel === 'offline' ? 'Offline Home POS' : 'Online Storefront',
        orderCount: count,
        grossSubtotal: Number(r.grossSubtotal || 0),
        totalDiscounts: Number(r.totalDiscounts || 0),
        netRevenue: net,
        avgOrderValue: count > 0 ? Math.round(net / count) : 0,
        revenueSharePct: totalNet > 0 ? Number(((net / totalNet) * 100).toFixed(1)) : 0,
      };
    }

    const channelSummary = ['online', 'offline'].map(
      (ch) =>
        channelMap[ch] || {
          channel: ch,
          label: ch === 'offline' ? 'Offline Home POS' : 'Online Storefront',
          orderCount: 0,
          grossSubtotal: 0,
          totalDiscounts: 0,
          netRevenue: 0,
          avgOrderValue: 0,
          revenueSharePct: 0,
        }
    );

    // 2. Category-wise Sales Breakdown
    const categorySalesRows = db.all(
      `SELECT COALESCE(p.category, 'Uncategorized') AS category,
              COALESCE(SUM(oi.quantity), 0) AS unitsSold,
              COALESCE(SUM(oi.line_total), 0) AS grossRevenue
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       LEFT JOIN products p ON p.id = oi.product_id
       ${joinedOrderWhere}
       GROUP BY COALESCE(p.category, 'Uncategorized')
       ORDER BY grossRevenue DESC`,
      orderParams
    );
    const totalCatRev = categorySalesRows.reduce((s, r) => s + Number(r.grossRevenue || 0), 0);
    const categorySales = categorySalesRows.map((r) => ({
      category: r.category,
      unitsSold: Number(r.unitsSold || 0),
      grossRevenue: Number(r.grossRevenue || 0),
      sharePct: totalCatRev > 0 ? Number(((Number(r.grossRevenue) / totalCatRev) * 100).toFixed(1)) : 0,
    }));

    // 3. Top Selling Products
    const topProducts = db
      .all(
        `SELECT oi.sku,
                oi.title,
                COALESCE(p.category, '—') AS category,
                COALESCE(p.stock, 0) AS currentStock,
                COALESCE(SUM(oi.quantity), 0) AS unitsSold,
                COALESCE(SUM(oi.line_total), 0) AS revenue
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         LEFT JOIN products p ON p.id = oi.product_id
         ${joinedOrderWhere}
         GROUP BY oi.sku, oi.title
         ORDER BY revenue DESC, unitsSold DESC
         LIMIT 10`,
        orderParams
      )
      .map((r) => ({
        sku: r.sku,
        title: r.title,
        category: r.category,
        currentStock: Number(r.currentStock || 0),
        unitsSold: Number(r.unitsSold || 0),
        revenue: Number(r.revenue || 0),
      }));

    // 4. Payment Mode Collection Breakdown
    const paymentBreakdown = db
      .all(
        `SELECT payment_method AS paymentMethod,
                COUNT(*) AS transactions,
                COALESCE(SUM(total_amount), 0) AS amountCollected
         FROM orders
         ${orderWhere}
         GROUP BY payment_method
         ORDER BY amountCollected DESC`,
        orderParams
      )
      .map((r) => ({
        paymentMethod: r.paymentMethod,
        transactions: Number(r.transactions || 0),
        amountCollected: Number(r.amountCollected || 0),
      }));

    // 5. Order Status Pipeline
    const orderStatusPipeline = db
      .all(
        `SELECT status, COUNT(*) AS count, COALESCE(SUM(total_amount), 0) AS amount
         FROM orders
         ${orderWhere}
         GROUP BY status
         ORDER BY count DESC`,
        orderParams
      )
      .map((r) => ({
        status: r.status,
        count: Number(r.count || 0),
        amount: Number(r.amount || 0),
      }));

    // 6. Inventory Valuation & Stock Health
    const allProducts = db.all('SELECT * FROM products ORDER BY stock ASC, id DESC');
    let totalUnits = 0;
    let totalRetailValue = 0;
    let totalCostValue = 0;
    let lowStockCount = 0;
    let outOfStockCount = 0;
    let madeToOrderCount = 0;

    const inventoryItems = allProducts.map((p) => {
      const effectivePrice =
        p.discounted_price && Number(p.discounted_price) > 0 ? Number(p.discounted_price) : Number(p.price);
      const stock = Number(p.stock || 0);
      const stockValue = effectivePrice * stock;
      const unitCost =
        p.purchase_cost !== null && p.purchase_cost !== undefined && Number(p.purchase_cost) > 0
          ? Number(p.purchase_cost)
          : 0;
      const costValue = unitCost * stock;

      totalUnits += stock;
      totalRetailValue += stockValue;
      totalCostValue += costValue;

      if (stock <= 0 && Number(p.made_to_order) === 1) madeToOrderCount += 1;
      else if (stock <= 0) outOfStockCount += 1;
      else if (stock <= 2) lowStockCount += 1;

      const row = {
        id: p.id,
        sku: p.sku,
        title: p.title,
        category: p.category,
        stock,
        made_to_order: Number(p.made_to_order) === 1,
        effectivePrice,
        stockValue,
      };
      if (includeCost) {
        row.purchaseCost = unitCost > 0 ? unitCost : null;
        row.stockCostValue = costValue;
        row.potentialProfit = unitCost > 0 ? stockValue - costValue : null;
      }
      return row;
    });

    // 7. Appointments MIS
    const aptConditions = [];
    const aptParams = [];
    if (from) {
      aptConditions.push('date(appointment_date) >= date(?)');
      aptParams.push(from);
    }
    if (to) {
      aptConditions.push('date(appointment_date) <= date(?)');
      aptParams.push(to);
    }
    const aptWhere = aptConditions.length ? `WHERE ${aptConditions.join(' AND ')}` : '';
    const aptRows = db.all(`SELECT visit_type, status FROM appointments ${aptWhere}`, aptParams);
    const appointmentStats = {
      total: aptRows.length,
      homeVisits: aptRows.filter((a) => a.visit_type === 'Home Studio Visit').length,
      videoCalls: aptRows.filter((a) => a.visit_type === 'Live Video Call').length,
      byStatus: {
        Scheduled: aptRows.filter((a) => a.status === 'Scheduled').length,
        Confirmed: aptRows.filter((a) => a.status === 'Confirmed').length,
        Completed: aptRows.filter((a) => a.status === 'Completed').length,
        Cancelled: aptRows.filter((a) => a.status === 'Cancelled').length,
      },
    };

    const payload = {
      costUnlocked: includeCost,
      period: { from: from || null, to: to || null },
      totals: {
        orders: channelSummary.reduce((s, c) => s + c.orderCount, 0),
        grossSubtotal: channelSummary.reduce((s, c) => s + c.grossSubtotal, 0),
        totalDiscounts: channelSummary.reduce((s, c) => s + c.totalDiscounts, 0),
        netRevenue: totalNet,
      },
      channelSummary,
      categorySales,
      topProducts,
      paymentBreakdown,
      orderStatusPipeline,
      inventoryHealth: {
        totalSkus: allProducts.length,
        totalUnits,
        totalRetailValue,
        ...(includeCost
          ? { totalCostValue, potentialProfit: totalRetailValue - totalCostValue }
          : {}),
        lowStockCount,
        outOfStockCount,
        madeToOrderCount,
        items: inventoryItems,
      },
      appointmentStats,
    };

    // 8. Restricted Cost & Profit MIS (Item-Wise & Period-Wise)
    if (includeCost) {
      const soldLines = db.all(
        `SELECT o.id AS order_id,
                o.order_number,
                date(o.created_at) AS order_date,
                substr(o.created_at, 1, 7) AS order_month,
                o.channel,
                o.subtotal AS order_subtotal,
                o.total_amount AS order_total,
                oi.product_id,
                oi.sku,
                oi.title,
                COALESCE(p.category, '—') AS category,
                COALESCE(p.stock, 0) AS current_stock,
                oi.unit_price,
                oi.quantity,
                oi.line_total,
                COALESCE(oi.unit_cost, p.purchase_cost, 0) AS resolved_unit_cost
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         LEFT JOIN products p ON p.id = oi.product_id
         ${joinedOrderWhere}
         ORDER BY o.created_at DESC`,
        orderParams
      );

      let overallRevenue = 0;
      let overallCost = 0;

      const itemMap = new Map();
      const periodMap = new Map();

      for (const line of soldLines) {
        const ordSub = Number(line.order_subtotal || 0);
        const ordTotal = Number(line.order_total || 0);
        const lineTotal = Number(line.line_total || 0);
        const netLineRevenue = ordSub > 0 ? lineTotal * (ordTotal / ordSub) : lineTotal;
        const qty = Number(line.quantity || 0);
        const unitCost = Number(line.resolved_unit_cost || 0);
        const lineCost = unitCost * qty;
        const lineProfit = netLineRevenue - lineCost;

        overallRevenue += netLineRevenue;
        overallCost += lineCost;

        // Item-wise aggregation
        const itemKey = line.sku;
        if (!itemMap.has(itemKey)) {
          itemMap.set(itemKey, {
            sku: line.sku,
            title: line.title,
            category: line.category,
            currentStock: Number(line.current_stock || 0),
            unitsSold: 0,
            unitCost,
            grossRevenue: 0,
            netRevenue: 0,
            totalCost: 0,
            profit: 0,
            marginPct: 0,
          });
        }
        const itemAgg = itemMap.get(itemKey);
        itemAgg.unitsSold += qty;
        itemAgg.grossRevenue += lineTotal;
        itemAgg.netRevenue += netLineRevenue;
        itemAgg.totalCost += lineCost;

        // Period-wise (Date) aggregation
        const pKey = line.order_date || 'Unknown';
        if (!periodMap.has(pKey)) {
          periodMap.set(pKey, {
            period: pKey,
            orderIds: new Set(),
            unitsSold: 0,
            netRevenue: 0,
            totalCost: 0,
            profit: 0,
            marginPct: 0,
          });
        }
        const pAgg = periodMap.get(pKey);
        pAgg.orderIds.add(line.order_id);
        pAgg.unitsSold += qty;
        pAgg.netRevenue += netLineRevenue;
        pAgg.totalCost += lineCost;
      }

      const itemProfitReport = Array.from(itemMap.values())
        .map((it) => {
          const netRev = Math.round(it.netRevenue);
          const cost = Math.round(it.totalCost);
          const profit = netRev - cost;
          return {
            sku: it.sku,
            title: it.title,
            category: it.category,
            currentStock: it.currentStock,
            unitsSold: it.unitsSold,
            avgSellingPrice: it.unitsSold > 0 ? Math.round(netRev / it.unitsSold) : 0,
            unitCost: it.unitCost,
            netRevenue: netRev,
            totalCost: cost,
            profit,
            marginPct: netRev > 0 ? Number(((profit / netRev) * 100).toFixed(1)) : 0,
          };
        })
        .sort((a, b) => b.profit - a.profit);

      const periodProfitReport = Array.from(periodMap.values())
        .map((p) => {
          const netRev = Math.round(p.netRevenue);
          const cost = Math.round(p.totalCost);
          const profit = netRev - cost;
          return {
            period: p.period,
            ordersCount: p.orderIds.size,
            unitsSold: p.unitsSold,
            netRevenue: netRev,
            totalCost: cost,
            profit,
            marginPct: netRev > 0 ? Number(((profit / netRev) * 100).toFixed(1)) : 0,
          };
        })
        .sort((a, b) => (a.period < b.period ? 1 : -1));

      const roundedRev = Math.round(overallRevenue);
      const roundedCost = Math.round(overallCost);
      const grossProfit = roundedRev - roundedCost;

      payload.profitSummary = {
        netRevenue: roundedRev,
        totalCost: roundedCost,
        grossProfit,
        marginPct: roundedRev > 0 ? Number(((grossProfit / roundedRev) * 100).toFixed(1)) : 0,
      };
      payload.itemProfitReport = itemProfitReport;
      payload.periodProfitReport = periodProfitReport;
    }

    return payload;
  }

  // Admin: MIS Reports
  router.get('/reports', adminAuth, (req, res) => {
    const from = req.query.from ? String(req.query.from).trim() : '';
    const to = req.query.to ? String(req.query.to).trim() : '';
    const includeCost = Boolean(req.adminSession.costUnlocked);
    res.json(buildReportsPayload(from, to, { includeCost }));
  });

  // Admin: Database File & Table Storage Map
  router.get('/database-info', adminAuth, (req, res) => {
    const countOf = (tbl) => Number(db.get(`SELECT COUNT(*) AS cnt FROM ${tbl}`)?.cnt || 0);
    res.json({
      databaseFile: path.basename(db.dbPath),
      databasePath: db.dbPath,
      uploadsFolders: {
        photos: 'uploads/products/',
        models3d: 'uploads/models/',
      },
      tables: [
        {
          table: 'products',
          rows: countOf('products'),
          purpose: 'Jewelry catalog, SKU, category, material, optional weight, MRP/offer price, restricted purchase cost, shared stock, photo & .glb URLs',
        },
        {
          table: 'orders',
          rows: countOf('orders'),
          purpose: 'Online storefront orders (TS-ONL-XXXX) & Offline Home POS bills (TS-OFF-XXXX), discounts, payment modes, statuses',
        },
        {
          table: 'order_items',
          rows: countOf('order_items'),
          purpose: 'Line-item jewelry snapshots (SKU, title, unit rate, unit purchase cost, quantity, line total) linked to orders',
        },
        {
          table: 'appointments',
          rows: countOf('appointments'),
          purpose: 'Home Studio Visits & Live Video Call bookings (TS-APT-XXXX) with shortlisted pieces',
        },
        {
          table: 'customers',
          rows: countOf('customers'),
          purpose: 'Registered customer profiles (name, contact number, email ID, shipping address, city, pincode)',
        },
        {
          table: 'settings',
          rows: countOf('settings'),
          purpose: 'Studio configuration keys (admin_pin, cost_password, razorpay keys)',
        },
      ],
    });
  });

  // Admin: Export Full SQLite Database + MIS Summary as Excel (.xlsx)
  router.get('/export/excel', adminAuth, (req, res) => {
    const includeCost = Boolean(req.adminSession.costUnlocked);
    const wb = XLSX.utils.book_new();
    const reports = buildReportsPayload('', '', { includeCost });

    const misRows = [
      { Metric: 'Total Orders (Online + Offline)', Value: reports.totals.orders },
      { Metric: 'Gross Subtotal (INR)', Value: reports.totals.grossSubtotal },
      { Metric: 'Total Discounts Given (INR)', Value: reports.totals.totalDiscounts },
      { Metric: 'Net Revenue (INR)', Value: reports.totals.netRevenue },
      ...(includeCost && reports.profitSummary
        ? [
            { Metric: 'Total Purchase Cost (INR)', Value: reports.profitSummary.totalCost },
            { Metric: 'Overall Gross Profit (INR)', Value: reports.profitSummary.grossProfit },
            { Metric: 'Overall Profit Margin (%)', Value: reports.profitSummary.marginPct },
          ]
        : []),
      { Metric: 'Total Catalog SKUs', Value: reports.inventoryHealth.totalSkus },
      { Metric: 'Total Units in Stock', Value: reports.inventoryHealth.totalUnits },
      { Metric: 'Total Inventory Retail Value (INR)', Value: reports.inventoryHealth.totalRetailValue },
      { Metric: 'Low Stock SKUs (<= 2)', Value: reports.inventoryHealth.lowStockCount },
      { Metric: 'Total Boutique Appointments', Value: reports.appointmentStats.total },
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(misRows), 'MIS_Summary');

    if (includeCost) {
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(
          reports.itemProfitReport.length ? reports.itemProfitReport : [{ Info: 'No item sales yet' }]
        ),
        'Item_Profit_MIS'
      );
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(
          reports.periodProfitReport.length ? reports.periodProfitReport : [{ Info: 'No period sales yet' }]
        ),
        'Period_Profit_MIS'
      );
    }

    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(reports.channelSummary), 'Channel_MIS');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(reports.paymentBreakdown), 'Payment_MIS');

    const products = db.all('SELECT * FROM products ORDER BY id ASC').map((p) => {
      if (includeCost) return p;
      const copy = { ...p };
      delete copy.purchase_cost;
      return copy;
    });
    const orders = db.all('SELECT * FROM orders ORDER BY id ASC');
    const orderItems = db.all('SELECT * FROM order_items ORDER BY id ASC').map((oi) => {
      if (includeCost) return oi;
      const copy = { ...oi };
      delete copy.unit_cost;
      return copy;
    });
    const appointments = db.all('SELECT * FROM appointments ORDER BY id ASC');
    const customers = db.all(
      'SELECT id, name, phone, email, address, city, pincode, created_at FROM customers ORDER BY id ASC'
    );
    const settings = db
      .all('SELECT key, value FROM settings ORDER BY key ASC')
      .map((s) => ({
        key: s.key,
        value:
          s.key === 'admin_pin' || s.key === 'cost_password' || s.key === 'razorpay_key_secret'
            ? '**** (protected)'
            : s.value,
      }));

    const appendTableSheet = (rows, sheetName) => {
      const safeRows = rows.length ? rows : [{ Info: 'No records yet' }];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(safeRows), sheetName);
    };

    appendTableSheet(products, 'Products');
    appendTableSheet(orders, 'Orders');
    appendTableSheet(orderItems, 'Order_Items');
    appendTableSheet(appointments, 'Appointments');
    appendTableSheet(customers, 'Customers');
    appendTableSheet(settings, 'Settings');

    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    const today = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="Tula_Shringar_Database_${today}.xlsx"`);
    res.send(buffer);
  });

  // Admin: Downloadable Excel Template for Bulk Inventory Upload
  router.get('/inventory/template', adminAuth, (req, res) => {
    const wb = XLSX.utils.book_new();
    const sampleRows = [
      {
        sku: 'TS-NCK-101',
        title: 'Rajputana Kundan Choker',
        category: 'Necklaces',
        material: '22K Gold Plated Jadau Kundan',
        weight_grams: 48.5,
        price: 22500,
        discounted_price: 19900,
        purchase_cost: 12800,
        stock: 2,
        made_to_order: 0,
        description: 'Handcrafted royal choker with pearl drops.',
        image_url: '/uploads/products/maharani-haar.jpg',
        model_3d_url: '/uploads/models/bridal-choker.glb',
      },
      {
        sku: 'TS-EAR-102',
        title: 'Meenakari Chandbali Earrings',
        category: 'Earrings',
        material: '22K Antique Gold & Pearls',
        weight_grams: '',
        price: 7800,
        discounted_price: '',
        purchase_cost: 4200,
        stock: 4,
        made_to_order: 0,
        description: 'Lightweight festive chandbalis (weight left blank intentionally).',
        image_url: '/uploads/products/rajwada-jhumkas.jpg',
        model_3d_url: '',
      },
    ];

    const instructionsRows = [
      { Column: 'sku', Required: 'Yes', Notes: 'Unique product SKU (e.g. TS-NCK-101). Existing SKUs are updated.' },
      { Column: 'title', Required: 'Yes', Notes: 'Jewelry item display name.' },
      { Column: 'category', Required: 'Recommended', Notes: 'Necklaces, Earrings, Bangles, Rings, Bridal Sets, or Anklets.' },
      { Column: 'material', Required: 'Optional', Notes: 'Purity / material details (defaults to 22K Gold Plated Heritage Craft).' },
      { Column: 'weight_grams', Required: 'Optional', Notes: 'Leave blank if you do not want weight shown on storefront.' },
      { Column: 'price', Required: 'Yes', Notes: 'Selling price / MRP in INR (number > 0).' },
      { Column: 'discounted_price', Required: 'Optional', Notes: 'Offer price in INR (leave blank if no discount).' },
      { Column: 'purchase_cost', Required: 'Optional', Notes: 'Admin-restricted actual purchase cost in INR.' },
      { Column: 'stock', Required: 'Recommended', Notes: 'Available quantity (integer >= 0, defaults to 1).' },
      { Column: 'made_to_order', Required: 'Optional', Notes: '1 or Yes if craftable when stock = 0; otherwise 0 or No.' },
      { Column: 'description', Required: 'Optional', Notes: 'Craftsmanship details shown on product page.' },
      { Column: 'image_url', Required: 'Optional', Notes: 'Local /uploads/products/... path or URL (uses default image if blank).' },
      { Column: 'model_3d_url', Required: 'Optional', Notes: 'Local /uploads/models/...glb path (blank uses 3D perspective tilt).' },
    ];

    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sampleRows), 'Inventory_Upload');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(instructionsRows), 'Instructions');

    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="Tula_Shringar_Inventory_Template.xlsx"');
    res.send(buffer);
  });

  // Admin: Bulk Upload Inventory from Excel (.xlsx / .xls / .csv)
  router.post(
    '/inventory/upload-excel',
    adminAuth,
    (req, res, next) => {
      excelUpload.single('file')(req, res, (err) => {
        if (err) return res.status(400).json({ error: err.message });
        next();
      });
    },
    (req, res) => {
      if (!req.file || !req.file.buffer) {
        return res.status(400).json({ error: 'Please select an Excel (.xlsx / .xls / .csv) file to upload.' });
      }

      try {
        const wb = XLSX.read(req.file.buffer, { type: 'buffer' });
        const targetSheetName = wb.SheetNames.includes('Inventory_Upload')
          ? 'Inventory_Upload'
          : wb.SheetNames[0];
        if (!targetSheetName) {
          return res.status(400).json({ error: 'Uploaded workbook has no readable sheets.' });
        }

        const rawRows = XLSX.utils.sheet_to_json(wb.Sheets[targetSheetName], { defval: '' });
        if (!rawRows.length) {
          return res.status(400).json({ error: 'No data rows found in the uploaded sheet.' });
        }

        const normalizeRow = (row) => {
          const out = {};
          for (const [k, v] of Object.entries(row)) {
            out[String(k).trim().toLowerCase().replace(/[^a-z0-9]+/g, '_')] = v;
          }
          return out;
        };

        const pick = (norm, keys) => {
          for (const k of keys) {
            if (norm[k] !== undefined && norm[k] !== '') return norm[k];
          }
          return '';
        };

        let insertedCount = 0;
        let updatedCount = 0;
        let skippedCount = 0;
        const errors = [];

        db.transaction(() => {
          rawRows.forEach((rawRow, idx) => {
            const rowNum = idx + 2; // 1-indexed header + row
            const n = normalizeRow(rawRow);

            const sku = String(pick(n, ['sku', 'product_sku', 'item_sku'])).trim().toUpperCase();
            const title = String(pick(n, ['title', 'name', 'product_name', 'jewelry_name'])).trim();
            const rawPrice = pick(n, ['price', 'selling_price', 'mrp', 'selling_price_inr']);

            if (!sku && !title && rawPrice === '') {
              return; // ignore blank trailing rows
            }

            const price = Number(rawPrice);
            if (!sku || !title || Number.isNaN(price) || price <= 0) {
              skippedCount += 1;
              errors.push({
                row: rowNum,
                sku: sku || '(missing)',
                error: 'SKU, Title, and a positive Price (> 0) are required.',
              });
              return;
            }

            const category = String(pick(n, ['category']) || 'Necklaces').trim();
            const material = String(pick(n, ['material', 'material_purity', 'purity']) || '22K Gold Plated Heritage Craft').trim();
            const description = String(pick(n, ['description', 'details']) || '').trim();

            const rawWeight = pick(n, ['weight_grams', 'weight_g', 'weight']);
            const weight_grams =
              rawWeight !== '' && !Number.isNaN(Number(rawWeight)) && Number(rawWeight) > 0
                ? Number(rawWeight)
                : null;

            const rawDiscounted = pick(n, ['discounted_price', 'offer_price', 'discount_price']);
            const discounted_price =
              rawDiscounted !== '' && !Number.isNaN(Number(rawDiscounted)) && Number(rawDiscounted) > 0
                ? Number(rawDiscounted)
                : null;

            const rawCost = pick(n, ['purchase_cost', 'cost', 'actual_purchase_cost']);
            const purchase_cost =
              rawCost !== '' && !Number.isNaN(Number(rawCost)) && Number(rawCost) > 0
                ? Number(rawCost)
                : null;

            const rawStock = pick(n, ['stock', 'stock_quantity', 'qty', 'quantity']);
            const stock =
              rawStock !== '' && !Number.isNaN(parseInt(rawStock, 10))
                ? Math.max(0, parseInt(rawStock, 10))
                : 1;

            const rawMto = String(pick(n, ['made_to_order', 'madetoorder'])).trim().toLowerCase();
            const made_to_order = ['1', 'true', 'yes', 'y'].includes(rawMto) ? 1 : 0;

            const rawImg = String(pick(n, ['image_url', 'photo', 'photo_url'])).trim();
            const rawModel = String(pick(n, ['model_3d_url', 'model3d', 'glb_url'])).trim();

            const existing = db.get('SELECT * FROM products WHERE LOWER(sku) = LOWER(?)', [sku]);
            if (existing) {
              db.run(
                `UPDATE products
                 SET title = ?, category = ?, description = ?, material = ?, weight_grams = ?,
                     price = ?, discounted_price = ?,
                     purchase_cost = COALESCE(?, purchase_cost),
                     stock = ?, made_to_order = ?,
                     image_url = COALESCE(NULLIF(?, ''), image_url),
                     model_3d_url = CASE WHEN ? != '' THEN ? ELSE model_3d_url END,
                     updated_at = datetime('now')
                 WHERE id = ?`,
                [
                  title,
                  category,
                  description || existing.description,
                  material,
                  weight_grams,
                  price,
                  discounted_price,
                  purchase_cost,
                  stock,
                  made_to_order,
                  rawImg,
                  rawModel,
                  rawModel,
                  existing.id,
                ],
                { skipPersist: true }
              );
              updatedCount += 1;
            } else {
              db.run(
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
                  rawImg || '/uploads/products/maharani-haar.jpg',
                  rawModel || '',
                ],
                { skipPersist: true }
              );
              insertedCount += 1;
            }
          });
        });

        res.json({
          ok: true,
          sheet: targetSheetName,
          totalRows: rawRows.length,
          insertedCount,
          updatedCount,
          skippedCount,
          errors,
        });
      } catch (err) {
        res.status(400).json({ error: `Failed to parse Excel file: ${err.message}` });
      }
    }
  );

  // Admin: Razorpay Gateway Credentials Provision
  router.get('/razorpay-settings', adminAuth, (req, res) => {
    const keyId = process.env.RAZORPAY_KEY_ID || db.get("SELECT value FROM settings WHERE key = 'razorpay_key_id'")?.value || '';
    const hasSecret = Boolean(
      process.env.RAZORPAY_KEY_SECRET || db.get("SELECT value FROM settings WHERE key = 'razorpay_key_secret'")?.value
    );
    res.json({ keyId, hasSecret });
  });

  router.post('/razorpay-settings', adminAuth, (req, res) => {
    const { keyId, keySecret } = req.body || {};
    const cleanKey = String(keyId || '').trim();
    const cleanSecret = String(keySecret || '').trim();
    if (!cleanKey) {
      return res.status(400).json({ error: 'Razorpay Key ID is required.' });
    }
    db.run("INSERT OR REPLACE INTO settings (key, value) VALUES ('razorpay_key_id', ?)", [cleanKey]);
    if (cleanSecret) {
      db.run("INSERT OR REPLACE INTO settings (key, value) VALUES ('razorpay_key_secret', ?)", [cleanSecret]);
    }
    res.json({ ok: true, message: 'Razorpay credentials saved successfully.' });
  });

  return router;
}

module.exports = { createAdminRouter, adminAuth };
