const express = require('express');
const multer = require('multer');
const fs = require('fs');
const nbt = require('prismarine-nbt');
const AdmZip = require('adm-zip');
const path = require('path');

const app = express();
const upload = multer({ dest: 'uploads/' });

app.use(express.static('public'));

app.post('/upload', upload.single('file'), (req, res) => {
  const filePath = req.file.path;
  console.log('[INFO] Archivo recibido:', filePath);

  fs.readFile(filePath, (err, data) => {
    if (err) {
      console.error('[ERROR] Al leer archivo:', err);
      cleanup();
      return res.status(500).json({ error: 'Error al leer archivo' });
    }

    console.log('[INFO] Archivo leído correctamente. Tamaño:', data.length);

    nbt.parse(data, (err, nbtData) => {
      if (err) {
        console.error('[ERROR] Al parsear NBT:', err);
        cleanup();
        return res.status(400).json({ error: 'Error al parsear NBT' });
      }

      try {
        console.log('[INFO] NBT parseado correctamente.');
        const rawInventory = nbtData.value?.Inventory?.value?.value || [];
        console.log('[INFO] Inventario bruto cargado. Cantidad de items:', rawInventory.length);

        // Helper: buscar recursivamente arrays que parezcan listas de encantamientos dentro del tag
        function looksLikeEnchantElement(e) {
          if (!e || typeof e !== 'object') return false;
          // keys may be nested under .value; check both
          const keys = Object.keys(e).map(k => k.toLowerCase());
          if (keys.includes('id') || keys.includes('name')) return true;
          if (keys.includes('lvl') || keys.includes('level')) return true;
          // also if it has nested value object with id/Level
          if (e.id && typeof e.id === 'object' && ('value' in e.id)) return true;
          if (e.lvl && typeof e.lvl === 'object' && ('value' in e.lvl)) return true;
          return false;
        }

        function findEnchantmentsInTag(obj, depth = 0, maxDepth = 8, path = '') {
          if (!obj || typeof obj !== 'object' || depth > maxDepth) return null;

          // If obj itself is an NBT wrapper with .value that's an array, unwrap
          if (obj && obj.value && Array.isArray(obj.value)) {
            const arr = obj.value;
            if (arr.length > 0 && arr.every(it => looksLikeEnchantElement(it))) {
              return { found: arr, path: path || '<root>.value' };
            }
          }

          // If obj is a plain array
          if (Array.isArray(obj)) {
            if (obj.length > 0 && obj.every(it => looksLikeEnchantElement(it))) {
              return { found: obj, path: path || '<root-array>' };
            }
          }

          for (const k of Object.keys(obj)) {
            try {
              const v = obj[k];
              // If v is an NBT wrapper with .value array
              if (v && v.value && Array.isArray(v.value) && v.value.length && v.value.every(it => looksLikeEnchantElement(it))) {
                return { found: v.value, path: path ? `${path}.${k}.value` : `${k}.value` };
              }

              // If v is a plain array of enchant-like objects
              if (Array.isArray(v) && v.length && v.every(it => looksLikeEnchantElement(it))) {
                return { found: v, path: path ? `${path}.${k}` : k };
              }

              // If v is object, recurse
              if (v && typeof v === 'object') {
                const r = findEnchantmentsInTag(v, depth + 1, maxDepth, path ? `${path}.${k}` : k);
                if (r) return r;
              }
            } catch (e) { /* ignore */ }
          }
          return null;
        }

        const inventory = rawInventory.map((item, i) => {
          const val = item;

          const id = val.id?.value ?? 'unknown';
          const Count = val.Count?.value ?? 1;
          const Slot = val.Slot?.value ?? 0;

          const tagVal = val?.tag?.value || {};
          let Enchantments = [];
          let enchPath = null;

          const found = findEnchantmentsInTag(tagVal);
          if (found && found.found) {
            enchPath = found.path;
            Enchantments = found.found.map(e => ({
              id: (e.id?.value ?? e.Id?.value ?? e.name?.value ?? 'unknown'),
              lvl: (e.lvl?.value ?? e.Level?.value ?? e.level?.value ?? 1)
            }));
          }

          console.log(`[ITEM ${i}] id: ${id}, Count: ${Count}, Slot: ${Slot}, Enchantments:`, Enchantments, 'path:', enchPath);

          return { id, Count, Slot, Enchantments };
        });

        res.json({ inventory });
      } catch (ex) {
        console.error('[ERROR] Error procesando inventario:', ex);
        res.status(500).json({ error: 'Error procesando inventario' });
      } finally {
        cleanup();
      }
    });
  });

  function cleanup() {
    fs.unlink(filePath, () => {
      console.log('[INFO] Archivo temporal eliminado:', filePath);
    });
  }
});

