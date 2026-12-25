// Starter catalog of 60 high-demand global products so `/price`, `/price/:slug`,
// and `/sitemap.xml` have real, useful reference guides on Day 1.
// Whenever a product is scanned or logged in Supabase (`products`, `market_price_cache`,
// `crowdsourced_prices`), live database data automatically enriches or overrides these guides.

export const SEO_STARTER_CATALOG = [
  // Smartphones
  { slug: 'apple-iphone-16-pro-max-256gb', name: 'Apple iPhone 16 Pro Max (256GB)', brand: 'Apple', category: 'Smartphones', newUsd: [1150, 1299], usedUsd: [950, 1120] },
  { slug: 'apple-iphone-16-128gb', name: 'Apple iPhone 16 (128GB)', brand: 'Apple', category: 'Smartphones', newUsd: [760, 849], usedUsd: [620, 720] },
  { slug: 'apple-iphone-15-pro-max-256gb', name: 'Apple iPhone 15 Pro Max (256GB)', brand: 'Apple', category: 'Smartphones', newUsd: [980, 1150], usedUsd: [780, 920] },
  { slug: 'apple-iphone-15-128gb', name: 'Apple iPhone 15 (128GB)', brand: 'Apple', category: 'Smartphones', newUsd: [650, 749], usedUsd: [510, 610] },
  { slug: 'apple-iphone-14-pro-128gb', name: 'Apple iPhone 14 Pro (128GB)', brand: 'Apple', category: 'Smartphones', newUsd: [720, 850], usedUsd: [520, 640] },
  { slug: 'apple-iphone-13-128gb', name: 'Apple iPhone 13 (128GB)', brand: 'Apple', category: 'Smartphones', newUsd: [480, 599], usedUsd: [340, 440] },
  { slug: 'samsung-galaxy-s24-ultra-256gb', name: 'Samsung Galaxy S24 Ultra (256GB)', brand: 'Samsung', category: 'Smartphones', newUsd: [980, 1199], usedUsd: [760, 910] },
  { slug: 'samsung-galaxy-s24-128gb', name: 'Samsung Galaxy S24 (128GB)', brand: 'Samsung', category: 'Smartphones', newUsd: [650, 799], usedUsd: [490, 590] },
  { slug: 'samsung-galaxy-s23-ultra-256gb', name: 'Samsung Galaxy S23 Ultra (256GB)', brand: 'Samsung', category: 'Smartphones', newUsd: [740, 899], usedUsd: [540, 680] },
  { slug: 'samsung-galaxy-a55-5g-128gb', name: 'Samsung Galaxy A55 5G (128GB)', brand: 'Samsung', category: 'Smartphones', newUsd: [340, 430], usedUsd: [250, 320] },
  { slug: 'google-pixel-9-pro-128gb', name: 'Google Pixel 9 Pro (128GB)', brand: 'Google', category: 'Smartphones', newUsd: [899, 999], usedUsd: [690, 820] },
  { slug: 'google-pixel-8-pro-128gb', name: 'Google Pixel 8 Pro (128GB)', brand: 'Google', category: 'Smartphones', newUsd: [599, 749], usedUsd: [430, 550] },
  { slug: 'redmi-note-13-pro-256gb', name: 'Xiaomi Redmi Note 13 Pro (256GB)', brand: 'Xiaomi', category: 'Smartphones', newUsd: [250, 320], usedUsd: [180, 235] },

  // Laptops & Tablets
  { slug: 'apple-macbook-air-m3-13-256gb', name: 'Apple MacBook Air 13" M3 (8GB/256GB)', brand: 'Apple', category: 'Laptops', newUsd: [949, 1099], usedUsd: [760, 890] },
  { slug: 'apple-macbook-air-m2-13-256gb', name: 'Apple MacBook Air 13" M2 (8GB/256GB)', brand: 'Apple', category: 'Laptops', newUsd: [799, 949], usedUsd: [620, 750] },
  { slug: 'apple-macbook-air-m1-13-256gb', name: 'Apple MacBook Air 13" M1 (8GB/256GB)', brand: 'Apple', category: 'Laptops', newUsd: [599, 749], usedUsd: [430, 560] },
  { slug: 'apple-macbook-pro-14-m3-512gb', name: 'Apple MacBook Pro 14" M3 (512GB)', brand: 'Apple', category: 'Laptops', newUsd: [1399, 1599], usedUsd: [1120, 1320] },
  { slug: 'dell-xps-13-9340', name: 'Dell XPS 13 Laptop (Core Ultra)', brand: 'Dell', category: 'Laptops', newUsd: [1099, 1349], usedUsd: [820, 1020] },
  { slug: 'lenovo-thinkpad-x1-carbon-gen-11', name: 'Lenovo ThinkPad X1 Carbon Gen 11', brand: 'Lenovo', category: 'Laptops', newUsd: [1150, 1450], usedUsd: [750, 980] },
  { slug: 'hp-spectre-x360-14', name: 'HP Spectre x360 14" Laptop', brand: 'HP', category: 'Laptops', newUsd: [1199, 1449], usedUsd: [850, 1080] },
  { slug: 'asus-rog-zephyrus-g14', name: 'ASUS ROG Zephyrus G14 Gaming Laptop', brand: 'ASUS', category: 'Laptops', newUsd: [1299, 1599], usedUsd: [950, 1200] },
  { slug: 'apple-ipad-air-m2-11-128gb', name: 'Apple iPad Air 11" M2 (128GB)', brand: 'Apple', category: 'Tablets', newUsd: [549, 599], usedUsd: [430, 510] },
  { slug: 'apple-ipad-10th-gen-64gb', name: 'Apple iPad 10th Gen (64GB)', brand: 'Apple', category: 'Tablets', newUsd: [299, 349], usedUsd: [220, 275] },
  { slug: 'samsung-galaxy-tab-s9-128gb', name: 'Samsung Galaxy Tab S9 (128GB)', brand: 'Samsung', category: 'Tablets', newUsd: [649, 799], usedUsd: [480, 600] },

  // Audio
  { slug: 'apple-airpods-pro-2-usb-c', name: 'Apple AirPods Pro (2nd Gen, USB-C)', brand: 'Apple', category: 'Audio', newUsd: [189, 249], usedUsd: [130, 175] },
  { slug: 'apple-airpods-max', name: 'Apple AirPods Max Wireless Headphones', brand: 'Apple', category: 'Audio', newUsd: [449, 549], usedUsd: [320, 410] },
  { slug: 'sony-wh-1000xm5', name: 'Sony WH-1000XM5 Wireless Headphones', brand: 'Sony', category: 'Audio', newUsd: [298, 399], usedUsd: [210, 275] },
  { slug: 'sony-wh-1000xm4', name: 'Sony WH-1000XM4 Wireless Headphones', brand: 'Sony', category: 'Audio', newUsd: [228, 298], usedUsd: [145, 200] },
  { slug: 'bose-quietcomfort-ultra-headphones', name: 'Bose QuietComfort Ultra Headphones', brand: 'Bose', category: 'Audio', newUsd: [349, 429], usedUsd: [250, 320] },
  { slug: 'jbl-flip-6-bluetooth-speaker', name: 'JBL Flip 6 Portable Bluetooth Speaker', brand: 'JBL', category: 'Audio', newUsd: [95, 129], usedUsd: [65, 88] },
  { slug: 'jbl-charge-5-bluetooth-speaker', name: 'JBL Charge 5 Bluetooth Speaker', brand: 'JBL', category: 'Audio', newUsd: [139, 179], usedUsd: [95, 125] },
  { slug: 'beats-studio-pro', name: 'Beats Studio Pro Wireless Headphones', brand: 'Beats', category: 'Audio', newUsd: [179, 299], usedUsd: [125, 185] },

  // Gaming
  { slug: 'sony-playstation-5-slim-disc', name: 'Sony PlayStation 5 Slim (Disc Edition)', brand: 'Sony', category: 'Gaming', newUsd: [449, 499], usedUsd: [360, 425] },
  { slug: 'sony-playstation-5-digital', name: 'Sony PlayStation 5 Slim (Digital Edition)', brand: 'Sony', category: 'Gaming', newUsd: [399, 449], usedUsd: [320, 380] },
  { slug: 'sony-dualsense-wireless-controller', name: 'Sony DualSense PS5 Wireless Controller', brand: 'Sony', category: 'Gaming', newUsd: [65, 75], usedUsd: [42, 56] },
  { slug: 'nintendo-switch-oled', name: 'Nintendo Switch OLED Model', brand: 'Nintendo', category: 'Gaming', newUsd: [299, 349], usedUsd: [225, 275] },
  { slug: 'microsoft-xbox-series-x', name: 'Microsoft Xbox Series X (1TB)', brand: 'Microsoft', category: 'Gaming', newUsd: [449, 499], usedUsd: [340, 415] },
  { slug: 'microsoft-xbox-series-s-512gb', name: 'Microsoft Xbox Series S (512GB)', brand: 'Microsoft', category: 'Gaming', newUsd: [249, 299], usedUsd: [175, 225] },
  { slug: 'meta-quest-3-128gb', name: 'Meta Quest 3 VR Headset (128GB)', brand: 'Meta', category: 'Gaming', newUsd: [429, 499], usedUsd: [330, 400] },
  { slug: 'valve-steam-deck-oled-512gb', name: 'Valve Steam Deck OLED (512GB)', brand: 'Valve', category: 'Gaming', newUsd: [529, 549], usedUsd: [420, 490] },

  // Wearables & Cameras
  { slug: 'apple-watch-series-10-42mm', name: 'Apple Watch Series 10 (GPS, 42mm)', brand: 'Apple', category: 'Wearables', newUsd: [359, 399], usedUsd: [280, 340] },
  { slug: 'apple-watch-ultra-2', name: 'Apple Watch Ultra 2 (49mm)', brand: 'Apple', category: 'Wearables', newUsd: [719, 799], usedUsd: [560, 660] },
  { slug: 'samsung-galaxy-watch-7-44mm', name: 'Samsung Galaxy Watch 7 (44mm)', brand: 'Samsung', category: 'Wearables', newUsd: [269, 329], usedUsd: [190, 250] },
  { slug: 'canon-eos-r50-camera-kit', name: 'Canon EOS R50 Mirrorless Camera Kit', brand: 'Canon', category: 'Cameras', newUsd: [679, 799], usedUsd: [520, 630] },
  { slug: 'sony-zv-e10-camera', name: 'Sony ZV-E10 Vlogging Camera', brand: 'Sony', category: 'Cameras', newUsd: [598, 699], usedUsd: [450, 560] },
  { slug: 'dji-mini-4-pro-drone', name: 'DJI Mini 4 Pro Drone (RC 2)', brand: 'DJI', category: 'Cameras', newUsd: [759, 959], usedUsd: [590, 740] },
  { slug: 'gopro-hero-13-black', name: 'GoPro HERO13 Black Action Camera', brand: 'GoPro', category: 'Cameras', newUsd: [349, 399], usedUsd: [260, 320] },

  // Home, Appliances & Lifestyle
  { slug: 'dyson-airwrap-multi-styler', name: 'Dyson Airwrap Multi-Styler Complete', brand: 'Dyson', category: 'Beauty & Home', newUsd: [499, 599], usedUsd: [350, 450] },
  { slug: 'dyson-v15-detect-vacuum', name: 'Dyson V15 Detect Cordless Vacuum', brand: 'Dyson', category: 'Home', newUsd: [599, 749], usedUsd: [420, 550] },
  { slug: 'ninja-dualzone-air-fryer', name: 'Ninja Foodi DualZone Air Fryer', brand: 'Ninja', category: 'Home', newUsd: [149, 199], usedUsd: [95, 135] },
  { slug: 'ecoflow-river-2-power-station', name: 'EcoFlow RIVER 2 Portable Power Station', brand: 'EcoFlow', category: 'Power & Tech', newUsd: [179, 239], usedUsd: [125, 165] },
  { slug: 'starlink-standard-kit', name: 'Starlink Standard Satellite Internet Kit', brand: 'Starlink', category: 'Power & Tech', newUsd: [349, 599], usedUsd: [240, 420] },
  { slug: 'amazon-kindle-paperwhite-16gb', name: 'Amazon Kindle Paperwhite (16GB)', brand: 'Amazon', category: 'Tech', newUsd: [139, 159], usedUsd: [95, 125] },
  { slug: 'logitech-mx-master-3s', name: 'Logitech MX Master 3S Wireless Mouse', brand: 'Logitech', category: 'Tech', newUsd: [89, 99], usedUsd: [58, 76] },

  // Sneakers & Everyday Gear
  { slug: 'nike-air-force-1-07-white', name: "Nike Air Force 1 '07 (Triple White)", brand: 'Nike', category: 'Sneakers', newUsd: [95, 115], usedUsd: [55, 80] },
  { slug: 'nike-dunk-low-panda', name: 'Nike Dunk Low Retro (Black/White)', brand: 'Nike', category: 'Sneakers', newUsd: [95, 125], usedUsd: [60, 88] },
  { slug: 'adidas-samba-og', name: 'Adidas Samba OG Sneakers', brand: 'Adidas', category: 'Sneakers', newUsd: [90, 110], usedUsd: [55, 78] },
  { slug: 'new-balance-9060', name: 'New Balance 9060 Sneakers', brand: 'New Balance', category: 'Sneakers', newUsd: [135, 160], usedUsd: [85, 118] },
  { slug: 'stanley-quencher-40oz-tumbler', name: 'Stanley Quencher H2.0 Tumbler (40 oz)', brand: 'Stanley', category: 'Lifestyle', newUsd: [38, 45], usedUsd: [22, 32] },
  { slug: 'anker-powercore-20000-power-bank', name: 'Anker 20,000mAh Portable Charger', brand: 'Anker', category: 'Tech', newUsd: [39, 59], usedUsd: [24, 36] },
];

