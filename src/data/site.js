export const siteConfig = {
  name: 'Semampire — Street Slow Bar & Coffee Space',
  shortName: 'Semampire',
  tagline: 'Mampir sebentar, seduh perlahan.',
  logo: '/images/semampire-logo-square.png',
  logoWide: '/images/semampire-logo-wide.png',
  footerLogo: '/images/semampire-logo-wide.png',
  patternBg: '/images/about-combi-blue.jpg',
  navLeft: [
    { label: 'HOME', to: '/' },
    { label: 'MENU', to: '/our-menu' },
    { label: 'LOKASI', to: '/category/outlet' },
    { label: 'CERITA', to: '/about-us' },
  ],
  navRight: [
    { label: 'KONTAK', to: '/kontak' },
    { label: 'ORDER MEJA', to: '/order', accent: true },
  ],
  mobileNav: [
    { label: 'HOME', to: '/' },
    { label: 'MENU SEMAMPIRE', to: '/our-menu' },
    { label: 'LOKASI BLOK M & SUBUD', to: '/category/outlet' },
    { label: 'CERITA KAMI', to: '/about-us' },
    { label: 'ORDER MEJA (QR)', to: '/order' },
    { label: 'KONTAK', to: '/kontak' },
  ],
  instagramAccounts: [
    {
      handle: '@semampire',
      label: 'Blok M · Coffee Trailer Slow Bar',
      href: 'https://www.instagram.com/semampire/',
    },
    {
      handle: '@semampiresubud',
      label: 'Wisma Subud · Cilandak',
      href: 'https://www.instagram.com/semampiresubud/',
    },
  ],
  outlets: [
    {
      id: 'blok-m',
      slug: 'semampire-blok-m',
      name: 'Semampire Blok M',
      badge: 'Street Slow Bar · Coffee Trailer',
      handle: '@semampire',
      instagram: 'https://www.instagram.com/semampire/',
      address: 'Jl. Palatehan II, RT.2/RW.1, Melawai, Kec. Kebayoran Baru, Jakarta Selatan 12160',
      hours: 'Setiap hari · 16.00 – 23.00 WIB',
      vibe: 'Mobil kopi / trailer ikonik Semampire berwarna krem-oranye di Blok M dengan jendela kayu hangat untuk ngopi santai.',
      image: '/images/outlet-blokm-trailer.jpg',
      mapQuery: 'https://www.google.com/maps/search/?api=1&query=Semampire+Blok+M+Jl+Palatehan+II+Melawai+Jakarta+Selatan',
      mapEmbedUrl: 'https://www.google.com/maps?q=Jl.+Falatehan+II,+Melawai,+Kebayoran+Baru,+Jakarta+Selatan&hl=id&z=17&output=embed',
      highlights: [
        'Street slow bar coffee trailer ikonik untuk nongkrong sore–malam',
        'Kopi Susu Terjangkau & Mont Blanc diracik langsung di jendela bar',
        'Barista ramah & suasana santai pinggir jalan khas Blok M',
      ],
    },
    {
      id: 'subud',
      slug: 'semampire-subud',
      name: 'Semampire Subud',
      badge: 'Courtyard Coffee Space',
      handle: '@semampiresubud',
      instagram: 'https://www.instagram.com/semampiresubud/',
      address: 'Area Wisma Subud, Jl. RS. Fatmawati Raya No.52 (Jl. Cilandak Bawah I), Cilandak Barat, Jakarta Selatan 12430',
      hours: 'Setiap hari · 07.00 – 21.00 WIB',
      vibe: 'Ruang ngopi semi-outdoor yang rindang dan rumahan di Cilandak — pas untuk kopi pagi, WFC, dan ngobrol santai.',
      image: '/images/outlet-subud.jpg',
      mapQuery: 'https://www.google.com/maps/search/?api=1&query=Semampire+Subud+Wisma+Subud+Cilandak+Jakarta+Selatan',
      mapEmbedUrl: 'https://www.google.com/maps?q=Semampire+Subud,+Wisma+Subud,+Cilandak+Barat,+Jakarta+Selatan&hl=id&z=17&output=embed',
      highlights: [
        'Suasana rumahan semi-outdoor tenang & rindang di area Wisma Subud',
        'Cocok untuk kopi pagi (buka 07.00), WFC santai, & parkir memadai',
        'Favorit pengunjung: Mont Blanc, Matcha Kyoto & Banana Cake',
      ],
    },
  ],
  footer: {
    addressLines: [
      'Blok M: Jl. Palatehan II, Melawai, Kebayoran Baru, Jakarta Selatan',
      'Subud: Area Wisma Subud, Jl. Cilandak Bawah I, Cilandak Barat, Jakarta Selatan',
      'Buka Setiap Hari · Street Slow Bar & Courtyard Space',
    ],
    privacyLabel: 'KEBIJAKAN PRIVASI',
    privacyTo: '/privacy',
    copyright: '© 2026 SEMAMPIRE COFFEE · JAKARTA SELATAN',
    socials: [
      { name: 'Instagram @semampire', handle: '@semampire', href: 'https://www.instagram.com/semampire/', icon: 'instagram' },
      { name: 'Instagram @semampiresubud', handle: '@semampiresubud', href: 'https://www.instagram.com/semampiresubud/', icon: 'instagram' },
    ],
  },
};

