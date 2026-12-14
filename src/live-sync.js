// Mobile navigation toggle
const toggleBtn = document.querySelector('.menu-toggle');
const navMenu = document.querySelector('#mobile-menu');

if (toggleBtn && navMenu) {
  toggleBtn.addEventListener('click', () => {
    navMenu.classList.toggle('active');
  });

  document.addEventListener('click', (event) => {
    if (!navMenu.contains(event.target) && !toggleBtn.contains(event.target)) {
      navMenu.classList.remove('active');
    }
  });
}

// Share & Copy Link buttons on detail pages
document.querySelectorAll('[data-copy-link]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const url = btn.getAttribute('data-copy-link') || window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      const orig = btn.innerHTML;
      btn.innerHTML = '<i class="fas fa-check"></i> Link Copied!';
      setTimeout(() => {
        btn.innerHTML = orig;
      }, 2200);
    } catch (_) {
      window.prompt('Copy this link:', url);
    }
  });
});

document.addEventListener('click', async (event) => {
  const btn = event.target.closest('[data-native-share]');
  if (!btn) return;
  const url = btn.getAttribute('data-share-url') || window.location.href;
  const title = btn.getAttribute('data-share-title') || document.title;
  if (navigator.share) {
    try {
      await navigator.share({ title, text: `${title} — Read on Being Vaidya`, url });
    } catch (_) {}
  } else {
    window.open(
      `https://wa.me/?text=${encodeURIComponent(`${title}\n\n${url}\n\nGet more Ayurveda updates & jobs on Being Vaidya!`)}`,
      '_blank',
      'noopener,noreferrer'
    );
  }
});

// Category filter pills on /updates/ (and any page with [data-filter-bar])
const filterBar = document.querySelector('[data-filter-bar]');
if (filterBar) {
  const buttons = filterBar.querySelectorAll('[data-filter-cat]');
  const feed = document.querySelector('[data-live-feed]');

  const applyFilter = (selectedCat) => {
    if (!feed) return;
    const cards = feed.querySelectorAll('.card');
    cards.forEach((card) => {
      const cat = (card.getAttribute('data-category') || '').toLowerCase();
      const show = selectedCat === 'all' || cat === selectedCat;
      card.style.display = show ? '' : 'none';
    });
  };

  buttons.forEach((btn) => {
    btn.addEventListener('click', () => {
      buttons.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const selected = (btn.getAttribute('data-filter-cat') || 'all').toLowerCase();
      applyFilter(selected);
    });
  });
}

function formatLiveDateTime(item) {
  const keys = [
    'postDateTime', 'post_date_time', 'postDate', 'postedOn',
    'timestamp', 'createdAt', 'created_at', 'date', 'time', 'datetime', 'dateTime'
  ];
  let ms = Date.now();
  for (const k of keys) {
    const val = item && item[k];
    if (val == null) continue;
    if (typeof val === 'number') {
      ms = val < 1e12 ? val * 1000 : val;
      break;
    }
    const parsed = Date.parse(String(val).replace(/[\u202f\u00a0]/g, ' ').trim());
    if (!Number.isNaN(parsed)) {
      ms = parsed;
      break;
    }
  }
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
  } catch (_) {
    return 'Just now';
  }
}

// Live sync for newly added Firebase RTDB items between static rebuilds
(async function syncLatestUpdates() {
  const container = document.querySelector('[data-live-feed]');
  if (!container) return;

  const feedType = container.getAttribute('data-live-feed'); // 'updates' | 'events' | 'jobs'
  const limit = Number(container.getAttribute('data-live-limit') || 50);
  const existingIds = new Set(
    Array.from(container.querySelectorAll('[data-post-id]')).map((el) =>
      el.getAttribute('data-post-id')
    )
  );

  try {
    const endpoint =
      feedType === 'jobs'
        ? 'https://beingvaidya-1f663-default-rtdb.firebaseio.com/jobs.json?orderBy=%22$key%22&limitToLast=100'
        : 'https://beingvaidya-1f663-default-rtdb.firebaseio.com/posts.json?orderBy=%22$key%22&limitToLast=150';

    const res = await fetch(endpoint);
    if (!res.ok) return;
    const data = await res.json();
    if (!data || typeof data !== 'object') return;

    const entries = Object.entries(data)
      .filter(([, v]) => v && typeof v === 'object' && v.name)
      .filter(([id]) => !existingIds.has(id))
      .slice(-limit)
      .reverse();

    if (entries.length > 0 && existingIds.size === 0) {
      container.innerHTML = '';
    }

    const fragment = document.createDocumentFragment();
    for (const [id, item] of entries) {
      const title = String(item.name || '').trim();
      const desc = String(item.description || '').trim();
      const cat = String(item.category || (feedType === 'jobs' ? 'Jobs' : 'Updates')).trim();
      if (feedType === 'events' && cat.toLowerCase() !== 'events' && !title.toLowerCase().includes('event') && !title.toLowerCase().includes('webinar')) {
        continue;
      }

      const card = document.createElement('article');
      card.className = 'card';
      card.setAttribute('data-post-id', id);
      card.setAttribute('data-category', cat.toLowerCase());
      const safeLink = item.drive_link || item.url || 'https://play.google.com/store/apps/details?id=com.beingvaidya.beingvaidya';
      const dateLabel = formatLiveDateTime(item);
      const baseRoute =
        feedType === 'jobs' ? '/jobs/' : feedType === 'events' ? '/events/' : '/updates/';
      const slugBase = title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60);
      const shortId = id.toLowerCase().replace(/[^a-z0-9]/g, '').slice(-6);
      const slug = slugBase ? `${slugBase}-${shortId || 'item'}` : `post-${shortId || 'item'}`;
      const detailUrl = `${baseRoute}${slug}/`;
      const fullShareUrl = `https://beingvaidya.com${detailUrl}`;
      card.innerHTML = `
        ${item.img_url ? `<a href="${detailUrl}"><img src="${item.img_url}" alt="${title.replace(/"/g, '&quot;')}" class="card-img" loading="lazy"></a>` : ''}
        <div class="card-body">
          <span class="tag">${cat}</span>
          <h3 class="card-title"><a href="${detailUrl}">${title}</a></h3>
          <p class="card-desc">${desc.slice(0, 140)}${desc.length > 140 ? '...' : ''}</p>
          <div class="card-meta">
            <span>${dateLabel}</span>
            <div class="card-actions">
              <button type="button" class="card-share-btn" data-native-share data-share-url="${fullShareUrl}" data-share-title="${title.replace(/"/g, '&quot;')}">
                <i class="fas fa-share-alt"></i> Share
              </button>
              <a href="${detailUrl}" class="card-link">Read More &rarr;</a>
            </div>
          </div>
        </div>
      `;
      fragment.appendChild(card);
    }
    container.prepend(fragment);
  } catch (_) {
    // Static build content remains visible
  }
})();
