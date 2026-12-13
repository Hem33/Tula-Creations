# Tula Shringar — Implementation Plan

**Brand:** Tula Shringar (Owner: Tejal Patel)  
**Architecture:** Full-Stack Omnichannel Jewelry E-Commerce & Offline Home-Boutique POS  
**Design System:** Luxury Indian Heritage meets Modern Minimalism  
- **Colors:** Deep Royal Maroon (`#7A1C1C`), Antique Gold (`#D4AF37`), Warm Ivory (`#FAF7F2`), Charcoal (`#2C2420`)
- **Typography:** `Playfair Display` (headings) and `Plus Jakarta Sans` / `Inter` (body)

---

## 1. Directory Structure

```text
Tula Shringar Website/
├── implementation_plan.md        # Architecture, schema, and API specification
├── package.json                  # Dependencies (express, multer, sql.js, etc.) & scripts
├── README.md                     # Setup, running, testing, and deployment guide
├── server.js                     # Express application entry point
├── tula_shringar.db              # Auto-created & seeded SQLite database
├── src/
│   ├── db.js                     # SQLite (sql.js) persistence, schema init & seeding
│   ├── routes/
│   │   ├── products.js           # Catalog CRUD, filtering, file upload handling
│   │   ├── orders.js             # Online checkout, Offline POS billing, ledger & status updates
│   │   ├── appointments.js       # Home Boutique & Video Call booking management
│   │   └── admin.js              # PIN auth, KPI metrics, settings
│   └── utils/
│       └── glbGenerator.js       # Procedural PBR glTF 2.0 (.glb) 3D jewelry asset builder
├── uploads/
│   ├── products/                 # Product high-res photos & uploaded images
│   └── models/                   # .glb / .gltf 3D jewelry models
├── public/
│   ├── index.html                # Customer Storefront (Hero 3D, Catalog, Cart, Booking)
│   ├── admin.html                # Tejal's Admin CMS, Offline POS & Order Ledger
│   ├── css/
│   │   └── styles.css            # Custom heritage luxury styles, 3D tilt & print invoice styles
│   └── js/
│       ├── storefront.js         # Catalog filtering, 3D/2D viewer toggle, Cart, Checkout, Booking
│       ├── hero3d.js             # Three.js floating gold particle & gemstone accents
│       └── admin.js              # PIN auth, KPIs, Inventory CRUD, Offline POS, Invoice, Ledger
└── tests/
    └── omnichannel.test.js       # Automated end-to-end omnichannel inventory & POS sync tests
```

---

## 2. Database Schema (`tula_shringar.db`)

### `products`
| Column | Type | Notes |
| --- | --- | --- |
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT | |
| `sku` | TEXT UNIQUE NOT NULL | e.g., `TS-NCK-001` |
| `title` | TEXT NOT NULL | Product name |
| `category` | TEXT NOT NULL | `Necklaces`, `Earrings`, `Bangles`, `Rings`, `Bridal Sets`, `Anklets` |
| `description` | TEXT | Rich craftsmanship description |
| `material` | TEXT | e.g., `22K Gold Plated Kundan & Polki` |
| `weight_grams` | REAL NOT NULL | Weight in grams |
| `price` | REAL NOT NULL | Selling price in INR (₹) |
| `discounted_price` | REAL | Optional offer price in INR (₹) |
| `stock` | INTEGER NOT NULL DEFAULT 1 | Shared omnichannel stock count |
| `made_to_order` | INTEGER NOT NULL DEFAULT 0 | `1` if craftable on demand when stock = 0 |
| `image_url` | TEXT | Local `/uploads/products/...` path |
| `model_3d_url` | TEXT | Optional `/uploads/models/...glb` path |
| `created_at` | TEXT DEFAULT CURRENT_TIMESTAMP | |
| `updated_at` | TEXT DEFAULT CURRENT_TIMESTAMP | |

### `orders`
| Column | Type | Notes |
| --- | --- | --- |
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT | |
| `order_number` | TEXT UNIQUE NOT NULL | `TS-ONL-XXXX` or `TS-OFF-XXXX` |
| `channel` | TEXT NOT NULL | `'online'` or `'offline'` |
| `customer_name` | TEXT NOT NULL | |
| `customer_phone` | TEXT NOT NULL | |
| `shipping_address` | TEXT | Online shipping address (or `'In-Studio Pickup'` for POS) |
| `payment_method` | TEXT NOT NULL | `UPI`, `Card`, `Cash on Delivery`, `Cash` |
| `subtotal` | REAL NOT NULL | Pre-discount total |
| `discount_amount` | REAL NOT NULL DEFAULT 0 | Negotiation / festival discount (₹) |
| `discount_label` | TEXT | e.g. `10% Festive Discount` or `₹1,500 Negotiation` |
| `total_amount` | REAL NOT NULL | Final payable amount |
| `status` | TEXT NOT NULL | `Pending`, `Packed`, `Shipped`, `Delivered`, `Completed` |
| `notes` | TEXT | Optional POS / delivery notes |
| `created_at` | TEXT DEFAULT CURRENT_TIMESTAMP | |

