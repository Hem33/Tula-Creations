const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const XLSX = require('xlsx');
const { createApp } = require('../server');

describe('Tula Shringar Omnichannel Inventory & POS Sync', () => {
  let server;
  let baseUrl;
  let tempDir;
  let adminToken;
  let createdProductId;

  before(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tula-shringar-test-'));
    const dbPath = path.join(tempDir, 'test.db');
    const uploadsDir = path.join(tempDir, 'uploads');

    const { app } = await createApp({ dbPath, uploadsDir });
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });

    // Authenticate as Tejal Admin with default PIN 1234
    const loginRes = await fetch(`${baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '1234' }),
    });
    assert.equal(loginRes.status, 200);
    const loginData = await loginRes.json();
    adminToken = loginData.token;
    assert.ok(adminToken);
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test('seeds 6 initial jewelry items and serves generated .glb 3D models', async () => {
    const res = await fetch(`${baseUrl}/api/products`);
    assert.equal(res.status, 200);
    const products = await res.json();
    assert.equal(products.length, 6);

    const glbRes = await fetch(`${baseUrl}/uploads/models/royal-kundan-ring.glb`);
    assert.equal(glbRes.status, 200);
    const buf = Buffer.from(await glbRes.arrayBuffer());
    // glTF binary magic header 'glTF' = 0x46546C67
    assert.equal(buf.readUInt32LE(0), 0x46546c67);
  });

  test('(a) adds a product with stock=1, (b) sells it via Offline POS, and (c) marks it Out of Stock & blocks Online purchase', async () => {
    // (a) Add new jewelry item with stock = 1
    const addRes = await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-token': adminToken,
      },
      body: JSON.stringify({
        title: 'Ekta Royal Polki Passa',
        sku: 'TS-TEST-001',
        category: 'Bridal Sets',
        description: 'Single heirloom bridal passa',
        material: '22K Gold & Uncut Polki',
        weight_grams: 32.5,
        price: 22000,
        discounted_price: 20000,
        stock: 1,
        made_to_order: false,
      }),
    });
    assert.equal(addRes.status, 201);
    const added = await addRes.json();
    createdProductId = added.id;
    assert.equal(added.stock, 1);
    assert.equal(added.purchasable, true);
    assert.equal(added.availability_label, 'Only 1 Left');

    // (b) Sell it via Offline Home POS with a ₹1,500 negotiation discount
    const posRes = await fetch(`${baseUrl}/api/orders/offline`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-token': adminToken,
      },
      body: JSON.stringify({
        customer_name: 'Nandini Desai',
        customer_phone: '+91 98250 11223',
        payment_method: 'UPI',
        discount_type: 'flat',
        discount_value: 1500,
        items: [{ product_id: createdProductId, quantity: 1 }],
      }),
    });
    assert.equal(posRes.status, 201);
    const posData = await posRes.json();
    assert.match(posData.order.order_number, /^TS-OFF-/);
    assert.equal(posData.order.channel, 'offline');
    assert.equal(posData.order.subtotal, 20000);
    assert.equal(posData.order.discount_amount, 1500);
    assert.equal(posData.order.total_amount, 18500);
    assert.equal(posData.order.status, 'Completed');

    // (c) Confirm Online Storefront immediately marks it "Out of Stock" and blocks online purchase
    const storeRes = await fetch(`${baseUrl}/api/products/${createdProductId}`);
    assert.equal(storeRes.status, 200);
    const storeProduct = await storeRes.json();
    assert.equal(storeProduct.stock, 0);
    assert.equal(storeProduct.in_stock, false);
    assert.equal(storeProduct.purchasable, false);
    assert.equal(storeProduct.availability_label, 'Out of Stock');

    const onlineRes = await fetch(`${baseUrl}/api/orders/online`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer_name: 'Online Buyer',
        customer_phone: '+91 99999 88888',
        shipping_address: '101 Ring Road, Surat',
        payment_method: 'UPI QR Scan',
        items: [{ product_id: createdProductId, quantity: 1 }],
      }),
    });
    assert.equal(onlineRes.status, 409);
    const onlineErr = await onlineRes.json();
    assert.match(onlineErr.error, /Out of Stock/i);
  });

  test('processes Online Checkout with WhatsApp summary and enforces 3-item cap on Home Appointments', async () => {
    const products = await (await fetch(`${baseUrl}/api/products`)).json();
    const target = products.find((p) => p.sku === 'TS-NCK-001');
    const prevStock = target.stock;

    const checkoutRes = await fetch(`${baseUrl}/api/orders/online`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer_name: 'Diya Patel',
        customer_phone: '+91 98111 22334',
        shipping_address: '14 C.G. Road, Ahmedabad',
        payment_method: 'DM on 9898001776',
        items: [{ product_id: target.id, quantity: 1 }],
      }),
    });
    assert.equal(checkoutRes.status, 201);
    const checkoutData = await checkoutRes.json();
    assert.match(checkoutData.order.order_number, /^TS-ONL-/);
    assert.match(checkoutData.whatsappUrl, /https:\/\/wa\.me\/919898001776/);

    const afterTarget = await (await fetch(`${baseUrl}/api/products/${target.id}`)).json();
    assert.equal(afterTarget.stock, prevStock - 1);

    // Appointment max 3 items validation
    const tooManyRes = await fetch(`${baseUrl}/api/appointments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer_name: 'Isha Shah',
        customer_phone: '+91 98222 33445',
        visit_type: 'Home Studio Visit',
        appointment_date: '2026-12-01',
        time_slot: '04:00 PM - 05:00 PM',
        shortlisted_ids: [1, 2, 3, 4],
      }),
    });
    assert.equal(tooManyRes.status, 400);

    const aptRes = await fetch(`${baseUrl}/api/appointments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer_name: 'Isha Shah',
        customer_phone: '+91 98222 33445',
        visit_type: 'Live Video Call',
        appointment_date: '2026-12-01',
        time_slot: '04:00 PM - 05:00 PM',
        shortlisted_ids: [1, 3],
      }),
    });
    assert.equal(aptRes.status, 201);
    const apt = await aptRes.json();
    assert.match(apt.booking_code, /^TS-APT-/);
    assert.equal(apt.shortlisted_items.length, 2);
  });

  test('supports optional product weight, generates MIS reports, and exports full database as Excel (.xlsx)', async () => {
    // 1. Add product without weight_grams
    const noWeightRes = await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-token': adminToken,
      },
      body: JSON.stringify({
        title: 'Zaveri Pearl Maang Tikka',
        sku: 'TS-OPT-WGT-1',
        category: 'Bridal Sets',
        material: '22K Gold Polish & Pearls',
        price: 6500,
        stock: 2,
      }),
    });
    assert.equal(noWeightRes.status, 201);
    const noWeightProd = await noWeightRes.json();
    assert.equal(noWeightProd.weight_grams, null);

    // 2. Fetch MIS reports
    const misRes = await fetch(`${baseUrl}/api/admin/reports`, {
      headers: { 'x-admin-token': adminToken },
    });
    assert.equal(misRes.status, 200);
    const mis = await misRes.json();
    assert.ok(mis.channelSummary.length === 2);
    assert.ok(mis.inventoryHealth.totalSkus >= 7);
    assert.ok(mis.paymentBreakdown.length >= 1);
    assert.ok(mis.appointmentStats.total >= 1);

    // 3. Database info map
    const dbInfoRes = await fetch(`${baseUrl}/api/admin/database-info`, {
      headers: { 'x-admin-token': adminToken },
    });
    assert.equal(dbInfoRes.status, 200);
    const dbInfo = await dbInfoRes.json();
    assert.equal(dbInfo.tables.length, 6);

    // 4. Export full database to Excel (.xlsx)
    const xlRes = await fetch(`${baseUrl}/api/admin/export/excel`, {
      headers: { 'x-admin-token': adminToken },
    });
    assert.equal(xlRes.status, 200);
    const xlBuf = Buffer.from(await xlRes.arrayBuffer());
    const wb = XLSX.read(xlBuf, { type: 'buffer' });
    assert.ok(wb.SheetNames.includes('MIS_Summary'));
    assert.ok(wb.SheetNames.includes('Products'));
    assert.ok(wb.SheetNames.includes('Orders'));
    assert.ok(wb.SheetNames.includes('Order_Items'));
    assert.ok(wb.SheetNames.includes('Appointments'));
    assert.ok(wb.SheetNames.includes('Settings'));

    const exportedProducts = XLSX.utils.sheet_to_json(wb.Sheets.Products);
    assert.ok(exportedProducts.some((row) => row.sku === 'TS-OPT-WGT-1'));
    // Locked session should NOT leak purchase_cost in public or locked Excel export
    assert.equal(exportedProducts[0].purchase_cost, undefined);
  });

  test('restricts purchase_cost to password-unlocked Admin view and calculates item-wise & period-wise profit in MIS', async () => {
    // 1. Add item with purchase_cost = 12000 and selling price = 20000
    const addRes = await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-token': adminToken,
      },
      body: JSON.stringify({
        title: 'Kundan Profit Test Necklace',
        sku: 'TS-PROFIT-1',
        category: 'Necklaces',
        material: '22K Gold Kundan',
        price: 20000,
        purchase_cost: 12000,
        stock: 2,
      }),
    });
    assert.equal(addRes.status, 201);
    const added = await addRes.json();

    // 2. Public storefront API MUST NOT expose purchase_cost
    const pubList = await (await fetch(`${baseUrl}/api/products`)).json();
    const pubItem = pubList.find((p) => p.id === added.id);
    assert.equal(pubItem.purchase_cost, undefined);
    const pubDetail = await (await fetch(`${baseUrl}/api/products/${added.id}`)).json();
    assert.equal(pubDetail.purchase_cost, undefined);

    // 3. Locked Admin view hides purchase_cost and profitSummary
    const lockedCatalog = await (
      await fetch(`${baseUrl}/api/admin/products`, { headers: { 'x-admin-token': adminToken } })
    ).json();
    assert.equal(lockedCatalog.costUnlocked, false);
    assert.equal(lockedCatalog.products.find((p) => p.id === added.id).purchase_cost, undefined);

    const lockedMis = await (
      await fetch(`${baseUrl}/api/admin/reports`, { headers: { 'x-admin-token': adminToken } })
    ).json();
    assert.equal(lockedMis.costUnlocked, false);
    assert.equal(lockedMis.profitSummary, undefined);

    // 4. Sell 1 unit via Offline POS with ₹1,500 negotiation discount -> Net Revenue = 18500, Profit = 6500
    const posRes = await fetch(`${baseUrl}/api/orders/offline`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-token': adminToken,
      },
      body: JSON.stringify({
        customer_name: 'Kavita Shah',
        customer_phone: '+91 98250 77889',
        payment_method: 'Cash',
        discount_type: 'flat',
        discount_value: 1500,
        items: [{ product_id: added.id, quantity: 1 }],
      }),
    });
    assert.equal(posRes.status, 201);

    // 5. Wrong cost password is rejected
    const badUnlock = await fetch(`${baseUrl}/api/admin/cost-unlock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-token': adminToken },
      body: JSON.stringify({ password: 'wrong' }),
    });
    assert.equal(badUnlock.status, 403);

    // 6. Correct cost password (1234) unlocks cost & profit MIS
    const goodUnlock = await fetch(`${baseUrl}/api/admin/cost-unlock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-token': adminToken },
      body: JSON.stringify({ password: '1234' }),
    });
    assert.equal(goodUnlock.status, 200);

    const unlockedCatalog = await (
      await fetch(`${baseUrl}/api/admin/products`, { headers: { 'x-admin-token': adminToken } })
    ).json();
    assert.equal(unlockedCatalog.costUnlocked, true);
    assert.equal(unlockedCatalog.products.find((p) => p.id === added.id).purchase_cost, 12000);

    const unlockedMis = await (
      await fetch(`${baseUrl}/api/admin/reports`, { headers: { 'x-admin-token': adminToken } })
    ).json();
    assert.equal(unlockedMis.costUnlocked, true);
    assert.ok(unlockedMis.profitSummary.grossProfit > 0);

    const itemRow = unlockedMis.itemProfitReport.find((r) => r.sku === 'TS-PROFIT-1');
    assert.ok(itemRow);
    assert.equal(itemRow.netRevenue, 18500);
    assert.equal(itemRow.totalCost, 12000);
    assert.equal(itemRow.profit, 6500);
    assert.ok(unlockedMis.periodProfitReport.length >= 1);

    // 7. Unlocked Excel export includes Item_Profit_MIS & Period_Profit_MIS sheets
    const xlRes = await fetch(`${baseUrl}/api/admin/export/excel`, {
      headers: { 'x-admin-token': adminToken },
    });
    const wb = XLSX.read(Buffer.from(await xlRes.arrayBuffer()), { type: 'buffer' });
    assert.ok(wb.SheetNames.includes('Item_Profit_MIS'));
    assert.ok(wb.SheetNames.includes('Period_Profit_MIS'));
    assert.ok(wb.SheetNames.includes('Customers'));
  });

  test('handles customer sign-up, DM 9898001776 / UPI QR Scan payment restriction, PWA assets, and confirm-after-payment flow', async () => {
    // 1. PWA manifest, service worker & QR code image served cleanly
    const manifestRes = await fetch(`${baseUrl}/manifest.webmanifest`);
    assert.equal(manifestRes.status, 200);
    const manifest = await manifestRes.json();
    assert.equal(manifest.short_name, 'Tula Shringar');
    const swRes = await fetch(`${baseUrl}/sw.js`);
    assert.equal(swRes.status, 200);
    const qrRes = await fetch(`${baseUrl}/images/tejal-upi-qr.jpg`);
    assert.equal(qrRes.status, 200);

    // 2. Customer sign-up & sign-in
    const regRes = await fetch(`${baseUrl}/api/customers/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Sneha Mehta',
        phone: '+91 98250 99887',
        email: 'sneha@example.com',
        address: '21 Sindhu Bhavan Road',
        city: 'Ahmedabad',
        pincode: '380054',
        password: 'mypassword',
      }),
    });
    assert.equal(regRes.status, 201);
    const regData = await regRes.json();
    assert.ok(regData.token);
    assert.equal(regData.customer.password_hash, undefined);

    // 3. Reject non-approved online payment methods
    const badPayRes = await fetch(`${baseUrl}/api/orders/online`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-customer-token': regData.token },
      body: JSON.stringify({
        customer_name: 'Sneha Mehta',
        customer_phone: '+91 98250 99887',
        shipping_address: '21 Sindhu Bhavan Road, Ahmedabad',
        payment_method: 'Cash on Delivery',
        items: [{ product_id: 2, quantity: 1 }],
      }),
    });
    assert.equal(badPayRes.status, 400);

    // 4. Create Pending order (DM on 9898001776), modify it (qty 1 -> 2, switch to UPI QR Scan), then delete it and confirm stock restores
    const prodBefore = await (await fetch(`${baseUrl}/api/products/2`)).json();
    const initialStock = prodBefore.stock;

    const createOrdRes = await fetch(`${baseUrl}/api/orders/online`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-customer-token': regData.token },
      body: JSON.stringify({
        customer_name: 'Sneha Mehta',
        customer_phone: '+91 98250 99887',
        shipping_address: '21 Sindhu Bhavan Road',
        payment_method: 'DM on 9898001776',
        items: [{ product_id: 2, quantity: 1 }],
      }),
    });
    assert.equal(createOrdRes.status, 201);
    const createdOrdPayload = await createOrdRes.json();
    const createdOrd = createdOrdPayload.order;
    assert.equal(createdOrd.status, 'Pending');
    assert.equal(createdOrd.payment_status, 'Awaiting Payment');
    assert.equal(createdOrdPayload.paymentInstructions.upiId, 'patel.147709@okaxis');
    assert.equal(createdOrdPayload.paymentInstructions.dmPhone, '9898001776');

    const modRes = await fetch(`${baseUrl}/api/orders/online/${createdOrd.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'x-customer-token': regData.token },
      body: JSON.stringify({
        shipping_address: 'Updated Penthouse 9, Bodakdev, Ahmedabad',
        payment_method: 'UPI QR Scan',
        items: [{ product_id: 2, quantity: 2 }],
      }),
    });
    assert.equal(modRes.status, 200);
    const modOrd = (await modRes.json()).order;
    assert.equal(modOrd.payment_method, 'UPI QR Scan');
    assert.equal(modOrd.items[0].quantity, 2);

    const stockAfterMod = (await (await fetch(`${baseUrl}/api/products/2`)).json()).stock;
    assert.equal(stockAfterMod, initialStock - 2);

    const delRes = await fetch(`${baseUrl}/api/orders/online/${createdOrd.id}`, {
      method: 'DELETE',
      headers: { 'x-customer-token': regData.token },
    });
    assert.equal(delRes.status, 200);

    const stockAfterDel = (await (await fetch(`${baseUrl}/api/products/2`)).json()).stock;
    assert.equal(stockAfterDel, initialStock);

    // 5. Place Pending order, ensure confirmation is blocked until payment_confirmed=true & UTR provided, then confirm
    const ord2Res = await fetch(`${baseUrl}/api/orders/online`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-customer-token': regData.token },
      body: JSON.stringify({
        customer_name: 'Sneha Mehta',
        customer_phone: '+91 98250 99887',
        shipping_address: '21 Sindhu Bhavan Road',
        payment_method: 'UPI QR Scan',
        items: [{ product_id: 2, quantity: 1 }],
      }),
    });
    const ord2 = (await ord2Res.json()).order;
    assert.equal(ord2.status, 'Pending');

    const confirmWithoutPay = await fetch(`${baseUrl}/api/orders/online/${ord2.id}/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-customer-token': regData.token },
      body: JSON.stringify({ payment_confirmed: false }),
    });
    assert.equal(confirmWithoutPay.status, 400);

    const confirmWithoutUtr = await fetch(`${baseUrl}/api/orders/online/${ord2.id}/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-customer-token': regData.token },
      body: JSON.stringify({ payment_confirmed: true, payment_method: 'UPI QR Scan', payment_reference: '' }),
    });
    assert.equal(confirmWithoutUtr.status, 400);

    const confirmRes = await fetch(`${baseUrl}/api/orders/online/${ord2.id}/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-customer-token': regData.token },
      body: JSON.stringify({
        payment_confirmed: true,
        payment_method: 'UPI QR Scan',
        payment_reference: 'UTR432918273645',
      }),
    });
    assert.equal(confirmRes.status, 200);
    const confirmedOrd = (await confirmRes.json()).order;
    assert.equal(confirmedOrd.status, 'Confirmed');
    assert.equal(confirmedOrd.payment_status, 'Paid');
    assert.equal(confirmedOrd.razorpay_payment_id, 'UTR432918273645');

    // Confirmed/paid order cannot be deleted
    const blockedDel = await fetch(`${baseUrl}/api/orders/online/${ord2.id}`, {
      method: 'DELETE',
      headers: { 'x-customer-token': regData.token },
    });
    assert.equal(blockedDel.status, 409);
  });

  test('downloads Excel inventory template and bulk uploads/upserts inventory via Excel', async () => {
    // 1. Download template
    const tplRes = await fetch(`${baseUrl}/api/admin/inventory/template`, {
      headers: { 'x-admin-token': adminToken },
    });
    assert.equal(tplRes.status, 200);
    const tplBuf = Buffer.from(await tplRes.arrayBuffer());
    const tplWb = XLSX.read(tplBuf, { type: 'buffer' });
    assert.ok(tplWb.SheetNames.includes('Inventory_Upload'));
    assert.ok(tplWb.SheetNames.includes('Instructions'));

    // 2. Build upload workbook with 1 new SKU (no weight), 1 update to TS-NCK-001, and 1 invalid row
    const uploadWb = XLSX.utils.book_new();
    const rows = [
      {
        sku: 'TS-XLS-901',
        title: 'Heritage Jadau Maang Tikka',
        category: 'Bridal Sets',
        material: '22K Gold Kundan',
        weight_grams: '',
        price: 11500,
        discounted_price: 9900,
        purchase_cost: 6100,
        stock: 6,
        made_to_order: 0,
        description: 'Imported from Excel',
      },
      {
        sku: 'TS-NCK-001',
        title: 'Maharani Kundan Bridal Haar Set',
        category: 'Necklaces',
        material: '22K Gold Plated Jadau Kundan & Pearls',
        weight_grams: 68.5,
        price: 29500,
        discounted_price: 25900,
        purchase_cost: 16200,
        stock: 7,
        made_to_order: 0,
      },
      {
        sku: 'TS-BAD-ROW',
        title: 'Missing Price Row',
        price: 0,
      },
    ];
    XLSX.utils.book_append_sheet(uploadWb, XLSX.utils.json_to_sheet(rows), 'Inventory_Upload');
    const uploadBuf = XLSX.write(uploadWb, { type: 'buffer', bookType: 'xlsx' });

    const formData = new FormData();
    formData.append(
      'file',
      new Blob([uploadBuf], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
      'bulk_inventory.xlsx'
    );

    const upRes = await fetch(`${baseUrl}/api/admin/inventory/upload-excel`, {
      method: 'POST',
      headers: { 'x-admin-token': adminToken },
      body: formData,
    });
    assert.equal(upRes.status, 200);
    const upData = await upRes.json();
    assert.equal(upData.insertedCount, 1);
    assert.equal(upData.updatedCount, 1);
    assert.equal(upData.skippedCount, 1);
    assert.equal(upData.errors.length, 1);

    // 3. Verify storefront reflects new SKU (with null weight) and updated SKU
    const catalog = await (await fetch(`${baseUrl}/api/products`)).json();
    const added = catalog.find((p) => p.sku === 'TS-XLS-901');
    assert.ok(added);
    assert.equal(added.weight_grams, null);
    assert.equal(added.stock, 6);
    assert.equal(added.effective_price, 9900);

    const updated = catalog.find((p) => p.sku === 'TS-NCK-001');
    assert.equal(updated.stock, 7);
    assert.equal(updated.price, 29500);
  });
});
