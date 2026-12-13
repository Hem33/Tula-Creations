const express = require('express');
const path = require('path');
const fs = require('fs');
const { DatabaseManager } = require('./src/db');
const { ensureGeneratedModels } = require('./src/utils/glbGenerator');
const { createAdminRouter } = require('./src/routes/admin');
const { createProductsRouter } = require('./src/routes/products');
const { createOrdersRouter } = require('./src/routes/orders');
const { createAppointmentsRouter } = require('./src/routes/appointments');
const { createCustomersRouter } = require('./src/routes/customers');

async function createApp({ dbPath, uploadsDir } = {}) {
  const rootDir = __dirname;
  const resolvedDbPath = dbPath || process.env.DB_PATH || path.join(rootDir, 'tula_shringar.db');
  const resolvedUploadsDir = uploadsDir || path.join(rootDir, 'uploads');

  fs.mkdirSync(path.join(resolvedUploadsDir, 'products'), { recursive: true });
  fs.mkdirSync(path.join(resolvedUploadsDir, 'models'), { recursive: true });
  ensureGeneratedModels(path.join(resolvedUploadsDir, 'models'));

  const db = new DatabaseManager(resolvedDbPath);
  await db.init();

  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true }));

  // Serve uploaded images and .glb/.gltf 3D models with proper MIME types
  app.use(
    '/uploads',
    express.static(resolvedUploadsDir, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.glb')) {
          res.setHeader('Content-Type', 'model/gltf-binary');
        } else if (filePath.endsWith('.gltf')) {
          res.setHeader('Content-Type', 'model/gltf+json');
        }
        res.setHeader('Access-Control-Allow-Origin', '*');
      },
    })
  );

  // Serve static frontend files (with manifest MIME type for PWA)
  const publicDir = path.join(rootDir, 'public');
  app.use(
    express.static(publicDir, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.webmanifest')) {
          res.setHeader('Content-Type', 'application/manifest+json');
        }
      },
    })
  );

  // REST API endpoints
  app.use('/api/admin', createAdminRouter(db));
  app.use('/api/customers', createCustomersRouter(db));
  app.use('/api/products', createProductsRouter(db, resolvedUploadsDir));
  app.use('/api/orders', createOrdersRouter(db));
  app.use('/api/appointments', createAppointmentsRouter(db));

  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', brand: 'Tula Shringar', owner: 'Tejal Patel' });
  });

  // Clean routes for Storefront and Admin POS
  app.get('/admin', (req, res) => {
    res.sendFile(path.join(publicDir, 'admin.html'));
  });

  app.get('/', (req, res) => {
    res.sendFile(path.join(publicDir, 'index.html'));
  });

  return { app, db };
}

if (require.main === module) {
  const portFlagIdx = process.argv.indexOf('--port');
  const PORT = (portFlagIdx !== -1 && process.argv[portFlagIdx + 1]) || process.env.PORT || 3000;
  createApp()
    .then(({ app }) => {
      app.listen(PORT, () => {
        console.log(`Tula Shringar Omnichannel Server running at http://localhost:${PORT}`);
        console.log(`Customer Storefront: http://localhost:${PORT}/`);
        console.log(`Tejal's Admin & POS: http://localhost:${PORT}/admin (Default PIN: 1234)`);
      });
    })
    .catch((err) => {
      console.error('Failed to start Tula Shringar server:', err);
      process.exit(1);
    });
}

module.exports = { createApp };