### `order_items`
| Column | Type | Notes |
| --- | --- | --- |
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT | |
| `order_id` | INTEGER NOT NULL | Foreign key -> `orders(id)` |
| `product_id` | INTEGER NOT NULL | Foreign key -> `products(id)` |
| `sku` | TEXT NOT NULL | Snapshot of SKU at purchase time |
| `title` | TEXT NOT NULL | Snapshot of product title |
| `unit_price` | REAL NOT NULL | Effective selling price per unit |
| `quantity` | INTEGER NOT NULL | |
| `line_total` | REAL NOT NULL | `unit_price * quantity` |

### `appointments`
| Column | Type | Notes |
| --- | --- | --- |
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT | |
| `booking_code` | TEXT UNIQUE NOT NULL | e.g., `TS-APT-XXXX` |
| `customer_name` | TEXT NOT NULL | |
| `customer_phone` | TEXT NOT NULL | |
| `visit_type` | TEXT NOT NULL | `'Home Studio Visit'` or `'Live Video Call'` |
| `appointment_date` | TEXT NOT NULL | `YYYY-MM-DD` |
| `time_slot` | TEXT NOT NULL | e.g., `11:00 AM - 12:00 PM` |
| `shortlisted_items` | TEXT NOT NULL | JSON array of up to 3 `{id, sku, title, image_url}` |
| `notes` | TEXT | |
| `status` | TEXT NOT NULL DEFAULT 'Scheduled' | `Scheduled`, `Confirmed`, `Completed`, `Cancelled` |
| `created_at` | TEXT DEFAULT CURRENT_TIMESTAMP | |

### `settings`
| Column | Type | Notes |
| --- | --- | --- |
| `key` | TEXT PRIMARY KEY | e.g., `admin_pin` |
| `value` | TEXT NOT NULL | Default `1234` |

---

## 3. REST API Endpoints

### Storefront & Catalog (`/api/products`)
- `GET /api/products` — List products with optional query filters (`category`, `minPrice`, `maxPrice`, `availability`, `search`).
- `GET /api/products/:id` — Single product details.
- `POST /api/products` *(Admin)* — Multipart upload (`image`, `model3d`) + product metadata.
- `PATCH /api/products/:id` *(Admin)* — Inline update of price, discounted price, stock, or metadata (supports multipart or JSON).
- `DELETE /api/products/:id` *(Admin)* — Delete a product.

### Omnichannel Orders & POS (`/api/orders`)
- `POST /api/orders/online` — Atomic online checkout (`TS-ONL-XXXX`): validates `stock >= quantity`, deducts stock, records order & items, returns invoice + WhatsApp summary payload.
- `POST /api/orders/offline` *(Admin)* — Atomic home POS sale (`TS-OFF-XXXX`): validates `stock >= quantity`, applies flat `₹` or `%` discount, deducts stock immediately, creates `Completed` offline order & printable invoice payload.
- `GET /api/orders` *(Admin)* — Unified order ledger filterable by `channel` (`online`/`offline`) and `status`.
- `GET /api/orders/:id` *(Admin)* — Fetch full order with line items for invoice printing.
- `PATCH /api/orders/:id/status` *(Admin)* — Update order status (`Pending`, `Packed`, `Shipped`, `Delivered`, `Completed`).

### Home Boutique Appointments (`/api/appointments`)
- `POST /api/appointments` — Create appointment (enforces max 3 shortlisted items).
- `GET /api/appointments` *(Admin)* — List all appointments.
- `PATCH /api/appointments/:id/status` *(Admin)* — Update appointment status.

### Admin Auth & KPIs (`/api/admin`)
- `POST /api/admin/login` — Verify PIN (default `1234`) and issue session token.
- `POST /api/admin/pin` *(Admin)* — Change admin PIN.
- `GET /api/admin/kpis` *(Admin)* — Return Online Revenue, Offline Revenue, Total Orders, Low Stock Alerts (`stock <= 2`), and Upcoming Appointments count.

---

## 4. Verification Plan
1. **Automated Omnichannel Stock Sync Test (`tests/omnichannel.test.js`):**
   - Start app against an isolated test database.
   - Add a new jewelry product with `stock = 1` (`made_to_order = 0`).
   - Complete an Offline POS sale (`POST /api/orders/offline`) for `quantity = 1`.
   - Confirm `GET /api/products/:id` returns `stock = 0`, the storefront marks it `"Out of Stock"`, and `POST /api/orders/online` for that item is rejected with HTTP `409` (blocking online overselling).
2. **Browser E2E & Visual Verification:**
   - Open `/` and `/admin` in the integrated browser, verify hero `<model-viewer>` 3D centerpiece, Three.js floating gold particles, 3D product toggle + 2D perspective tilt-zoom, cart & online checkout, appointment scheduler, and Admin POS invoice generation.