export const homeData = {
  hero: {
    eyebrow: 'Jakarta Selatan · @semampire & @semampiresubud',
    title: 'Mampir Sebentar, Ngopi Santai Tanpa Sekat.',
    subtitle:
      'Dari mobil coffee trailer ikonik di Blok M hingga ruang rindang di Wisma Subud Cilandak — seduhan espresso, matcha Kyoto, dan banana cake hangat untuk semua penikmat kopi.',
    image: '/images/semampire-trailer-cutout.png',
    imageAlt: 'Mobil Coffee Trailer Semampire dengan jendela kayu hangat dan grafis SMPIRE oranye',
    primaryCta: { label: 'Lihat Menu', to: '/our-menu' },
    secondaryCta: { label: 'Pesan di Meja', to: '/order' },
    stats: [
      { value: '2 Spot', label: 'Blok M & Wisma Subud' },
      { value: 'Rp 16K+', label: 'Kopi, Matcha & Pastry' },
      { value: '07–23', label: 'Seduh Pagi hingga Malam' },
    ],
  },
  signatureSlugs: [
    'kopi-susu-terjangkau',
    'mont-blanc',
    'matcha-hakon-kyoto',
    'earl-grey-mont-blanc',
    'refreshment-americano',
    'banana-cake-chocochips',
    'paket-terjangkau-1',
    'sweet-dark-chocolate',
  ],
  productTabs: [
    {
      id: 'signature',
      label: 'SIGNATURE',
      slugs: [
        'kopi-susu-terjangkau',
        'mont-blanc',
        'earl-grey-mont-blanc',
        'refreshment-americano',
        'butterscotch-latte',
        'mocha',
      ],
    },
    {
      id: 'non-coffee',
      label: 'MATCHA & NON-COFFEE',
      slugs: [
        'matcha-hakon-kyoto',
        'matcha-homelab-g1',
        'sweet-dark-chocolate',
        'butterfly-brightness',
      ],
    },
    {
      id: 'pastry',
      label: 'PASTRY & PAKET',
      slugs: [
        'banana-cake-original',
        'banana-cake-chocochips',
        'donat-kampung',
        'paket-terjangkau-1',
        'paket-terjangkau-2',
        'paket-mampire',
      ],
    },
  ],
  brandHighlights: [
    {
      title: 'Street Slow Bar Tanpa Jarak',
      desc: 'Dari jendela kayu coffee trailer di Blok M, barista meracik langsung di depan Anda dengan obrolan santai.',
    },
    {
      title: 'Matcha Kyoto & Kopi House-Blend',
      desc: 'Mulai dari Kopi Susu Terjangkau, Mont Blanc zest jeruk, hingga ceremonial matcha Hakon No. 75 Kyoto.',
    },
    {
      title: 'Pop-Up & Coffee Trailer Event',
      desc: 'Hadirkan suasana hangat Semampire untuk gathering kantor, komunitas, intimate wedding, atau aktivasi brand.',
    },
  ],
  newsSlugs: ['semampire-blok-m', 'semampire-subud', 'cerita-kopi-susu-terjangkau', 'matcha-kyoto-di-subud'],
  locationSlugs: ['semampire-blok-m', 'semampire-subud'],
  contactBanner: {
    highlight: 'Mampir',
    titleLine1: 'ke Blok M atau',
    titleLine2: 'Wisma Subud Hari Ini',
    supportText: 'Tersedia Dine-In, Takeaway, Pop-Up Event & Coffee Trailer',
    buttonText: 'Hubungi Semampire',
    buttonTo: '/kontak',
    bgImage: '/images/outlet-subud.jpg',
  },
};

