import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { posts as staticPosts } from '../data/posts';
import { products as staticProducts } from '../data/products';
import { homeData, siteConfig } from '../data/site';
import { posApi } from '../utils/posApi';

const CATEGORY_INFO = {
  coffee: { id: 1, slug: 'coffee', name: 'Coffee' },
  'non-coffee': { id: 2, slug: 'non-coffee', name: 'Non Coffee' },
  pastry: { id: 3, slug: 'pastry', name: 'Pastry & Paket' },
};

const DEFAULT_LANDING = {
  hero: {
    eyebrow: homeData.hero.eyebrow,
    title: homeData.hero.title,
    subtitle: homeData.hero.subtitle,
    image: homeData.hero.image,
    imageAlt: homeData.hero.imageAlt,
    primaryCtaLabel: homeData.hero.primaryCta.label,
    secondaryCtaLabel: homeData.hero.secondaryCta.label,
    stats: homeData.hero.stats,
  },
  tickerItems: [
    'SEMAMPIRE.',
    'BLOK M COFFEE TRAILER',
    'WISMA SUBUD CILANDAK',
    'KOPI SUSU TERJANGKAU',
    'MONT BLANC',
    'MATCHA CEREMONIAL KYOTO',
    'BANANA CAKE & DONAT',
    'JAKARTA SELATAN',
  ],
  experience: {
    eyebrow: 'Semampire Experience · Jakarta Selatan',
    title: 'Ngopi Santai di Jalanan, atau Hadirkan Semampire ke Acaramu',
    desc: 'Baik mampir sore di Coffee Trailer Blok M, kerja santai di halaman rindang Wisma Subud, maupun menghadirkan coffee bar Semampire untuk pop-up dan gathering — setiap gelas selalu diracik segar dengan rasa yang jujur.',
    ctaLabel: 'Booking Event & Pop-Up',
    highlights: homeData.brandHighlights,
  },
};

const DEFAULT_JOURNAL = staticPosts
  .filter((p) => p.categories.includes('article'))
  .map((p) => ({
    id: p.id,
    slug: p.slug,
    title: p.title,
    date: p.date,
    dateFormatted: p.dateFormatted,
    excerpt: p.excerpt,
    featuredImage: p.featuredImage,
    paragraphs: p.blocks.filter((b) => b.type === 'p').map((b) => b.runs.map((r) => r.text).join('')),
  }));

const STATIC_BY_ID = Object.fromEntries(staticProducts.map((p) => [p.id, p]));

function normalizeDbProduct(row) {
  const fallback = STATIC_BY_ID[row.product_id];
  const cat = CATEGORY_INFO[row.category_slug] || CATEGORY_INFO.coffee;
  const img = row.image_url || fallback?.image || '/images/menu-kopi-susu.jpg';
  return {
    id: row.product_id,
    slug: row.slug || fallback?.slug || `menu-${row.product_id}`,
    name: row.name,
    price: Number(row.price) || fallback?.price || 28000,
    hpp: row.hpp ?? fallback?.hpp ?? 0,
    description: row.description || fallback?.description || '',
    categories: [cat],
    image: img,
    thumbnail: img,
    images: [{ src: img, thumbnail: img, alt: row.name }],
    stockQty: row.stock_qty ?? null,
    isAvailable: row.is_available !== false,
    averageRating: fallback?.averageRating || 4.9,
    reviewCount: fallback?.reviewCount || 24,
  };
}

function journalEntryToPost(item, idx) {
  const paras = Array.isArray(item.paragraphs) && item.paragraphs.length > 0
    ? item.paragraphs
    : [item.excerpt || ''];
  return {
    id: Number(item.id) || 100 + idx,
    slug: item.slug || `cerita-${idx + 1}`,
    title: item.title || 'Cerita Semampire',
    date: item.date || new Date().toISOString().slice(0, 10),
    dateFormatted: item.dateFormatted || item.date || '',
    excerpt: item.excerpt || paras[0] || '',
    featuredImage: item.featuredImage || '/images/menu-mont-blanc.jpg',
    categories: ['article'],
    categoryIds: [1],
    tags: ['slow-bar'],
    tagIds: [3],
    author: 'semampire',
    authorId: 1,
    blocks: paras.filter(Boolean).map((text) => ({ type: 'p', runs: [{ text }] })),
  };
}

