function uploadFile() {
  const file = document.getElementById('fileInput').files[0];
  if (!file) return alert('Selecciona un archivo primero.');

  const formData = new FormData();
  formData.append('file', file);

  fetch('/upload', {
    method: 'POST',
    body: formData
  })
    .then(res => res.json())
    .then(data => {
      console.log('Datos recibidos:', data);
      // Guardar último payload para export
      try { window.lastData = data; } catch (e) {}
      document.getElementById('rawOutput').textContent = JSON.stringify(data, null, 2);
      // Intentar localizar la lista de items en varias formas (inventory, Inventory, player.Inventory, etc.)
      let inv = data.inventory || data.Inventory || null;
      if (!inv) {
        // búsqueda recursiva para encontrar un array de objetos que parezcan items (tienen 'Slot' o 'id'/'Count')
        inv = findInventory(data) || [];
      }
      try { window.lastInventory = inv; } catch (e) {}
      // Log breve: dónde se encontró el inventario y resumen de encantamientos
      try { console.info('Inventory located length=', (inv && inv.length) ? inv.length : 0, 'scan=', scanInventoryForEnchants(inv)); } catch (e) {}
      renderInventory(inv || []);
    })
    .catch(err => alert('Error: ' + err));
}

// Contenedores globales de datos (útil para export)
window.lastData = window.lastData || null;
window.lastInventory = window.lastInventory || [];

/**
 * Buscar un array de encantamientos en la estructura del item.
 * Recorre recursivamente propiedades (hasta profundidad limitada) y devuelve
 * la primera lista que parezca una lista de encantamientos (objetos con id y lvl/Level).
 */
function findEnchantments(obj, depth = 0, maxDepth = 6, seen = new Set()) {
  // Nueva implementación: devuelve únicamente el array (compatibilidad) delegando a la variante que devuelve la ruta
  const res = findEnchantmentsWithPath(obj, depth, maxDepth, seen);
  return res ? res.found : null;
}

/**
 * findEnchantmentsWithPath: busca recursivamente una lista de encantamientos
 * y devuelve { found: Array, path: 'a.b.c' } o null.
 */
function findEnchantmentsWithPath(obj, depth = 0, maxDepth = 8, seen = new Set(), path = '') {
  if (!obj || typeof obj !== 'object' || depth > maxDepth) return null;
  if (seen.has(obj)) return null; // evitar ciclos
  seen.add(obj);

  // Si obj es array y parece de encantamientos
  if (Array.isArray(obj)) {
    if (obj.length > 0 && obj.every(it => it && typeof it === 'object' && isEnchantmentObject(it))) {
      return { found: obj, path: path || '<root-array>' };
    }
  }

  // Revisar propiedades con orden de probabilidad
  const keys = Object.keys(obj);
  for (const k of keys) {
    const v = obj[k];

    // Caso directo: propiedad que es un array de encantamientos
    if (Array.isArray(v) && v.length && v.every(it => it && typeof it === 'object' && isEnchantmentObject(it))) {
      const foundPath = path ? `${path}.${k}` : k;
      return { found: v, path: foundPath };
    }

    // Si es objeto, profundizar
    if (v && typeof v === 'object') {
      const found = findEnchantmentsWithPath(v, depth + 1, maxDepth, seen, path ? `${path}.${k}` : k);
      if (found) return found;
    }
  }

  return null;
}

// Comprobar si un objeto parece un elemento de encantamiento (insensible a mayúsculas)
function isEnchantmentObject(o) {
  if (!o || typeof o !== 'object') return false;
  const keys = Object.keys(o).map(k => k.toLowerCase());
  const hasId = keys.some(k => k === 'id' || k === 'name' || k === 'iname');
  const hasLevel = keys.some(k => k === 'lvl' || k === 'level' || k === 'level' || k === 'lvl');
  return hasId || hasLevel; // si tiene cualquiera lo consideramos potencial encantamiento
}

// Escanea un array de items (inventario) y devuelve resumen de dónde hay encantamientos
function scanInventoryForEnchants(items) {
  if (!items || !Array.isArray(items)) return [];
  const found = [];
  items.forEach((it, idx) => {
    try {
      const res = (it && (it.tag && it.tag.Enchantments)) ? {found: it.tag.Enchantments, path: 'tag.Enchantments'} : findEnchantmentsWithPath(it);
      if (res && res.found && res.found.length) {
        found.push({ index: idx, path: res.path, count: res.found.length });
      }
    } catch (e) {}
  });
  return found;
}

