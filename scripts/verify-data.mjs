import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { faqSections } from '../src/data/faq.js';
import { posts } from '../src/data/posts.js';
import { products } from '../src/data/products.js';
import { promotions } from '../src/data/promotions.js';
import { homeData, siteConfig } from '../src/data/site.js';
import { authors, categories, productCategories, promotionCategories, tags } from '../src/data/taxonomies.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');

// 1. Semampire catalog & content assertions
assert.equal(products.length, 20, 'Expected all 20 Semampire menu products');
assert.equal(posts.length, 4, 'Expected 4 Semampire posts & outlets');
assert.equal(siteConfig.outlets.length, 2, 'Expected 2 Semampire outlets (Blok M & Wisma Subud)');
assert.equal(productCategories.length, 3, 'Expected 3 product categories (coffee, non-coffee, pastry)');
assert.ok(promotions.length >= 2, 'Expected Semampire promotions');
assert.ok(faqSections.length >= 2, 'Expected FAQ sections');

// 2. Every product has slug, name, valid positive price, local image on disk, and category
for (const prod of products) {
  assert.ok(prod.slug && prod.name, `Product ${prod.id} missing slug/name`);
  assert.ok(prod.price > 0, `Product ${prod.slug} missing valid price`);
  assert.ok(prod.image?.startsWith('/images/'), `Product ${prod.slug} must use local /images/ asset`);
  assert.ok(prod.categories.length > 0, `Product ${prod.slug} missing categories`);
  await fs.access(path.join(PUBLIC_DIR, prod.image.slice(1)));
}

// 3. Every post has local featuredImage, taxonomy IDs, and valid RichContent blocks
const validCatIds = new Set(categories.map((c) => c.id));
const validTagIds = new Set(tags.map((t) => t.id));
const validAuthorIds = new Set(authors.map((a) => a.id));
for (const post of posts) {
  assert.ok(post.slug && post.title, `Post ${post.id} missing slug/title`);
  assert.ok(post.featuredImage?.startsWith('/images/'), `Post ${post.slug} must use local /images/ asset`);
  await fs.access(path.join(PUBLIC_DIR, post.featuredImage.slice(1)));
  assert.ok(Array.isArray(post.categoryIds) && post.categoryIds.length > 0, `Post ${post.slug} missing categoryIds`);
  for (const cid of post.categoryIds) assert.ok(validCatIds.has(cid), `Post ${post.slug} invalid categoryId ${cid}`);
  assert.ok(Array.isArray(post.tagIds), `Post ${post.slug} missing tagIds`);
  for (const tid of post.tagIds) assert.ok(validTagIds.has(tid), `Post ${post.slug} invalid tagId ${tid}`);
  assert.ok(validAuthorIds.has(post.authorId), `Post ${post.slug} invalid authorId ${post.authorId}`);
  assert.ok(Array.isArray(post.blocks) && post.blocks.length > 0, `Post ${post.slug} has empty blocks`);
  for (const blk of post.blocks) {
    assert.ok(blk.type === 'p' && Array.isArray(blk.runs), `Post ${post.slug} block must match RichContent schema`);
  }
}

// 4. Homepage product tabs & outlets resolve cleanly
const prodSlugs = new Set(products.map((p) => p.slug));
for (const tab of homeData.productTabs) {
  for (const slug of tab.slugs) {
    assert.ok(prodSlugs.has(slug), `Homepage tab "${tab.label}" product slug missing: ${slug}`);
  }
}

// 5. Verify installable Kasir PWA manifest, Service Worker, and PNG icons on disk
const manifestRaw = await fs.readFile(path.join(PUBLIC_DIR, 'manifest.webmanifest'), 'utf8');
const manifest = JSON.parse(manifestRaw);
assert.equal(manifest.display, 'standalone', 'PWA manifest must use standalone display');
assert.ok(manifest.start_url.startsWith('/kasir'), 'PWA manifest start_url must launch /kasir');
assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2, 'PWA manifest needs 192 & 512 icons');
for (const icon of manifest.icons) {
  const iconPath = path.join(PUBLIC_DIR, icon.src.replace(/^\/+/, ''));
  const stat = await fs.stat(iconPath);
  assert.ok(stat.size > 1000, `PWA icon ${icon.src} must be a valid non-empty file`);
}
await fs.access(path.join(PUBLIC_DIR, 'sw.js'));
await fs.access(path.join(PUBLIC_DIR, 'icons/apple-touch-icon.png'));
const custManifestRaw = await fs.readFile(path.join(PUBLIC_DIR, 'manifest-customer.webmanifest'), 'utf8');
const custManifest = JSON.parse(custManifestRaw);
assert.equal(custManifest.display, 'standalone', 'Customer PWA manifest must use standalone display');
assert.equal(custManifest.scope, '/', 'Customer PWA manifest scope must include landing page / and /order');
assert.ok(custManifest.start_url.startsWith('/order'), 'Customer PWA start_url must launch /order');
await fs.access(path.join(ROOT, 'kasir.html'));
await fs.access(path.join(PUBLIC_DIR, 'images/semampire-logo-wide.png'));
await fs.access(path.join(PUBLIC_DIR, 'images/semampire-logo-square.png'));
await fs.access(path.join(PUBLIC_DIR, 'images/semampire-trailer-cutout.png'));
await fs.access(path.join(PUBLIC_DIR, 'images/outlet-blokm-trailer.jpg'));

// 6. Ensure zero dangerouslySetInnerHTML usage anywhere in src/
async function scanDir(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await scanDir(full);
    } else if (/\.(jsx?|css)$/.test(entry.name)) {
      const src = await fs.readFile(full, 'utf8');
      assert.ok(!src.includes('dangerouslySetInnerHTML'), `Found dangerouslySetInnerHTML in ${full}`);
    }
  }
}
await scanDir(path.join(ROOT, 'src'));

console.log('ALL SEMAMPIRE & PWA ASSERTIONS PASSED:', {
  products: products.length,
  posts: posts.length,
  outlets: siteConfig.outlets.length,
  categories: categories.length,
  tags: tags.length,
  authors: authors.length,
  promotionCategories: promotionCategories.length,
  pwaStartUrl: manifest.start_url,
  pwaIcons: manifest.icons.length,
});