function outletToPost(outlet, idx) {
  const staticMatch = staticPosts.find((p) => p.slug === outlet.slug);
  return {
    id: staticMatch?.id || 200 + idx,
    slug: outlet.slug || `semampire-${outlet.id || idx + 1}`,
    title: staticMatch?.title || `${outlet.name} — ${outlet.badge || 'Coffee Space'}`,
    date: staticMatch?.date || '2026-09-10',
    dateFormatted: staticMatch?.dateFormatted || 'Semampire',
    excerpt: outlet.vibe || outlet.address || '',
    featuredImage: outlet.image || '/images/outlet-subud.jpg',
    categories: ['outlet'],
    categoryIds: [2],
    tags: ['slow-bar'],
    tagIds: [3],
    author: 'semampire',
    authorId: 1,
    blocks: [
      { type: 'p', runs: [{ text: outlet.vibe || '' }] },
      {
        type: 'p',
        runs: [
          { text: 'Alamat: ', bold: true },
          { text: `${outlet.address || ''} · ` },
          { text: outlet.hours || '', bold: true },
        ],
      },
    ],
  };
}

const DEFAULT_FEATURES = {
  loyaltyPointsEnabled: true,
  pointsPerAmount: 10000,
};

const CmsContext = createContext({
  landing: DEFAULT_LANDING,
  outlets: siteConfig.outlets,
  journal: DEFAULT_JOURNAL,
  features: DEFAULT_FEATURES,
  journalPosts: staticPosts.filter((p) => p.categories.includes('article')),
  allPosts: staticPosts,
  products: staticProducts,
  allProducts: staticProducts,
  refreshCms: () => {},
});

export function CmsProvider({ children }) {
  const [landing, setLanding] = useState(DEFAULT_LANDING);
  const [outlets, setOutlets] = useState(siteConfig.outlets);
  const [journal, setJournal] = useState(DEFAULT_JOURNAL);
  const [features, setFeatures] = useState(DEFAULT_FEATURES);
  const [allProducts, setAllProducts] = useState(staticProducts);

  const refreshCms = useCallback(async () => {
    try {
      const data = await posApi.publicCms();
      if (data?.landing?.hero) {
        setLanding({
          hero: { ...DEFAULT_LANDING.hero, ...data.landing.hero },
          tickerItems:
            Array.isArray(data.landing.tickerItems) && data.landing.tickerItems.length > 0
              ? data.landing.tickerItems
              : DEFAULT_LANDING.tickerItems,
          experience: {
            ...DEFAULT_LANDING.experience,
            ...(data.landing.experience || {}),
          },
        });
      }
      if (Array.isArray(data?.outlets) && data.outlets.length > 0) {
        setOutlets(data.outlets);
      }
      if (Array.isArray(data?.journal)) {
        setJournal(data.journal);
      }
      if (data?.features && typeof data.features === 'object') {
        setFeatures({
          loyaltyPointsEnabled: data.features.loyaltyPointsEnabled !== false,
          pointsPerAmount: Number(data.features.pointsPerAmount) || 10000,
        });
      }
      if (Array.isArray(data?.products) && data.products.length > 0) {
        setAllProducts(data.products.map(normalizeDbProduct));
      }
    } catch {
      // Keep static fallback seamlessly when API/Docker DB is offline
    }
  }, []);

  useEffect(() => {
    refreshCms();
  }, [refreshCms]);

  const value = useMemo(() => {
    const visibleProducts = allProducts.filter((p) => p.isAvailable !== false);
    const journalPosts = journal.map(journalEntryToPost);
    const outletPosts = outlets.map(outletToPost);
    return {
      landing,
      outlets,
      journal,
      features,
      journalPosts,
      allPosts: [...outletPosts, ...journalPosts],
      products: visibleProducts.length > 0 ? visibleProducts : allProducts,
      allProducts,
      refreshCms,
    };
  }, [landing, outlets, journal, features, allProducts, refreshCms]);

  return <CmsContext.Provider value={value}>{children}</CmsContext.Provider>;
}

export function useCms() {
  return useContext(CmsContext);
}