export const SEO_STARTER_BY_SLUG = new Map(SEO_STARTER_CATALOG.map((item) => [item.slug, item]));

export const SEO_CURRENCIES = [
  { code: 'USD', symbol: '$', label: 'US Dollar' },
  { code: 'NGN', symbol: '₦', label: 'Nigerian Naira' },
  { code: 'GBP', symbol: '£', label: 'British Pound' },
  { code: 'EUR', symbol: '€', label: 'Euro' },
  { code: 'CAD', symbol: 'CA$', label: 'Canadian Dollar' },
  { code: 'AUD', symbol: 'A$', label: 'Australian Dollar' },
  { code: 'INR', symbol: '₹', label: 'Indian Rupee' },
  { code: 'GHS', symbol: 'GH₵', label: 'Ghanaian Cedi' },
  { code: 'KES', symbol: 'KSh', label: 'Kenyan Shilling' },
  { code: 'ZAR', symbol: 'R', label: 'South African Rand' },
];

export const SEO_CURRENCY_MAP = new Map(SEO_CURRENCIES.map((c) => [c.code, c]));

// Used only when frankfurter.dev fails or is temporarily unreachable, so price guides stay functional.
const FALLBACK_USD_RATES = {
  USD: 1,
  NGN: 1550,
  GBP: 0.79,
  EUR: 0.92,
  CAD: 1.42,
  AUD: 1.58,
  INR: 85,
  GHS: 15.2,
  KES: 129,
  ZAR: 18.2,
};