// Buscar recursivamente una posible lista de inventario dentro del objeto
function findInventory(obj, depth = 0, maxDepth = 6, seen = new Set(), path = '') {
  if (!obj || typeof obj !== 'object' || depth > maxDepth) return null;
  if (seen.has(obj)) return null;
  seen.add(obj);

  // Si es array, comprobar si parece ser un inventario: elementos con Slot o id+Count
  if (Array.isArray(obj)) {
    if (obj.length > 0 && obj.every(it => it && typeof it === 'object' && (('Slot' in it) || ('slot' in it) || ('id' in it && 'Count' in it)))) {
      return obj;
    }
  }

  for (const k of Object.keys(obj)) {
    const v = obj[k];
    if (Array.isArray(v) && v.length && v.every(it => it && typeof it === 'object' && (('Slot' in it) || ('slot' in it) || ('id' in it && 'Count' in it)))) {
      return v;
    }
    if (v && typeof v === 'object') {
      const found = findInventory(v, depth + 1, maxDepth, seen, path ? `${path}.${k}` : k);
      if (found) return found;
    }
  }
  return null;
}

// Normaliza un objeto de encantamiento a la forma { id: string, lvl: number }
function normalizeEnchant(e) {
  if (!e || typeof e !== 'object') return null;
  // extraer id (puede ser string o { value: '...' })
  let rawId = e.id || e.Id || e.name || e.Name || e.ID || null;
  if (rawId && typeof rawId === 'object' && 'value' in rawId) rawId = rawId.value;
  if (rawId && typeof rawId !== 'string') rawId = String(rawId);

  // extraer nivel (puede estar en lvl, Level, level o ser objeto con value)
  let lvl = e.lvl || e.Level || e.level || e.LVL || null;
  if (lvl && typeof lvl === 'object' && 'value' in lvl) lvl = lvl.value;
  if (typeof lvl === 'string' && lvl.match(/^\d+$/)) lvl = parseInt(lvl, 10);
  if (typeof lvl !== 'number') {
    // intentar buscar campos numéricos en el objeto
    for (const k of Object.keys(e)) {
      const v = e[k];
      if (typeof v === 'number') { lvl = v; break; }
      if (v && typeof v === 'object' && 'value' in v && typeof v.value === 'number') { lvl = v.value; break; }
    }
  }

  return { id: rawId || '', lvl: typeof lvl === 'number' ? lvl : 1, raw: e };
}

// --- Mods / mod-assets support ---
// Holds mapping: itemId(lowercase) -> { url, modId }
window.modMap = window.modMap || {};
// Holds mapping: itemId(lowercase) -> modelJsonUrl
window.modModels = window.modModels || {};
window.loadedMods = window.loadedMods || [];
window.enabledMods = window.enabledMods || {};

// Display size for icons (persisted)
window.DISPLAY_PX = parseInt(localStorage.getItem('inv_icon_size') || '64', 10) || 64;
window.hover3DEnabled = (localStorage.getItem('inv_hover3d') || 'true') === 'true';

function saveEnabledMods() {
  try { localStorage.setItem('inv_enabled_mods', JSON.stringify(window.enabledMods || {})); } catch(e){}
}

function loadEnabledMods() {
  try { const s = localStorage.getItem('inv_enabled_mods'); if (s) window.enabledMods = JSON.parse(s); } catch(e) { window.enabledMods = {}; }
}

loadEnabledMods();

