import fs from 'node:fs';
import path from 'node:path';

const SITE_URL = 'https://beingvaidya.com';
const DOCTOR_PORTAL_URL = 'https://doctor.beingvaidya.com';
const PLAY_STORE_URL =
  'https://play.google.com/store/apps/details?id=com.beingvaidya.beingvaidya&pcampaignid=web_share';
const APP_STORE_URL =
  'https://apps.apple.com/us/app/beingvaidya/id6757095539';
const RTDB_BASE = 'https://beingvaidya-1f663-default-rtdb.firebaseio.com';

const ROOT = process.cwd();
const DIST = path.join(ROOT, 'dist');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function copyDir(src, dest) {
  if (!fs.existsSync(src)) return;
  ensureDir(dest);
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(s, d);
    } else {
      fs.copyFileSync(s, d);
    }
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function slugify(text, fallbackId) {
  const base = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  const shortId = String(fallbackId || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(-6);
  return base ? `${base}-${shortId || 'item'}` : `post-${shortId || 'item'}`;
}

function inferCategory(rawCat, title) {
  const c = String(rawCat || '').trim().toLowerCase();
  if (c === 'jobs' || c === 'events' || c === 'news' || c === 'research') {
    return c[0].toUpperCase() + c.slice(1);
  }
  const t = String(title || '').toLowerCase();
  if (/(job|hiring|vacancy|career|opening)/.test(t)) return 'Jobs';
  if (/(event|webinar|workshop|conference|meetup|cme|seminar)/.test(t)) return 'Events';
  if (/(news|update|report|announce|notification|circular)/.test(t)) return 'News';
  if (/(research|study|journal|thesis|paper|clinical)/.test(t)) return 'Research';
  return rawCat ? String(rawCat).trim() : 'Updates';
}

function parseDynamicDateMs(val) {
  if (val == null) return 0;
  if (typeof val === 'number') {
    if (val > 1e12) return val;
    if (val > 1e9) return val * 1000;
    return 0;
  }
  const s = String(val).replace(/[\u202f\u00a0]/g, ' ').trim();
  if (!s) return 0;
  if (/^\d+$/.test(s)) {
    const n = Number(s);
    if (n > 1e12) return n;
    if (n > 1e9) return n * 1000;
  }
  // dd-MM-yyyy [HH:mm[:ss]] or dd/MM/yyyy [HH:mm[:ss]]
  const dmy = s.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (dmy) {
    const day = Number(dmy[1]);
    const mon = Number(dmy[2]) - 1;
    const year = Number(dmy[3]);
    const hr = Number(dmy[4] || 0);
    const min = Number(dmy[5] || 0);
    const sec = Number(dmy[6] || 0);
    // Treat stored local IST time accurately
    const dt = new Date(Date.UTC(year, mon, day, hr, min, sec) - 5.5 * 3600 * 1000);
    if (!Number.isNaN(dt.getTime())) return dt.getTime();
  }
  const parsed = Date.parse(s);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function extractDateMs(data) {
  const keys = [
    'postDateTime',
    'post_date_time',
    'postDate',
    'postedOn',
    'timestamp',
    'createdAt',
    'created_at',
    'date',
    'time',
    'datetime',
    'dateTime',
  ];
  for (const k of keys) {
    if (data && Object.prototype.hasOwnProperty.call(data, k)) {
      const ms = parseDynamicDateMs(data[k]);
      if (ms > 0) return ms;
    }
  }
  if (data && typeof data === 'object') {
    for (const v of Object.values(data)) {
      if (v && typeof v === 'object') {
        const ms = extractDateMs(v);
        if (ms > 0) return ms;
      }
    }
  }
  return 0;
}

function formatDate(ms) {
  if (!ms || ms <= 0) return 'Recent';
  try {
    return new Date(ms).toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return '';
  }
}

async function fetchJson(url, retries = 3) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      clearTimeout(timer);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText}`);
      }
      return await res.json();
    } catch (err) {
      console.warn(`Attempt ${attempt}/${retries} failed for ${url}:`, err.message);
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 1000 * attempt));
      }
    }
  }
  return null;
}

function normalizeCollection(raw, defaultCat) {
  if (!raw || typeof raw !== 'object') return [];
  const list = [];
  let order = 0;
  for (const [id, data] of Object.entries(raw)) {
    order++;
    if (!data || typeof data !== 'object') continue;
    const title = String(data.name || data.title || '').trim();
    if (!title) continue;
    const description = String(data.description || '').trim();
    const imageUrl = String(data.img_url || data.imageUrl || '').trim();
    const externalLink = String(data.drive_link || data.url || '').trim();
    const category = defaultCat || inferCategory(data.category, title);
    const dateMs = extractDateMs(data);
    list.push({
      id,
      order,
      slug: slugify(title, id),
      title,
      description,
      imageUrl,
      externalLink,
      category,
      dateMs,
      isoDate: dateMs > 0 ? new Date(dateMs).toISOString() : new Date().toISOString(),
    });
  }
  list.sort((a, b) => (b.dateMs - a.dateMs) || (b.order - a.order));
  return list;
}

function renderHeader(activePath = '/') {
  const navItem = (href, label) =>
    `<li><a href="${href}" class="${activePath === href ? 'active' : ''}">${label}</a></li>`;
  return `
  <header class="site-header">
    <div class="container header-inner">
      <a href="/" class="brand">
        <img src="/logo-bv.png" alt="Being Vaidya Logo">
        <span>Being Vaidya</span>
      </a>
      <button class="menu-toggle" aria-label="Toggle Menu">&#9776;</button>
      <nav aria-label="Main Navigation">
        <ul class="nav-links" id="mobile-menu">
          ${navItem('/', 'Home')}
          ${navItem('/updates/', 'Updates')}
          ${navItem('/events/', 'Events')}
          ${navItem('/jobs/', 'Jobs')}
          <li><a href="/yukti/" class="nav-pill">Yukti App</a></li>
          <li><a href="${DOCTOR_PORTAL_URL}" target="_blank" rel="noopener noreferrer" class="nav-doctor">Doctor Portal</a></li>
        </ul>
      </nav>
    </div>
  </header>`;
}

function renderFooter() {
  return `
  <footer class="site-footer" id="contact">
    <div class="container">
      <div class="footer-grid">
        <div>
          <h4>Being Vaidya</h4>
          <p style="font-size: 0.92rem; opacity: 0.85; max-width: 360px;">
            India's trusted digital ecosystem for Ayurveda doctors, PG scholars, and students — clinical tools, updates, events, and careers.
          </p>
          <div class="social-row">
            <a href="https://www.instagram.com/being_vaidya?utm_source=ig_web_button_share_sheet&igsh=ZDNlZDc0MzIxNw==" target="_blank" rel="noopener noreferrer" aria-label="Instagram"><i class="fab fa-instagram"></i></a>
            <a href="https://x.com/BeingVaidya" target="_blank" rel="noopener noreferrer" aria-label="X / Twitter"><i class="fab fa-twitter"></i></a>
            <a href="https://www.linkedin.com/company/being-vaidya" target="_blank" rel="noopener noreferrer" aria-label="LinkedIn"><i class="fab fa-linkedin"></i></a>
            <a href="https://youtube.com/@beingvaidya1234" target="_blank" rel="noopener noreferrer" aria-label="YouTube"><i class="fab fa-youtube"></i></a>
          </div>
        </div>
        <div>
          <h4>Explore</h4>
          <ul class="footer-links">
            <li><a href="/updates/">Ayurveda Updates &amp; News</a></li>
            <li><a href="/events/">Events &amp; Webinars</a></li>
            <li><a href="/jobs/">Ayurveda Jobs</a></li>
            <li><a href="/yukti/">Yukti AIAPGET &amp; NTET App</a></li>
            <li><a href="${DOCTOR_PORTAL_URL}" target="_blank" rel="noopener noreferrer">Doctor Web Portal</a></li>
          </ul>
        </div>
        <div>
          <h4>Contact &amp; App</h4>
          <ul class="footer-links">
            <li><a href="mailto:support.beingvaidya@gmail.com">support.beingvaidya@gmail.com</a></li>
            <li><a href="tel:+917013246776">+91 7013246776</a></li>
            <li><a href="${PLAY_STORE_URL}" target="_blank" rel="noopener noreferrer">Google Play Store</a></li>
            <li><a href="${APP_STORE_URL}" target="_blank" rel="noopener noreferrer">Apple App Store</a></li>
          </ul>
        </div>
      </div>
      <div class="footer-bottom">
        <span>&copy; ${new Date().getFullYear()} Being Vaidya. All rights reserved.</span>
        <span>Empowering 25,000+ Ayurveda Professionals</span>
      </div>
    </div>
  </footer>`;
}

function renderLayout({
  title,
  description,
  canonicalPath,
  ogImage = `${SITE_URL}/logo-bv.png`,
  ogType = 'website',
  jsonLd = null,
  activePath = '/',
  extraHead = '',
  bodyHtml,
}) {
  const canonicalUrl = `${SITE_URL}${canonicalPath}`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  <link rel="canonical" href="${canonicalUrl}">
  <link rel="icon" href="/images/favicon.ico" type="image/x-icon">

  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:type" content="${ogType}">
  <meta property="og:url" content="${canonicalUrl}">
  <meta property="og:image" content="${escapeHtml(ogImage)}">
  <meta property="og:site_name" content="Being Vaidya">

  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escapeHtml(title)}">
  <meta name="twitter:description" content="${escapeHtml(description)}">
  <meta name="twitter:image" content="${escapeHtml(ogImage)}">

  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.0/css/all.min.css">
  <link rel="stylesheet" href="/styles.css">
  ${extraHead}
  ${jsonLd ? `<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>` : ''}
</head>
<body>
  ${renderHeader(activePath)}
  <main>${bodyHtml}</main>
  ${renderFooter()}
  <script src="/live-sync.js" defer></script>
</body>
</html>`;
}

