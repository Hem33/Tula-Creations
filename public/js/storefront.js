(function () {
  const state = {
    products: [],
    allProducts: [],
    filters: {
      category: 'All',
      priceRange: 'all',
      availability: 'all',
      search: '',
    },
    cart: JSON.parse(localStorage.getItem('ts_cart') || '[]'),
    shortlist: JSON.parse(localStorage.getItem('ts_shortlist') || '[]'),
    card3dMode: {},
    customerToken: localStorage.getItem('ts_customer_token') || '',
    customer: null,
    guestOrders: JSON.parse(localStorage.getItem('ts_guest_orders') || '[]'),
    paymentConfig: { dmPhone: '9898001776', upiId: 'patel.147709@okaxis', qrImageUrl: '/images/tejal-upi-qr.jpg' },
    pendingReviewPayload: null,
    activePaymentOrder: null,
  };

  const formatINR = (val) => `₹${Number(val || 0).toLocaleString('en-IN')}`;

  function showToast(msg, isError = false) {
    const box = document.getElementById('toastBox');
    box.textContent = msg;
    box.className = `fixed bottom-16 md:bottom-5 right-5 z-50 px-5 py-3 rounded-2xl shadow-xl text-sm font-medium border ${
      isError
        ? 'bg-red-900 text-white border-red-400'
        : 'bg-obsidian text-champagne border-gold/60'
    }`;
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => box.classList.add('hidden'), 3600);
  }

  // PWA Service Worker & Install Prompt
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    });
  }

  let deferredPrompt = null;
  const installBtn = document.getElementById('installPwaBtn');
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    if (installBtn) {
      installBtn.classList.remove('hidden');
      installBtn.classList.add('inline-flex');
    }
  });
  if (installBtn) {
    installBtn.addEventListener('click', async () => {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      await deferredPrompt.userChoice;
      deferredPrompt = null;
      installBtn.classList.add('hidden');
      installBtn.classList.remove('inline-flex');
    });
  }

  // Load Payment Options Metadata
  async function loadPaymentOptions() {
    try {
      const res = await fetch('/api/orders/payment-options');
      if (res.ok) state.paymentConfig = await res.json();
    } catch (_) {}
  }

  // Customer Auth & First-Login Registration
  async function initCustomerAuth() {
    if (state.customerToken) {
      try {
        const res = await fetch('/api/customers/me', {
          headers: { 'x-customer-token': state.customerToken },
        });
        if (res.ok) {
          const data = await res.json();
          state.customer = data.customer;
          applyCustomerProfile();
          return;
        }
      } catch (_) {}
      state.customerToken = '';
      localStorage.removeItem('ts_customer_token');
    }

    updateAuthHeader();
    if (!localStorage.getItem('ts_customer_prompted')) {
      localStorage.setItem('ts_customer_prompted', '1');
      setTimeout(() => openAuthModal('register'), 650);
    }
  }

  function updateAuthHeader() {
    const lbl = document.getElementById('authHeaderLabel');
    if (!lbl) return;
    if (state.customer) {
      const first = state.customer.name.split(' ')[0];
      lbl.textContent = `Hi, ${first}`;
    } else {
      lbl.textContent = 'Sign In / Register';
    }
  }

  function applyCustomerProfile() {
    updateAuthHeader();
    if (!state.customer) return;
    const fullAddr = [state.customer.address, state.customer.city, state.customer.pincode]
      .filter(Boolean)
      .join(', ');
    const chkName = document.getElementById('chkName');
    const chkPhone = document.getElementById('chkPhone');
    const chkAddr = document.getElementById('chkAddress');
    const aptName = document.getElementById('aptName');
    const aptPhone = document.getElementById('aptPhone');

    if (chkName && !chkName.value) chkName.value = state.customer.name || '';
    if (chkPhone && !chkPhone.value) chkPhone.value = state.customer.phone || '';
    if (chkAddr && !chkAddr.value) chkAddr.value = fullAddr;
    if (aptName && !aptName.value) aptName.value = state.customer.name || '';
    if (aptPhone && !aptPhone.value) aptPhone.value = state.customer.phone || '';
  }

  function openAuthModal(defaultTab = 'register') {
    const modal = document.getElementById('customerAuthModal');
    const loggedInView = document.getElementById('authLoggedInView');
    const formsView = document.getElementById('authFormsView');
    const title = document.getElementById('authModalTitle');

    if (state.customer) {
      title.textContent = 'Your Tula Shringar Profile';
      loggedInView.classList.remove('hidden');
      formsView.classList.add('hidden');
      document.getElementById('profileNameDisplay').textContent = state.customer.name;
      document.getElementById('profileContactDisplay').textContent = `${state.customer.phone} • ${state.customer.email}`;
      document.getElementById('profileAddressDisplay').textContent =
        [state.customer.address, state.customer.city, state.customer.pincode].filter(Boolean).join(', ') ||
        'No address saved';
    } else {
      title.textContent = defaultTab === 'login' ? 'Welcome Back' : 'Create Your Boutique Profile';
      loggedInView.classList.add('hidden');
      formsView.classList.remove('hidden');
      switchAuthTab(defaultTab);
    }

    modal.classList.remove('hidden');
    modal.classList.add('flex');
  }

  function closeAuthModal() {
    const modal = document.getElementById('customerAuthModal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }

  function switchAuthTab(tab) {
    const regBtn = document.getElementById('tabRegisterBtn');
    const logBtn = document.getElementById('tabLoginBtn');
    const regForm = document.getElementById('customerRegisterForm');
    const logForm = document.getElementById('customerLoginForm');

    if (tab === 'login') {
      logBtn.classList.add('bg-obsidian', 'text-white');
      regBtn.classList.remove('bg-obsidian', 'text-white');
      regForm.classList.add('hidden');
      logForm.classList.remove('hidden');
    } else {
      regBtn.classList.add('bg-obsidian', 'text-white');
      logBtn.classList.remove('bg-obsidian', 'text-white');
      logForm.classList.add('hidden');
      regForm.classList.remove('hidden');
    }
  }

  document.getElementById('openAuthModalBtn').addEventListener('click', () => openAuthModal('register'));
  document.getElementById('closeAuthModalBtn').addEventListener('click', closeAuthModal);
  document.getElementById('continueGuestBtn').addEventListener('click', closeAuthModal);
  document.getElementById('tabRegisterBtn').addEventListener('click', () => switchAuthTab('register'));
  document.getElementById('tabLoginBtn').addEventListener('click', () => switchAuthTab('login'));

  document.getElementById('customerRegisterForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('regError');
    errEl.classList.add('hidden');
    const payload = {
      name: document.getElementById('regName').value.trim(),
      phone: document.getElementById('regPhone').value.trim(),
      email: document.getElementById('regEmail').value.trim(),
      password: document.getElementById('regPassword').value,
      address: document.getElementById('regAddress').value.trim(),
      city: document.getElementById('regCity').value.trim(),
      pincode: document.getElementById('regPincode').value.trim(),
    };
    const res = await fetch('/api/customers/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      errEl.textContent = data.error || 'Registration failed.';
      errEl.classList.remove('hidden');
      return;
    }
    state.customerToken = data.token;
    state.customer = data.customer;
    localStorage.setItem('ts_customer_token', state.customerToken);
    applyCustomerProfile();
    closeAuthModal();
    showToast(`Welcome to Tula Shringar, ${state.customer.name}!`);
  });

  document.getElementById('customerLoginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('loginError');
    errEl.classList.add('hidden');
    const payload = {
      identifier: document.getElementById('loginIdentifier').value.trim(),
      password: document.getElementById('loginPassword').value,
    };
    const res = await fetch('/api/customers/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      errEl.textContent = data.error || 'Sign in failed.';
      errEl.classList.remove('hidden');
      return;
    }
    state.customerToken = data.token;
    state.customer = data.customer;
    localStorage.setItem('ts_customer_token', state.customerToken);
    applyCustomerProfile();
    closeAuthModal();
    showToast(`Welcome back, ${state.customer.name}!`);
  });

  document.getElementById('customerLogoutBtn').addEventListener('click', async () => {
    if (state.customerToken) {
      await fetch('/api/customers/logout', {
        method: 'POST',
        headers: { 'x-customer-token': state.customerToken },
      }).catch(() => {});
    }
    state.customerToken = '';
    state.customer = null;
    localStorage.removeItem('ts_customer_token');
    updateAuthHeader();
    closeAuthModal();
    showToast('Signed out.');
  });

  document.getElementById('profileMyOrdersBtn').addEventListener('click', () => {
    closeAuthModal();
    openMyOrdersModal();
  });

  // Hero 3D Model Switcher + Catalogue Vitrine Selector + Offline Fallback
  const heroViewer = document.getElementById('heroModelViewer');
  const heroTiltStage = document.getElementById('heroTiltStage');
  const heroTiltImg = document.getElementById('heroTiltImg');
  const heroCatalogSelect = document.getElementById('heroCatalogSelect');
  const heroInspectBtn = document.getElementById('heroInspectBtn');
  const heroSelectedMeta = document.getElementById('heroSelectedMeta');
  const heroInteractionHint = document.getElementById('heroInteractionHint');
  const heroBtns = document.querySelectorAll('.hero-model-btn');

  if (heroTiltStage) {
    bindTiltStage(heroTiltStage, 1.08);
  }

  function showVitrineGlb(modelUrl, product = null) {
    if (heroViewer) {
      heroViewer.classList.remove('hidden');
      heroViewer.setAttribute('src', modelUrl);
    }
    if (heroTiltStage) heroTiltStage.classList.add('hidden');
    if (heroInteractionHint) heroInteractionHint.textContent = 'Drag to Rotate • Scroll to Zoom';
    updateVitrineMeta(product);
  }

  function showVitrineTilt(product) {
    if (heroViewer) heroViewer.classList.add('hidden');
    if (heroTiltStage && heroTiltImg) {
      heroTiltImg.src = product.image_url;
      heroTiltImg.alt = product.title;
      heroTiltStage.classList.remove('hidden');
    }
    if (heroInteractionHint) heroInteractionHint.textContent = 'Move Pointer for 3D Tilt • Interactive Showcase';
    updateVitrineMeta(product);
  }

  function updateVitrineMeta(product) {
    if (!heroSelectedMeta || !heroInspectBtn) return;
    if (!product) {
      heroSelectedMeta.classList.add('hidden');
      heroInspectBtn.classList.add('hidden');
      heroInspectBtn.onclick = null;
      return;
    }
    document.getElementById('heroMetaTitle').textContent = product.title;
    document.getElementById('heroMetaSub').textContent = `${product.sku} • ${product.category} • ${product.availability_label}`;
    document.getElementById('heroMetaPrice').textContent = formatINR(product.effective_price);
    heroSelectedMeta.classList.remove('hidden');
    heroInspectBtn.classList.remove('hidden');
    heroInspectBtn.onclick = () => openProductModal(product.id);
  }

  function highlightHeroPreset(activeUrl) {
    heroBtns.forEach((b) => {
      const match = b.getAttribute('data-model') === activeUrl;
      b.classList.toggle('bg-gold', match);
      b.classList.toggle('text-obsidian', match);
      b.classList.toggle('shadow', match);
      b.classList.toggle('bg-white/10', !match);
      b.classList.toggle('text-champagne', !match);
    });
  }

  function populateHeroCatalogSelect() {
    if (!heroCatalogSelect) return;
    const prevValue = heroCatalogSelect.value;
    const catalogOpts = state.allProducts
      .map((p) => `<option value="product:${p.id}">${p.title} — ${formatINR(p.effective_price)}</option>`)
      .join('');

    heroCatalogSelect.innerHTML = `
      <optgroup label="Live Catalogue Items">
        ${catalogOpts}
      </optgroup>
      <optgroup label="Atelier Signature 3D Showcases">
        <option value="preset:/uploads/models/royal-kundan-ring.glb">Royal Kundan Ring (3D)</option>
        <option value="preset:/uploads/models/bridal-choker.glb">Bridal Polki Choker (3D)</option>
        <option value="preset:/uploads/models/kundan-bangle.glb">Meenakari Kada (3D)</option>
        <option value="preset:https://modelviewer.dev/shared-assets/models/glTF-Sample-Assets/Models/ChronographWatch/glTF-Binary/ChronographWatch.glb">Khronos Metallic Sample</option>
      </optgroup>
    `;

    if (prevValue && [...heroCatalogSelect.options].some((o) => o.value === prevValue)) {
      heroCatalogSelect.value = prevValue;
    } else {
      heroCatalogSelect.value = 'preset:/uploads/models/royal-kundan-ring.glb';
    }
  }

  if (heroCatalogSelect) {
    heroCatalogSelect.addEventListener('change', () => {
      const val = heroCatalogSelect.value;
      if (val.startsWith('product:')) {
        const pid = Number(val.split(':')[1]);
        const prod = state.allProducts.find((p) => p.id === pid);
        if (!prod) return;
        highlightHeroPreset('');
        if (prod.model_3d_url && prod.model_3d_url.trim()) {
          showVitrineGlb(prod.model_3d_url, prod);
        } else {
          showVitrineTilt(prod);
        }
      } else if (val.startsWith('preset:')) {
        const url = val.slice('preset:'.length);
        highlightHeroPreset(url);
        showVitrineGlb(url, null);
      }
    });
  }

  heroBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const modelUrl = btn.getAttribute('data-model');
      if (modelUrl) {
        highlightHeroPreset(modelUrl);
        showVitrineGlb(modelUrl, null);
        if (heroCatalogSelect) {
          heroCatalogSelect.value = `preset:${modelUrl}`;
        }
      }
    });
  });

  if (heroViewer) {
    heroViewer.addEventListener('error', () => {
      const currentSrc = heroViewer.getAttribute('src') || '';
      if (currentSrc.startsWith('http')) {
        heroViewer.setAttribute('src', '/uploads/models/royal-kundan-ring.glb');
        showToast('External Khronos sample unreachable; showing local 3D Royal Kundan Ring.', true);
      }
    });
  }

  function bindTiltStage(stageEl, zoomFactor = 1.07) {
    const inner = stageEl.querySelector('.tilt-3d-inner');
    if (!inner) return;

    stageEl.addEventListener('mousemove', (e) => {
      const rect = stageEl.getBoundingClientRect();
      const px = (e.clientX - rect.left) / rect.width;
      const py = (e.clientY - rect.top) / rect.height;
      const rotY = (px - 0.5) * 20;
      const rotX = (0.5 - py) * 20;
      const currentZoom = Number(stageEl.dataset.zoom || zoomFactor);
      inner.style.transform = `rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg) scale(${currentZoom})`;
      stageEl.style.setProperty('--sheen-x', `${(px * 100).toFixed(1)}%`);
      stageEl.style.setProperty('--sheen-y', `${(py * 100).toFixed(1)}%`);
    });

    stageEl.addEventListener('mouseleave', () => {
      const isActive = stageEl.classList.contains('is-3d-active');
      const currentZoom = Number(stageEl.dataset.zoom || 1);
      inner.style.transform = isActive ? '' : `rotateX(0deg) rotateY(0deg) scale(${currentZoom})`;
    });
  }

  async function loadProducts() {
    const params = new URLSearchParams();
    if (state.filters.category !== 'All') params.set('category', state.filters.category);
    if (state.filters.availability !== 'all') params.set('availability', state.filters.availability);
    if (state.filters.search.trim()) params.set('search', state.filters.search.trim());
    if (state.filters.priceRange !== 'all') {
      const [minP, maxP] = state.filters.priceRange.split('-');
      params.set('minPrice', minP);
      params.set('maxPrice', maxP);
    }

    const res = await fetch(`/api/products?${params.toString()}`);
    state.products = await res.json();

    if (!params.toString()) {
      state.allProducts = state.products;
    } else {
      const allRes = await fetch('/api/products');
      state.allProducts = await allRes.json();
    }

    populateHeroCatalogSelect();
    renderCatalog();
    renderAppointmentPicker();
    syncCartWithLiveStock();
  }

  function getStockBadge(p) {
    if (p.stock <= 0) {
      if (p.made_to_order) {
        return `<span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-champagne text-obsidian border border-gold/60">Made to Order</span>`;
      }
      return `<span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-stone-200 text-stone-700 border border-stone-300">Out of Stock</span>`;
    }
    if (p.stock <= 2) {
      return `<span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-gold text-obsidian shadow-sm">Only ${p.stock} Left</span>`;
    }
    return `<span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-950/90 text-emerald-50 border border-emerald-700/40">In Stock (${p.stock})</span>`;
  }

  function renderCatalog() {
    const grid = document.getElementById('productGrid');
    const countBadge = document.getElementById('catalogCount');
    countBadge.textContent = `${state.products.length} Piece${state.products.length === 1 ? '' : 's'} Shown`;

    if (state.products.length === 0) {
      grid.innerHTML = `
        <div class="col-span-full bg-white rounded-3xl border border-gold/30 p-12 text-center">
          <p class="font-serif text-2xl text-obsidian font-bold">No matching jewelry found</p>
          <p class="text-sm text-charcoal/70 mt-2">Try resetting your category, price, or availability filters.</p>
        </div>
      `;
      return;
    }

    grid.innerHTML = state.products
      .map((p) => {
        const is3D = !!state.card3dMode[p.id];
        const hasGlb = Boolean(p.model_3d_url && p.model_3d_url.trim());
        const isShortlisted = state.shortlist.some((s) => s.id === p.id);
        const canBuy = p.purchasable;

        const mediaHtml =
          is3D && hasGlb
            ? `
            <div class="w-full h-full obsidian-vitrine relative">
              <model-viewer
                src="${p.model_3d_url}"
                alt="${p.title} 3D"
                auto-rotate
                camera-controls
                shadow-intensity="1"
                environment-image="neutral"
                exposure="1.22"
                class="w-full h-full"
              ></model-viewer>
            </div>`
            : `
            <div class="tilt-3d-stage w-full h-full bg-ivory ${is3D ? 'is-3d-active' : ''}" data-zoom="${is3D ? '1.12' : '1.06'}">
              <div class="tilt-3d-inner">
                <img src="${p.image_url}" alt="${p.title}" loading="lazy" />
              </div>
              <div class="tilt-3d-sheen"></div>
            </div>`;

        return `
        <article class="group bg-white rounded-3xl border border-gold/30 shadow-sm hover:shadow-xl transition overflow-hidden flex flex-col">
          <div class="relative h-72 bg-ivory overflow-hidden">
            ${mediaHtml}
            <div class="absolute top-3 left-3 flex flex-wrap gap-1.5 pointer-events-none">
              ${getStockBadge(p)}
            </div>
            <button
              type="button"
              data-toggle-3d="${p.id}"
              class="absolute top-3 right-3 px-3 py-1.5 rounded-full text-xs font-bold shadow-md transition ${
                is3D
                  ? 'bg-obsidian text-gold border border-gold'
                  : 'bg-white/95 text-charcoal hover:bg-obsidian hover:text-white border border-gold/50'
              }"
            >
              ${is3D ? '2D Photo' : hasGlb ? 'View in 3D' : '3D Tilt View'}
            </button>
            ${
              is3D && !hasGlb
                ? `<span class="absolute bottom-3 left-3 px-2.5 py-1 rounded-full bg-obsidian/85 text-gold text-[10px] font-semibold">Interactive 3D Perspective</span>`
                : ''
            }
          </div>

          <div class="p-5 flex-1 flex flex-col justify-between space-y-4">
            <div>
              <div class="flex items-center justify-between text-[11px] uppercase tracking-wider text-charcoal/60 font-semibold">
                <span>${p.category}</span>
                <span>${p.sku}</span>
              </div>
              <h3 class="font-serif text-xl font-bold text-obsidian mt-1 group-hover:text-gold transition cursor-pointer" data-open-detail="${p.id}">
                ${p.title}
              </h3>
              <p class="text-xs text-charcoal/70 mt-1 line-clamp-2">${p.material}${p.weight_grams ? ` &bull; ${p.weight_grams}g` : ''}</p>
            </div>

            <div class="space-y-3 pt-2 border-t border-ivory">
              <div class="flex items-baseline justify-between">
                <div class="flex items-baseline gap-2">
                  <span class="text-xl font-bold text-obsidian">${formatINR(p.effective_price)}</span>
                  ${
                    p.discounted_price
                      ? `<span class="text-xs line-through text-charcoal/45">${formatINR(p.price)}</span>`
                      : ''
                  }
                </div>
                <button
                  type="button"
                  data-shortlist="${p.id}"
                  class="text-xs font-semibold ${
                    isShortlisted ? 'text-emeraldDeep underline' : 'text-charcoal/65 hover:text-obsidian'
                  }"
                >
                  ${isShortlisted ? '✓ Shortlisted' : '+ Home Visit'}
                </button>
              </div>

              <div class="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  data-open-detail="${p.id}"
                  class="py-2.5 px-3 rounded-full border border-obsidian/25 text-obsidian hover:bg-champagne/40 text-xs font-bold transition"
                >
                  Inspect Details
                </button>
                <button
                  type="button"
                  data-add-cart="${p.id}"
                  ${canBuy ? '' : 'disabled'}
                  class="py-2.5 px-3 rounded-full text-xs font-bold transition ${
                    canBuy
                      ? 'bg-obsidian hover:bg-obsidian-soft text-white shadow-sm'
                      : 'bg-gray-200 text-gray-500 cursor-not-allowed'
                  }"
                >
                  ${canBuy ? 'Add to Bag' : 'Out of Stock'}
                </button>
              </div>
            </div>
          </div>
        </article>`;
      })
      .join('');

    grid.querySelectorAll('.tilt-3d-stage').forEach((el) => bindTiltStage(el, Number(el.dataset.zoom || 1.07)));

    grid.querySelectorAll('[data-toggle-3d]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.getAttribute('data-toggle-3d'));
        state.card3dMode[id] = !state.card3dMode[id];
        renderCatalog();
      });
    });

    grid.querySelectorAll('[data-open-detail]').forEach((btn) => {
      btn.addEventListener('click', () => openProductModal(Number(btn.getAttribute('data-open-detail'))));
    });

    grid.querySelectorAll('[data-add-cart]').forEach((btn) => {
      btn.addEventListener('click', () => addToCart(Number(btn.getAttribute('data-add-cart'))));
    });

    grid.querySelectorAll('[data-shortlist]').forEach((btn) => {
      btn.addEventListener('click', () => toggleShortlist(Number(btn.getAttribute('data-shortlist'))));
    });
  }

  function openProductModal(productId) {
    const p = state.allProducts.find((item) => item.id === productId) || state.products.find((item) => item.id === productId);
    if (!p) return;

    const modal = document.getElementById('productModal');
    const body = document.getElementById('productModalBody');
    const hasGlb = Boolean(p.model_3d_url && p.model_3d_url.trim());
    let modalMode = hasGlb ? '3d' : 'photo';

    function renderModalContent() {
      const savings = p.discounted_price ? Number(p.price) - Number(p.discounted_price) : 0;
      const viewerMarkup =
        modalMode === '3d' && hasGlb
          ? `<div class="h-80 md:h-[460px] obsidian-vitrine rounded-2xl overflow-hidden border border-gold/40">
               <model-viewer
                 src="${p.model_3d_url}"
                 alt="${p.title}"
                 auto-rotate
                 camera-controls
                 shadow-intensity="1.15"
                 environment-image="neutral"
                 exposure="1.25"
                 class="w-full h-full"
               ></model-viewer>
             </div>`
          : `<div id="modalTiltStage" data-zoom="1.08" class="tilt-3d-stage ${
               modalMode === '3d' ? 'is-3d-active' : ''
             } h-80 md:h-[460px] rounded-2xl bg-ivory border border-gold/30">
               <div class="tilt-3d-inner">
                 <img src="${p.image_url}" alt="${p.title}" />
               </div>
               <div class="tilt-3d-sheen"></div>
             </div>`;

      body.innerHTML = `
        <div class="p-6 bg-ivory/70 flex flex-col justify-between gap-4">
          ${viewerMarkup}
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="inline-flex rounded-full bg-white p-1 border border-gold/40 shadow-sm">
              <button type="button" id="modalPhotoBtn" class="px-3.5 py-1.5 rounded-full text-xs font-bold transition ${
                modalMode === 'photo' ? 'bg-obsidian text-white' : 'text-charcoal'
              }">
                Photo &amp; Tilt
              </button>
              <button type="button" id="modal3dBtn" class="px-3.5 py-1.5 rounded-full text-xs font-bold transition ${
                modalMode === '3d' ? 'bg-obsidian text-white' : 'text-charcoal'
              }">
                ${hasGlb ? 'View in 3D (.glb)' : '3D Perspective Showcase'}
              </button>
            </div>

            ${
              modalMode === 'photo' || !hasGlb
                ? `<div class="flex items-center gap-2 text-xs text-charcoal/75">
                     <span>Zoom</span>
                     <input id="modalZoomSlider" type="range" min="1" max="1.65" step="0.05" value="1.08" class="accent-obsidian w-24" />
                   </div>`
                : `<span class="text-[11px] text-charcoal/65">Drag to rotate &bull; Scroll to zoom</span>`
            }
          </div>
        </div>

        <div class="p-6 sm:p-8 flex flex-col justify-between space-y-6">
          <div class="space-y-4">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs uppercase tracking-[0.2em] text-gold font-bold">${p.category} &bull; ${p.sku}</span>
              ${getStockBadge(p)}
            </div>
            <h3 class="font-serif text-2xl sm:text-3xl font-bold text-obsidian">${p.title}</h3>
            <p class="text-sm text-charcoal/80 leading-relaxed">${p.description}</p>

            <div class="rounded-2xl bg-ivory p-4 border border-gold/30 space-y-2 text-sm">
              <div class="flex justify-between">
                <span class="text-charcoal/70">Material &amp; Purity</span>
                <span class="font-semibold text-right">${p.material}</span>
              </div>
              ${
                p.weight_grams
                  ? `<div class="flex justify-between">
                       <span class="text-charcoal/70">Gross Weight</span>
                       <span class="font-semibold">${p.weight_grams} grams</span>
                     </div>`
                  : ''
              }
              <div class="flex justify-between">
                <span class="text-charcoal/70">Studio Stock</span>
                <span class="font-semibold">${p.availability_label}</span>
              </div>
            </div>

            <div class="pt-2">
              <div class="flex items-baseline gap-3">
                <span class="text-3xl font-bold text-obsidian">${formatINR(p.effective_price)}</span>
                ${p.discounted_price ? `<span class="text-base line-through text-charcoal/45">${formatINR(p.price)}</span>` : ''}
                ${savings > 0 ? `<span class="text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-900">Save ${formatINR(savings)}</span>` : ''}
              </div>
              <p class="text-xs text-charcoal/60 mt-1">Inclusive of handcrafted Tula Shringar velvet presentation box.</p>
            </div>
          </div>

          <div class="flex flex-col sm:flex-row gap-3 pt-4 border-t border-ivory">
            <button
              type="button"
              id="modalAddCartBtn"
              ${p.purchasable ? '' : 'disabled'}
              class="flex-1 py-3 px-5 rounded-full font-bold text-sm transition ${
                p.purchasable
                  ? 'bg-obsidian hover:bg-obsidian-soft text-white shadow-md'
                  : 'bg-gray-200 text-gray-500 cursor-not-allowed'
              }"
            >
              ${p.purchasable ? 'Add to Shopping Bag' : 'Out of Stock'}
            </button>
            <button
              type="button"
              id="modalShortlistBtn"
              class="py-3 px-5 rounded-full border border-gold bg-champagne/60 hover:bg-gold/25 text-obsidian font-bold text-sm transition"
            >
              Book Studio Preview
            </button>
          </div>
        </div>
      `;

      const stage = document.getElementById('modalTiltStage');
      if (stage) {
        bindTiltStage(stage, 1.08);
        const slider = document.getElementById('modalZoomSlider');
        if (slider) {
          slider.addEventListener('input', () => {
            stage.dataset.zoom = slider.value;
            const inner = stage.querySelector('.tilt-3d-inner');
            if (inner) inner.style.transform = `scale(${slider.value})`;
          });
        }
      }

      document.getElementById('modalPhotoBtn').addEventListener('click', () => {
        modalMode = 'photo';
        renderModalContent();
      });
      document.getElementById('modal3dBtn').addEventListener('click', () => {
        modalMode = '3d';
        renderModalContent();
      });
      document.getElementById('modalAddCartBtn').addEventListener('click', () => {
        addToCart(p.id);
        modal.classList.add('hidden');
        modal.classList.remove('flex');
      });
      document.getElementById('modalShortlistBtn').addEventListener('click', () => {
        toggleShortlist(p.id, true);
        modal.classList.add('hidden');
        modal.classList.remove('flex');
        document.getElementById('appointment').scrollIntoView({ behavior: 'smooth' });
      });
    }

    renderModalContent();
    modal.classList.remove('hidden');
    modal.classList.add('flex');
  }

  document.getElementById('closeProductModal').addEventListener('click', () => {
    const modal = document.getElementById('productModal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  });

  // Cart & Pre-Order Review Logic
  function saveCart() {
    localStorage.setItem('ts_cart', JSON.stringify(state.cart));
    renderCart();
  }

  function syncCartWithLiveStock() {
    if (!state.allProducts.length) return;
    let changed = false;
    state.cart = state.cart.filter((item) => {
      const live = state.allProducts.find((p) => p.id === item.id);
      if (!live || !live.purchasable) {
        changed = true;
        return false;
      }
      if (!live.made_to_order && item.quantity > live.stock) {
        item.quantity = live.stock;
        changed = true;
      }
      return true;
    });
    if (changed) saveCart();
    else renderCart();
  }

  function addToCart(productId) {
    const p = state.allProducts.find((x) => x.id === productId) || state.products.find((x) => x.id === productId);
    if (!p || !p.purchasable) {
      showToast('This piece is currently Out of Stock.', true);
      return;
    }

    const existing = state.cart.find((c) => c.id === productId);
    if (existing) {
      if (!p.made_to_order && existing.quantity >= p.stock) {
        showToast(`Only ${p.stock} available in studio stock.`, true);
        return;
      }
      existing.quantity += 1;
    } else {
      state.cart.push({
        id: p.id,
        sku: p.sku,
        title: p.title,
        price: p.effective_price,
        image_url: p.image_url,
        quantity: 1,
      });
    }

    saveCart();
    openCartDrawer();
    showToast(`${p.title} added to your bag.`);
  }

  function renderCart() {
    const badge = document.getElementById('cartBadge');
    const mobileBadge = document.getElementById('mobileCartBadge');
    const list = document.getElementById('cartItemsList');
    const form = document.getElementById('onlineCheckoutForm');
    const reviewBox = document.getElementById('orderReviewBox');
    const totalLabel = document.getElementById('checkoutTotalLabel');

    const totalQty = state.cart.reduce((sum, i) => sum + i.quantity, 0);
    const totalAmt = state.cart.reduce((sum, i) => sum + i.price * i.quantity, 0);
    badge.textContent = totalQty;
    if (mobileBadge) mobileBadge.textContent = totalQty;
    totalLabel.textContent = formatINR(totalAmt);

    if (state.cart.length === 0) {
      list.innerHTML = `
        <div class="text-center py-10 space-y-2">
          <p class="font-serif text-lg text-charcoal/80">Your jewelry bag is empty</p>
          <p class="text-xs text-charcoal/60">Explore our 3D collection to add heirloom pieces.</p>
        </div>
      `;
      form.classList.add('hidden');
      reviewBox.classList.add('hidden');
      return;
    }

    if (!state.pendingReviewPayload && !state.activePaymentOrder) {
      form.classList.remove('hidden');
      reviewBox.classList.add('hidden');
    }

    list.innerHTML = state.cart
      .map(
        (item) => `
      <div class="flex gap-3 p-3 rounded-2xl bg-ivory border border-gold/30 items-center">
        <img src="${item.image_url}" alt="${item.title}" class="w-16 h-16 rounded-xl object-cover border border-gold/30" />
        <div class="flex-1 min-w-0">
          <p class="font-serif font-bold text-sm text-obsidian truncate">${item.title}</p>
          <p class="text-[11px] text-charcoal/60">${item.sku} &bull; ${formatINR(item.price)}</p>
          <div class="flex items-center gap-2 mt-2">
            <button type="button" data-qty-dec="${item.id}" class="w-6 h-6 rounded-full bg-white border border-gold/50 text-xs font-bold">-</button>
            <span class="text-xs font-bold">${item.quantity}</span>
            <button type="button" data-qty-inc="${item.id}" class="w-6 h-6 rounded-full bg-white border border-gold/50 text-xs font-bold">+</button>
            <button type="button" data-remove-cart="${item.id}" class="ml-auto text-[11px] text-red-700 hover:underline">Delete</button>
          </div>
        </div>
      </div>`
      )
      .join('');

    list.querySelectorAll('[data-qty-dec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.pendingReviewPayload = null;
        const id = Number(btn.getAttribute('data-qty-dec'));
        const item = state.cart.find((c) => c.id === id);
        if (!item) return;
        if (item.quantity > 1) item.quantity -= 1;
        else state.cart = state.cart.filter((c) => c.id !== id);
        saveCart();
      });
    });

    list.querySelectorAll('[data-qty-inc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.pendingReviewPayload = null;
        const id = Number(btn.getAttribute('data-qty-inc'));
        const item = state.cart.find((c) => c.id === id);
        const live = state.allProducts.find((p) => p.id === id);
        if (!item) return;
        if (live && !live.made_to_order && item.quantity >= live.stock) {
          showToast(`Only ${live.stock} left in stock.`, true);
          return;
        }
        item.quantity += 1;
        saveCart();
      });
    });

    list.querySelectorAll('[data-remove-cart]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.pendingReviewPayload = null;
        const id = Number(btn.getAttribute('data-remove-cart'));
        state.cart = state.cart.filter((c) => c.id !== id);
        saveCart();
      });
    });
  }

  document.getElementById('clearCartBtn').addEventListener('click', () => {
    state.cart = [];
    state.pendingReviewPayload = null;
    saveCart();
    showToast('Shopping bag cleared.');
  });

  function openCartDrawer() {
    const drawer = document.getElementById('cartDrawerBackdrop');
    document.getElementById('orderConfirmationBox').classList.add('hidden');
    if (!state.activePaymentOrder) {
      document.getElementById('orderPaymentStepBox').classList.add('hidden');
    }
    applyCustomerProfile();
    drawer.classList.remove('hidden');
    drawer.classList.add('flex');
  }

  function closeCartDrawer() {
    const drawer = document.getElementById('cartDrawerBackdrop');
    drawer.classList.add('hidden');
    drawer.classList.remove('flex');
  }

  document.getElementById('openCartBtn').addEventListener('click', openCartDrawer);
  const mobileBagBtn = document.getElementById('mobileBagBtn');
  if (mobileBagBtn) mobileBagBtn.addEventListener('click', openCartDrawer);
  document.getElementById('closeCartBtn').addEventListener('click', closeCartDrawer);

  // Step 1 of Checkout: Enter Review Mode (Modify / Delete / Proceed to Payment)
  document.getElementById('onlineCheckoutForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const errBox = document.getElementById('checkoutError');
    errBox.classList.add('hidden');

    const selectedPayment =
      document.querySelector('input[name="chkPaymentMethod"]:checked')?.value || 'UPI QR Scan';

    state.pendingReviewPayload = {
      customer_name: document.getElementById('chkName').value.trim(),
      customer_phone: document.getElementById('chkPhone').value.trim(),
      shipping_address: document.getElementById('chkAddress').value.trim(),
      payment_method: selectedPayment,
      items: state.cart.map((c) => ({ product_id: c.id, quantity: c.quantity })),
    };

    renderOrderReview();
  });

  function renderOrderReview() {
    const p = state.pendingReviewPayload;
    if (!p) return;
    const form = document.getElementById('onlineCheckoutForm');
    const reviewBox = document.getElementById('orderReviewBox');
    const totalAmt = state.cart.reduce((sum, i) => sum + i.price * i.quantity, 0);

    form.classList.add('hidden');
    reviewBox.classList.remove('hidden');
    reviewBox.innerHTML = `
      <div class="rounded-2xl bg-ivory border border-gold/40 p-4 space-y-3 text-xs">
        <div class="flex items-center justify-between border-b border-gold/25 pb-2">
          <h4 class="font-serif text-base font-bold text-obsidian">Review Before Payment</h4>
          <span class="font-bold text-obsidian">${formatINR(totalAmt)}</span>
        </div>
        <div class="space-y-1 text-charcoal/80">
          <p><strong>Customer:</strong> ${p.customer_name} (${p.customer_phone})</p>
          <p><strong>Address:</strong> ${p.shipping_address}</p>
          <p><strong>Payment Method:</strong> ${p.payment_method}</p>
        </div>
        <div class="space-y-1 pt-2 border-t border-gold/20">
          ${state.cart
            .map((i) => `<div class="flex justify-between"><span>${i.title} x${i.quantity}</span><strong>${formatINR(i.price * i.quantity)}</strong></div>`)
            .join('')}
        </div>
      </div>

      <div id="reviewError" class="hidden text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5"></div>

      <div class="grid grid-cols-2 gap-2">
        <button id="modifyReviewBtn" type="button" class="py-2.5 px-3 rounded-full border border-obsidian/30 text-obsidian text-xs font-bold hover:bg-champagne/40">
          Modify Order
        </button>
        <button id="deleteDraftBtn" type="button" class="py-2.5 px-3 rounded-full border border-red-300 text-red-700 text-xs font-bold hover:bg-red-50">
          Delete Draft
        </button>
      </div>

      <button id="proceedPaymentBtn" type="button" class="w-full py-3 rounded-full bg-obsidian hover:bg-obsidian-soft text-white font-bold text-sm shadow-md transition">
        Proceed to Payment (${formatINR(totalAmt)})
      </button>
      <p class="text-[11px] text-center text-charcoal/60">Your order will be confirmed only after completing payment.</p>
    `;

    document.getElementById('modifyReviewBtn').addEventListener('click', () => {
      state.pendingReviewPayload = null;
      reviewBox.classList.add('hidden');
      form.classList.remove('hidden');
    });

    document.getElementById('deleteDraftBtn').addEventListener('click', () => {
      state.cart = [];
      state.pendingReviewPayload = null;
      saveCart();
      showToast('Order draft deleted.');
    });

    document.getElementById('proceedPaymentBtn').addEventListener('click', createOrderAndGoToPayment);
  }

  function rememberGuestOrder(order) {
    if (!order) return;
    const filtered = state.guestOrders.filter((o) => o.id !== order.id);
    filtered.unshift({ id: order.id, order_number: order.order_number, customer_phone: order.customer_phone });
    state.guestOrders = filtered.slice(0, 20);
    localStorage.setItem('ts_guest_orders', JSON.stringify(state.guestOrders));
  }

  async function createOrderAndGoToPayment() {
    const payload = { ...state.pendingReviewPayload };
    const errEl = document.getElementById('reviewError');
    errEl.classList.add('hidden');

    const headers = { 'Content-Type': 'application/json' };
    if (state.customerToken) headers['x-customer-token'] = state.customerToken;

    const res = await fetch('/api/orders/online', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      errEl.textContent = data.error || 'Could not initiate order.';
      errEl.classList.remove('hidden');
      await loadProducts();
      return;
    }

    rememberGuestOrder(data.order);
    state.cart = [];
    state.pendingReviewPayload = null;
    saveCart();
    await loadProducts();

    document.getElementById('orderReviewBox').classList.add('hidden');
    document.getElementById('onlineCheckoutForm').classList.add('hidden');
    showPaymentStep(data.order, data.paymentInstructions);
  }

  function showPaymentStep(order, instructions) {
    const cfg = instructions || {
      dmPhone: state.paymentConfig.dmPhone || '9898001776',
      upiId: state.paymentConfig.upiId || 'patel.147709@okaxis',
      qrImageUrl: state.paymentConfig.qrImageUrl || '/images/tejal-upi-qr.jpg',
      whatsappUrl: `https://wa.me/919898001776?text=${encodeURIComponent(
        `Namaste Tejal ji! I want to pay for Order ${order.order_number} (Total: ₹${Number(order.total_amount).toLocaleString('en-IN')}).`
      )}`,
      upiDeepLink: `upi://pay?pa=${encodeURIComponent('patel.147709@okaxis')}&pn=${encodeURIComponent('Tejal Patel')}&am=${Number(order.total_amount).toFixed(2)}&cu=INR&tn=${encodeURIComponent(order.order_number)}`,
    };

    state.activePaymentOrder = order;
    let activeMethod = order.payment_method;
    const payBox = document.getElementById('orderPaymentStepBox');

    function renderPayStep() {
      const isQr = activeMethod === 'UPI QR Scan';
      payBox.innerHTML = `
        <div class="rounded-2xl bg-ivory border-2 border-gold/60 p-4 space-y-3 text-xs">
          <div class="flex items-center justify-between border-b border-gold/30 pb-2">
            <div>
              <span class="text-[10px] uppercase tracking-wider text-amber-800 font-bold block">Pending Payment</span>
              <span class="font-mono text-sm font-bold text-obsidian">${order.order_number}</span>
            </div>
            <span class="font-serif text-lg font-bold text-obsidian">${formatINR(order.total_amount)}</span>
          </div>

          <p class="text-charcoal/80">
            Complete your payment using either option below, then confirm your order.
          </p>

          <div class="grid grid-cols-2 gap-1.5 p-1 rounded-full bg-white border border-gold/40">
            <button type="button" id="paySwitchQrBtn" class="py-1.5 rounded-full text-[11px] font-bold transition ${
              isQr ? 'bg-obsidian text-white' : 'text-charcoal'
            }">
              Scan UPI QR
            </button>
            <button type="button" id="paySwitchDmBtn" class="py-1.5 rounded-full text-[11px] font-bold transition ${
              !isQr ? 'bg-obsidian text-white' : 'text-charcoal'
            }">
              DM 9898001776
            </button>
          </div>

          ${
            isQr
              ? `
              <div class="bg-white rounded-2xl border border-gold/40 p-3 text-center space-y-2.5">
                <img src="${cfg.qrImageUrl}" alt="Tejal Patel UPI QR Code" class="w-52 mx-auto rounded-xl border border-gold/30 shadow-sm" />
                <div class="flex items-center justify-center gap-2">
                  <span class="font-mono font-bold text-obsidian">${cfg.upiId}</span>
                  <button type="button" id="copyUpiBtn" class="px-2 py-0.5 rounded-full bg-champagne text-[10px] font-bold text-obsidian">Copy UPI</button>
                </div>
                <a href="${cfg.upiDeepLink}" class="inline-block w-full py-2 rounded-full border border-obsidian/30 text-obsidian font-bold hover:bg-champagne/40 transition">
                  Open Any UPI App (Mobile)
                </a>
                <div class="text-left pt-1">
                  <label class="block font-semibold text-charcoal/80 mb-1">UPI Transaction / UTR Reference No. *</label>
                  <input id="payRefInput" type="text" required placeholder="e.g. 432918273645" class="w-full px-3 py-2 rounded-xl border border-gold/50 text-xs" />
                </div>
              </div>`
              : `
              <div class="bg-white rounded-2xl border border-gold/40 p-4 space-y-3">
                <div class="text-center space-y-1">
                  <p class="text-[11px] uppercase tracking-wider text-charcoal/60 font-semibold">DM Tejal Patel for Payment</p>
                  <p class="font-serif text-2xl font-bold text-obsidian">${cfg.dmPhone}</p>
                </div>
                <a href="${cfg.whatsappUrl}" target="_blank" rel="noopener" class="inline-flex items-center justify-center w-full py-2.5 rounded-full bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs shadow transition">
                  DM on WhatsApp (9898001776) for Payment
                </a>
                <a href="tel:${cfg.dmPhone}" class="inline-flex items-center justify-center w-full py-2 rounded-full border border-obsidian/30 text-obsidian font-bold text-xs hover:bg-champagne/40 transition">
                  Call / SMS ${cfg.dmPhone}
                </a>
                <div class="text-left">
                  <label class="block font-semibold text-charcoal/80 mb-1">Payment / DM Note (Optional)</label>
                  <input id="payRefInput" type="text" placeholder="e.g. Paid via WhatsApp DM / Ref #" class="w-full px-3 py-2 rounded-xl border border-gold/50 text-xs" />
                </div>
              </div>`
          }

          <div id="paymentStepError" class="hidden text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2"></div>

          <button id="confirmAfterPaymentBtn" type="button" class="w-full py-3 rounded-full bg-obsidian hover:bg-obsidian-soft text-white font-bold text-xs shadow-md transition">
            I Have Completed Payment &mdash; Confirm Order
          </button>

          <button id="payLaterBtn" type="button" class="w-full py-2 rounded-full border border-gold/60 text-charcoal font-semibold text-[11px] hover:bg-champagne/40 transition">
            Pay Later (Keep Pending in My Orders)
          </button>
        </div>
      `;

      document.getElementById('paySwitchQrBtn').addEventListener('click', () => {
        activeMethod = 'UPI QR Scan';
        renderPayStep();
      });
      document.getElementById('paySwitchDmBtn').addEventListener('click', () => {
        activeMethod = 'DM on 9898001776';
        renderPayStep();
      });

      const copyBtn = document.getElementById('copyUpiBtn');
      if (copyBtn) {
        copyBtn.addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(cfg.upiId);
            showToast(`Copied UPI ID: ${cfg.upiId}`);
          } catch (_) {
            showToast(`UPI ID: ${cfg.upiId}`);
          }
        });
      }

      document.getElementById('payLaterBtn').addEventListener('click', () => {
        state.activePaymentOrder = null;
        payBox.classList.add('hidden');
        closeCartDrawer();
        openMyOrdersModal();
        showToast(`Order ${order.order_number} saved as Pending. Pay anytime from My Orders.`);
      });

      document.getElementById('confirmAfterPaymentBtn').addEventListener('click', async () => {
        const errEl = document.getElementById('paymentStepError');
        errEl.classList.add('hidden');
        const refVal = document.getElementById('payRefInput')?.value.trim() || '';
        if (activeMethod === 'UPI QR Scan' && !refVal) {
          errEl.textContent = 'Please enter your UPI Transaction / UTR Reference ID after scanning the QR code.';
          errEl.classList.remove('hidden');
          return;
        }

        const headers = {
          'Content-Type': 'application/json',
          'x-order-phone': order.customer_phone,
        };
        if (state.customerToken) headers['x-customer-token'] = state.customerToken;

        const res = await fetch(`/api/orders/online/${order.id}/confirm`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            customer_phone: order.customer_phone,
            payment_confirmed: true,
            payment_method: activeMethod,
            payment_reference: refVal,
          }),
        });
        const confirmedData = await res.json();
        if (!res.ok) {
          errEl.textContent = confirmedData.error || 'Could not confirm order.';
          errEl.classList.remove('hidden');
          return;
        }

        state.activePaymentOrder = null;
        payBox.classList.add('hidden');
        finishOrderSuccess(confirmedData);
      });
    }

    payBox.classList.remove('hidden');
    renderPayStep();
  }

  async function finishOrderSuccess(data) {
    state.cart = [];
    state.pendingReviewPayload = null;
    state.activePaymentOrder = null;
    saveCart();
    await loadProducts();

    document.getElementById('orderReviewBox').classList.add('hidden');
    document.getElementById('orderPaymentStepBox').classList.add('hidden');
    const confirmBox = document.getElementById('orderConfirmationBox');
    const ord = data.order;
    confirmBox.innerHTML = `
      <div class="p-5 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-3">
        <div class="flex items-center justify-between">
          <span class="text-xs font-bold uppercase tracking-wider text-emerald-800">${ord.status} (${ord.payment_status})</span>
          <span class="font-mono text-xs font-bold bg-white px-2.5 py-1 rounded-full border border-emerald-300">${ord.order_number}</span>
        </div>
        <h4 class="font-serif text-xl font-bold text-charcoal">Order Confirmed, ${ord.customer_name}!</h4>
        <p class="text-xs text-charcoal/80">
          Total: <strong>${formatINR(ord.total_amount)}</strong> via <strong>${ord.payment_method}</strong>.
          ${ord.razorpay_payment_id ? `<br/>Ref: <code class="font-mono">${ord.razorpay_payment_id}</code>` : ''}
        </p>
        ${
          data.whatsappUrl
            ? `<a href="${data.whatsappUrl}" target="_blank" rel="noopener" class="inline-flex items-center justify-center gap-2 w-full py-2.5 rounded-full bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs shadow transition">
                 Send Order Confirmation on WhatsApp (9898001776)
               </a>`
            : ''
        }
        <button id="afterOrderManageBtn" type="button" class="w-full py-2.5 rounded-full border border-obsidian/30 bg-white text-obsidian font-bold text-xs hover:bg-champagne/40 transition">
          View My Orders
        </button>
      </div>
    `;
    confirmBox.classList.remove('hidden');
    document.getElementById('afterOrderManageBtn').addEventListener('click', () => {
      closeCartDrawer();
      openMyOrdersModal();
    });
  }

  // My Orders Modal (Modify, Delete & Confirm Pending Orders)
  async function openMyOrdersModal() {
    const modal = document.getElementById('myOrdersModal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    await loadMyOrders();
  }

  function closeMyOrdersModal() {
    const modal = document.getElementById('myOrdersModal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }

  document.getElementById('navMyOrdersBtn').addEventListener('click', openMyOrdersModal);
  const mobileOrdersBtn = document.getElementById('mobileOrdersBtn');
  if (mobileOrdersBtn) mobileOrdersBtn.addEventListener('click', openMyOrdersModal);
  document.getElementById('closeMyOrdersBtn').addEventListener('click', closeMyOrdersModal);

  async function loadMyOrders(extraLookupOrder = null) {
    let orders = [];
    if (state.customerToken) {
      const res = await fetch('/api/customers/orders', {
        headers: { 'x-customer-token': state.customerToken },
      });
      if (res.ok) orders = await res.json();
    }

    // Also include guest orders tracked locally
    for (const g of state.guestOrders) {
      if (orders.some((o) => o.id === g.id)) continue;
      const res = await fetch(
        `/api/orders/online/lookup?order_number=${encodeURIComponent(g.order_number)}&phone=${encodeURIComponent(g.customer_phone)}`
      );
      if (res.ok) {
        const d = await res.json();
        orders.push(d.order);
      }
    }

    if (extraLookupOrder && !orders.some((o) => o.id === extraLookupOrder.id)) {
      orders.unshift(extraLookupOrder);
    }

    renderMyOrdersList(orders);
  }

  document.getElementById('guestOrderLookupForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const orderNum = document.getElementById('lookupOrderNum').value.trim();
    const phone = document.getElementById('lookupOrderPhone').value.trim();
    const res = await fetch(
      `/api/orders/online/lookup?order_number=${encodeURIComponent(orderNum)}&phone=${encodeURIComponent(phone)}`
    );
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || 'Order not found.', true);
      return;
    }
    rememberGuestOrder(data.order);
    await loadMyOrders(data.order);
  });

  function renderMyOrdersList(orders) {
    const box = document.getElementById('myOrdersList');
    if (!orders.length) {
      box.innerHTML = `<p class="text-sm text-charcoal/60 text-center py-8 italic">No orders found yet. Place an order or search by Order ID &amp; Phone above.</p>`;
      return;
    }

    box.innerHTML = orders
      .map((o) => {
        const isPending = o.status === 'Pending' && o.payment_status !== 'Paid';
        return `
        <div class="rounded-2xl border border-gold/40 bg-ivory/60 p-4 space-y-3" data-order-card="${o.id}">
          <div class="flex flex-wrap items-center justify-between gap-2 border-b border-gold/25 pb-2">
            <div>
              <span class="font-mono text-sm font-bold text-obsidian">${o.order_number}</span>
              <span class="ml-2 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                o.status === 'Pending'
                  ? 'bg-amber-100 text-amber-900'
                  : 'bg-emerald-100 text-emerald-900'
              }">${o.status}</span>
              <span class="ml-1 text-[11px] text-charcoal/65">(${o.payment_method} &bull; ${o.payment_status})</span>
            </div>
            <span class="font-serif text-lg font-bold text-obsidian">${formatINR(o.total_amount)}</span>
          </div>

          <div class="text-xs text-charcoal/80 space-y-1">
            <p><strong>Delivery:</strong> ${o.customer_name} (${o.customer_phone}) &mdash; ${o.shipping_address}</p>
            <p><strong>Items:</strong> ${o.items.map((i) => `${i.title} x${i.quantity} (${formatINR(i.line_total)})`).join(', ')}</p>
          </div>

          ${
            isPending
              ? `
              <div class="flex flex-wrap gap-2 pt-2">
                <button type="button" data-ord-edit-toggle="${o.id}" class="px-4 py-1.5 rounded-full border border-obsidian/30 bg-white text-obsidian text-xs font-bold hover:bg-champagne/40">
                  Modify Order
                </button>
                <button type="button" data-ord-delete="${o.id}" data-ord-phone="${o.customer_phone}" class="px-4 py-1.5 rounded-full border border-red-300 bg-white text-red-700 text-xs font-bold hover:bg-red-50">
                  Delete Order
                </button>
                <button type="button" data-ord-confirm="${o.id}" data-ord-phone="${o.customer_phone}" class="px-4 py-1.5 rounded-full bg-obsidian text-white text-xs font-bold hover:bg-obsidian-soft">
                  Pay &amp; Confirm Order
                </button>
              </div>
              <form class="hidden mt-3 p-3 rounded-xl bg-white border border-gold/40 space-y-2.5 text-xs" data-ord-edit-form="${o.id}">
                <div class="grid sm:grid-cols-2 gap-2">
                  <input type="text" data-edit-ord-addr="${o.id}" value="${o.shipping_address}" placeholder="Shipping Address" class="px-2.5 py-1.5 rounded-lg border border-gold/40" required />
                  <select data-edit-ord-pay="${o.id}" class="px-2.5 py-1.5 rounded-lg border border-gold/40 bg-white">
                    <option value="UPI QR Scan" ${o.payment_method === 'UPI QR Scan' ? 'selected' : ''}>Scan QR Code (UPI)</option>
                    <option value="DM on 9898001776" ${o.payment_method === 'DM on 9898001776' ? 'selected' : ''}>DM on 9898001776</option>
                  </select>
                </div>
                <div class="space-y-1">
                  ${o.items
                    .map(
                      (it) => `
                    <div class="flex items-center justify-between gap-2">
                      <span>${it.title}</span>
                      <input type="number" min="1" value="${it.quantity}" data-edit-ord-qty="${o.id}-${it.product_id}" class="w-16 px-2 py-1 rounded border border-gold/40 text-center font-bold" />
                    </div>`
                    )
                    .join('')}
                </div>
                <button type="submit" class="px-4 py-1.5 rounded-full bg-obsidian text-white font-bold">Save Changes</button>
              </form>`
              : `<p class="text-[11px] text-emeraldDeep font-semibold">Order confirmed for studio fulfillment.</p>`
          }
        </div>`;
      })
      .join('');

    box.querySelectorAll('[data-ord-edit-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-ord-edit-toggle');
        const form = box.querySelector(`[data-ord-edit-form="${id}"]`);
        if (form) form.classList.toggle('hidden');
      });
    });

    box.querySelectorAll('[data-ord-edit-form]').forEach((form) => {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const id = Number(form.getAttribute('data-ord-edit-form'));
        const orig = orders.find((o) => o.id === id);
        if (!orig) return;
        const headers = { 'Content-Type': 'application/json', 'x-order-phone': orig.customer_phone };
        if (state.customerToken) headers['x-customer-token'] = state.customerToken;

        const items = orig.items.map((it) => ({
          product_id: it.product_id,
          quantity: Number(box.querySelector(`[data-edit-ord-qty="${id}-${it.product_id}"]`).value || 1),
        }));

        const res = await fetch(`/api/orders/online/${id}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({
            customer_phone: orig.customer_phone,
            shipping_address: box.querySelector(`[data-edit-ord-addr="${id}"]`).value.trim(),
            payment_method: box.querySelector(`[data-edit-ord-pay="${id}"]`).value,
            items,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          showToast(data.error || 'Could not modify order.', true);
          return;
        }
        await loadProducts();
        await loadMyOrders();
        showToast(`Order ${data.order.order_number} modified!`);
      });
    });

    box.querySelectorAll('[data-ord-delete]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.getAttribute('data-ord-delete'));
        const phone = btn.getAttribute('data-ord-phone');
        const headers = { 'x-order-phone': phone };
        if (state.customerToken) headers['x-customer-token'] = state.customerToken;
        const res = await fetch(`/api/orders/online/${id}?phone=${encodeURIComponent(phone)}`, {
          method: 'DELETE',
          headers,
        });
        const data = await res.json();
        if (!res.ok) {
          showToast(data.error || 'Could not delete order.', true);
          return;
        }
        state.guestOrders = state.guestOrders.filter((g) => g.id !== id);
        localStorage.setItem('ts_guest_orders', JSON.stringify(state.guestOrders));
        await loadProducts();
        await loadMyOrders();
        showToast(`Order ${data.deletedOrderNumber} deleted & stock restored.`);
      });
    });

    box.querySelectorAll('[data-ord-confirm]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.getAttribute('data-ord-confirm'));
        const ord = orders.find((o) => o.id === id);
        if (!ord) return;
        closeMyOrdersModal();
        openCartDrawer();
        document.getElementById('onlineCheckoutForm').classList.add('hidden');
        document.getElementById('orderReviewBox').classList.add('hidden');
        showPaymentStep(ord);
      });
    });
  }

  // Shortlist & Home Boutique Appointment
  function saveShortlist() {
    localStorage.setItem('ts_shortlist', JSON.stringify(state.shortlist));
    renderShortlistPreview();
    renderAppointmentPicker();
    renderCatalog();
  }

  function toggleShortlist(productId, forceAdd = false) {
    const p = state.allProducts.find((x) => x.id === productId);
    if (!p) return;
    const exists = state.shortlist.some((s) => s.id === productId);
    if (exists && !forceAdd) {
      state.shortlist = state.shortlist.filter((s) => s.id !== productId);
    } else if (!exists) {
      if (state.shortlist.length >= 3) {
        showToast('You can shortlist up to 3 pieces for a single appointment.', true);
        return;
      }
      state.shortlist.push({ id: p.id, sku: p.sku, title: p.title, image_url: p.image_url });
      showToast(`Added "${p.title}" to your Home Visit shortlist.`);
    }
    saveShortlist();
  }

  function renderShortlistPreview() {
    document.getElementById('shortlistCount').textContent = state.shortlist.length;
    const box = document.getElementById('shortlistPreview');
    if (state.shortlist.length === 0) {
      box.innerHTML = `<p class="italic text-champagne/65">Select up to 3 pieces from the catalog or picker.</p>`;
      return;
    }
    box.innerHTML = state.shortlist
      .map(
        (item) => `
      <div class="flex items-center justify-between gap-2 bg-white/10 px-3 py-1.5 rounded-xl">
        <span class="truncate">${item.title}</span>
        <button type="button" data-unshortlist="${item.id}" class="text-gold font-bold">&times;</button>
      </div>`
      )
      .join('');
    box.querySelectorAll('[data-unshortlist]').forEach((btn) => {
      btn.addEventListener('click', () => toggleShortlist(Number(btn.getAttribute('data-unshortlist'))));
    });
  }

  function renderAppointmentPicker() {
    const picker = document.getElementById('appointmentItemPicker');
    if (!picker) return;
    picker.innerHTML = state.allProducts
      .map((p) => {
        const checked = state.shortlist.some((s) => s.id === p.id);
        return `
        <label class="flex items-center gap-2 p-2 rounded-lg cursor-pointer hover:bg-white transition text-xs ${
          checked ? 'bg-white border border-obsidian/35 font-semibold' : ''
        }">
          <input type="checkbox" data-apt-check="${p.id}" ${checked ? 'checked' : ''} class="accent-obsidian" />
          <span class="truncate">${p.title}</span>
        </label>`;
      })
      .join('');

    picker.querySelectorAll('[data-apt-check]').forEach((chk) => {
      chk.addEventListener('change', (e) => {
        const id = Number(chk.getAttribute('data-apt-check'));
        if (e.target.checked && state.shortlist.length >= 3) {
          e.target.checked = false;
          showToast('Maximum 3 pieces can be selected per booking.', true);
          return;
        }
        toggleShortlist(id);
      });
    });
  }

  document.getElementById('clearShortlistBtn').addEventListener('click', () => {
    state.shortlist = [];
    saveShortlist();
  });

  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const aptDateInput = document.getElementById('aptDate');
  if (aptDateInput) {
    aptDateInput.value = tomorrow;
    aptDateInput.min = new Date().toISOString().slice(0, 10);
  }

  document.getElementById('appointmentForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (state.shortlist.length === 0) {
      showToast('Please select at least 1 jewelry piece to preview.', true);
      return;
    }

    const payload = {
      customer_name: document.getElementById('aptName').value.trim(),
      customer_phone: document.getElementById('aptPhone').value.trim(),
      visit_type: document.getElementById('aptVisitType').value,
      appointment_date: document.getElementById('aptDate').value,
      time_slot: document.getElementById('aptTimeSlot').value,
      shortlisted_ids: state.shortlist.map((s) => s.id),
      notes: document.getElementById('aptNotes').value.trim(),
    };

    const res = await fetch('/api/appointments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || 'Could not schedule appointment.', true);
      return;
    }

    const successEl = document.getElementById('appointmentSuccess');
    successEl.innerHTML = `
      <strong>Appointment Confirmed (${data.booking_code})!</strong><br/>
      Tejal Patel will host your <strong>${data.visit_type}</strong> on <strong>${data.appointment_date}</strong> at <strong>${data.time_slot}</strong> for ${data.shortlisted_items.length} shortlisted piece(s).
    `;
    successEl.classList.remove('hidden');
    state.shortlist = [];
    saveShortlist();
    e.target.reset();
    aptDateInput.value = tomorrow;
  });

  document.querySelectorAll('.cat-pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      state.filters.category = pill.getAttribute('data-category');
      document.querySelectorAll('.cat-pill').forEach((p) => {
        p.classList.remove('bg-obsidian', 'text-white', 'shadow-sm');
        p.classList.add('bg-champagne/60', 'text-charcoal');
      });
      pill.classList.add('bg-obsidian', 'text-white', 'shadow-sm');
      pill.classList.remove('bg-champagne/60', 'text-charcoal');
      loadProducts();
    });
  });

  let searchDebounce = null;
  document.getElementById('searchInput').addEventListener('input', (e) => {
    state.filters.search = e.target.value;
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(loadProducts, 200);
  });

  document.getElementById('priceRangeFilter').addEventListener('change', (e) => {
    state.filters.priceRange = e.target.value;
    loadProducts();
  });

  document.getElementById('availabilityFilter').addEventListener('change', (e) => {
    state.filters.availability = e.target.value;
    loadProducts();
  });

  renderShortlistPreview();
  loadPaymentOptions();
  initCustomerAuth();
  loadProducts();
})();
