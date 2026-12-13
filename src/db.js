const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');

class DatabaseManager {
  constructor(dbPath) {
    this.dbPath = dbPath;
    this.db = null;
    this.SQL = null;
  }

  async init() {
    this.SQL = await initSqlJs();
    const dir = path.dirname(this.dbPath);
    fs.mkdirSync(dir, { recursive: true });

    if (fs.existsSync(this.dbPath)) {
      const fileBuffer = fs.readFileSync(this.dbPath);
      this.db = new this.SQL.Database(fileBuffer);
    } else {
      this.db = new this.SQL.Database();
    }

    this.db.run('PRAGMA foreign_keys = ON;');
    this.createSchema();
    this.migrateNullableWeight();
    this.migrateCostColumns();
    this.migrateCustomerAndPaymentColumns();
    this.seedDefaults();
    this.persist();
    return this;
  }

  migrateCustomerAndPaymentColumns() {
    const orderCols = this.all('PRAGMA table_info(orders)');
    if (!orderCols.some((c) => c.name === 'customer_id')) {
      this.db.run('ALTER TABLE orders ADD COLUMN customer_id INTEGER;');
    }
    if (!orderCols.some((c) => c.name === 'payment_status')) {
      this.db.run("ALTER TABLE orders ADD COLUMN payment_status TEXT DEFAULT 'Pending';");
    }
    if (!orderCols.some((c) => c.name === 'razorpay_order_id')) {
      this.db.run("ALTER TABLE orders ADD COLUMN razorpay_order_id TEXT DEFAULT '';");
    }
    if (!orderCols.some((c) => c.name === 'razorpay_payment_id')) {
      this.db.run("ALTER TABLE orders ADD COLUMN razorpay_payment_id TEXT DEFAULT '';");
    }
  }

  migrateCostColumns() {
    const prodCols = this.all('PRAGMA table_info(products)');
    if (!prodCols.some((c) => c.name === 'purchase_cost')) {
      this.db.run('ALTER TABLE products ADD COLUMN purchase_cost REAL;');
    }
    const itemCols = this.all('PRAGMA table_info(order_items)');
    if (!itemCols.some((c) => c.name === 'unit_cost')) {
      this.db.run('ALTER TABLE order_items ADD COLUMN unit_cost REAL;');
    }
  }

  migrateNullableWeight() {
    const cols = this.all('PRAGMA table_info(products)');
    const weightCol = cols.find((c) => c.name === 'weight_grams');
    if (weightCol && Number(weightCol.notnull) === 1) {
      this.db.run('PRAGMA foreign_keys = OFF;');
      this.db.run(`
        CREATE TABLE products_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          sku TEXT UNIQUE NOT NULL,
          title TEXT NOT NULL,
          category TEXT NOT NULL,
          description TEXT DEFAULT '',
          material TEXT DEFAULT '',
          weight_grams REAL,
          price REAL NOT NULL,
          discounted_price REAL,
          stock INTEGER NOT NULL DEFAULT 1,
          made_to_order INTEGER NOT NULL DEFAULT 0,
          image_url TEXT DEFAULT '',
          model_3d_url TEXT DEFAULT '',
          created_at TEXT DEFAULT (datetime('now')),
          updated_at TEXT DEFAULT (datetime('now'))
        );
        INSERT INTO products_new (
          id, sku, title, category, description, material, weight_grams,
          price, discounted_price, stock, made_to_order, image_url, model_3d_url,
          created_at, updated_at
        )
        SELECT
          id, sku, title, category, description, material,
          CASE WHEN weight_grams <= 0 THEN NULL ELSE weight_grams END,
          price, discounted_price, stock, made_to_order, image_url, model_3d_url,
          created_at, updated_at
        FROM products;
        DROP TABLE products;
        ALTER TABLE products_new RENAME TO products;
      `);
      this.db.run('PRAGMA foreign_keys = ON;');
    }
  }

  persist() {
    if (!this.db) return;
    const data = this.db.export();
    fs.writeFileSync(this.dbPath, Buffer.from(data));
  }

