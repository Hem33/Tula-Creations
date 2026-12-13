# Tula Shringar — Omnichannel 3D Jewelry E-Commerce & Home-Boutique POS

A production-ready full-stack omnichannel jewelry storefront and offline home-boutique Point-of-Sale (POS) platform built for **Tula Shringar** (curated by **Tejal Patel**).

Online website orders and in-person home-studio sales share a single real-time SQLite database (`tula_shringar.db`) with atomic inventory transactions—preventing double-selling when the last piece is purchased at the boutique.

---

## Key Features

### 1. Luxury Design & 3D Visual Experience
- **Brand Palette & Typography:** Porcelain Ivory (`#FAF8F4`), Silk Champagne (`#F4ECE0`), Onyx Obsidian (`#1C1917`), Satin Champagne Gold (`#C59B43`), and Imperial Emerald (`#133B33`) with `Playfair Display` headings and `Plus Jakarta Sans` body typography.
- **Hero 3D Boutique Vitrine (`<model-viewer>` + Three.js):**
  - Interactive auto-rotating 3D jewelry centerpiece with camera orbit/zoom, metallic PBR environment lighting, and subtle Three.js floating gold & crystal accents.
  - Includes a **Catalogue Preview Selector** inside the Vitrine allowing customers to preview any item from the live catalogue (switching between `.glb` 3D models and interactive 3D Perspective Tilt-and-Zoom for 2D-only pieces).
- **Product 3D Toggle & 2D Tilt-Zoom Fallback:**
  - Products with `.glb` / `.gltf` models render interactively with `<model-viewer>`.
  - Products with 2D photography automatically render an interactive **3D CSS Perspective Tilt & Zoom Showcase** with specular gold sheen so every product feels three-dimensional.
  - Weight (`weight_grams`) is optional—when omitted, it is hidden from the storefront catalogue and detail view.

### 2. Customer Storefront (`/`) & Mobile PWA
- **Progressive Web App (PWA):** Installable on Android, iOS, and Desktop (`manifest.webmanifest`, service worker `/sw.js`, custom icons, and mobile bottom app bar).
- **Customer Sign-Up & First-Login Registration:** First-time visitors are invited to register (Name, Contact Number, Email ID, Delivery Address, City, Pincode, Password) or sign in for prefilled checkout and order tracking.
- Filterable catalog by **Category** (`Necklaces`, `Earrings`, `Bangles`, `Rings`, `Bridal Sets`, `Anklets`), **Price Range (₹)**, **Availability** (`In Stock`, `Made to Order`), and **Keyword / SKU Search**.
- Product Detail Modal with 2D/3D switcher, zoom slider, material/weight specifications, price breakdown, and live stock indicator (`Only X Left`, `Out of Stock`, `Made to Order`).
- **Online Checkout (DM on `9898001776` & UPI QR Scan Only):** Supports **Scan QR Code to pay with any UPI App** (`patel.147709@okaxis`) and **DM on mobile no. `9898001776` for payment**. After order review, customers are directed to complete payment and orders are confirmed only after payment completion.
- **Order Review, Modify, Delete & Confirm:** Customers can review orders before placing, save as `Pending`, modify delivery details/payment/item quantities, delete pending orders (restoring live stock), or complete payment to confirm orders with WhatsApp summary to `9898001776`.
- **Home Boutique Visit / Live Video Call Scheduler** allowing buyers to shortlist up to 3 pieces and book a date & time slot.