function renderPostCard(post, baseRoute) {
  const detailUrl = `${baseRoute}${post.slug}/`;
  const fullShareUrl = `${SITE_URL}${detailUrl}`;
  const shortDesc =
    post.description.length > 140
      ? `${post.description.slice(0, 140)}...`
      : post.description || 'Read the full Ayurveda update on Being Vaidya.';
  return `
  <article class="card" data-post-id="${escapeHtml(post.id)}" data-category="${escapeHtml(post.category.toLowerCase())}">
    ${post.imageUrl ? `<a href="${detailUrl}"><img src="${escapeHtml(post.imageUrl)}" alt="${escapeHtml(post.title)}" class="card-img" loading="lazy"></a>` : ''}
    <div class="card-body">
      <span class="tag">${escapeHtml(post.category)}</span>
      <h3 class="card-title"><a href="${detailUrl}">${escapeHtml(post.title)}</a></h3>
      <p class="card-desc">${escapeHtml(shortDesc)}</p>
      <div class="card-meta">
        <span>${escapeHtml(formatDate(post.dateMs))}</span>
        <div class="card-actions">
          <button type="button" class="card-share-btn" data-native-share data-share-url="${escapeHtml(fullShareUrl)}" data-share-title="${escapeHtml(post.title)}" aria-label="Share ${escapeHtml(post.title)}">
            <i class="fas fa-share-alt"></i> Share
          </button>
          <a href="${detailUrl}" class="card-link">Read More &rarr;</a>
        </div>
      </div>
    </div>
  </article>`;
}

