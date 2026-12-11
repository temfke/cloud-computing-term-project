import { initAuth, login, logout } from './auth.js';
import { listPhotos, createUpload, uploadToStorage } from './api.js';
import { trackLogin, trackUploadPhoto } from './analytics.js';

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const LINK_MAX_AGE_MS = 10 * 60 * 1000; // view links from the API last 15 minutes
const $ = (id) => document.getElementById(id);

const photosById = new Map(); // latest data from the API, for the lightbox
let lastFetch = 0;
let toastTimer;

function setStatus(text, kind = '') {
  clearTimeout(toastTimer);
  const el = $('status');
  el.textContent = text;
  el.classList.toggle('error', kind === 'error');
  el.classList.toggle('success', kind === 'success');
  if (text && kind !== 'error') toastTimer = setTimeout(() => { el.textContent = ''; }, 5000);
}

function isConfigured() {
  const c = window.APP_CONFIG || {};
  return Boolean(c.apiBaseUrl && c.tenantId && c.clientId && c.apiScope);
}

const dateFormat = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function formatDate(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : dateFormat.format(d);
}

// ---------- Gallery ----------

function buildCard(photo, index) {
  const card = document.createElement('li');
  card.className = 'card is-new';
  card.dataset.id = photo.id;
  card.dataset.status = photo.status;
  card.style.setProperty('--i', String(Math.min(index, 12)));
  card.addEventListener('animationend', (e) => {
    if (e.animationName === 'pop') card.classList.remove('is-new');
  });

  if (photo.status === 'ready' && photo.thumbnailUrl) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'card-media';
    button.setAttribute('aria-label', `${photo.fileName} büyüt`);
    const img = document.createElement('img');
    img.src = photo.thumbnailUrl;
    img.alt = photo.fileName;
    img.loading = 'lazy';
    img.decoding = 'async';
    button.append(img);
    button.addEventListener('click', () => openLightbox(photo.id));
    card.append(button);
  } else {
    card.classList.add('processing');
    const inner = document.createElement('div');
    inner.className = 'processing-inner';
    const spinner = document.createElement('span');
    spinner.className = 'spinner';
    spinner.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.textContent = 'Küçük resim hazırlanıyor…';
    inner.append(spinner, label);
    card.append(inner);
  }

  const meta = document.createElement('div');
  meta.className = 'card-meta';
  const name = document.createElement('span');
  name.className = 'name';
  name.textContent = photo.fileName; // textContent: file names are user input
  const time = document.createElement('time');
  time.dateTime = photo.createdAt ?? '';
  time.textContent = formatDate(photo.createdAt);
  meta.append(name, time);
  card.append(meta);
  return card;
}

// Keeps existing cards whose status did not change, so polling does not make
// the images flash; only new or changed cards are built (and animated).
function renderGallery(photos) {
  const list = $('gallery');
  const existing = new Map([...list.children].map((li) => [li.dataset.id, li]));

  photosById.clear();
  const cards = photos.map((photo, index) => {
    photosById.set(photo.id, photo);
    const old = existing.get(photo.id);
    return old && old.dataset.status === photo.status ? old : buildCard(photo, index);
  });
  list.replaceChildren(...cards);

  $('empty').hidden = photos.length > 0;
  $('photo-count').textContent = String(photos.length);
  $('ready-count').textContent = String(photos.filter((p) => p.status === 'ready').length);
  return photos;
}

async function refreshGallery() {
  const photos = await listPhotos();
  lastFetch = Date.now();
  return renderGallery(photos);
}

// The thumbnail is made asynchronously by the Lambda; poll briefly until it is ready.
async function waitForThumbnail(id, tries = 12) {
  for (let i = 0; i < tries; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const photos = await refreshGallery();
    if (photos.find((p) => p.id === id)?.status === 'ready') return true;
  }
  return false;
}

// ---------- Lightbox ----------

async function openLightbox(id) {
  // View links are short-lived; get fresh ones if the page has been open a while.
  if (Date.now() - lastFetch > LINK_MAX_AGE_MS) await refreshGallery();
  const photo = photosById.get(id);
  if (!photo?.originalUrl) return;

  $('lightbox-img').src = photo.thumbnailUrl; // instant, then swap to the full image
  $('lightbox-img').alt = photo.fileName;
  $('lightbox-name').textContent = photo.fileName;
  $('lightbox-open').href = photo.originalUrl;
  const full = new Image();
  full.onload = () => {
    if ($('lightbox').open) $('lightbox-img').src = photo.originalUrl;
  };
  full.src = photo.originalUrl;
  $('lightbox').showModal();
}