### 3. Tejal's Admin & Home POS Portal (`/admin`)
- Protected by a configurable PIN (default: **`1234`**; changeable in *Studio Settings*).
- **KPI Dashboard:** Total Online Revenue, Total Offline (Home) Revenue, Total Orders, Low Stock Alerts (`stock <= 2`), and Upcoming Home Appointments.
- **Offline Home POS Billing:** Search/select live pieces, apply flat `₹` or `%` negotiation/festival discounts, capture walk-in customer name/phone and payment mode (`Cash`, `UPI`, `Card`), deduct website stock immediately, and print a branded `TS-OFF-XXXX` invoice.
- **Inventory & 3D Catalog Manager:** Upload product photos and `.glb`/`.gltf` 3D models, set optional weight and admin-restricted actual purchase cost, inline-edit prices/weight/stock, delete items, or **bulk import/update inventory via Excel** (`.xlsx`, `.xls`, `.csv`) using the downloadable **Excel Template**.
- **Unified Order & Appointment Ledger:** Filter Online & Offline orders, update fulfillment statuses (`Pending`, `Packed`, `Shipped`, `Delivered`, `Completed`), print invoices, and manage boutique appointments.
- **MIS Reports & Password-Protected Cost/Profit Analytics:** Date-filterable Channel Sales, Category Sales, Payment Mode Collection, Top Selling Products, Inventory Valuation, Appointments MIS, plus a **password-protected Cost & Profit MIS** (default Cost Password: `1234`, changeable in *Studio Settings*) showing actual revenue, purchase cost, item-wise profit, and period-wise profit.
- **Excel Export & Database Storage Map:** One-click **Export Full Database (`.xlsx`)** and live **Database Storage Map**.

---

## Database Storage Map (`tula_shringar.db`)

All structured records are stored in the SQLite file `tula_shringar.db` (in the project root), while uploaded binary media are stored in `uploads/`:

| Location / Table | What Is Stored |
| --- | --- |
| `tula_shringar.db` -> `products` | Jewelry catalog items, SKUs, categories, materials, optional weight, MRP/offer prices, shared online/offline stock, photo & `.glb` paths |
| `tula_shringar.db` -> `orders` | Online orders (`TS-ONL-XXXX`) and Offline Home POS bills (`TS-OFF-XXXX`), customer details, discounts, payment modes, statuses |
| `tula_shringar.db` -> `order_items` | Line-item purchase snapshots (`sku`, `title`, `unit_price`, `quantity`, `line_total`) linked to `orders` |
| `tula_shringar.db` -> `appointments` | Home Studio Visit & Live Video Call bookings (`TS-APT-XXXX`) and shortlisted items |
| `tula_shringar.db` -> `customers` | Registered customer profiles (name, contact number, email ID, shipping address, city, pincode) |
| `tula_shringar.db` -> `settings` | Studio configuration (`admin_pin`, `cost_password`, Razorpay keys) |
| `uploads/products/` | Uploaded product photographs (`.jpg`, `.png`, `.webp`, `.svg`) |
| `uploads/models/` | Uploaded and generated 3D jewelry models (`.glb`, `.gltf`) |

---

## Quick Start (Local Development)

### Prerequisites
- **Node.js** v18+ (tested with Node v20.18.0)

### 1. Install Dependencies
```bash
npm install
```

### 2. Start the Server
```bash
npm start
```
The server automatically initializes `tula_shringar.db`, generates the default 3D `.glb` jewelry models in `uploads/models/`, and seeds 6 sample jewelry items, sample orders, and a sample boutique appointment.

- **Customer Storefront:** `http://localhost:3000/`
- **Admin & Home POS:** `http://localhost:3000/admin` (Default PIN: `1234`)

### 3. Run Automated Omnichannel Tests
```bash
npm test
```
Verifies:
1. Seeded catalog & valid binary `.glb` 3D model serving.
2. Adding a product with `stock = 1`, selling it via Offline POS (`TS-OFF-XXXX`), and confirming the Online Storefront immediately marks it `"Out of Stock"` and rejects online checkout with HTTP `409`.
3. Online checkout (`TS-ONL-XXXX`) stock deduction + WhatsApp summary and the 3-item cap on Home Appointments (`TS-APT-XXXX`).

---

## Production Deployment

1. **Platforms (Render / Railway / Fly.io / VPS):**
   - Set environment variable `PORT` (e.g., `3000` or platform-provided).
   - Mount a persistent volume for `tula_shringar.db` (or set `DB_PATH=/data/tula_shringar.db`) and `uploads/` so uploaded product photos and `.glb` models survive restarts.
   - Start command: `npm start`.
2. **Security Checklist before Going Live:**
   - Log into `/admin` -> **Studio Settings** and change the default PIN (`1234`) to a private 6–12 character PIN.
   - Update the WhatsApp phone number in `public/js/storefront.js` (`https://wa.me/919825000000`) to Tejal Patel's business WhatsApp number.
   - Enable HTTPS via your hosting provider or reverse proxy (Nginx / Cloudflare).