function writePage(relPath, html) {
  const fullPath = path.join(DIST, relPath);
  ensureDir(path.dirname(fullPath));
  fs.writeFileSync(fullPath, html, 'utf8');
}

async function build() {
  console.log('Building BeingVaidya SEO website...');
  fs.rmSync(DIST, { recursive: true, force: true });
  ensureDir(DIST);

  // Copy static assets
  copyDir(path.join(ROOT, 'images'), path.join(DIST, 'images'));
  copyDir(path.join(ROOT, 'yukti'), path.join(DIST, 'yukti'));
  for (const file of ['logo-bv.png', 'playstore.png', 'appstore.svg', 'yukti-style.css']) {
    const src = path.join(ROOT, file);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(DIST, file));
  }
  fs.copyFileSync(path.join(ROOT, 'src', 'styles.css'), path.join(DIST, 'styles.css'));
  fs.copyFileSync(path.join(ROOT, 'src', 'live-sync.js'), path.join(DIST, 'live-sync.js'));

  // Fetch live data from Firebase RTDB (key-ordered last N for fast, reliable Netlify builds)
  const [fetchedPosts, fetchedJobs, fetchedEventBanner] = await Promise.all([
    fetchJson(`${RTDB_BASE}/posts.json?orderBy=%22$key%22&limitToLast=250`),
    fetchJson(`${RTDB_BASE}/jobs.json?orderBy=%22$key%22&limitToLast=100`),
    fetchJson(`${RTDB_BASE}/app_config/explore_event_banner.json`),
  ]);

  const cacheFile = path.join(ROOT, 'data', 'fallback-cache.json');
  let cache = {};
  if (fs.existsSync(cacheFile)) {
    try {
      cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    } catch (_) {}
  }

  const rawPosts = fetchedPosts || cache.rawPosts || null;
  const rawJobs = fetchedJobs || cache.rawJobs || null;
  const rawEventBanner = fetchedEventBanner ?? cache.rawEventBanner ?? null;

  if (fetchedPosts || fetchedJobs) {
    ensureDir(path.dirname(cacheFile));
    fs.writeFileSync(
      cacheFile,
      JSON.stringify({ rawPosts, rawJobs, rawEventBanner }),
      'utf8'
    );
  }

  const allPosts = normalizeCollection(rawPosts, null);
  const explicitJobs = normalizeCollection(rawJobs, 'Jobs');
  const postJobs = allPosts.filter((p) => p.category === 'Jobs');
  const allJobs = [...explicitJobs, ...postJobs].sort((a, b) => b.dateMs - a.dateMs).slice(0, 50);
  const allEvents = allPosts.filter((p) => p.category === 'Events').slice(0, 50);
  const allUpdates = allPosts.filter((p) => p.category !== 'Jobs').slice(0, 50);

  let featuredEventText = '';
  if (typeof rawEventBanner === 'string') {
    featuredEventText = rawEventBanner.trim();
  } else if (rawEventBanner && typeof rawEventBanner === 'object') {
    featuredEventText = String(
      rawEventBanner.info_text || rawEventBanner.text || rawEventBanner.details || ''
    ).trim();
  }

  const sitemapUrls = ['/', '/updates/', '/events/', '/jobs/', '/yukti/'];

  // 1. Home Page
  const latestUpdates = allUpdates.slice(0, 6);
  const latestJobs = allJobs.slice(0, 3);
  const homeHtml = renderLayout({
    title: 'Being Vaidya — Ayurveda Updates, Events, Jobs & Doctor Practice Portal',
    description:
      'Join 25,000+ Ayurveda doctors and students on Being Vaidya. Get latest Ayurveda updates, events, jobs, clinical Rx tools on web, and Yukti AIAPGET prep.',
    canonicalPath: '/',
    activePath: '/',
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: 'Being Vaidya',
      url: SITE_URL,
      logo: `${SITE_URL}/logo-bv.png`,
      sameAs: [
        'https://www.instagram.com/being_vaidya',
        'https://x.com/BeingVaidya',
        'https://www.linkedin.com/company/being-vaidya',
        'https://youtube.com/@beingvaidya1234',
      ],
    },
    bodyHtml: `
      <section class="hero">
        <div class="container hero-grid">
          <div>
            <span class="hero-badge">&#127807; Trusted by 25,000+ Ayurveda Professionals</span>
            <h1>Think Ayurveda.<br>Think <span>Being Vaidya</span>.</h1>
            <p>
              Your complete Ayurveda ecosystem: verified clinical updates, conferences &amp; events, career opportunities, AIAPGET prep with Yukti, and a dedicated Web Portal for Ayurveda doctors.
            </p>
            <div class="hero-actions">
              <a href="${DOCTOR_PORTAL_URL}" target="_blank" rel="noopener noreferrer" class="btn btn-gold">
                <i class="fas fa-stethoscope"></i> Open Doctor Web Portal
              </a>
              <a href="/updates/" class="btn btn-outline-light">
                Explore Live Updates &rarr;
              </a>
            </div>
            <div class="store-badges" id="download">
              <a href="${PLAY_STORE_URL}" target="_blank" rel="noopener noreferrer" aria-label="Get it on Google Play">
                <img src="/playstore.png" alt="Download Being Vaidya on Google Play">
              </a>
              <a href="${APP_STORE_URL}" target="_blank" rel="noopener noreferrer" aria-label="Download on the App Store">
                <img src="/appstore.svg" alt="Download Being Vaidya on App Store">
              </a>
            </div>
          </div>
          <div class="hero-card">
            <div class="hero-ecosystem">
              <a href="/updates/" class="hero-eco-item">
                <div class="hero-eco-icon"><i class="fas fa-newspaper"></i></div>
                <div>
                  <strong style="display:block; font-size:0.98rem;">Ayurveda Updates &amp; News</strong>
                  <span style="font-size:0.84rem; opacity:0.85;">Circulars, research &amp; community notices</span>
                </div>
              </a>
              <a href="/events/" class="hero-eco-item">
                <div class="hero-eco-icon"><i class="fas fa-calendar-alt"></i></div>
                <div>
                  <strong style="display:block; font-size:0.98rem;">Events &amp; Webinars</strong>
                  <span style="font-size:0.84rem; opacity:0.85;">CME workshops, seminars &amp; conferences</span>
                </div>
              </a>
              <a href="/jobs/" class="hero-eco-item">
                <div class="hero-eco-icon"><i class="fas fa-briefcase-medical"></i></div>
                <div>
                  <strong style="display:block; font-size:0.98rem;">Ayurveda Jobs</strong>
                  <span style="font-size:0.84rem; opacity:0.85;">Medical officer, lecturer &amp; clinic roles</span>
                </div>
              </a>
              <a href="${DOCTOR_PORTAL_URL}" target="_blank" rel="noopener noreferrer" class="hero-eco-item">
                <div class="hero-eco-icon"><i class="fas fa-stethoscope"></i></div>
                <div>
                  <strong style="display:block; font-size:0.98rem;">Doctor Web Portal</strong>
                  <span style="font-size:0.84rem; opacity:0.85;">Rx, Bills, Diet Charts &amp; Patient CRM</span>
                </div>
              </a>
            </div>
          </div>
        </div>
      </section>

      <section class="section">
        <div class="container">
          <div class="section-header">
            <div>
              <h2 class="section-title">Latest Ayurveda Updates &amp; Events</h2>
              <p class="section-subtitle">Public notifications, clinical circulars, workshops, and research synced from Being Vaidya.</p>
            </div>
            <a href="/updates/" class="btn btn-outline-green">View All Updates &rarr;</a>
          </div>
          <div class="grid-3" data-live-feed="updates" data-live-limit="6">
            ${latestUpdates.length
        ? latestUpdates.map((p) => renderPostCard(p, '/updates/')).join('')
        : '<p>Check back soon for the latest Ayurveda updates.</p>'
      }
          </div>
        </div>
      </section>

      <section class="section section-alt">
        <div class="container grid-2" style="align-items: center;">
          <div>
            <span class="tag">For Ayurveda Practitioners</span>
            <h2 class="section-title">One-Stop Digital Practice for Doctors</h2>
            <p class="section-subtitle" style="margin-bottom: 18px;">
              Run your clinic from desktop or mobile with Being Vaidya Doctor Membership:
            </p>
            <ul style="list-style: none; display: grid; gap: 10px; margin-bottom: 24px; color: var(--text);">
              <li>&#9989; Prescription, Bill &amp; Diet Chart PDF Generators</li>
              <li>&#9989; Patient Clinical Records &amp; Prakrithi Assessment</li>
              <li>&#9989; Public Clinic Website &amp; App Directory Visibility</li>
              <li>&#9989; Ayurvedic Products &amp; Formulations Catalog</li>
            </ul>
            <a href="${DOCTOR_PORTAL_URL}" target="_blank" rel="noopener noreferrer" class="btn btn-green">
              Launch Doctor Web Portal &rarr;
            </a>
          </div>
          <div class="card" style="padding: 28px;">
            <span class="tag" style="background: #fff3e0; color: #ef6c00;">AIAPGET &amp; NTET Prep</span>
            <h3 class="card-title" style="font-size: 1.4rem;">Crack AIAPGET with Yukti</h3>
            <p class="card-desc">
              Unlimited mock tests, 1v1 quiz battles, live All-India rank predictions, and subject-wise practice built by Being Vaidya.
            </p>
            <div>
              <a href="/yukti/" class="btn btn-outline-green">Explore Yukti App &rarr;</a>
            </div>
          </div>
        </div>
      </section>

      ${latestJobs.length
        ? `<section class="section">
              <div class="container">
                <div class="section-header">
                  <div>
                    <h2 class="section-title">Latest Ayurveda Jobs &amp; Opportunities</h2>
                    <p class="section-subtitle">Medical officer openings, lecturer positions, and clinic roles.</p>
                  </div>
                  <a href="/jobs/" class="btn btn-outline-green">All Jobs &rarr;</a>
                </div>
                <div class="grid-3" data-live-feed="jobs" data-live-limit="3">
                  ${latestJobs.map((j) => renderPostCard(j, '/jobs/')).join('')}
                </div>
              </div>
            </section>`
        : ''
      }
    `,
  });
  writePage('index.html', homeHtml);

  // 2. Listing & Detail helper
  function buildSectionPages({ items, baseRoute, title, description, feedType, schemaType, bannerHtml = '' }) {
    const listHtml = renderLayout({
      title: `${title} | Being Vaidya`,
      description,
      canonicalPath: baseRoute,
      activePath: baseRoute,
      bodyHtml: `
        <section class="page-hero">
          <div class="container">
            <h1>${escapeHtml(title)}</h1>
            <p>${escapeHtml(description)}</p>
          </div>
        </section>
        <section class="section">
          <div class="container">
            ${bannerHtml}
            <div class="grid-3" data-live-feed="${feedType}">
              ${items.length
          ? items.map((item) => renderPostCard(item, baseRoute)).join('')
          : '<p>No items published yet. Check back soon or open the Being Vaidya app.</p>'
        }
            </div>
          </div>
        </section>
      `,
    });
    writePage(path.join(baseRoute.replace(/^\/|\/$/g, ''), 'index.html'), listHtml);

    for (const item of items) {
      const canonicalPath = `${baseRoute}${item.slug}/`;
      sitemapUrls.push(canonicalPath);
      const schema =
        schemaType === 'Event'
          ? {
            '@context': 'https://schema.org',
            '@type': 'Event',
            name: item.title,
            description: item.description.slice(0, 260),
            startDate: item.isoDate,
            image: item.imageUrl || `${SITE_URL}/logo-bv.png`,
            organizer: { '@type': 'Organization', name: 'Being Vaidya', url: SITE_URL },
          }
          : schemaType === 'JobPosting'
            ? {
              '@context': 'https://schema.org',
              '@type': 'JobPosting',
              title: item.title,
              description: item.description.slice(0, 500),
              datePosted: item.isoDate,
              hiringOrganization: { '@type': 'Organization', name: 'Being Vaidya', sameAs: SITE_URL },
            }
            : {
              '@context': 'https://schema.org',
              '@type': 'NewsArticle',
              headline: item.title,
              description: item.description.slice(0, 260),
              datePublished: item.isoDate,
              image: item.imageUrl || `${SITE_URL}/logo-bv.png`,
              publisher: {
                '@type': 'Organization',
                name: 'Being Vaidya',
                logo: { '@type': 'ImageObject', url: `${SITE_URL}/logo-bv.png` },
              },
            };

      const shareUrl = `${SITE_URL}${canonicalPath}`;
      const waShareText = encodeURIComponent(
        `${item.title}\n\nRead full details here: ${shareUrl}\n\nDownload Being Vaidya for more Ayurveda ${title.toLowerCase()}: ${PLAY_STORE_URL}`
      );

      const detailHtml = renderLayout({
        title: `${item.title} | Being Vaidya`,
        description: item.description.slice(0, 155) || title,
        canonicalPath,
        activePath: baseRoute,
        ogImage: item.imageUrl || `${SITE_URL}/logo-bv.png`,
        ogType: 'article',
        jsonLd: schema,
        bodyHtml: `
          <div class="container">
            <article class="article-wrap">
              <div class="breadcrumbs">
                <a href="/">Home</a> / <a href="${baseRoute}">${escapeHtml(title)}</a>
              </div>
              <span class="tag">${escapeHtml(item.category)}</span>
              <h1 style="font-size: clamp(1.5rem, 2.8vw, 2.2rem); color: var(--green-dark); margin-bottom: 10px;">${escapeHtml(item.title)}</h1>
              <p style="font-size: 0.9rem; color: var(--muted); margin-bottom: 12px;">Published ${escapeHtml(formatDate(item.dateMs))}</p>

              <div class="share-bar">
                <span style="font-size: 0.88rem; font-weight: 600; color: var(--muted);">Share this ${escapeHtml(item.category)}:</span>
                <a href="https://wa.me/?text=${waShareText}" target="_blank" rel="noopener noreferrer" class="share-btn share-btn-whatsapp">
                  <i class="fab fa-whatsapp"></i> WhatsApp
                </a>
                <button type="button" class="share-btn" data-copy-link="${escapeHtml(shareUrl)}">
                  <i class="fas fa-link"></i> Copy Link
                </button>
                <button type="button" class="share-btn" data-native-share data-share-url="${escapeHtml(shareUrl)}" data-share-title="${escapeHtml(item.title)}">
                  <i class="fas fa-share-alt"></i> Share
                </button>
              </div>

              ${item.imageUrl ? `<img src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.title)}" class="article-cover">` : ''}
              <div class="article-content">${escapeHtml(item.description)}</div>
              ${item.externalLink
            ? `<div style="margin-bottom: 16px;">
                       <a href="${escapeHtml(item.externalLink)}" target="_blank" rel="noopener noreferrer" class="btn btn-green">Open Official Link / Attachment &rarr;</a>
                     </div>`
            : ''
          }

              <div class="app-promo-box">
                <h3>Want more Ayurveda ${escapeHtml(item.category)} &amp; updates like this?</h3>
                <p>Join 25,000+ Ayurveda doctors and students on the Being Vaidya app for instant job alerts, clinical updates, events, and doctor tools.</p>
                <div class="store-badges">
                  <a href="${PLAY_STORE_URL}" target="_blank" rel="noopener noreferrer" aria-label="Get it on Google Play">
                    <img src="/playstore.png" alt="Download Being Vaidya on Google Play">
                  </a>
                  <a href="${APP_STORE_URL}" target="_blank" rel="noopener noreferrer" aria-label="Download on the App Store">
                    <img src="/appstore.svg" alt="Download Being Vaidya on App Store">
                  </a>
                </div>
              </div>
            </article>
          </div>
        `,
      });
      writePage(path.join(baseRoute.replace(/^\/|\/$/g, ''), item.slug, 'index.html'), detailHtml);
    }
  }

  const updateCategories = ['All', ...new Set(allUpdates.map((p) => p.category))];
  const updatesFilterHtml = `
    <div class="filter-bar" data-filter-bar>
      ${updateCategories
      .map(
        (cat, i) =>
          `<button type="button" class="filter-pill ${i === 0 ? 'active' : ''}" data-filter-cat="${escapeHtml(cat.toLowerCase())}">${escapeHtml(cat)}</button>`
      )
      .join('')}
    </div>`;

  buildSectionPages({
    items: allUpdates,
    baseRoute: '/updates/',
    title: 'Ayurveda Updates & News',
    description: 'Latest 50 Ayurveda circulars, clinical updates, research highlights, and community announcements.',
    feedType: 'updates',
    schemaType: 'NewsArticle',
    bannerHtml: updatesFilterHtml,
  });

  const eventBannerHtml = featuredEventText
    ? `<div class="card" style="padding: 22px; margin-bottom: 28px; border-left: 5px solid var(--gold);">
         <span class="tag" style="background: #fff3e0; color: #ef6c00;">Featured Event Notice</span>
         <div style="white-space: pre-line; font-size: 0.96rem;">${escapeHtml(featuredEventText)}</div>
       </div>`
    : '';

  buildSectionPages({
    items: allEvents,
    baseRoute: '/events/',
    title: 'Ayurveda Events & Webinars',
    description: 'Upcoming Ayurveda conferences, CME workshops, live webinars, and community meetups.',
    feedType: 'events',
    schemaType: 'Event',
    bannerHtml: eventBannerHtml,
  });

  buildSectionPages({
    items: allJobs,
    baseRoute: '/jobs/',
    title: 'Ayurveda Jobs & Vacancies',
    description: 'Verified Ayurveda medical officer, lecturer, BAMS/MD doctor, and clinic career opportunities.',
    feedType: 'jobs',
    schemaType: 'JobPosting',
  });

  // 3. Yukti App Page (/yukti/)
  const yuktiSource = path.join(ROOT, 'yukti.html');
  if (fs.existsSync(yuktiSource)) {
    let yuktiHtml = fs.readFileSync(yuktiSource, 'utf8');
    yuktiHtml = yuktiHtml
      .replace('href="yukti-style.css"', 'href="/yukti-style.css"')
      .replace(/src="logo-bv\.png"/g, 'src="/logo-bv.png"')
      .replace(/src="playstore\.png"/g, 'src="/playstore.png"')
      .replace(/src="appstore\.svg"/g, 'src="/appstore.svg"')
      .replace(/src="yukti\//g, 'src="/yukti/')
      .replace(/href="index\.html"/g, 'href="/"')
      .replace(
        '</head>',
        `  <link rel="canonical" href="${SITE_URL}/yukti/">\n  <link rel="icon" href="/images/favicon.ico" type="image/x-icon">\n</head>`
      );
    writePage('yukti/index.html', yuktiHtml);
  }

  // 4. sitemap.xml & robots.txt
  const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemapUrls
      .map(
        (u) => `  <url>
    <loc>${SITE_URL}${u}</loc>
    <changefreq>${u === '/' || u === '/updates/' ? 'daily' : 'weekly'}</changefreq>
    <priority>${u === '/' ? '1.0' : u.split('/').length <= 3 ? '0.8' : '0.7'}</priority>
  </url>`
      )
      .join('\n')}
</urlset>
`;
  writePage('sitemap.xml', sitemapXml);

  const robotsTxt = `User-agent: *
Allow: /

Sitemap: ${SITE_URL}/sitemap.xml
`;
  writePage('robots.txt', robotsTxt);

  console.log(
    `Built ${sitemapUrls.length} SEO routes (${allUpdates.length} updates, ${allEvents.length} events, ${allJobs.length} jobs) into dist/`
  );
}

build();