function setupLightbox() {
  const dialog = $('lightbox');
  $('lightbox-close').addEventListener('click', () => dialog.close());
  // Click on the dark backdrop (outside the dialog box) closes it.
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => { $('lightbox-img').removeAttribute('src'); });
}

// ---------- Upload ----------

function setProgress(fraction, label) {
  $('progress').hidden = fraction === null;
  if (fraction === null) return;
  const pct = Math.round(fraction * 100);
  $('progress-bar').style.width = `${pct}%`;
  $('progress-pct').textContent = `${pct}%`;
  if (label) $('progress-label').textContent = label;
}

async function upload(file) {
  if (!file) return;
  if (!ALLOWED_TYPES.includes(file.type)) {
    setStatus('Yalnızca JPEG, PNG veya WebP yükleyebilirsin.', 'error');
    return;
  }
  if (file.size > MAX_BYTES) {
    setStatus('Dosya 5 MB’tan büyük olamaz.', 'error');
    return;
  }

  const zone = $('upload-form');
  zone.classList.add('busy');
  try {
    setStatus('');
    setProgress(0, 'Yükleme linki alınıyor…');
    const { id, uploadUrl } = await createUpload(file);
    setProgress(0, `${file.name} yükleniyor…`);
    await uploadToStorage(uploadUrl, file, (f) => setProgress(f));
    trackUploadPhoto(file); // GA4 custom event: upload_photo
    setProgress(1, 'Küçük resim hazırlanıyor…');

    const ready = await waitForThumbnail(id);
    setStatus(ready ? '✨ Fotoğraf hazır!' : 'Yüklendi; küçük resim birazdan görünecek.', 'success');
  } catch (err) {
    console.error(err);
    setStatus(`Yükleme başarısız: ${err.message}`, 'error');
  } finally {
    zone.classList.remove('busy');
    setProgress(null);
    zone.reset();
  }
}

function setupUpload() {
  const zone = $('upload-form');
  const input = $('file-input');
  zone.addEventListener('submit', (e) => e.preventDefault());
  input.addEventListener('change', () => upload(input.files[0]));

  // Drag and drop anywhere on the drop zone.
  let depth = 0; // dragenter/leave also fire for child elements
  zone.addEventListener('dragenter', (e) => {
    e.preventDefault();
    depth += 1;
    zone.classList.add('dragover');
  });
  zone.addEventListener('dragover', (e) => e.preventDefault());
  zone.addEventListener('dragleave', () => {
    depth -= 1;
    if (depth <= 0) zone.classList.remove('dragover');
  });
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    depth = 0;
    zone.classList.remove('dragover');
    if (!zone.classList.contains('busy')) upload(e.dataTransfer.files[0]);
  });
}

// ---------- Start ----------

async function main() {
  if (!isConfigured()) {
    setStatus('Uygulama henüz yapılandırılmadı (js/config.js boş).', 'error');
    return;
  }

  const { account, justLoggedIn } = await initAuth();
  for (const id of ['login-btn', 'hero-login-btn']) $(id).addEventListener('click', () => login());
  $('logout-btn').addEventListener('click', () => logout());
  $('login-btn').hidden = Boolean(account);
  $('logout-btn').hidden = !account;
  $('signed-out').hidden = Boolean(account);
  $('signed-in').hidden = !account;
  if (!account) return;

  const displayName = account.name || account.username;
  $('user-name').textContent = displayName;
  $('user-name').hidden = false;
  $('first-name').textContent = displayName.split(/\s+/)[0];
  if (justLoggedIn) trackLogin();
  setupUpload();
  setupLightbox();

  try {
    await refreshGallery();
  } catch (err) {
    console.error(err);
    setStatus(`Galeri yüklenemedi: ${err.message}`, 'error');
  }
}

main().catch((err) => {
  console.error(err);
  setStatus(`Hata: ${err.message}`, 'error');
});