export async function getUsdExchangeRate(targetCurrency) {
  const code = String(targetCurrency || 'USD').toUpperCase();
  if (code === 'USD') return 1;
  try {
    const res = await fetch(`https://api.frankfurter.dev/v2/rate/usd/${code.toLowerCase()}`, {
      signal: AbortSignal.timeout(3000),
    });
    if (res.ok) {
      const data = await res.json();
      if (typeof data?.rate === 'number' && data.rate > 0) {
        return data.rate;
      }
    }
  } catch {
    // Fall back gracefully below
  }
  return FALLBACK_USD_RATES[code] || null;
}

export async function getRateToTarget(fromCurrency, toCurrency) {
  const from = String(fromCurrency || 'USD').toUpperCase();
  const to = String(toCurrency || 'USD').toUpperCase();
  if (from === to) return 1;
  try {
    const res = await fetch(`https://api.frankfurter.dev/v2/rate/${from.toLowerCase()}/${to.toLowerCase()}`, {
      signal: AbortSignal.timeout(3000),
    });
    if (res.ok) {
      const data = await res.json();
      if (typeof data?.rate === 'number' && data.rate > 0) return data.rate;
    }
  } catch {
    // Fallback ratio via USD approximation
  }
  const fromUsd = FALLBACK_USD_RATES[from];
  const toUsd = FALLBACK_USD_RATES[to];
  if (fromUsd && toUsd) return toUsd / fromUsd;
  return null;
}

export function formatMoney(amount, currencyCode) {
  if (!Number.isFinite(amount)) return '—';
  const info = SEO_CURRENCY_MAP.get(currencyCode) || { symbol: `${currencyCode} ` };
  const decimals = amount >= 100 || ['NGN', 'KES', 'INR'].includes(currencyCode) ? 0 : 2;
  const rounded = decimals === 0 ? Math.round(amount) : Math.round(amount * 100) / 100;
  return `${info.symbol}${rounded.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function roundNiceAmount(amount, currencyCode) {
  if (!Number.isFinite(amount)) return null;
  if (currencyCode === 'NGN' && amount > 10000) return Math.round(amount / 1000) * 1000;
  if (amount >= 500) return Math.round(amount);
  return Math.round(amount * 100) / 100;
}