// Upload a mod .jar to the server which extracts textures and returns a map
async function uploadMod() {
  const input = document.getElementById('modInput');
  if (!input || !input.files || !input.files.length) return alert('Selecciona al menos un archivo .jar de mod primero.');

  const files = Array.from(input.files);
  const uploadBtn = document.getElementById('uploadModBtn');
  if (uploadBtn) { uploadBtn.disabled = true; uploadBtn.textContent = 'Subiendo...'; }

  try {
    const results = await Promise.all(files.map(file => {
      const fd = new FormData(); fd.append('mod', file); // server expects field name 'mod'
      return fetch('/upload-mod', { method: 'POST', body: fd }).then(r => r.json());
    }));

    // Merge maps and mods
    let totalImported = 0;
    const mergedMap = Object.assign({}, window.modMap || {});
    const mergedMods = new Set((window.loadedMods || []).map(m => typeof m === 'string' ? m : (m.id||m.name||String(m))));

    for (const res of results) {
      if (!res) continue;
      const map = res.map || {};
      const models = res.models || {};
      // merge models map
      for (const mk of Object.keys(models)) {
        const mkey = String(mk).toLowerCase();
        if (!window.modModels[mkey]) window.modModels[mkey] = models[mk];
      }
      const mods = res.mods || [];
      mods.forEach(m => mergedMods.add(typeof m === 'string' ? m : (m.id||m.name||String(m))));
      for (const k of Object.keys(map)) {
        const key = String(k).toLowerCase();
        const url = map[k];
        let modId = null;
        try { const m = String(url).toLowerCase().match(/\/mod-assets\/([^\/]*)\//); if (m) modId = m[1]; } catch(e){}
        if (!mergedMap[key]) {
          mergedMap[key] = { url, modId };
          totalImported++;
        }
      }
    }

    window.modMap = mergedMap;
    window.loadedMods = Array.from(mergedMods);
    renderModsList();
    try { renderInventory(window.lastInventory || []); } catch (e) {}
    alert('Procesados ' + files.length + ' archivo(s). ' + totalImported + ' texturas nuevas importadas.');
  } catch (err) {
    console.error('Error subiendo mods:', err);
    alert('Error subiendo mods: ' + err);
  } finally {
    if (uploadBtn) { uploadBtn.disabled = false; uploadBtn.textContent = 'Añadir mod(es)'; }
  }
}

function renderModsList() {
  const container = document.getElementById('modsList');
  if (!container) return;
  container.innerHTML = '';
  // If server provided loadedMods, show them; else infer from modMap
  const mods = Array.isArray(window.loadedMods) && window.loadedMods.length ? window.loadedMods : [];
  // If no explicit mods, derive unique modIds from modMap
  if (!mods.length) {
    const set = new Set();
    for (const k of Object.keys(window.modMap || {})) {
      const m = window.modMap[k]; if (m && m.modId) set.add(m.modId);
    }
    set.forEach(v => mods.push(v));
  }

  mods.forEach(m => {
    const id = (typeof m === 'string') ? m : (m.id || m.name || String(m));
    const el = document.createElement('div'); el.className = 'mod-item';
    const name = document.createElement('div'); name.className = 'mod-name'; name.textContent = id;
    const toggle = document.createElement('button'); toggle.className = 'mod-toggle'; toggle.textContent = (window.enabledMods[id] === false) ? 'OFF' : 'ON';
    toggle.addEventListener('click', () => {
      window.enabledMods[id] = !window.enabledMods[id];
      toggle.textContent = window.enabledMods[id] ? 'ON' : 'OFF';
      saveEnabledMods();
      renderInventory(window.lastInventory || []);
    });
    el.appendChild(name); el.appendChild(toggle);
    container.appendChild(el);
  });
}

// Try to find a mod image URL for a given item id (full or without namespace)
function findModImageForId(fullId) {
  if (!fullId) return null;
  const f = String(fullId).toLowerCase();
  const noNs = f.replace(/^minecraft:/, '');
  // direct match
  const keys = Object.keys(window.modMap || {});
  for (const k of keys) {
    if (k === f || k === noNs) return window.modMap[k];
  }
  // suffix match (some maps may use 'modid:item')
  for (const k of keys) {
    if (k.endsWith(':' + noNs) || k.endsWith('/' + noNs) || k.endsWith('_' + noNs)) return window.modMap[k];
  }
  // substring match
  for (const k of keys) {
    if (k.indexOf(noNs) !== -1) return window.modMap[k];
  }
  return null;
}

function renderInventory(items) {
  const container = document.getElementById('inventory');
  // cleanup existing three renderers to release GL contexts
  try {
    const prev = container.querySelectorAll('.slot');
    prev.forEach(s => {
      if (s && s._three && s._three.renderer) {
        try {
          s._three.renderer.dispose();
          if (s._three.renderer.domElement && s._three.renderer.domElement.parentNode) s._three.renderer.domElement.parentNode.removeChild(s._three.renderer.domElement);
        } catch (e) {}
      }
    });
  } catch (e) {}
  container.innerHTML = ''; // limpiar el contenedor antes de renderizar

  const slots = Array(36).fill(null);
  items.forEach(item => {
    const slot = item.Slot;
    if (typeof slot === 'number' && slot >= 0 && slot < 36) {
      slots[slot] = item;
    }
  });

  slots.forEach(item => {
    const div = document.createElement('div');
    div.className = 'slot';

    if (item) {
      const rawId = String(item.id || '');
      const fullId = rawId.toLowerCase();
      const idNoNs = fullId.replace(/^minecraft:/, '');
      const id = idNoNs || fullId || 'unknown';
      const displayName = id.replace(/_/g, ' ');

      // Prefer mod-provided assets if available and enabled
      const modEntry = findModImageForId(fullId) || findModImageForId(idNoNs);
      const modelKey = (fullId || id).toLowerCase();
      const modelUrl = window.modModels[modelKey] || window.modModels[idNoNs];

      // Build the item image element (lazy) and add hover handlers for preview
      const img = document.createElement('img');
      img.loading = 'lazy';
      // Prefer mod texture when available
      if (modEntry && !(modEntry.modId && window.enabledMods[modEntry.modId] === false)) {
        img.src = modEntry.url;
        img.dataset.mod = modEntry.modId || '';
      } else {
        img.src = `https://minecraftitemids.com/item/${id}.png`;
      }
      img.alt = id;
      // Use configured display size and pixelated scaling
      img.width = window.DISPLAY_PX;
      img.height = window.DISPLAY_PX;
      img.style.imageRendering = 'pixelated';
      img.style.objectFit = 'contain';

      img.onerror = () => {
        try {
          if (img.dataset && img.dataset.mod) {
            img.removeAttribute('data-mod');
            img.src = `https://minecraftitemids.com/item/${id}.png`;
            return;
          }
        } catch (e) {}
        img.style.display = 'none';
        div.textContent = id === "unknown" ? "?" : id;
      };

      // Hover behavior: if hover 3D enabled and model exists, show shared 3D preview; otherwise show tooltip with enlarged img
      const texUrl = modEntry ? modEntry.url : `https://minecraftitemids.com/item/${id}.png`;
      div.addEventListener('mouseenter', (ev) => {
        if (window.hover3DEnabled && modelUrl && window.THREE) {
          try { showHoverPreview(texUrl, div); } catch (e) {}
        } else {
          // tooltip shows larger preview image
          const html = `<img src="${texUrl}" style="width:${Math.min(128, window.DISPLAY_PX*1.6)}px;image-rendering:pixelated;">`;
          showTooltip(html, ev.pageX, ev.pageY);
        }
      });
      div.addEventListener('mousemove', (ev) => {
        // update tooltip position
        if (!window.hover3DEnabled || !modelUrl || !window.THREE) showTooltip(tooltipText, ev.pageX, ev.pageY);
        else updateHoverPreviewPosition(div);
      });
      div.addEventListener('mouseleave', () => {
        if (window.hover3DEnabled && modelUrl && window.THREE) hideHoverPreview();
        hideTooltip();
      });

      div.appendChild(img);

      const count = document.createElement('span');
      count.textContent = item.Count;
      div.appendChild(count);

      // Añadir metadatos para la selección y sidebar
  div.dataset.name = displayName;
  div.dataset.count = item.Count;
  div.dataset.id = fullId || id;

      // Detectar encantamientos: priorizar etiquetas comunes en .dat y fallback recursivo
      let enchants = [];
      let enchPath = null;

      // Verificaciones explícitas más comunes (ordenadas)
      if (item && item.tag && item.tag.Enchantments) {
        enchants = item.tag.Enchantments; enchPath = 'tag.Enchantments';
      } else if (item && item.Enchantments) {
        enchants = item.Enchantments; enchPath = 'Enchantments';
      } else if (item && item.tag && item.tag.StoredEnchantments) {
        enchants = item.tag.StoredEnchantments; enchPath = 'tag.StoredEnchantments';
      } else if (item && item.tag && item.tag.BlockEntityTag && item.tag.BlockEntityTag.Enchantments) {
        enchants = item.tag.BlockEntityTag.Enchantments; enchPath = 'tag.BlockEntityTag.Enchantments';
      } else if (item && item.tag && item.tag.blockEntityData && item.tag.blockEntityData.Enchantments) {
        enchants = item.tag.blockEntityData.Enchantments; enchPath = 'tag.blockEntityData.Enchantments';
      } else if (item && item.tag && item.tag.ench) {
        enchants = item.tag.ench; enchPath = 'tag.ench';
      } else {
        const res = findEnchantmentsWithPath(item);
        if (res) { enchants = res.found; enchPath = res.path; }
      }

      // Normalizar cada encantamiento a {id, lvl}
      if (enchants && Array.isArray(enchants)) {
        const normalized = enchants.map(normalizeEnchant).filter(Boolean);
        enchants = normalized;
      }

      // Para depuración rápida en la consola, mostrar ruta si existe
      console.debug('Enchantments detected for slot:', enchants && enchants.length ? enchants.length : 0, 'path:', enchPath, enchants && enchants.slice ? enchants.slice(0,3) : enchants);
      // Guardar referencia directa de encantamientos en el elemento (para sidebar/export)
      div._enchants = enchants;

      // Construir texto para tooltip
      const enchantsText = formatEnchantments(enchants);
      const tooltipText = capitalize(displayName) + (enchantsText ? '\n' + enchantsText : '');

      // Si tiene encantamientos, añadir visual (badge + estilo) y marcar ruta
      if (enchants && enchants.length) {
        div.classList.add('enchanted');
        div.classList.add('ench-found');
        div._enchPath = enchPath || null;
        div.setAttribute('data-ench-path', div._enchPath || '');
        const badge = document.createElement('div');
        badge.className = 'enchant-badge';
        badge.textContent = '✦';
        div.appendChild(badge);
      }

      div.addEventListener('mousemove', e => {
        showTooltip(tooltipText, e.pageX, e.pageY);
      });
      div.addEventListener('mouseleave', () => {
        hideTooltip();
      });
    }

    container.appendChild(div);
  });
}

// --- Multi-select / Sidebar interaction ---
document.addEventListener('DOMContentLoaded', () => {
  // Bind load button (we removed inline onclick in the HTML)
  const loadBtn = document.getElementById('loadFile');
  if (loadBtn) loadBtn.addEventListener('click', uploadFile);

  const inventory = document.getElementById('inventory');
  const multiToggle = document.getElementById('multiToggle');
  const selectedList = document.getElementById('selectedList');
  const selectedCount = document.getElementById('selectedCount');
  const clearBtn = document.getElementById('clearSelection');
  const exportBtn = document.getElementById('exportSelection');
  const searchInput = document.getElementById('searchSelected');
  const themeToggle = document.getElementById('themeToggle');
  const toggleRaw = document.getElementById('toggleRaw');
  const rawContainer = document.getElementById('rawContainer');
  const exportRawBtn = document.getElementById('exportRaw');
  const exportInventoryBtn = document.getElementById('exportInventory');
  const toggleDebug = document.getElementById('toggleDebug');
  const debugOutput = document.getElementById('debugOutput');
  const showSelectedDebug = document.getElementById('showSelectedDebug');
  const showFullDebug = document.getElementById('showFullDebug');
  const downloadRawDebug = document.getElementById('downloadRawDebug');
  const modInput = document.getElementById('modInput');
  const uploadModBtn = document.getElementById('uploadModBtn');
  const modsListContainer = document.getElementById('modsList');

  // Theme handling (persisted)
  const rootEl = document.documentElement;
  function applyTheme(theme) {
    if (theme === 'light') {
      rootEl.classList.add('theme-light');
    } else {
      rootEl.classList.remove('theme-light');
    }
    try { localStorage.setItem('inv_theme', theme); } catch (e) {}
  }
  const saved = (function(){ try { return localStorage.getItem('inv_theme'); } catch(e){ return null; }})();
  applyTheme(saved === 'light' ? 'light' : 'dark');
  if (themeToggle) {
    themeToggle.classList.toggle('active', rootEl.classList.contains('theme-light'));
    themeToggle.addEventListener('click', () => {
      const now = rootEl.classList.contains('theme-light') ? 'dark' : 'light';
      applyTheme(now);
      themeToggle.classList.toggle('active', now === 'light');
    });
  }

  let multiMode = false;
  const selected = new Map(); // key: slot element, value: {name,count,src}

  function updateSidebar() {
    selectedList.innerHTML = '';
    for (const [slot, meta] of selected.entries()) {
      const el = document.createElement('div');
      el.className = 'selected-item';
      el.innerHTML = `\n        <img src="${meta.src || ''}" alt="">\n        <div class="meta">\n          <div class="name">${meta.name || 'Ítem'}</div>\n          <div class="count">x${meta.count || 1}</div>\n        </div>\n      `;
      // Añadir lista de encantamientos si existen
      if (meta.enchants && meta.enchants.length) {
        const list = document.createElement('div');
        list.className = 'ench-list';
        meta.enchants.forEach(e => {
          const nm = (e.id || '').replace('minecraft:', '').replace(/_/g,' ');
          const lvl = e.lvl || e.Level || 1;
          const span = document.createElement('span');
          span.textContent = `${capitalize(nm)} ${toRoman(lvl)}`;
          list.appendChild(span);
        });
        el.querySelector('.meta').appendChild(list);
      }
      // Mostrar ruta donde se encontraron los encantamientos, si existe
      if (meta.enchPath) {
        const p = document.createElement('div');
        p.style.fontSize = '11px';
        p.style.color = 'var(--subtext)';
        p.style.marginTop = '6px';
        p.textContent = `ruta: ${meta.enchPath}`;
        el.querySelector('.meta').appendChild(p);
      }
      selectedList.appendChild(el);
    }
    selectedCount.textContent = `${selected.size} seleccionados`;
    filterSidebar();
  }

  function clearSelection() {
    for (const slot of [...selected.keys()]) {
      slot.classList.remove('selected','multi-selected');
      selected.delete(slot);
    }
    updateSidebar();
  }

  function exportSelection() {
    const arr = Array.from(selected.values()).map(m => ({ name: m.name, count: m.count }));
    const txt = JSON.stringify(arr, null, 2);
    const blob = new Blob([txt], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'selection.json';
    a.click();
    URL.revokeObjectURL(url);
  }

  multiToggle.addEventListener('click', () => {
    multiMode = !multiMode;
    multiToggle.classList.toggle('active', multiMode);
  });

  clearBtn.addEventListener('click', clearSelection);
  exportBtn.addEventListener('click', exportSelection);
  searchInput.addEventListener('input', filterSidebar);

  // Toggle panel raw
  if (toggleRaw && rawContainer) {
    toggleRaw.addEventListener('click', () => {
      const collapsed = rawContainer.classList.toggle('collapsed');
      toggleRaw.textContent = collapsed ? 'Mostrar' : 'Ocultar';
    });
  }

  // Export raw JSON (descarga lo que esté en lastData)
  if (exportRawBtn) {
    exportRawBtn.addEventListener('click', () => {
      const payload = window.lastData || (document.getElementById('rawOutput')?.textContent ? JSON.parse(document.getElementById('rawOutput').textContent) : null);
      if (!payload) return alert('No hay datos crudos para exportar.');
      const txt = JSON.stringify(payload, null, 2);
      const blob = new Blob([txt], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = 'raw-data.json'; a.click(); URL.revokeObjectURL(url);
    });
  }

  // Export current inventory (lastInventory)
  if (exportInventoryBtn) {
    exportInventoryBtn.addEventListener('click', () => {
      const inv = window.lastInventory || [];
      if (!inv || !inv.length) return alert('No hay inventario para exportar.');
      const txt = JSON.stringify(inv, null, 2);
      const blob = new Blob([txt], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = 'inventory.json'; a.click(); URL.revokeObjectURL(url);
    });
  }

  // Debug panel handlers
  function refreshDebug(firstOnly = true, selectedOnly = false) {
    let obj = null;
    if (selectedOnly) {
      // Try to get a selected slot object (first)
      const it = selected.keys().next();
      if (!it.done) {
        const slotEl = it.value;
        // try to find original item in lastInventory by matching slot index or id
        // fallback: show saved _enchants and dataset
        obj = { dataset: slotEl.dataset, enchants: slotEl._enchants };
      }
    }
    if (!obj) {
      const inv = window.lastInventory || [];
      if (inv && inv.length && firstOnly) obj = inv[0];
      else if (inv && inv.length) obj = inv;
      else obj = window.lastData || {};
    }

    // Also include the result of findEnchantments for the first item if present
    let enchFound = null;
    try {
      const candidate = (Array.isArray(obj) ? obj[0] : obj) || null;
      enchFound = candidate ? findEnchantments(candidate) : null;
    } catch (e) { enchFound = null; }

    const out = {
      timestamp: new Date().toISOString(),
      shown: selectedOnly ? 'selected-first' : (firstOnly ? 'first-item' : 'full-inventory-or-raw'),
      object: obj,
      enchantmentsFound: enchFound
    };
    try {
      debugOutput.textContent = JSON.stringify(out, null, 2);
      debugOutput.hidden = false;
    } catch (e) {
      debugOutput.textContent = String(out);
      debugOutput.hidden = false;
    }
  }

  if (toggleDebug) {
    toggleDebug.addEventListener('click', () => {
      const showing = !debugOutput.hidden;
      if (showing) {
        debugOutput.hidden = true;
        toggleDebug.textContent = 'Mostrar Debug';
      } else {
        refreshDebug(true, false);
        toggleDebug.textContent = 'Ocultar Debug';
      }
    });
  }

  if (showSelectedDebug) {
    showSelectedDebug.addEventListener('click', () => {
      refreshDebug(true, true);
      toggleDebug.textContent = 'Ocultar Debug';
    });
  }

  if (showFullDebug) {
    showFullDebug.addEventListener('click', () => {
      // Mostrar la estructura completa del player.dat (window.lastData)
      const payload = window.lastData || (document.getElementById('rawOutput')?.textContent ? JSON.parse(document.getElementById('rawOutput').textContent) : null);
      if (!payload) return alert('No hay datos raw cargados.');
      try {
        debugOutput.textContent = JSON.stringify(payload, null, 2);
        debugOutput.hidden = false;
        toggleDebug.textContent = 'Ocultar Debug';
      } catch (e) {
        debugOutput.textContent = String(payload);
        debugOutput.hidden = false;
      }
    });
  }

  if (downloadRawDebug) {
    downloadRawDebug.addEventListener('click', () => {
      const payload = window.lastData || (document.getElementById('rawOutput')?.textContent ? JSON.parse(document.getElementById('rawOutput').textContent) : null);
      if (!payload) return alert('No hay datos raw para descargar.');
      const txt = JSON.stringify(payload, null, 2);
      const blob = new Blob([txt], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = 'player-dat.json'; a.click(); URL.revokeObjectURL(url);
    });
  }

  // Mod upload bindings
  if (uploadModBtn) uploadModBtn.addEventListener('click', uploadMod);
  // Optionally render existing mods from previous uploads
  try { renderModsList(); } catch (e) {}
  // initialize icon size control and hover toggle
  try {
    const iconSizeRange = document.getElementById('iconSizeRange');
    const iconSizeLabel = document.getElementById('iconSizeLabel');
    const hover3DCheckbox = document.getElementById('hover3DCheckbox');
    if (iconSizeRange && iconSizeLabel) {
      iconSizeRange.value = window.DISPLAY_PX;
      iconSizeLabel.textContent = String(window.DISPLAY_PX);
      iconSizeRange.addEventListener('input', (ev) => {
        const v = parseInt(ev.target.value, 10) || 64;
        window.DISPLAY_PX = v;
        try { localStorage.setItem('inv_icon_size', String(v)); } catch(e){}
        iconSizeLabel.textContent = String(v);
        try { renderInventory(window.lastInventory || []); } catch(e){}
      });
    }
    if (hover3DCheckbox) {
      hover3DCheckbox.checked = window.hover3DEnabled;
      hover3DCheckbox.addEventListener('change', (ev) => {
        window.hover3DEnabled = !!ev.target.checked;
        try { localStorage.setItem('inv_hover3d', window.hover3DEnabled ? 'true' : 'false'); } catch(e){}
      });
    }
  } catch (e) { /* ignore */ }

  function filterSidebar() {
    const q = (searchInput.value || '').toLowerCase();
    for (const node of selectedList.children) {
      const name = node.querySelector('.name')?.textContent?.toLowerCase() || '';
      node.style.display = name.includes(q) ? '' : 'none';
    }
  }

  // Delegation: gestionar clicks en slots
  inventory.addEventListener('click', (ev) => {
    const slot = ev.target.closest('.slot');
    if (!slot) return;

    const name = slot.dataset.name || slot.title || (slot.querySelector('img')?.alt) || 'Ítem';
    const count = slot.dataset.count || slot.querySelector('span')?.textContent || '1';
    const src = slot.querySelector('img')?.src || '';

    const isSelected = selected.has(slot);

    if (!multiMode && !ev.ctrlKey && !ev.metaKey) {
      // seleccionar solo este (deseleccionar resto)
      for (const s of [...selected.keys()]) {
        if (s !== slot) s.classList.remove('selected','multi-selected');
        if (s !== slot) selected.delete(s);
      }
    }

    // Toggle selección del slot actual
    if (isSelected) {
      slot.classList.remove('selected','multi-selected');
      selected.delete(slot);
    } else {
      slot.classList.add(multiMode ? 'multi-selected' : 'selected');
      selected.set(slot, { name, count: parseInt(count) || count, src, enchants: slot._enchants || [], enchPath: slot._enchPath || null });
    }

    updateSidebar();
  });

});

const tooltip = document.getElementById('tooltip');

function showTooltip(html, x, y) {
  tooltip.innerHTML = html;
  let left = x + 15;
  let top = y + 15;

  // Ajustar si se sale de la pantalla derecha o abajo
  if (left + tooltip.offsetWidth > window.innerWidth) {
    left = x - tooltip.offsetWidth - 15;
  }
  if (top + tooltip.offsetHeight > window.innerHeight) {
    top = y - tooltip.offsetHeight - 15;
  }

  tooltip.style.left = left + 'px';
  tooltip.style.top = top + 'px';
  tooltip.style.display = 'block';
}

function hideTooltip() {
  tooltip.style.display = 'none';
}

function formatEnchantments(enchantments) {
  if (!enchantments || enchantments.length === 0) return "";

  return enchantments.map(e => {
    // e puede tener id como 'minecraft:sharpness' o 'sharpness' o incluso un nombre numérico
    let rawId = e.id || e.Id || e.name || e.Name || '';
    if (typeof rawId === 'number') rawId = String(rawId);
    rawId = String(rawId || '').toLowerCase();
    // Quitar prefijo minecraft:
    rawId = rawId.replace(/^minecraft:/, '');
    // Si está vacío, intentar con alguna clave alternativa
    const name = rawId.replace(/_/g, ' ') || (e.displayName || e.title || 'encantamiento');
    const level = e.lvl || e.Level || e.level || 1;
    return `<span style="color:#4fc3f7;">${capitalize(name)} ${toRoman(level)}</span>`;
  }).join('\n');
}

function capitalize(str) {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

function toRoman(num) {
  const romans = ['I','II','III','IV','V','VI','VII','VIII','IX','X'];
  return romans[num-1] || num;
}

// Render a simple textured-plane preview into the slot using three.js
function render3DPreview(containerDiv, textureUrl) {
  // cleanup existing
  if (!window.THREE) throw new Error('three.js not loaded');
  if (containerDiv._three && containerDiv._three.renderer) {
    try { containerDiv._three.renderer.dispose(); } catch (e) {}
    try { if (containerDiv._three.renderer.domElement && containerDiv._three.renderer.domElement.parentNode) containerDiv._three.renderer.domElement.parentNode.removeChild(containerDiv._three.renderer.domElement); } catch(e){}
    containerDiv._three = null;
  }

  const size = 64; // canvas size
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false });
  renderer.setSize(size, size);
  renderer.setPixelRatio(1);
  renderer.domElement.style.width = size + 'px';
  renderer.domElement.style.height = size + 'px';
  renderer.domElement.style.display = 'block';

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  camera.position.set(0, 0, 2);
  camera.lookAt(0,0,0);

  const loader = new THREE.TextureLoader();
  loader.crossOrigin = '';
  loader.load(textureUrl, (tex) => {
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestMipMapNearestFilter;
    const geom = new THREE.PlaneGeometry(1, 1);
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.rotation.x = -0.25;
    mesh.rotation.y = 0.5;
    scene.add(mesh);
    // simple ambient
    const amb = new THREE.AmbientLight(0xffffff, 1.0);
    scene.add(amb);
    renderer.render(scene, camera);
  }, undefined, (err) => {
    // texture load error -> throw to fallback
    console.warn('Texture load failed for 3D preview', textureUrl, err);
  });

  containerDiv.appendChild(renderer.domElement);
  containerDiv._three = { renderer, scene, camera };
}

// Shared hover preview renderer (single canvas, reused)
window._hoverPreview = window._hoverPreview || null;
function initHoverPreview(size) {
  if (window._hoverPreview) return window._hoverPreview;
  if (!window.THREE) return null;
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false });
  renderer.setSize(size, size);
  renderer.setPixelRatio(1);
  renderer.domElement.style.position = 'absolute';
  renderer.domElement.style.pointerEvents = 'none';
  renderer.domElement.style.zIndex = 9999;
  renderer.domElement.style.display = 'none';
  document.body.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  camera.position.set(0, 0, 2);
  camera.lookAt(0,0,0);

  const geom = new THREE.PlaneGeometry(1,1);
  const mat = new THREE.MeshBasicMaterial({ transparent: true });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.rotation.x = -0.25;
  mesh.rotation.y = 0.5;
  scene.add(mesh);
  const amb = new THREE.AmbientLight(0xffffff, 1.0);
  scene.add(amb);

  const loader = new THREE.TextureLoader();
  loader.crossOrigin = '';

  window._hoverPreview = { renderer, scene, camera, mesh, mat, loader, size };
  return window._hoverPreview;
}

function showHoverPreview(textureUrl, targetDiv) {
  const size = window.DISPLAY_PX || 64;
  const hp = initHoverPreview(size);
  if (!hp) return;
  try {
    hp.renderer.setSize(size, size);
    hp.size = size;
    hp.loader.load(textureUrl, (tex) => {
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.NearestMipMapNearestFilter;
      // dispose previous texture to avoid memory leaks
      try {
        if (hp.mat.map && hp.mat.map.dispose) hp.mat.map.dispose();
      } catch (e) { /* ignore */ }
      hp.mat.map = tex;
      hp.mat.needsUpdate = true;
      hp.renderer.render(hp.scene, hp.camera);
      // position canvas over targetDiv
      const rect = targetDiv.getBoundingClientRect();
      const left = rect.left + window.scrollX + (rect.width - size) / 2;
      const top = rect.top + window.scrollY + (rect.height - size) / 2;
      hp.renderer.domElement.style.left = `${left}px`;
      hp.renderer.domElement.style.top = `${top}px`;
      hp.renderer.domElement.style.display = 'block';
    }, undefined, (err) => {
      console.warn('hover texture load failed', err);
    });
  } catch (e) { console.warn('showHoverPreview error', e); }
}

function updateHoverPreviewPosition(targetDiv) {
  const hp = window._hoverPreview;
  if (!hp || !hp.renderer || hp.renderer.domElement.style.display === 'none') return;
  const size = hp.size || window.DISPLAY_PX || 64;
  const rect = targetDiv.getBoundingClientRect();
  const left = rect.left + window.scrollX + (rect.width - size) / 2;
  const top = rect.top + window.scrollY + (rect.height - size) / 2;
  hp.renderer.domElement.style.left = `${left}px`;
  hp.renderer.domElement.style.top = `${top}px`;
}

function hideHoverPreview() {
  const hp = window._hoverPreview;
  if (!hp || !hp.renderer) return;
  try { hp.renderer.domElement.style.display = 'none'; } catch(e){}
}