  all(sql, params = []) {
    const stmt = this.db.prepare(sql);
    stmt.bind(params);
    const rows = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject());
    }
    stmt.free();
    return rows;
  }

  get(sql, params = []) {
    const rows = this.all(sql, params);
    return rows.length > 0 ? rows[0] : null;
  }

  run(sql, params = [], { skipPersist = false } = {}) {
    this.db.run(sql, params);
    const lastIdRow = this.get('SELECT last_insert_rowid() AS id');
    const changesRow = this.get('SELECT changes() AS changes');
    if (!skipPersist) {
      this.persist();
    }
    return {
      lastInsertRowid: lastIdRow ? Number(lastIdRow.id) : 0,
      changes: changesRow ? Number(changesRow.changes) : 0,
    };
  }

  transaction(fn) {
    this.db.run('BEGIN TRANSACTION;');
    try {
      const result = fn();
      this.db.run('COMMIT;');
      this.persist();
      return result;
    } catch (err) {
      try {
        this.db.run('ROLLBACK;');
      } catch (_) {
        // ignore rollback error if transaction already closed
      }
      throw err;
    }
  }

  createSchema() {
    this.db.run(`
      CREATE TABLE IF NOT EXISTS products (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sku TEXT UNIQUE NOT NULL,
        title TEXT NOT NULL,
        category TEXT NOT NULL,
        description TEXT DEFAULT '',
        material TEXT DEFAULT '',
        weight_grams REAL,
        price REAL NOT NULL,
        discounted_price REAL,
        purchase_cost REAL,
        stock INTEGER NOT NULL DEFAULT 1,
        made_to_order INTEGER NOT NULL DEFAULT 0,
        image_url TEXT DEFAULT '',
        model_3d_url TEXT DEFAULT '',
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS customers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        phone TEXT UNIQUE NOT NULL,
        email TEXT UNIQUE NOT NULL,
        address TEXT DEFAULT '',
        city TEXT DEFAULT '',
        pincode TEXT DEFAULT '',
        password_hash TEXT NOT NULL,
        created_at TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_number TEXT UNIQUE NOT NULL,
        channel TEXT NOT NULL CHECK (channel IN ('online', 'offline')),
        customer_id INTEGER,
        customer_name TEXT NOT NULL,
        customer_phone TEXT NOT NULL,
        shipping_address TEXT DEFAULT '',
        payment_method TEXT NOT NULL,
        payment_status TEXT DEFAULT 'Pending',
        razorpay_order_id TEXT DEFAULT '',
        razorpay_payment_id TEXT DEFAULT '',
        subtotal REAL NOT NULL,
        discount_amount REAL NOT NULL DEFAULT 0,
        discount_label TEXT DEFAULT '',
        total_amount REAL NOT NULL,
        status TEXT NOT NULL DEFAULT 'Pending',
        notes TEXT DEFAULT '',
        created_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS order_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id INTEGER NOT NULL,
        product_id INTEGER,
        sku TEXT NOT NULL,
        title TEXT NOT NULL,
        unit_price REAL NOT NULL,
        unit_cost REAL,
        quantity INTEGER NOT NULL,
        line_total REAL NOT NULL,
        FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
        FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS appointments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        booking_code TEXT UNIQUE NOT NULL,
        customer_name TEXT NOT NULL,
        customer_phone TEXT NOT NULL,
        visit_type TEXT NOT NULL,
        appointment_date TEXT NOT NULL,
        time_slot TEXT NOT NULL,
        shortlisted_items TEXT NOT NULL DEFAULT '[]',
        notes TEXT DEFAULT '',
        status TEXT NOT NULL DEFAULT 'Scheduled',
        created_at TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
  }

  seedDefaults() {
    const existingPin = this.get("SELECT value FROM settings WHERE key = 'admin_pin'");
    if (!existingPin) {
      this.run("INSERT INTO settings (key, value) VALUES ('admin_pin', '1234')", [], { skipPersist: true });
    }
    const existingCostPwd = this.get("SELECT value FROM settings WHERE key = 'cost_password'");
    if (!existingCostPwd) {
      this.run("INSERT INTO settings (key, value) VALUES ('cost_password', '1234')", [], { skipPersist: true });
    }

    const countRow = this.get('SELECT COUNT(*) AS cnt FROM products');
    if (countRow && Number(countRow.cnt) > 0) {
      return;
    }

    const seedProducts = [
      {
        sku: 'TS-NCK-001',
        title: 'Maharani Kundan Bridal Haar Set',
        category: 'Necklaces',
        description:
          'Handcrafted multi-layered Rani Haar set with hand-cut Jadau Kundan stones, royal maroon meenakari reverse detailing, and cascading freshwater pearl drops. Comes with matching chandbali earrings.',
        material: '22K Gold Plated Jadau Kundan & Pearls',
        weight_grams: 68.5,
        price: 28500,
        discounted_price: 24900,
        purchase_cost: 16200,
        stock: 3,
        made_to_order: 0,
        image_url: '/uploads/products/maharani-haar.jpg',
        model_3d_url: '/uploads/models/bridal-choker.glb',
      },
      {
        sku: 'TS-EAR-002',
        title: 'Rajwada Temple Kemp Jhumkas',
        category: 'Earrings',
        description:
          'Heritage South-meets-West temple bell jhumkas carved with antique lotus motifs, deep Kemp ruby cabochons, and delicate gold ghungroo fringes for luminous movement.',
        material: '22K Antique Gold Vermeil & Kemp Stones',
        weight_grams: 24.0,
        price: 8900,
        discounted_price: 7650,
        purchase_cost: 4800,
        stock: 5,
        made_to_order: 0,
        image_url: '/uploads/products/rajwada-jhumkas.jpg',
        model_3d_url: '',
      },
      {
        sku: 'TS-BNG-003',
        title: 'Noor Meenakari Kundan Kada Pair',
        category: 'Bangles',
        description:
          'Signature bridal kada pair featuring symmetrical Polki-style Kundan setting framed by royal maroon & emerald meenakari enamelwork with screw-clasp comfort fit.',
        material: '22K Gold Foil Kundan & Enamel Meenakari',
        weight_grams: 52.0,
        price: 18500,
        discounted_price: 16200,
        purchase_cost: 10500,
        stock: 2,
        made_to_order: 0,
        image_url: '/uploads/products/noor-kadas.jpg',
        model_3d_url: '/uploads/models/kundan-bangle.glb',
      },
      {
        sku: 'TS-BRD-004',
        title: 'Suryavanshi Polki Bridal Choker Set',
        category: 'Bridal Sets',
        description:
          'One-of-a-kind heirloom bridal choker sculpted with uncut Polki clusters, deep royal maroon spinel centerpieces, and matching maang tikka & jhumkas.',
        material: 'Uncut Polki, Maroon Spinel & 22K Gold Finish',
        weight_grams: 94.0,
        price: 46000,
        discounted_price: 41500,
        purchase_cost: 27800,
        stock: 1,
        made_to_order: 0,
        image_url: '/uploads/products/suryavanshi-choker.jpg',
        model_3d_url: '/uploads/models/bridal-choker.glb',
      },
      {
        sku: 'TS-RNG-005',
        title: 'Peshwai Royal Pearl & Gold Nath',
        category: 'Rings',
        description:
          'Regal handcrafted bridal nose ring & matching cocktail ring motif woven with luminous ivory pearls, ruby-cut centerpiece, and delicate gold filigree sahara chain.',
        material: '22K Gold Finish, Pearls & Faceted Ruby',
        weight_grams: 11.5,
        price: 4800,
        discounted_price: null,
        purchase_cost: 2900,
        stock: 4,
        made_to_order: 0,
        image_url: '/uploads/products/peshwai-nath.jpg',
        model_3d_url: '/uploads/models/royal-kundan-ring.glb',
      },
      {
        sku: 'TS-ANK-006',
        title: 'Ghungroo Heritage Silver-Gold Payal',
        category: 'Anklets',
        description:
          'Artisanal bridal payal handcrafted in 925 sterling silver with a warm 22K antique gold wash, featuring melodious micro-ghungroos and Kundan floral clasp.',
        material: '925 Sterling Silver with 22K Antique Gold Wash',
        weight_grams: 45.0,
        price: 12400,
        discounted_price: 10900,
        purchase_cost: 7100,
        stock: 0,
        made_to_order: 1,
        image_url: '/uploads/products/ghungroo-payal.jpg',
        model_3d_url: '',
      },
    ];

    for (const p of seedProducts) {
      this.run(
        `INSERT INTO products (
          sku, title, category, description, material, weight_grams,
          price, discounted_price, purchase_cost, stock, made_to_order, image_url, model_3d_url
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          p.sku,
          p.title,
          p.category,
          p.description,
          p.material,
          p.weight_grams,
          p.price,
          p.discounted_price,
          p.purchase_cost,
          p.stock,
          p.made_to_order,
          p.image_url,
          p.model_3d_url,
        ],
        { skipPersist: true }
      );
    }

    // Seed 1 sample online order, 1 sample offline POS order, and 1 sample home appointment for realistic dashboard preview
    const order1 = this.run(
      `INSERT INTO orders (
        order_number, channel, customer_name, customer_phone, shipping_address,
        payment_method, subtotal, discount_amount, discount_label, total_amount, status, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'TS-ONL-1001',
        'online',
        'Ananya Deshmukh',
        '+91 98204 51234',
        '402 Heritage Residency, Satellite, Ahmedabad - 380015',
        'UPI',
        24900,
        0,
        '',
        24900,
        'Packed',
        'Gift wrap requested for wedding trousseau',
      ],
      { skipPersist: true }
    );
    this.run(
      `INSERT INTO order_items (order_id, product_id, sku, title, unit_price, unit_cost, quantity, line_total)
       VALUES (?, 1, 'TS-NCK-001', 'Maharani Kundan Bridal Haar Set', 24900, 16200, 1, 24900)`,
      [order1.lastInsertRowid],
      { skipPersist: true }
    );

    const order2 = this.run(
      `INSERT INTO orders (
        order_number, channel, customer_name, customer_phone, shipping_address,
        payment_method, subtotal, discount_amount, discount_label, total_amount, status, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'TS-OFF-2001',
        'offline',
        'Meera Shah',
        '+91 98791 33410',
        'Tula Shringar Home Boutique',
        'Cash',
        7650,
        450,
        '₹450 Boutique Courtesy',
        7200,
        'Completed',
        'Walk-in studio purchase',
      ],
      { skipPersist: true }
    );
    this.run(
      `INSERT INTO order_items (order_id, product_id, sku, title, unit_price, unit_cost, quantity, line_total)
       VALUES (?, 2, 'TS-EAR-002', 'Rajwada Temple Kemp Jhumkas', 7650, 4800, 1, 7650)`,
      [order2.lastInsertRowid],
      { skipPersist: true }
    );

    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    this.run(
      `INSERT INTO appointments (
        booking_code, customer_name, customer_phone, visit_type,
        appointment_date, time_slot, shortlisted_items, notes, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'TS-APT-3001',
        'Kavya Mehta',
        '+91 99099 78452',
        'Home Studio Visit',
        tomorrow,
        '04:00 PM - 05:00 PM',
        JSON.stringify([
          { id: 4, sku: 'TS-BRD-004', title: 'Suryavanshi Polki Bridal Choker Set', image_url: '/uploads/products/suryavanshi-choker.jpg' },
          { id: 3, sku: 'TS-BNG-003', title: 'Noor Meenakari Kundan Kada Pair', image_url: '/uploads/products/noor-kadas.jpg' },
        ]),
        'Bridal lehenga color is deep maroon; looking for matching Polki choker.',
        'Confirmed',
      ],
      { skipPersist: true }
    );
  }
}

module.exports = { DatabaseManager };