export const aboutData = {
  introHeading: 'SEMAMPIRE',
  introSubheading: 'DARI COFFEE TRAILER BLOK M KE WISMA SUBUD',
  introParagraphs: [
    [
      { text: 'Nama ' },
      { text: 'Semampire', bold: true },
      { text: ' lahir dari ajakan sederhana dalam bahasa Jawa: ' },
      { text: 'mampir', bold: true },
      { text: '. Tidak perlu ruang kaku atau jarak antara barista dan tamu — cukup berhenti sebentar, sapa kawan baru, dan nikmati seduhan hangat di pinggir jalan.' },
    ],
    [
      { text: 'Kami memulai perjalanan dengan memodifikasi sebuah ' },
      { text: 'mobil coffee trailer krem-oranye berjendela kayu', bold: true },
      { text: ' menjadi slow bar espresso berjalan di Jl. Palatehan II, Blok M, Jakarta Selatan (' },
      { text: '@semampire', bold: true },
      { text: '). Dari kopi sore hingga obrolan larut malam, kursi lipat di trotoar menjadi ruang temu lintas komunitas.' },
    ],
    [
      { text: 'Kini Semampire juga hadir di ruang rindang semi-outdoor ' },
      { text: 'Wisma Subud, Cilandak', bold: true },
      { text: ' (' },
      { text: '@semampiresubud', bold: true },
      { text: ') — membawa semangat yang sama sejak pagi hari: ' },
      { text: 'Kopi Susu Terjangkau', bold: true },
      { text: ', racikan ' },
      { text: 'Mont Blanc', bold: true },
      { text: ', matcha ceremonial Kyoto, hingga banana cake dan donat kampung hangat.' },
    ],
  ],
  visionTitle: 'FILOSOFI',
  visionText:
    'Menghadirkan kopi spesialti yang hangat, jujur, dan mudah didekati siapa saja — baik di pinggir jalan Blok M maupun di halaman rindang Wisma Subud.',
  missionTitle: 'KARAKTER',
  missions: [
    {
      icon: 'users',
      text: 'Slow bar tanpa jarak: setiap gelas diracik langsung di depan pelanggan dengan biji kopi pilihan dan matcha ceremonial.',
    },
    {
      icon: 'handshake',
      text: 'Harga bersahabat dengan kualitas kafe spesialti — tempat mampir harian untuk pekerja, komunitas motor, hingga tetangga sekitar.',
    },
  ],
  banner: {
    line1: 'MAMPIR',
    line2: 'SEBENTAR',
    hashtag: '#SemampireJakarta',
    bgImage: '/images/about-combi-blue.jpg',
  },
  halal: {
    image: '/images/outlet-subud.jpg',
    imageAlt: 'Suasana halaman semi-outdoor Semampire Subud Cilandak',
    heading: 'DUA SUASANA',
    subheading: 'STREET SLOW BAR BLOK M & COURTYARD SUBUD',
    paragraphs: [
      [
        { text: 'Di ' },
        { text: 'Blok M (@semampire)', bold: true },
        { text: ', mobil coffee trailer Semampire membuka jendela kayunya setiap sore hingga malam — menyajikan energi street coffee Jakarta Selatan yang hidup.' },
      ],
      [
        { text: 'Di ' },
        { text: 'Wisma Subud (@semampiresubud)', bold: true },
        { text: ', pepohonan teduh dan meja kayu terbuka menyambut Anda sejak pukul 07.00 pagi untuk ritual kopi pertama, kerja santai, atau paket sharing bersama teman.' },
      ],
    ],
    watermark: '#MAMPIRSEBENTAR',
  },
};

export const contactData = {
  formHeading: 'Kirim Pesan & Reservasi Event',
  phones: [
    { label: 'Instagram @semampire (Blok M)', href: 'https://www.instagram.com/semampire/' },
    { label: 'Instagram @semampiresubud (Wisma Subud)', href: 'https://www.instagram.com/semampiresubud/' },
  ],
  emails: [
    { address: 'hello@semampire.coffee', primary: true },
  ],
  openingHours: 'Subud 07.00 – 21.00 WIB · Blok M 16.00 – 23.00 WIB',
  instagram: {
    handle: '@semampire & @semampiresubud',
    href: 'https://www.instagram.com/semampiresubud/',
  },
};

export const privacyData = {
  title: 'Kebijakan Privasi',
  sections: [
    {
      heading: 'PRIVASI LAYANAN WEB & SEMAMPIRE POS',
      paragraphs: [
        'Website resmi dan aplikasi kasir PWA Semampire dirancang untuk melayani pemesanan di meja serta pencatatan transaksi operasional kedai di Blok M dan Wisma Subud.',
        'Data pesanan pelanggan (nama pemesan, nomor meja, dan catatan minuman) hanya digunakan untuk memproses pesanan di bar serta mencetak struk transaksi.',
      ],
    },
    {
      heading: 'PENYIMPANAN & KEAMANAN KASIR',
      paragraphs: [
        'Akun operasional dibagi berdasarkan peran akses (Kasir, Kepala Cafe, dan Owner) dengan sesi terenkripsi di database PostgreSQL milik kedai.',
      ],
    },
  ],
};

export const productServiceInfo = {
  deliveryNote: 'Tersedia Dine-In, Takeaway di Blok M & Wisma Subud, serta pesan-antar online.',
  highlights: [
    'Diracik segar setiap pesanan di Slow Bar',
    'Pilihan Espresso, Manual Brew & Matcha Kyoto',
    'Bisa pesan langsung lewat QR Meja tanpa antre',
    'Tersedia paket bundling untuk nongkrong bareng',
  ],
};

export const maintenanceData = {
  title: 'Sedang Menyeduh Batch Baru',
  description:
    'Terima kasih sudah mampir ke Semampire. Halaman ini sedang diperbarui — silakan kunjungi menu atau Instagram @semampire & @semampiresubud.',
};
