(function () {
  const state = {
    token: sessionStorage.getItem('ts_admin_token') || '',
    costUnlocked: false,
    products: [],
    posCart: [],
    orders: [],
    appointments: [],
  };

  const formatINR = (v) => `₹${Number(v || 0).toLocaleString('en-IN')}`;

  function showToast(msg, isError = false) {
    const el = document.getElementById('adminToast');
    el.textContent = msg;
    el.className = `fixed bottom-5 right-5 z-50 px-5 py-3 rounded-2xl shadow-xl text-sm font-medium border no-print ${
      isError ? 'bg-red-900 text-white border-red-400' : 'bg-obsidian text-champagne border-gold/60'
    }`;
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.add('hidden'), 3400);
  }

  async function apiFetch(url, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (state.token) {
      headers['x-admin-token'] = state.token;
    }
    const res = await fetch(url, { ...options, headers });
    if (res.status === 401) {
      lockPortal();
      throw new Error('Session expired. Please unlock with Admin PIN.');
    }
    return res;
  }

  function unlockPortal(costUnlocked = false) {
    state.costUnlocked = Boolean(costUnlocked);
    updateCostLockUI();
    document.getElementById('pinGate').classList.add('hidden');
    document.getElementById('adminWorkspace').classList.remove('hidden');
    refreshAll();
  }

  function lockPortal() {
    state.token = '';
    state.costUnlocked = false;
    sessionStorage.removeItem('ts_admin_token');
    document.getElementById('adminWorkspace').classList.add('hidden');
    document.getElementById('pinGate').classList.remove('hidden');
  }

  function updateCostLockUI() {
    const hdrBtn = document.getElementById('costAccessBtn');
    const invBtn = document.getElementById('invCostToggleBtn');
    const misBtn = document.getElementById('misCostLockBtn');
    if (state.costUnlocked) {
      if (hdrBtn) hdrBtn.textContent = 'Hide Cost & Profit';
      if (invBtn) invBtn.textContent = 'Hide Cost Column';
      if (misBtn) misBtn.textContent = 'Hide Cost & Profit';
    } else {
      if (hdrBtn) hdrBtn.textContent = 'Unlock Cost & Profit';
      if (invBtn) invBtn.textContent = 'Unlock Cost Column';
      if (misBtn) misBtn.textContent = 'Unlock with Cost Password';
    }
  }

  async function unlockCostWithPassword(password) {
    const res = await apiFetch('/api/admin/cost-unlock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Invalid Cost Password.');
    }
    state.costUnlocked = true;
    updateCostLockUI();
    await Promise.all([loadProducts(), loadMisReports()]);
    showToast('Restricted Cost & Profit view unlocked.');
  }

  async function lockCostView() {
    await apiFetch('/api/admin/cost-lock', { method: 'POST' });
    state.costUnlocked = false;
    updateCostLockUI();
    await Promise.all([loadProducts(), loadMisReports()]);
    showToast('Cost & Profit view locked.');
  }

  function openCostModal() {
    document.getElementById('costModalErr').classList.add('hidden');
    document.getElementById('costModalPwdInput').value = '';
    const modal = document.getElementById('costPasswordModal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    document.getElementById('costModalPwdInput').focus();
  }

  function closeCostModal() {
    const modal = document.getElementById('costPasswordModal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }

  (async function initAuth() {
    if (!state.token) return;
    try {
      const res = await fetch('/api/admin/verify', {
        headers: { 'x-admin-token': state.token },
      });
      if (res.ok) {
        const data = await res.json();
        unlockPortal(Boolean(data.costUnlocked));
      } else {
        lockPortal();
      }
    } catch (_) {
      lockPortal();
    }
  })();

  document.getElementById('pinLoginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('pinError');
    errEl.classList.add('hidden');
    const pin = document.getElementById('adminPinInput').value.trim();

    const res = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin }),
    });
    const data = await res.json();
    if (!res.ok) {
      errEl.textContent = data.error || 'Invalid PIN';
      errEl.classList.remove('hidden');
      return;
    }
    state.token = data.token;
    sessionStorage.setItem('ts_admin_token', state.token);
    document.getElementById('adminPinInput').value = '';
    unlockPortal();
  });

  document.getElementById('logoutBtn').addEventListener('click', async () => {
    try {
      await apiFetch('/api/admin/logout', { method: 'POST' });
    } catch (_) {}
    lockPortal();
  });

  document.querySelectorAll('.admin-tab').forEach((tabBtn) => {
    tabBtn.addEventListener('click', () => {
      const target = tabBtn.getAttribute('data-tab');
      document.querySelectorAll('.admin-tab').forEach((b) => {
        b.classList.remove('bg-obsidian', 'text-white', 'shadow-sm');
        b.classList.add('bg-white', 'text-charcoal', 'border', 'border-gold/40');
      });
      tabBtn.classList.add('bg-obsidian', 'text-white', 'shadow-sm');
      tabBtn.classList.remove('bg-white', 'text-charcoal', 'border', 'border-gold/40');

      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.add('hidden'));
      document.getElementById(`tab-${target}`).classList.remove('hidden');
    });
  });

  async function refreshAll() {
    await Promise.all([
      loadKPIs(),
      loadProducts(),
      loadOrders(),
      loadAppointments(),
      loadMisReports(),
      loadDatabaseInfo(),
      loadRazorpaySettings(),
    ]);
  }

  async function loadKPIs() {
    const res = await apiFetch('/api/admin/kpis');
    const data = await res.json();
    document.getElementById('kpiOnlineRev').textContent = formatINR(data.onlineRevenue);
    document.getElementById('kpiOnlineOrders').textContent = `${data.onlineOrders} online order(s)`;
    document.getElementById('kpiOfflineRev').textContent = formatINR(data.offlineRevenue);
    document.getElementById('kpiOfflineOrders').textContent = `${data.offlineOrders} walk-in sale(s)`;
    document.getElementById('kpiTotalOrders').textContent = data.totalOrders;
    document.getElementById('kpiLowStock').textContent = data.lowStockCount;
    document.getElementById('kpiLowStockNames').textContent =
      data.lowStockItems && data.lowStockItems.length
        ? data.lowStockItems.map((x) => `${x.sku} (${x.stock})`).join(', ')
        : 'All items healthy';
    document.getElementById('kpiAppointments').textContent = data.upcomingAppointments;
  }

  async function loadProducts() {
    const res = await apiFetch('/api/admin/products');
    const data = await res.json();
    state.costUnlocked = Boolean(data.costUnlocked);
    state.products = data.products || [];
    updateCostLockUI();
    renderPosGrid();
    renderInventoryTable();
  }

  function renderPosGrid() {
    const grid = document.getElementById('posProductGrid');
    const q = document.getElementById('posSearchInput').value.trim().toLowerCase();
    const filtered = state.products.filter(
      (p) => !q || p.title.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || p.category.toLowerCase().includes(q)
    );

    grid.innerHTML = filtered
      .map((p) => {
        const disabled = !p.purchasable;
        return `
        <button
          type="button"
          data-pos-add="${p.id}"
          ${disabled ? 'disabled' : ''}
          class="flex items-center gap-3 p-3 rounded-2xl border text-left transition ${
            disabled
              ? 'bg-gray-100 border-gray-200 opacity-55 cursor-not-allowed'
              : 'bg-ivory/60 hover:bg-champagne/50 border-gold/40 hover:border-obsidian shadow-sm'
          }"
        >
          <img src="${p.image_url}" alt="${p.title}" class="w-14 h-14 rounded-xl object-cover border border-gold/30 shrink-0" />
          <div class="min-w-0 flex-1">
            <p class="font-serif font-bold text-sm text-obsidian truncate">${p.title}</p>
            <p class="text-[11px] text-charcoal/65">${p.sku} &bull; ${formatINR(p.effective_price)}</p>
            <span class="inline-block mt-1 text-[10px] font-bold px-2 py-0.5 rounded-full ${
              p.stock <= 0
                ? p.made_to_order
                  ? 'bg-champagne text-obsidian border border-gold/60'
                  : 'bg-stone-200 text-stone-700'
                : p.stock <= 2
                ? 'bg-gold text-obsidian'
                : 'bg-emerald-950/90 text-emerald-50'
            }">
              ${p.availability_label}
            </span>
          </div>
        </button>`;
      })
      .join('');

    grid.querySelectorAll('[data-pos-add]').forEach((btn) => {
      btn.addEventListener('click', () => addToPosBill(Number(btn.getAttribute('data-pos-add'))));
    });
  }

  document.getElementById('posSearchInput').addEventListener('input', renderPosGrid);

  function addToPosBill(productId) {
    const p = state.products.find((x) => x.id === productId);
    if (!p || !p.purchasable) return;

    const existing = state.posCart.find((i) => i.product_id === productId);
    if (existing) {
      if (!p.made_to_order && existing.quantity >= p.stock) {
        showToast(`Only ${p.stock} left in stock for ${p.title}.`, true);
        return;
      }
      existing.quantity += 1;
    } else {
      state.posCart.push({
        product_id: p.id,
        sku: p.sku,
        title: p.title,
        unit_price: p.effective_price,
        max_stock: p.stock,
        made_to_order: p.made_to_order,
        quantity: 1,
      });
    }
    renderPosBill();
  }

  function renderPosBill() {
    const box = document.getElementById('posBillItems');
    if (state.posCart.length === 0) {
      box.innerHTML = `<p class="text-sm text-charcoal/55 italic py-6 text-center">Click jewelry pieces on the left to add them to this bill.</p>`;
      updatePosTotals();
      return;
    }

    box.innerHTML = state.posCart
      .map(
        (item) => `
      <div class="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-ivory border border-gold/30 text-xs">
        <div class="min-w-0 flex-1">
          <p class="font-bold text-obsidian truncate">${item.title}</p>
          <p class="text-charcoal/60">${item.sku} &bull; ${formatINR(item.unit_price)}</p>
        </div>
        <div class="flex items-center gap-1.5">
          <button type="button" data-pos-dec="${item.product_id}" class="w-6 h-6 rounded-full bg-white border border-gold/50 font-bold">-</button>
          <span class="font-bold w-5 text-center">${item.quantity}</span>
          <button type="button" data-pos-inc="${item.product_id}" class="w-6 h-6 rounded-full bg-white border border-gold/50 font-bold">+</button>
          <button type="button" data-pos-rm="${item.product_id}" class="ml-1 text-red-700 font-bold">&times;</button>
        </div>
      </div>`
      )
      .join('');

    box.querySelectorAll('[data-pos-dec]').forEach((b) =>
      b.addEventListener('click', () => {
        const id = Number(b.getAttribute('data-pos-dec'));
        const item = state.posCart.find((i) => i.product_id === id);
        if (!item) return;
        if (item.quantity > 1) item.quantity -= 1;
        else state.posCart = state.posCart.filter((i) => i.product_id !== id);
        renderPosBill();
      })
    );
    box.querySelectorAll('[data-pos-inc]').forEach((b) =>
      b.addEventListener('click', () => {
        const id = Number(b.getAttribute('data-pos-inc'));
        const item = state.posCart.find((i) => i.product_id === id);
        if (!item) return;
        if (!item.made_to_order && item.quantity >= item.max_stock) {
          showToast(`Only ${item.max_stock} left in stock.`, true);
          return;
        }
        item.quantity += 1;
        renderPosBill();
      })
    );
    box.querySelectorAll('[data-pos-rm]').forEach((b) =>
      b.addEventListener('click', () => {
        const id = Number(b.getAttribute('data-pos-rm'));
        state.posCart = state.posCart.filter((i) => i.product_id !== id);
        renderPosBill();
      })
    );

    updatePosTotals();
  }

  function updatePosTotals() {
    const subtotal = state.posCart.reduce((s, i) => s + i.unit_price * i.quantity, 0);
    const type = document.getElementById('posDiscountType').value;
    const raw = Math.max(0, Number(document.getElementById('posDiscountValue').value || 0));
    let discount = 0;
    if (type === 'percent') {
      discount = Math.round((subtotal * Math.min(100, raw)) / 100);
    } else {
      discount = Math.min(subtotal, raw);
    }
    const total = Math.max(0, subtotal - discount);

    document.getElementById('posSubtotalLabel').textContent = formatINR(subtotal);
    document.getElementById('posDiscountLabel').textContent = `-${formatINR(discount)}`;
    document.getElementById('posTotalLabel').textContent = formatINR(total);
  }

  document.getElementById('posDiscountType').addEventListener('change', updatePosTotals);
  document.getElementById('posDiscountValue').addEventListener('input', updatePosTotals);
  document.getElementById('clearPosBillBtn').addEventListener('click', () => {
    state.posCart = [];
    document.getElementById('posDiscountValue').value = 0;
    renderPosBill();
  });

  document.getElementById('posCheckoutForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('posError');
    errEl.classList.add('hidden');
    if (state.posCart.length === 0) {
      errEl.textContent = 'Add at least one jewelry item to the POS bill.';
      errEl.classList.remove('hidden');
      return;
    }

    const payload = {
      customer_name: document.getElementById('posCustomerName').value.trim(),
      customer_phone: document.getElementById('posCustomerPhone').value.trim(),
      payment_method: document.getElementById('posPaymentMode').value,
      notes: document.getElementById('posNotes').value.trim(),
      discount_type: document.getElementById('posDiscountType').value,
      discount_value: Number(document.getElementById('posDiscountValue').value || 0),
      items: state.posCart.map((i) => ({ product_id: i.product_id, quantity: i.quantity })),
    };

    const res = await apiFetch('/api/orders/offline', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      errEl.textContent = data.error || 'Could not complete offline sale.';
      errEl.classList.remove('hidden');
      await refreshAll();
      return;
    }

    state.posCart = [];
    document.getElementById('posDiscountValue').value = 0;
    e.target.reset();
    renderPosBill();
    await refreshAll();
    showToast(`Offline sale ${data.order.order_number} completed & stock synced!`);
    openInvoiceModal(data.order);
  });

  document.getElementById('addProductForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const formData = new FormData(e.target);
    formData.set('made_to_order', e.target.made_to_order.checked ? '1' : '0');

    const res = await apiFetch('/api/products', {
      method: 'POST',
      body: formData,
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || 'Failed to add jewelry item.', true);
      return;
    }
    e.target.reset();
    await refreshAll();
    showToast(`Added "${data.title}" (${data.sku}) to catalog.`);
  });

  // Bulk Excel Inventory Template Download & Upload
  document.getElementById('downloadInventoryTemplateBtn').addEventListener('click', async () => {
    try {
      const res = await apiFetch('/api/admin/inventory/template');
      if (!res.ok) {
        showToast('Could not download inventory template.', true);
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'Tula_Shringar_Inventory_Template.xlsx';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('Inventory Excel template downloaded!');
    } catch (err) {
      showToast(err.message || 'Template download failed.', true);
    }
  });

  document.getElementById('uploadInventoryExcelForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fileInput = document.getElementById('excelInventoryFile');
    const resultEl = document.getElementById('excelUploadResult');
    if (!fileInput.files || !fileInput.files[0]) {
      showToast('Please select an Excel file first.', true);
      return;
    }

    const formData = new FormData();
    formData.append('file', fileInput.files[0]);

    resultEl.classList.add('hidden');
    const res = await apiFetch('/api/admin/inventory/upload-excel', {
      method: 'POST',
      body: formData,
    });
    const data = await res.json();
    if (!res.ok) {
      resultEl.className = 'text-xs rounded-2xl p-3.5 border bg-red-50 border-red-200 text-red-800';
      resultEl.textContent = data.error || 'Excel upload failed.';
      resultEl.classList.remove('hidden');
      return;
    }

    const errHtml =
      data.errors && data.errors.length
        ? `<ul class="mt-2 list-disc list-inside text-red-700">${data.errors
            .map((er) => `<li>Row ${er.row} (${er.sku}): ${er.error}</li>`)
            .join('')}</ul>`
        : '';

    resultEl.className = 'text-xs rounded-2xl p-3.5 border bg-emerald-50 border-emerald-200 text-emerald-900';
    resultEl.innerHTML = `
      <strong>Inventory Sync Complete!</strong>
      Inserted: <strong>${data.insertedCount}</strong> &bull;
      Updated: <strong>${data.updatedCount}</strong> &bull;
      Skipped: <strong>${data.skippedCount}</strong>
      ${errHtml}
    `;
    resultEl.classList.remove('hidden');
    e.target.reset();
    await refreshAll();
    showToast(`Excel sync complete: ${data.insertedCount} added, ${data.updatedCount} updated.`);
  });

  function renderInventoryTable() {
    const tbody = document.getElementById('inventoryTableBody');
    tbody.innerHTML = state.products
      .map(
        (p) => `
      <tr data-inv-row="${p.id}" class="hover:bg-ivory/50">
        <td class="py-3 pr-3">
          <div class="flex items-center gap-3">
            <img src="${p.image_url}" alt="${p.title}" class="w-11 h-11 rounded-xl object-cover border border-gold/30" />
            <div>
              <p class="font-serif font-bold text-obsidian">${p.title}</p>
              <p class="text-[11px] text-charcoal/60">${p.material}${p.weight_grams ? ` &bull; ${p.weight_grams}g` : ''}</p>
            </div>
          </div>
        </td>
        <td class="py-3 px-3">
          <span class="font-mono text-xs font-bold block">${p.sku}</span>
          <span class="text-[11px] text-charcoal/60">${p.category}</span>
        </td>
        <td class="py-3 px-3 text-xs">
          ${
            p.model_3d_url
              ? `<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 font-semibold">.GLB 3D</span>`
              : `<span class="px-2 py-0.5 rounded-full bg-champagne text-obsidian font-semibold">3D Tilt</span>`
          }
        </td>
        <td class="py-3 px-3">
          <input type="number" step="0.1" min="0" value="${p.weight_grams || ''}" placeholder="Opt." data-edit-weight="${p.id}" class="w-20 px-2 py-1 rounded-lg border border-gold/40 text-xs font-semibold" />
        </td>
        <td class="py-3 px-3">
          ${
            state.costUnlocked
              ? `<div class="space-y-0.5">
                   <input type="number" step="1" min="0" value="${p.purchase_cost || ''}" placeholder="Cost" data-edit-cost="${p.id}" class="w-24 px-2 py-1 rounded-lg border border-gold/60 bg-ivory text-xs font-semibold" />
                   ${
                     p.purchase_cost
                       ? `<span class="block text-[10px] font-bold text-emeraldDeep">Margin: ${formatINR(p.effective_price - p.purchase_cost)}</span>`
                       : ''
                   }
                 </div>`
              : `<span class="text-xs font-mono text-charcoal/45" title="Unlock Cost View to view/edit">•••••</span>`
          }
        </td>
        <td class="py-3 px-3">
          <input type="number" min="1" value="${p.price}" data-edit-price="${p.id}" class="w-24 px-2 py-1 rounded-lg border border-gold/40 text-xs font-semibold" />
        </td>
        <td class="py-3 px-3">
          <input type="number" min="0" value="${p.discounted_price || ''}" placeholder="—" data-edit-disc="${p.id}" class="w-24 px-2 py-1 rounded-lg border border-gold/40 text-xs font-semibold" />
        </td>
        <td class="py-3 px-3">
          <input type="number" min="0" value="${p.stock}" data-edit-stock="${p.id}" class="w-16 px-2 py-1 rounded-lg border border-gold/40 text-xs font-bold ${
            p.stock <= 2 ? 'bg-champagne/60 border-gold text-obsidian' : ''
          }" />
        </td>
        <td class="py-3 pl-3 text-right space-x-2 whitespace-nowrap">
          <button type="button" data-save-inv="${p.id}" class="px-3 py-1 rounded-full bg-obsidian text-white text-xs font-bold hover:bg-obsidian-soft">Save</button>
          <button type="button" data-del-inv="${p.id}" class="px-3 py-1 rounded-full border border-red-300 text-red-700 text-xs font-bold hover:bg-red-50">Delete</button>
        </td>
      </tr>`
      )
      .join('');

    tbody.querySelectorAll('[data-save-inv]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.getAttribute('data-save-inv'));
        const weightVal = tbody.querySelector(`[data-edit-weight="${id}"]`).value;
        const price = Number(tbody.querySelector(`[data-edit-price="${id}"]`).value);
        const discVal = tbody.querySelector(`[data-edit-disc="${id}"]`).value;
        const stock = Number(tbody.querySelector(`[data-edit-stock="${id}"]`).value);
        const payload = {
          weight_grams: weightVal === '' ? null : Number(weightVal),
          price,
          discounted_price: discVal === '' ? null : Number(discVal),
          stock,
        };
        if (state.costUnlocked) {
          const costEl = tbody.querySelector(`[data-edit-cost="${id}"]`);
          if (costEl) {
            payload.purchase_cost = costEl.value === '' ? null : Number(costEl.value);
          }
        }

        const res = await apiFetch(`/api/products/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (!res.ok) {
          const err = await res.json();
          showToast(err.error || 'Update failed', true);
          return;
        }
        await refreshAll();
        showToast('Inventory updated across Online & Home POS!');
      });
    });

    tbody.querySelectorAll('[data-del-inv]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.getAttribute('data-del-inv'));
        const res = await apiFetch(`/api/products/${id}`, { method: 'DELETE' });
        if (!res.ok) {
          const err = await res.json();
          showToast(err.error || 'Could not delete item.', true);
          return;
        }
        await refreshAll();
        showToast('Product removed from catalog.');
      });
    });
  }

  async function loadOrders() {
    const params = new URLSearchParams();
    const channel = document.getElementById('ledgerChannelFilter').value;
    const status = document.getElementById('ledgerStatusFilter').value;
    const search = document.getElementById('ledgerSearchInput').value.trim();
    if (channel !== 'all') params.set('channel', channel);
    if (status !== 'all') params.set('status', status);
    if (search) params.set('search', search);

    const res = await apiFetch(`/api/orders?${params.toString()}`);
    state.orders = await res.json();
    renderLedgerTable();
  }

  function renderLedgerTable() {
    const tbody = document.getElementById('ledgerTableBody');
    if (state.orders.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" class="py-8 text-center text-charcoal/55 italic">No matching orders found.</td></tr>`;
      return;
    }

    const statuses = ['Pending', 'Confirmed', 'Packed', 'Shipped', 'Delivered', 'Completed'];
    tbody.innerHTML = state.orders
      .map(
        (o) => `
      <tr class="hover:bg-ivory/50">
        <td class="py-3 pr-3 font-mono text-xs font-bold text-obsidian">${o.order_number}</td>
        <td class="py-3 px-3">
          <span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
            o.channel === 'offline'
              ? 'bg-emerald-100 text-emerald-900'
              : 'bg-champagne text-obsidian border border-gold/40'
          }">
            ${o.channel === 'offline' ? 'Home POS' : 'Online'}
          </span>
        </td>
        <td class="py-3 px-3">
          <p class="font-semibold text-obsidian text-xs">${o.customer_name}</p>
          <p class="text-[11px] text-charcoal/60">${o.customer_phone}</p>
        </td>
        <td class="py-3 px-3 text-xs text-charcoal/80">
          ${o.items.map((i) => `${i.title} (x${i.quantity})`).join(', ')}
        </td>
        <td class="py-3 px-3 font-bold text-obsidian text-xs">
          ${formatINR(o.total_amount)}
          ${o.discount_amount > 0 ? `<span class="block text-[10px] text-emerald-800 font-normal">Disc: -${formatINR(o.discount_amount)}</span>` : ''}
        </td>
        <td class="py-3 px-3">
          <select data-order-status="${o.id}" class="px-2.5 py-1 rounded-lg border border-gold/40 text-xs font-semibold bg-white">
            ${statuses.map((s) => `<option value="${s}" ${o.status === s ? 'selected' : ''}>${s}</option>`).join('')}
          </select>
        </td>
        <td class="py-3 pl-3 text-right">
          <button type="button" data-view-invoice="${o.id}" class="px-3 py-1 rounded-full border border-obsidian/30 text-obsidian text-xs font-bold hover:bg-obsidian hover:text-white transition">
            Invoice
          </button>
        </td>
      </tr>`
      )
      .join('');

    tbody.querySelectorAll('[data-order-status]').forEach((sel) => {
      sel.addEventListener('change', async () => {
        const id = Number(sel.getAttribute('data-order-status'));
        const res = await apiFetch(`/api/orders/${id}/status`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: sel.value }),
        });
        if (res.ok) showToast(`Order status updated to ${sel.value}.`);
      });
    });

    tbody.querySelectorAll('[data-view-invoice]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.getAttribute('data-view-invoice'));
        const order = state.orders.find((o) => o.id === id);
        if (order) openInvoiceModal(order);
      });
    });
  }

  document.getElementById('ledgerChannelFilter').addEventListener('change', loadOrders);
  document.getElementById('ledgerStatusFilter').addEventListener('change', loadOrders);
  document.getElementById('ledgerSearchInput').addEventListener('input', loadOrders);

  async function loadAppointments() {
    const res = await apiFetch('/api/appointments');
    state.appointments = await res.json();
    const tbody = document.getElementById('appointmentsTableBody');
    if (state.appointments.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" class="py-8 text-center text-charcoal/55 italic">No appointments scheduled yet.</td></tr>`;
      return;
    }

    const aptStatuses = ['Scheduled', 'Confirmed', 'Completed', 'Cancelled'];
    tbody.innerHTML = state.appointments
      .map(
        (a) => `
      <tr class="hover:bg-ivory/50">
        <td class="py-3 pr-3 font-mono text-xs font-bold text-obsidian">${a.booking_code}</td>
        <td class="py-3 px-3">
          <p class="font-semibold text-xs text-obsidian">${a.customer_name}</p>
          <p class="text-[11px] text-charcoal/60">${a.customer_phone}</p>
        </td>
        <td class="py-3 px-3 text-xs">
          <span class="font-semibold block">${a.visit_type}</span>
          <span class="text-charcoal/65">${a.appointment_date} &bull; ${a.time_slot}</span>
        </td>
        <td class="py-3 px-3 text-xs">
          ${a.shortlisted_items.map((item) => `<span class="inline-block mr-1 mb-1 px-2 py-0.5 rounded-full bg-ivory border border-gold/40">${item.title}</span>`).join('')}
          ${a.notes ? `<p class="text-[11px] text-charcoal/60 mt-1 italic">"${a.notes}"</p>` : ''}
        </td>
        <td class="py-3 pl-3">
          <select data-apt-status="${a.id}" class="px-2.5 py-1 rounded-lg border border-gold/40 text-xs font-semibold bg-white">
            ${aptStatuses.map((s) => `<option value="${s}" ${a.status === s ? 'selected' : ''}>${s}</option>`).join('')}
          </select>
        </td>
      </tr>`
      )
      .join('');

    tbody.querySelectorAll('[data-apt-status]').forEach((sel) => {
      sel.addEventListener('change', async () => {
        const id = Number(sel.getAttribute('data-apt-status'));
        const res = await apiFetch(`/api/appointments/${id}/status`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: sel.value }),
        });
        if (res.ok) {
          await loadKPIs();
          showToast(`Appointment status set to ${sel.value}.`);
        }
      });
    });
  }

  function openInvoiceModal(order) {
    const area = document.getElementById('printableInvoiceArea');
    const dateStr = order.created_at ? new Date(order.created_at).toLocaleString('en-IN') : new Date().toLocaleString('en-IN');

    area.innerHTML = `
      <div class="flex items-start justify-between border-b-2 border-gold pb-5">
        <div>
          <h2 class="font-serif text-3xl font-bold text-obsidian">Tula Shringar</h2>
          <p class="text-xs uppercase tracking-[0.22em] text-charcoal/70">Curated by Tejal Patel &bull; Heritage Jewelry Atelier</p>
          <p class="text-xs text-charcoal/65 mt-2">Channel: <strong>${order.channel === 'offline' ? 'Home Boutique POS' : 'Online Storefront'}</strong></p>
        </div>
        <div class="text-right">
          <p class="text-xs uppercase tracking-wider text-charcoal/60">Invoice / Receipt</p>
          <p class="font-mono text-lg font-bold text-obsidian">${order.order_number}</p>
          <p class="text-xs text-charcoal/65 mt-1">${dateStr}</p>
        </div>
      </div>

      <div class="grid sm:grid-cols-2 gap-4 bg-ivory p-4 rounded-2xl border border-gold/30 text-xs">
        <div>
          <p class="uppercase tracking-wider text-charcoal/60 font-semibold">Billed To</p>
          <p class="text-sm font-bold text-obsidian mt-1">${order.customer_name}</p>
          <p>${order.customer_phone}</p>
          <p class="text-charcoal/70 mt-0.5">${order.shipping_address || 'In-Studio Pickup'}</p>
        </div>
        <div class="sm:text-right">
          <p class="uppercase tracking-wider text-charcoal/60 font-semibold">Payment &amp; Status</p>
          <p class="text-sm font-bold text-obsidian mt-1">${order.payment_method}</p>
          <p>Status: <strong>${order.status}</strong></p>
          ${order.notes ? `<p class="text-charcoal/70 mt-0.5">Note: ${order.notes}</p>` : ''}
        </div>
      </div>

      <table class="w-full text-left text-xs border-collapse">
        <thead>
          <tr class="border-b border-gold/50 text-charcoal/70 uppercase">
            <th class="py-2">SKU</th>
            <th class="py-2">Jewelry Item</th>
            <th class="py-2 text-right">Rate</th>
            <th class="py-2 text-right">Qty</th>
            <th class="py-2 text-right">Amount</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-ivory">
          ${order.items
            .map(
              (item) => `
            <tr>
              <td class="py-2.5 font-mono">${item.sku}</td>
              <td class="py-2.5 font-semibold">${item.title}</td>
              <td class="py-2.5 text-right">${formatINR(item.unit_price)}</td>
              <td class="py-2.5 text-right">${item.quantity}</td>
              <td class="py-2.5 text-right font-bold">${formatINR(item.line_total)}</td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>

      <div class="border-t-2 border-gold/40 pt-4 space-y-1.5 text-sm max-w-xs ml-auto">
        <div class="flex justify-between text-charcoal/75">
          <span>Subtotal</span>
          <span>${formatINR(order.subtotal)}</span>
        </div>
        ${
          order.discount_amount > 0
            ? `<div class="flex justify-between text-emeraldDeep font-medium">
                 <span>${order.discount_label || 'Studio Discount'}</span>
                 <span>-${formatINR(order.discount_amount)}</span>
               </div>`
            : ''
        }
        <div class="flex justify-between text-lg font-bold text-obsidian border-t border-gold/30 pt-2">
          <span>Grand Total</span>
          <span>${formatINR(order.total_amount)}</span>
        </div>
      </div>

      <div class="text-center text-[11px] text-charcoal/60 pt-4 border-t border-ivory">
        Thank you for choosing Tula Shringar. Every piece carries our hallmark of heritage craftsmanship.
      </div>
    `;

    const modal = document.getElementById('invoiceModal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
  }

  document.getElementById('printInvoiceBtn').addEventListener('click', () => window.print());
  document.getElementById('closeInvoiceModalBtn').addEventListener('click', () => {
    const modal = document.getElementById('invoiceModal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  });

  document.getElementById('changePinForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const currentPin = document.getElementById('currentPinInput').value.trim();
    const newPin = document.getElementById('newPinInput').value.trim();
    const res = await apiFetch('/api/admin/pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPin, newPin }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || 'Could not update PIN.', true);
      return;
    }
    e.target.reset();
    showToast('Studio Admin PIN updated successfully.');
  });

  // TAB 4: MIS Reports & Database Excel Export
  async function loadMisReports() {
    const from = document.getElementById('misFromDate')?.value || '';
    const to = document.getElementById('misToDate')?.value || '';
    const params = new URLSearchParams();
    if (from) params.set('from', from);
    if (to) params.set('to', to);

    const res = await apiFetch(`/api/admin/reports?${params.toString()}`);
    const r = await res.json();
    state.costUnlocked = Boolean(r.costUnlocked);
    updateCostLockUI();

    const lockedBox = document.getElementById('misProfitLockedBox');
    const unlockedBox = document.getElementById('misProfitUnlockedBox');
    if (r.costUnlocked && r.profitSummary) {
      lockedBox.classList.add('hidden');
      unlockedBox.classList.remove('hidden');

      document.getElementById('misProfitSummaryStrip').innerHTML = `
        <div class="rounded-2xl p-4 bg-ivory border border-gold/40">
          <p class="text-[11px] uppercase tracking-wider text-charcoal/65 font-semibold">Actual Net Revenue</p>
          <p class="font-serif text-2xl font-bold text-obsidian mt-1">${formatINR(r.profitSummary.netRevenue)}</p>
        </div>
        <div class="rounded-2xl p-4 bg-ivory border border-gold/40">
          <p class="text-[11px] uppercase tracking-wider text-charcoal/65 font-semibold">Total Purchase Cost</p>
          <p class="font-serif text-2xl font-bold text-charcoal mt-1">${formatINR(r.profitSummary.totalCost)}</p>
        </div>
        <div class="rounded-2xl p-4 bg-emerald-50 border border-emerald-300">
          <p class="text-[11px] uppercase tracking-wider text-emerald-900 font-semibold">Overall Profit</p>
          <p class="font-serif text-2xl font-bold text-emerald-900 mt-1">${formatINR(r.profitSummary.grossProfit)}</p>
        </div>
        <div class="rounded-2xl p-4 bg-obsidian text-white border border-gold">
          <p class="text-[11px] uppercase tracking-wider text-gold font-semibold">Overall Margin</p>
          <p class="font-serif text-2xl font-bold text-white mt-1">${r.profitSummary.marginPct}%</p>
        </div>
      `;

      document.getElementById('misItemProfitBody').innerHTML = r.itemProfitReport.length
        ? r.itemProfitReport
            .map(
              (it) => `
          <tr>
            <td class="py-2 font-mono">${it.sku}</td>
            <td class="py-2 font-semibold text-obsidian">${it.title}</td>
            <td class="py-2 text-right">${it.unitsSold}</td>
            <td class="py-2 text-right">${it.unitCost ? formatINR(it.unitCost) : '—'}</td>
            <td class="py-2 text-right font-semibold">${formatINR(it.netRevenue)}</td>
            <td class="py-2 text-right">${formatINR(it.totalCost)}</td>
            <td class="py-2 text-right font-bold ${it.profit >= 0 ? 'text-emeraldDeep' : 'text-red-700'}">${formatINR(it.profit)}</td>
            <td class="py-2 text-right font-bold">${it.marginPct}%</td>
          </tr>`
            )
            .join('')
        : `<tr><td colspan="8" class="py-4 text-center text-charcoal/55 italic">No sales in this period.</td></tr>`;

      document.getElementById('misPeriodProfitBody').innerHTML = r.periodProfitReport.length
        ? r.periodProfitReport
            .map(
              (pr) => `
          <tr>
            <td class="py-2 font-mono font-semibold text-obsidian">${pr.period}</td>
            <td class="py-2 text-right">${pr.ordersCount}</td>
            <td class="py-2 text-right font-semibold">${formatINR(pr.netRevenue)}</td>
            <td class="py-2 text-right">${formatINR(pr.totalCost)}</td>
            <td class="py-2 text-right font-bold ${pr.profit >= 0 ? 'text-emeraldDeep' : 'text-red-700'}">${formatINR(pr.profit)}</td>
            <td class="py-2 text-right font-bold">${pr.marginPct}%</td>
          </tr>`
            )
            .join('')
        : `<tr><td colspan="6" class="py-4 text-center text-charcoal/55 italic">No sales in this period.</td></tr>`;
    } else {
      lockedBox.classList.remove('hidden');
      unlockedBox.classList.add('hidden');
    }

    document.getElementById('misSummaryStrip').innerHTML = `
      <div class="bg-white rounded-2xl p-4 border border-gold/30 shadow-sm">
        <p class="text-[11px] uppercase tracking-wider text-charcoal/60 font-semibold">Period Orders</p>
        <p class="font-serif text-2xl font-bold text-obsidian mt-1">${r.totals.orders}</p>
      </div>
      <div class="bg-white rounded-2xl p-4 border border-gold/30 shadow-sm">
        <p class="text-[11px] uppercase tracking-wider text-charcoal/60 font-semibold">Gross Subtotal</p>
        <p class="font-serif text-2xl font-bold text-obsidian mt-1">${formatINR(r.totals.grossSubtotal)}</p>
      </div>
      <div class="bg-white rounded-2xl p-4 border border-gold/30 shadow-sm">
        <p class="text-[11px] uppercase tracking-wider text-charcoal/60 font-semibold">Total Discounts</p>
        <p class="font-serif text-2xl font-bold text-emeraldDeep mt-1">-${formatINR(r.totals.totalDiscounts)}</p>
      </div>
      <div class="bg-obsidian text-white rounded-2xl p-4 border border-gold/60 shadow-sm">
        <p class="text-[11px] uppercase tracking-wider text-gold font-semibold">Net Revenue</p>
        <p class="font-serif text-2xl font-bold text-white mt-1">${formatINR(r.totals.netRevenue)}</p>
      </div>
    `;

    document.getElementById('misChannelBody').innerHTML = r.channelSummary
      .map(
        (c) => `
      <tr>
        <td class="py-2.5 font-semibold text-obsidian">${c.label}</td>
        <td class="py-2.5 text-right">${c.orderCount}</td>
        <td class="py-2.5 text-right text-emeraldDeep">-${formatINR(c.totalDiscounts)}</td>
        <td class="py-2.5 text-right font-bold">${formatINR(c.netRevenue)}</td>
        <td class="py-2.5 text-right">${formatINR(c.avgOrderValue)}</td>
        <td class="py-2.5 text-right font-semibold">${c.revenueSharePct}%</td>
      </tr>`
      )
      .join('');

    document.getElementById('misPaymentBody').innerHTML = r.paymentBreakdown.length
      ? r.paymentBreakdown
          .map(
            (p) => `
        <tr>
          <td class="py-2 font-semibold text-obsidian">${p.paymentMethod}</td>
          <td class="py-2 text-right">${p.transactions}</td>
          <td class="py-2 text-right font-bold">${formatINR(p.amountCollected)}</td>
        </tr>`
          )
          .join('')
      : `<tr><td colspan="3" class="py-4 text-center text-charcoal/55 italic">No payment records in this period.</td></tr>`;

    document.getElementById('misStatusPipeline').innerHTML = r.orderStatusPipeline.length
      ? r.orderStatusPipeline
          .map(
            (s) => `
        <span class="px-3 py-1 rounded-full bg-ivory border border-gold/40 text-xs font-semibold text-obsidian">
          ${s.status}: <strong>${s.count}</strong> (${formatINR(s.amount)})
        </span>`
          )
          .join('')
      : `<span class="text-xs text-charcoal/55 italic">No orders yet.</span>`;

    document.getElementById('misCategoryBody').innerHTML = r.categorySales.length
      ? r.categorySales
          .map(
            (cat) => `
        <tr>
          <td class="py-2 font-semibold text-obsidian">${cat.category}</td>
          <td class="py-2 text-right">${cat.unitsSold}</td>
          <td class="py-2 text-right font-bold">${formatINR(cat.grossRevenue)}</td>
          <td class="py-2 text-right">${cat.sharePct}%</td>
        </tr>`
          )
          .join('')
      : `<tr><td colspan="4" class="py-4 text-center text-charcoal/55 italic">No category sales yet.</td></tr>`;

    document.getElementById('misTopProductsBody').innerHTML = r.topProducts.length
      ? r.topProducts
          .map(
            (tp) => `
        <tr>
          <td class="py-2 font-mono">${tp.sku}</td>
          <td class="py-2 font-semibold text-obsidian">${tp.title}</td>
          <td class="py-2 text-right">${tp.unitsSold}</td>
          <td class="py-2 text-right font-bold">${formatINR(tp.revenue)}</td>
          <td class="py-2 text-right">${tp.currentStock}</td>
        </tr>`
          )
          .join('')
      : `<tr><td colspan="5" class="py-4 text-center text-charcoal/55 italic">No product sales yet.</td></tr>`;

    document.getElementById('misInvValuationBadge').textContent =
      r.costUnlocked && r.inventoryHealth.totalCostValue !== undefined
        ? `SKUs: ${r.inventoryHealth.totalSkus} | Units: ${r.inventoryHealth.totalUnits} | Retail: ${formatINR(r.inventoryHealth.totalRetailValue)} | Cost: ${formatINR(r.inventoryHealth.totalCostValue)} | Est. Profit: ${formatINR(r.inventoryHealth.potentialProfit)}`
        : `SKUs: ${r.inventoryHealth.totalSkus} | Units: ${r.inventoryHealth.totalUnits} | Retail Value: ${formatINR(r.inventoryHealth.totalRetailValue)}`;

    document.getElementById('misInventoryBody').innerHTML = r.inventoryHealth.items
      .map(
        (item) => `
      <tr>
        <td class="py-2 font-mono">${item.sku}</td>
        <td class="py-2 font-semibold text-obsidian">${item.title}</td>
        <td class="py-2 text-right">${formatINR(item.effectivePrice)}</td>
        <td class="py-2 text-right font-bold ${item.stock <= 2 ? 'text-amber-700' : ''}">${item.stock}${item.made_to_order ? ' (MTO)' : ''}</td>
        <td class="py-2 text-right font-bold">${formatINR(item.stockValue)}</td>
      </tr>`
      )
      .join('');

    const apt = r.appointmentStats;
    document.getElementById('misAppointmentsBox').innerHTML = `
      <div class="grid grid-cols-2 gap-2">
        <div class="p-3 rounded-xl bg-ivory border border-gold/30">
          <p class="text-charcoal/65">Total Bookings</p>
          <p class="font-serif text-xl font-bold text-obsidian">${apt.total}</p>
        </div>
        <div class="p-3 rounded-xl bg-ivory border border-gold/30">
          <p class="text-charcoal/65">Studio / Video</p>
          <p class="font-serif text-lg font-bold text-obsidian">${apt.homeVisits} / ${apt.videoCalls}</p>
        </div>
      </div>
      <div class="space-y-1.5 pt-2 border-t border-ivory">
        <div class="flex justify-between"><span>Scheduled</span><strong>${apt.byStatus.Scheduled}</strong></div>
        <div class="flex justify-between"><span>Confirmed</span><strong>${apt.byStatus.Confirmed}</strong></div>
        <div class="flex justify-between"><span>Completed</span><strong>${apt.byStatus.Completed}</strong></div>
        <div class="flex justify-between"><span>Cancelled</span><strong>${apt.byStatus.Cancelled}</strong></div>
      </div>
    `;
  }

  async function loadDatabaseInfo() {
    const res = await apiFetch('/api/admin/database-info');
    const info = await res.json();
    document.getElementById('dbFilePathNote').innerHTML =
      `Database File: <code class="bg-champagne/60 px-2 py-0.5 rounded font-mono text-obsidian">${info.databaseFile}</code> &bull; Path: <code class="bg-ivory px-2 py-0.5 rounded font-mono">${info.databasePath}</code> &bull; Photos: <code class="font-mono">${info.uploadsFolders.photos}</code> &bull; 3D Models: <code class="font-mono">${info.uploadsFolders.models3d}</code>`;

    document.getElementById('dbTablesMapBody').innerHTML = info.tables
      .map(
        (t) => `
      <tr>
        <td class="py-2.5 font-mono font-bold text-obsidian">${t.table}</td>
        <td class="py-2.5 text-right font-bold">${t.rows}</td>
        <td class="py-2.5 pl-4 text-charcoal/80">${t.purpose}</td>
      </tr>`
      )
      .join('');
  }

  async function downloadExcelDatabase() {
    try {
      const res = await apiFetch('/api/admin/export/excel');
      if (!res.ok) {
        showToast('Could not generate Excel export.', true);
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Tula_Shringar_Database_${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('Excel database workbook downloaded!');
    } catch (err) {
      showToast(err.message || 'Excel export failed.', true);
    }
  }

  document.getElementById('misApplyBtn').addEventListener('click', loadMisReports);
  document.getElementById('misResetBtn').addEventListener('click', () => {
    document.getElementById('misFromDate').value = '';
    document.getElementById('misToDate').value = '';
    loadMisReports();
  });
  document.getElementById('exportExcelBtn').addEventListener('click', downloadExcelDatabase);
  document.getElementById('exportExcelBtnSecondary').addEventListener('click', downloadExcelDatabase);

  // Cost & Profit Password Controls
  [
    document.getElementById('costAccessBtn'),
    document.getElementById('invCostToggleBtn'),
    document.getElementById('misCostLockBtn'),
  ].forEach((btn) => {
    if (!btn) return;
    btn.addEventListener('click', async () => {
      if (state.costUnlocked) {
        await lockCostView();
      } else {
        openCostModal();
      }
    });
  });

  document.getElementById('closeCostModalBtn').addEventListener('click', closeCostModal);

  document.getElementById('costModalForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('costModalErr');
    errEl.classList.add('hidden');
    try {
      await unlockCostWithPassword(document.getElementById('costModalPwdInput').value.trim());
      closeCostModal();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  document.getElementById('inlineCostUnlockForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await unlockCostWithPassword(document.getElementById('inlineCostPwdInput').value.trim());
      e.target.reset();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.getElementById('toggleAddCostVisibility').addEventListener('click', () => {
    const inp = document.getElementById('addPurchaseCostInput');
    const btn = document.getElementById('toggleAddCostVisibility');
    if (inp.type === 'password') {
      inp.type = 'text';
      btn.textContent = 'Hide';
    } else {
      inp.type = 'password';
      btn.textContent = 'Show';
    }
  });

  document.getElementById('changeCostPwdForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const currentPassword = document.getElementById('currentCostPwdInput').value.trim();
    const newPassword = document.getElementById('newCostPwdInput').value.trim();
    const res = await apiFetch('/api/admin/cost-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || 'Could not update Cost Password.', true);
      return;
    }
    e.target.reset();
    showToast('Cost & Profit Password updated successfully.');
  });

  async function loadRazorpaySettings() {
    try {
      const res = await apiFetch('/api/admin/razorpay-settings');
      if (!res.ok) return;
      const data = await res.json();
      const keyEl = document.getElementById('rzpKeyIdInput');
      const badge = document.getElementById('rzpSettingsBadge');
      if (keyEl && data.keyId) keyEl.value = data.keyId;
      if (badge) {
        badge.textContent = data.keyId && data.hasSecret ? 'Live Keys Configured' : 'Provision Mode';
      }
    } catch (_) {}
  }

  document.getElementById('razorpaySettingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const keyId = document.getElementById('rzpKeyIdInput').value.trim();
    const keySecret = document.getElementById('rzpKeySecretInput').value.trim();
    const res = await apiFetch('/api/admin/razorpay-settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keyId, keySecret }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || 'Could not save Razorpay settings.', true);
      return;
    }
    document.getElementById('rzpKeySecretInput').value = '';
    await loadRazorpaySettings();
    showToast('Razorpay gateway settings saved!');
  });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    });
  }
})();
