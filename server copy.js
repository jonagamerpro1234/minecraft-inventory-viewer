const express = require('express');
const multer = require('multer');
const fs = require('fs');
const nbt = require('prismarine-nbt');
const path = require('path');

const app = express();
const upload = multer({ dest: 'uploads/' });

app.use(express.static('public'));

app.post('/upload', upload.single('file'), (req, res) => {
  const filePath = req.file.path;

  fs.readFile(filePath, (err, data) => {
    if (err) {
      cleanup();
      return res.status(500).json({ error: 'Error al leer archivo' });
    }

    nbt.parse(data, (err, nbtData) => {
      if (err) {
        cleanup();
        return res.status(400).json({ error: 'Error al parsear NBT' });
      }

      try {

        // 📦 Inventario
        const rawInventory = nbtData.value?.Inventory?.value?.value || [];

        const inventory = rawInventory
          //.filter(item => item?.value?.id) // Validamos que tenga datos mínimos
          .map(item => {
            return {
              id: item.id.value,
              Count: item.Count.value,
              Slot: item.Slot.value
            };
          });

        res.json({
          inventory
        });
      } catch (ex) {
        console.error('Error procesando inventario:', ex);
        res.status(500).json({ error: 'Error procesando inventario' });
      } finally {
        cleanup();
      }
    });
  });

  function cleanup() {
    fs.unlink(filePath, () => {});
  }
});

const PORT = 3000;
app.listen(PORT, () => {
  console.log(`Servidor activo en http://localhost:${PORT}`);
});
