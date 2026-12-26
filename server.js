import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import identifyHandler from './api/identify.js';
import scanHandler from './api/scan.js';
import logPriceHandler from './api/log-price.js';
import configHandler from './api/config.js';
import accountActionHandler from './api/account-action.js';
import pricePageHandler from './api/price-page.js';
import sitemapHandler from './api/sitemap.js';
import adminHandler from './api/admin.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 3000;
const HOST = '0.0.0.0';

app.set('trust proxy', true);
app.use(express.json({ limit: '15mb' }));

// API routes matching the original /api/* serverless endpoints
app.all('/api/identify', (req, res) => identifyHandler(req, res));
app.all('/api/scan', (req, res) => scanHandler(req, res));
app.all('/api/log-price', (req, res) => logPriceHandler(req, res));
app.all('/api/config', (req, res) => configHandler(req, res));
app.all('/api/account-action', (req, res) => accountActionHandler(req, res));
app.all('/api/admin', (req, res) => adminHandler(req, res));
app.get('/api/price-page', (req, res) => pricePageHandler(req, res));
app.get('/api/sitemap', (req, res) => sitemapHandler(req, res));

// Server-rendered programmatic SEO pages & XML sitemap (matching vercel.json rewrites)
app.get('/sitemap.xml', (req, res) => sitemapHandler(req, res));
app.get('/price', (req, res) => pricePageHandler(req, res));
app.get('/price/:slug', (req, res) => pricePageHandler(req, res));
app.get('/price/:slug/:currency', (req, res) => pricePageHandler(req, res));
app.get('/privacy', (req, res) => res.sendFile(path.join(__dirname, 'privacy.html')));
app.get('/terms', (req, res) => res.sendFile(path.join(__dirname, 'terms.html')));

// Block direct static access to server source, SQL schemas, package manifests, or hidden files
app.use((req, res, next) => {
  const reqPath = req.path.toLowerCase();
  if (
    reqPath.startsWith('/api/') ||
    reqPath.startsWith('/node_modules/') ||
    reqPath.startsWith('/.') ||
    reqPath.endsWith('.sql') ||
    reqPath === '/package.json' ||
    reqPath === '/package-lock.json' ||
    reqPath === '/server.js' ||
    reqPath === '/readme.md'
  ) {
    return res.status(404).json({ error: 'Not found' });
  }
  next();
});

app.use(express.static(__dirname, { dotfiles: 'ignore' }));

app.use((req, res) => {
  if (req.method === 'GET') {
    return res.sendFile(path.join(__dirname, 'index.html'));
  }
  res.status(404).json({ error: 'Not found' });
});

app.listen(PORT, HOST, () => {
  console.log(`Zilar server listening on http://${HOST}:${PORT}`);
});
