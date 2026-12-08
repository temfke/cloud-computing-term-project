import { initAuth, login, logout } from './auth.js';
import { listPhotos, createUpload, uploadToStorage } from './api.js';
import { trackLogin, trackUploadPhoto } from './analytics.js';

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const $ = (id) => document.getElementById(id);

function setStatus(text, isError = false) {
  $('status').textContent = text;
  $('status').classList.toggle('error', isError);
}

function isConfigured() {
  const c = window.APP_CONFIG || {};
  return Boolean(c.apiBaseUrl && c.tenantId && c.clientId && c.apiScope);
}

function renderGallery(photos) {
  const list = $('gallery');
  list.replaceChildren();
  $('empty').hidden = photos.length > 0;

  for (const photo of photos) {
    const card = document.createElement('li');
    card.className = 'card';

    if (photo.status === 'ready' && photo.thumbnailUrl) {
      const link = document.createElement('a');
      link.href = photo.originalUrl;
      link.target = '_blank';
      link.rel = 'noopener';
      const img = document.createElement('img');
      img.src = photo.thumbnailUrl;
      img.alt = photo.fileName;
      img.loading = 'lazy';
      link.append(img);
      card.append(link);
    } else {
      const placeholder = document.createElement('div');
      placeholder.className = 'placeholder';
      placeholder.textContent = 'Küçük resim hazırlanıyor…';
      card.append(placeholder);
    }

    const caption = document.createElement('p');
    caption.textContent = photo.fileName; // textContent: file names are user input
    card.append(caption);
    list.append(card);
  }
  return photos;
}

async function refreshGallery() {
  return renderGallery(await listPhotos());
}

// The thumbnail is made asynchronously by the Lambda; poll briefly until it is ready.
async function waitForThumbnail(id, tries = 10) {
  for (let i = 0; i < tries; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const photos = await refreshGallery();
    if (photos.find((p) => p.id === id)?.status === 'ready') return true;
  }
  return false;
}

async function onUpload(event) {
  event.preventDefault();
  const file = $('file-input').files[0];
  if (!file) return;
  if (!ALLOWED_TYPES.includes(file.type)) {
    setStatus('Yalnızca JPEG, PNG veya WebP yükleyebilirsin.', true);
    return;
  }
  if (file.size > MAX_BYTES) {
    setStatus('Dosya 5 MB’tan büyük olamaz.', true);
    return;
  }

  $('upload-btn').disabled = true;
  try {
    setStatus('Yükleme linki alınıyor…');
    const { id, uploadUrl } = await createUpload(file);
    setStatus('Yükleniyor…');
    await uploadToStorage(uploadUrl, file);
    trackUploadPhoto(file); // GA4 custom event: upload_photo
    $('upload-form').reset();

    setStatus('Yüklendi. Küçük resim hazırlanıyor…');
    const ready = await waitForThumbnail(id);
    setStatus(ready ? 'Fotoğraf hazır.' : 'Yüklendi; küçük resim birazdan görünecek.');
  } catch (err) {
    console.error(err);
    setStatus(`Yükleme başarısız: ${err.message}`, true);
  } finally {
    $('upload-btn').disabled = false;
  }
}

async function main() {
  if (!isConfigured()) {
    setStatus('Uygulama henüz yapılandırılmadı (js/config.js boş).', true);
    return;
  }

  const { account, justLoggedIn } = await initAuth();
  $('login-btn').addEventListener('click', () => login());
  $('logout-btn').addEventListener('click', () => logout());
  $('login-btn').hidden = Boolean(account);
  $('logout-btn').hidden = !account;
  $('signed-out').hidden = Boolean(account);
  $('signed-in').hidden = !account;
  if (!account) return;

  $('user-name').textContent = account.name || account.username;
  if (justLoggedIn) trackLogin();
  $('upload-form').addEventListener('submit', onUpload);

  try {
    setStatus('Galeri yükleniyor…');
    await refreshGallery();
    setStatus('');
  } catch (err) {
    console.error(err);
    setStatus(`Galeri yüklenemedi: ${err.message}`, true);
  }
}

main().catch((err) => {
  console.error(err);
  setStatus(`Hata: ${err.message}`, true);
});