// Endpoint para subir .jar de mods y extraer assets de items
app.post('/upload-mod', upload.single('mod'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No mod uploaded' });
  const jarPath = req.file.path;
  try {
    const zip = new AdmZip(jarPath);
    const entries = zip.getEntries();

    // mapa resultante: itemId -> public URL
    const map = {};
    const mods = new Set();

    entries.forEach(en => {
      // collect mod ids from assets/<modid>/...
      const m = en.entryName.match(/^assets\/([^\/]+)\//);
      if (m) mods.add(m[1]);
    });

    // for each model file under assets/*/models/item/*.json parse texture reference
    const modelEntries = entries.filter(e => /^assets\/[^\/]+\/models\/item\/.*\.json$/.test(e.entryName));
    modelEntries.forEach(me => {
      try {
        const modid = me.entryName.split('/')[1];
        // read model json text
        const modelText = zip.readFile(me).toString('utf8');
        const modelJson = JSON.parse(modelText);
        const textures = modelJson.textures || {};
        const texRef = textures.layer0 || textures['0'] || textures.texture || null;
        if (!texRef) return;
        const [ns, texPath] = texRef.includes(':') ? texRef.split(':') : [modid, texRef];
        const pngPath = `assets/${ns}/textures/${texPath}.png`;
        const pngEntry = entries.find(en => en.entryName === pngPath);
        if (!pngEntry) return;

        // write out to public/mod-assets/<ns>/<texPath>.png
        const outPath = path.join(__dirname, 'public', 'mod-assets', ns, `${texPath}.png`);
        const outDir = path.dirname(outPath);
        fs.mkdirSync(outDir, { recursive: true });
        fs.writeFileSync(outPath, pngEntry.getData());

        // item name from model file name
        const itemName = path.basename(me.entryName, '.json');
        const itemId = `${modid}:${itemName}`;
        map[itemId] = `/mod-assets/${ns}/${texPath}.png`;
        // save the model json as well so the client can use it if needed
        try {
          const modelOutDir = path.join(__dirname, 'public', 'mod-assets', ns, 'models', 'item');
          fs.mkdirSync(modelOutDir, { recursive: true });
          const modelOutPath = path.join(modelOutDir, `${itemName}.json`);
          fs.writeFileSync(modelOutPath, modelText);
          // also include models map
          if (!globalModels) globalModels = {};
          // store relative URL
          if (typeof models !== 'undefined') {
            // noop
          }
        } catch (e) {
          // ignore model save errors
        }
      } catch (err) {
        // ignore per-model errors
      }
    });

    // respond with mods list and map. Also collect any saved model files under public/mod-assets
    // Build models map by scanning written files for models
    const modelsMap = {};
    try {
      const base = path.join(__dirname, 'public', 'mod-assets');
      // iterate mods and look for models/item
      Array.from(mods).forEach(m => {
        const modelsDir = path.join(base, m, 'models', 'item');
        if (fs.existsSync(modelsDir)) {
          const files = fs.readdirSync(modelsDir).filter(f => f.endsWith('.json'));
          files.forEach(fnm => {
            const name = path.basename(fnm, '.json');
            const itemId = `${m}:${name}`;
            modelsMap[itemId] = `/mod-assets/${m}/models/item/${name}.json`;
          });
        }
      });
    } catch (e) {
      // ignore
    }

    res.json({ mods: Array.from(mods), map, models: modelsMap });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  } finally {
    // clean uploaded jar
    fs.unlink(jarPath, () => {});
  }
});

const getEnchantments = (tag) => {
  if (!tag || !tag.value) return [];

  // 1. Enchantments estándar
  if (Array.isArray(tag.value.Enchantments?.value)) {
    return tag.value.Enchantments.value.map(e => ({
      id: e.id?.value ?? 'unknown',
      lvl: e.lvl?.value ?? 0
    }));
  }

  // 2. Libros encantados
  if (Array.isArray(tag.value.StoredEnchantments?.value)) {
    return tag.value.StoredEnchantments.value.map(e => ({
      id: e.id?.value ?? 'unknown',
      lvl: e.lvl?.value ?? 0
    }));
  }

  // 3. Formato antiguo
  if (Array.isArray(tag.value.ench?.value)) {
    return tag.value.ench.value.map(e => ({
      id: e.id?.value ?? 'legacy_id',
      lvl: e.lvl?.value ?? 0
    }));
  }

  return [];
};


const PORT = 3000;
app.listen(PORT, () => {
  console.log(`Servidor activo en http://localhost:${PORT}`);
});
