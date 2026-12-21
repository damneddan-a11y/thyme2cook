// ── STATE ──────────────────────────────────────────────────────────────────
let recipes       = [];
let currentTab    = 'all';
let currentFilter = 'all';
let currentSort   = 'alpha-asc';
let currentServings = {};
let activeRecipeId  = null;
let chatHistory     = [];
let cookSteps = [], cookStep = 0;
let searchVisible = false;
let dbReady = false;
let currentUser = null;
let plannerData = { days: 7, entries: {} };
let collectionsList = [];
let currentCollection = null;
let collectionPickerRecipeId = null;

// ── SAFETY ─────────────────────────────────────────────────────────────────
// Everything typed or imported goes through esc() before it reaches innerHTML.
function esc(v) { return String(v ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c])); }
function safeUrl(u) { return /^https?:\/\//i.test(u || '') ? esc(u) : ''; }
// swap broken pictures for the recipe's emoji
document.addEventListener('error', e => {
  const img = e.target;
  if (img.tagName === 'IMG' && img.dataset.emoji !== undefined) img.replaceWith(Object.assign(document.createElement('span'), { textContent: img.dataset.emoji }));
}, true);

async function api(path, body) {
  const token = await window._auth.currentUser.getIdToken();
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong');
  return data;
}

// ── THEME ──────────────────────────────────────────────────────────────────
function getTheme()         { return localStorage.getItem('mep_theme') || 'dark'; }
function applyTheme(theme)  { document.documentElement.setAttribute('data-theme', theme); localStorage.setItem('mep_theme', theme); }
function toggleTheme()      { applyTheme(getTheme() === 'dark' ? 'light' : 'dark'); }
applyTheme(getTheme()); // apply on load before paint

// ── SORT ───────────────────────────────────────────────────────────────────
const SORT_LABELS = { 'alpha-asc': 'A–Z', 'alpha-desc': 'Z–A', 'date-desc': 'Newest', 'date-asc': 'Oldest' };
function getSortPref() { return localStorage.getItem('mep_sort') || 'alpha-asc'; }
function syncSortUI() {
  document.getElementById('sortBtnLabel').textContent = SORT_LABELS[currentSort];
  document.querySelectorAll('.sort-menu-item').forEach(el => el.classList.toggle('active', el.dataset.sort === currentSort));
}
function toggleSortMenu(force) {
  const m = document.getElementById('sortMenu');
  if (force === false) { m.classList.remove('open'); return; }
  m.classList.toggle('open');
}
function setSort(sort) {
  currentSort = sort;
  localStorage.setItem('mep_sort', sort);
  syncSortUI();
  toggleSortMenu(false);
  renderList();
}
function applySort(list) {
  const sorted = [...list];
  if (currentSort === 'alpha-asc')  sorted.sort((a,b) => (a.title||'').localeCompare(b.title||'', undefined, {sensitivity:'base'}));
  if (currentSort === 'alpha-desc') sorted.sort((a,b) => (b.title||'').localeCompare(a.title||'', undefined, {sensitivity:'base'}));
  if (currentSort === 'date-desc')  sorted.sort((a,b) => (b.addedAt||0) - (a.addedAt||0));
  if (currentSort === 'date-asc')   sorted.sort((a,b) => (a.addedAt||0) - (b.addedAt||0));
  return sorted;
}
currentSort = getSortPref();
syncSortUI();
document.addEventListener('click', e => {
  const menu = document.getElementById('sortMenu');
  const btn  = document.getElementById('sortBtn');
  if (menu && menu.classList.contains('open') && !menu.contains(e.target) && !btn.contains(e.target)) menu.classList.remove('open');
});

// ── AUTH ───────────────────────────────────────────────────────────────────
function doSignIn()  { window._signIn().catch(err => showToast(err.message || 'Sign in failed', 'error')); }
function doSignOut()  { window._signOutUser(); toggleAccountMenu(false); }
function toggleAccountMenu(force) {
  const m = document.getElementById('accountMenu');
  if (force === false) { m.classList.remove('open'); return; }
  m.classList.toggle('open');
}
document.addEventListener('click', e => {
  const menu = document.getElementById('accountMenu');
  const btn  = document.getElementById('accountBtn');
  if (menu && menu.classList.contains('open') && !menu.contains(e.target) && !btn.contains(e.target)) menu.classList.remove('open');
});

let unsubscribeRecipes = null, unsubscribePlanner = null, unsubscribeCollections = null;
let householdId = null;

window.addEventListener('auth-changed', async e => {
  const user = e.detail.user;
  currentUser = user;
  dbReady = false;
  householdId = null;
  if (unsubscribeRecipes) { unsubscribeRecipes(); unsubscribeRecipes = null; }
  if (unsubscribePlanner) { unsubscribePlanner(); unsubscribePlanner = null; }
  if (unsubscribeCollections) { unsubscribeCollections(); unsubscribeCollections = null; }

  if (!user) {
    document.getElementById('authGate').style.display = 'flex';
    document.getElementById('onboardGate').style.display = 'none';
    document.getElementById('app').style.display = 'none';
    recipes = [];
    collectionsList = [];
    return;
  }

  document.getElementById('authGate').style.display = 'none';

  // resolve which household this account belongs to
  try {
    const memRef  = window._doc(window._db, 'memberships', user.uid);
    const memSnap = await window._getDoc(memRef);
    if (memSnap.exists()) {
      householdId = memSnap.data().householdId;
      enterApp();
    } else {
      document.getElementById('app').style.display = 'none';
      document.getElementById('onboardGate').style.display = 'flex';
    }
  } catch (err) {
    showToast('Could not check your account, try reloading', 'error');
  }
});

async function startOwnHousehold() {
  const hid = currentUser.uid;
  try {
    await window._setDoc(window._doc(window._db, 'households', hid), { members: [currentUser.uid], ownerUid: currentUser.uid, createdAt: Date.now() });
    await window._setDoc(window._doc(window._db, 'memberships', currentUser.uid), { householdId: hid });
    householdId = hid;
    document.getElementById('onboardGate').style.display = 'none';
    enterApp();
  } catch (err) {
    showToast('Could not set up your kitchen, check Firestore rules are published', 'error');
  }
}

async function joinHousehold() {
  const code = document.getElementById('inviteCodeInput').value.trim().toUpperCase();
  if (!code) { showToast('Enter an invite code', 'error'); return; }
  try {
    const inviteRef  = window._doc(window._db, 'invites', code);
    const inviteSnap = await window._getDoc(inviteRef);
    if (!inviteSnap.exists()) { showToast('Invite code not found', 'error'); return; }
    if (Date.now() - (inviteSnap.data().createdAt || 0) > 7 * 864e5) { showToast('That code has expired, ask for a new one', 'error'); return; }
    const hid = inviteSnap.data().householdId;
    await window._updateDoc(window._doc(window._db, 'households', hid), { members: window._arrayUnion(currentUser.uid) });
    await window._setDoc(window._doc(window._db, 'memberships', currentUser.uid), { householdId: hid });
    householdId = hid;
    document.getElementById('onboardGate').style.display = 'none';
    enterApp();
  } catch (err) {
    showToast('Could not join, check the code and try again', 'error');
  }
}

function enterApp() {
  document.getElementById('onboardGate').style.display = 'none';
  document.getElementById('app').style.display = 'flex';
  document.getElementById('accountEmail').textContent = currentUser.email || '';
  const initial = (currentUser.displayName || currentUser.email || '?').trim().charAt(0).toUpperCase();
  document.getElementById('accountBtn').innerHTML = currentUser.photoURL
    ? `<img src="${safeUrl(currentUser.photoURL)}" alt="" />`
    : esc(initial);

  dbReady = true;
  const q = window._query(recipesCol(), window._orderBy('addedAt', 'desc'));
  unsubscribeRecipes = window._onSnapshot(q, snap => {
    recipes = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderList();
  });

  const pDoc = window._doc(window._db, 'households', householdId, 'meta', 'planner');
  unsubscribePlanner = window._onSnapshot(pDoc, snap => {
    plannerData = snap.exists() ? { days: 7, entries: {}, ...snap.data() } : { days: 7, entries: {} };
    renderPlanner();
  });

  const cq = window._query(collectionsCol(), window._orderBy('createdAt', 'asc'));
  unsubscribeCollections = window._onSnapshot(cq, snap => {
    collectionsList = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderSidebarCollections();
    if (document.getElementById('collectionsOverlay').classList.contains('open')) renderCollectionsSheet();
  });

  // keep a readable profile so other household members can see who's who
  const profileRef = window._doc(window._db, 'households', householdId, 'profiles', currentUser.uid);
  window._setDoc(profileRef, {
    email: currentUser.email || '',
    displayName: currentUser.displayName || '',
    photoURL: currentUser.photoURL || '',
    lastSeen: Date.now(),
  }, { merge: true }).catch(() => {});
}

// ── INVITE ─────────────────────────────────────────────────────────────────
function randomInviteCode(len = 6) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no ambiguous characters
  let s = '';
  for (let i = 0; i < len; i++) s += chars[crypto.getRandomValues(new Uint32Array(1))[0] % chars.length];
  return s;
}
async function openInvite() {
  toggleAccountMenu(false);
  const code = randomInviteCode();
  try {
    await window._setDoc(window._doc(window._db, 'invites', code), { householdId, createdAt: Date.now(), createdBy: currentUser.uid });
    document.getElementById('inviteCodeDisplay').textContent = code;
    document.getElementById('inviteOverlay').classList.add('open');
  } catch (err) {
    showToast('Could not create invite code', 'error');
  }
}
function copyInviteCode() {
  const code = document.getElementById('inviteCodeDisplay').textContent;
  navigator.clipboard.writeText(code)
    .then(() => showToast('Code copied', 'success'))
    .catch(() => showToast('Could not copy — note it down manually', 'error'));
}

// ── MEMBERS ────────────────────────────────────────────────────────────────
async function openMembers() {
  toggleAccountMenu(false);
  document.getElementById('membersOverlay').classList.add('open');
  document.getElementById('membersList').innerHTML = '<p style="color:var(--text-dim);font-size:13px;padding:8px 0">Loading…</p>';
  try {
    await renderMembers();
  } catch (err) {
    document.getElementById('membersList').innerHTML = '<p style="color:var(--text-dim);font-size:13px;padding:8px 0">Could not load members.</p>';
  }
}

async function renderMembers() {
  const hSnap = await window._getDoc(window._doc(window._db, 'households', householdId));
  const memberUids = (hSnap.exists() ? hSnap.data().members : [currentUser.uid]) || [currentUser.uid];
  const ownerUid = hSnap.exists() ? hSnap.data().ownerUid : currentUser.uid;

  const profilesSnap = await window._getDocs(window._collection(window._db, 'households', householdId, 'profiles'));
  const profiles = {};
  profilesSnap.forEach(d => { profiles[d.id] = d.data(); });

  const el = document.getElementById('membersList');
  el.innerHTML = memberUids.map(uid => {
    const p = profiles[uid] || {};
    const isYou   = uid === currentUser.uid;
    const isOwner = uid === ownerUid;
    const name  = p.displayName || p.email || 'Household member';
    const avatar = p.photoURL
      ? `<img src="${safeUrl(p.photoURL)}" alt="" />`
      : esc(name.trim().charAt(0).toUpperCase() || '?');
    return `<div class="member-row">
      <div class="member-avatar">${avatar}</div>
      <div class="member-info">
        <div class="member-name">${esc(name)}${isYou ? ' (you)' : ''}</div>
        ${p.email ? `<div class="member-email">${esc(p.email)}</div>` : ''}
      </div>
      ${isOwner ? '<span class="member-tag">Owner</span>' : ''}
      ${!isYou ? `<span class="member-remove" data-name="${esc(name)}" onclick="removeMember('${esc(uid)}', this.dataset.name)" title="Remove">🗑</span>` : ''}
    </div>`;
  }).join('');
}

async function removeMember(uid, name) {
  if (!confirm(`Remove ${name} from this household? They'll lose access to all shared recipes and the planner.`)) return;
  try {
    await window._updateDoc(window._doc(window._db, 'households', householdId), { members: window._arrayRemove(uid) });
    await window._deleteDoc(window._doc(window._db, 'memberships', uid));
    await window._deleteDoc(window._doc(window._db, 'households', householdId, 'profiles', uid));
    showToast('Member removed', 'success');
    await renderMembers();
  } catch (err) {
    showToast('Could not remove member', 'error');
  }
}

function recipesCol() { return window._collection(window._db, 'households', householdId, 'recipes'); }

async function dbAdd(data)      { return window._addDoc(recipesCol(), data); }
async function dbUpdate(id,data){ return window._updateDoc(window._doc(window._db,'households',householdId,'recipes',id), data); }
async function dbDelete(id)     { return window._deleteDoc(window._doc(window._db,'households',householdId,'recipes',id)); }

// ── COLLECTIONS ────────────────────────────────────────────────────────────
function collectionsCol() { return window._collection(window._db, 'households', householdId, 'collections'); }

function openCollections() {
  document.getElementById('newCollectionInput').value = '';
  renderCollectionsSheet();
  document.getElementById('collectionsOverlay').classList.add('open');
}

function renderCollectionsSheet() {
  const el = document.getElementById('collectionsSheetList');
  if (!collectionsList.length) {
    el.innerHTML = '<p style="color:var(--text-dim);font-size:13px;padding:8px 0">No collections yet — create one above.</p>';
    return;
  }
  el.innerHTML = collectionsList.map(c => {
    const count = recipes.filter(r => (r.collections||[]).includes(c.id)).length;
    return `<div class="picker-row" style="justify-content:space-between">
      <div style="display:flex;align-items:center;gap:10px;flex:1;min-width:0" onclick="filterByCollection('${c.id}')">
        <div class="picker-row-title">${esc(c.name)}</div>
      </div>
      <span style="font-family:'IBM Plex Mono',monospace;font-size:11px;color:var(--text-dim);flex-shrink:0;margin-right:8px">${count}</span>
      <span class="planner-entry-remove" onclick="deleteCollection(event,'${c.id}')" title="Delete collection">🗑</span>
    </div>`;
  }).join('');
}

async function createCollection() {
  const input = document.getElementById('newCollectionInput');
  const name = input.value.trim();
  if (!name) { showToast('Enter a collection name', 'error'); return; }
  try {
    await window._addDoc(collectionsCol(), { name, createdAt: Date.now() });
    input.value = '';
    showToast(`"${name}" created`, 'success');
  } catch (err) {
    showToast('Could not create collection', 'error');
  }
}

async function deleteCollection(e, id) {
  e.stopPropagation();
  const name = collectionsList.find(c => c.id === id)?.name || 'this';
  if (!confirm(`Delete the "${name}" collection? Recipes inside it won't be deleted, they'll just no longer be grouped here.`)) return;
  try {
    await window._deleteDoc(window._doc(window._db, 'households', householdId, 'collections', id));
    if (currentCollection === id) { currentCollection = null; setTab('all'); }
    showToast('Collection deleted', 'success');
  } catch (err) {
    showToast('Could not delete collection', 'error');
  }
}

function filterByCollection(id) {
  const name = collectionsList.find(c => c.id === id)?.name || '';
  currentCollection = id;
  currentTab = 'all';
  currentFilter = 'all';
  document.querySelectorAll('[data-tab]').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('[data-filter]').forEach(c => c.classList.remove('active'));
  document.getElementById('sectionTitle').textContent = `↳ ${name}`;
  closeSheet('collectionsOverlay');
  renderList();
  renderSidebarCollections();
}

function clearCollectionFilter() {
  currentCollection = null;
  setTab('all');
}

function renderSidebarCollections() {
  const el = document.getElementById('sidebarCollectionsList');
  if (!el) return;
  if (!collectionsList.length) {
    el.innerHTML = '<div style="font-size:12px;color:var(--text-dim);padding:6px 10px">No collections yet</div>';
    return;
  }
  el.innerHTML = collectionsList.map(c => `
    <div class="sidebar-item${currentCollection===c.id?' active':''}" onclick="filterByCollection('${c.id}')">${esc(c.name)}</div>
  `).join('');
}

// ── ADD RECIPE TO COLLECTION ─────────────────────────────────────────────────
function openCollectionPicker(e, recipeId) {
  if (e) e.stopPropagation();
  collectionPickerRecipeId = recipeId;
  renderCollectionPicker();
  document.getElementById('collectionPickerOverlay').classList.add('open');
}

function renderCollectionPicker() {
  const el = document.getElementById('collectionPickerList');
  const r = recipes.find(x => x.id === collectionPickerRecipeId);
  const current = new Set((r && r.collections) || []);
  if (!collectionsList.length) {
    el.innerHTML = '<p style="color:var(--text-dim);font-size:13px;padding:8px 0">No collections yet. Create one first.</p>';
    return;
  }
  el.innerHTML = collectionsList.map(c => `
    <div class="picker-row" onclick="toggleRecipeCollection('${c.id}')">
      <div class="ingredient-check${current.has(c.id)?' checked-static':''}" style="${current.has(c.id)?'background:var(--accent);border-color:var(--accent);color:var(--fab-text);':''}">${current.has(c.id)?'✓':''}</div>
      <div class="picker-row-title">${esc(c.name)}</div>
    </div>
  `).join('');
}

async function toggleRecipeCollection(collectionId) {
  const r = recipes.find(x => x.id === collectionPickerRecipeId);
  if (!r) return;
  const current = new Set((r.collections) || []);
  if (current.has(collectionId)) current.delete(collectionId); else current.add(collectionId);
  await dbUpdate(r.id, { collections: Array.from(current) });
  renderCollectionPicker();
}

// ── RENDER ─────────────────────────────────────────────────────────────────
function getFiltered() {
  let list = [...recipes];
  const q = (document.getElementById('searchInput')?.value || '').toLowerCase().trim();
  if (currentCollection)           list = list.filter(r => (r.collections||[]).includes(currentCollection));
  if (currentTab === 'favourites') list = list.filter(r => r.favourite);
  if (currentTab === 'recent')     list = list.slice(0, 10);
  if (currentFilter !== 'all')     list = list.filter(r => (r.categories||[]).includes(currentFilter));
  if (q) list = list.filter(r =>
    (r.title||'').toLowerCase().includes(q) ||
    (r.source||'').toLowerCase().includes(q) ||
    (r.ingredients||[]).some(i => (i.name||'').toLowerCase().includes(q))
  );
  return applySort(list);
}

function renderList() {
  const list = getFiltered();
  const el = document.getElementById('recipeList');
  document.getElementById('sectionCount').textContent = `${list.length} recipe${list.length!==1?'s':''}`;

  if (!list.length) {
    el.innerHTML = `<div class="empty"><div class="empty-icon">🍽</div><h3>${recipes.length?'No matches':'Nothing saved yet'}</h3><p>${recipes.length?'Try a different search or filter.':'Save your first recipe using the button below.'}</p></div>`;
    return;
  }

  el.innerHTML = '';
  list.forEach((r, i) => {
    const card = document.createElement('div');
    card.className = 'recipe-card';
    card.style.animationDelay = `${i*0.04}s`;
    const thumbInner = safeUrl(r.image)
      ? `<img src="${safeUrl(r.image)}" alt="" loading="lazy" data-emoji="${esc(r.emoji||'🍽')}" />`
      : `<span>${esc(r.emoji||'🍽')}</span>`;
    const metaBits = [r.cookTime ? String(r.cookTime).toUpperCase() : null, (r.categories||[])[0] || null].filter(Boolean).join(' · ');
    card.innerHTML = `
      <div class="recipe-thumb">
        ${thumbInner}
        <button class="fav-icon ${r.favourite?'active':''}" aria-label="Favourite" onclick="toggleFav(event,'${r.id}')">${r.favourite?'★':'☆'}</button>
        <button class="fav-icon collection-icon" aria-label="Add to collection" onclick="openCollectionPicker(event,'${r.id}')">🗂</button>
      </div>
      <div class="recipe-info">
        <div class="recipe-title">${esc(r.title||'Untitled')}</div>
        ${metaBits ? `<div class="recipe-meta"><span class="recipe-time">${esc(metaBits)}</span></div>` : ''}
        <div class="recipe-source">${esc(r.source||'manual')}</div>
      </div>`;
    card.addEventListener('click', () => openDetail(r.id));
    el.appendChild(card);
  });
}

// ── TABS / FILTERS ─────────────────────────────────────────────────────────
function setTab(tab) {
  currentTab = tab;
  currentCollection = null;
  document.querySelectorAll('[data-tab]').forEach(t => t.classList.toggle('active', t.dataset.tab === tab));
  document.getElementById('sectionTitle').textContent = {all:'↳ your collection',favourites:'↳ favourites',recent:'↳ recently added'}[tab];
  renderList();
  renderSidebarCollections();
}
function setFilter(f) {
  currentFilter = f;
  currentCollection = null;
  document.querySelectorAll('[data-filter]').forEach(c => c.classList.toggle('active', c.dataset.filter === f));
  renderList();
  renderSidebarCollections();
}
function toggleSearch() {
  searchVisible = !searchVisible;
  document.getElementById('searchWrap').style.display = searchVisible ? 'block' : 'none';
  document.querySelectorAll('.search-toggle-btn').forEach(b => b.classList.toggle('active', searchVisible));
  if (searchVisible) document.getElementById('searchInput').focus();
  else { document.getElementById('searchInput').value=''; renderList(); }
}

// ── SHEETS ─────────────────────────────────────────────────────────────────
function openAddSheet()    { document.getElementById('addOverlay').classList.add('open'); }
function openManualSheet() { editingId = null; fillForm(null); closeSheet('addOverlay'); setTimeout(()=>document.getElementById('manualOverlay').classList.add('open'),200); }
function closeSheet(id)    { document.getElementById(id).classList.remove('open'); }
function handleOverlayClick(e,id) { if(e.target===document.getElementById(id)) closeSheet(id); }

// ── SAVE FROM URL ──────────────────────────────────────────────────────────
async function saveFromUrl() {
  const url = document.getElementById('urlInput').value.trim();
  if (!url) { showToast('Paste a URL first','error'); return; }
  const btn = document.getElementById('saveUrlBtn');
  btn.classList.add('loading'); btn.disabled = true;
  showLoading('Fetching recipe…');
  try {
    const data = await api('/scrape-recipe', { url });
    await dbAdd(data);
    closeSheet('addOverlay');
    document.getElementById('urlInput').value = '';
    showToast(`"${data.title}" saved`,'success');
  } catch(err) {
    showToast(err.message||'Error fetching recipe','error');
  } finally {
    btn.classList.remove('loading'); btn.disabled=false; hideLoading();
  }
}

// ── PASTE TEXT ─────────────────────────────────────────────────────────────
function openTextSheet() {
  closeSheet('addOverlay');
  setTimeout(()=>document.getElementById('textOverlay').classList.add('open'),200);
}

async function saveFromText() {
  const text = document.getElementById('rawRecipeText').value.trim();
  if (!text) { showToast('Paste some recipe text first','error'); return; }
  const btn = document.getElementById('parseTextBtn');
  btn.classList.add('loading'); btn.disabled = true;
  showLoading('Formatting recipe…');
  try {
    const data = await api('/parse-recipe-text', { text });
    await dbAdd(data);
    closeSheet('textOverlay');
    document.getElementById('rawRecipeText').value = '';
    showToast(`"${data.title}" saved`,'success');
  } catch(err) {
    showToast(err.message||'Error formatting recipe','error');
  } finally {
    btn.classList.remove('loading'); btn.disabled=false; hideLoading();
  }
}

// ── PHOTO UPLOAD ───────────────────────────────────────────────────────────
async function uploadPhotoFile(file, recipeId) {
  const path = `households/${householdId}/recipes/${recipeId}-${Date.now()}-${file.name}`;
  const r = window._storageRef(window._storage, path);
  const snap = await window._uploadBytes(r, file);
  return window._getDownloadURL(snap.ref);
}

// ── SAVE MANUAL ────────────────────────────────────────────────────────────
let editingId = null;

function fillForm(r) {
  const set = (id, v) => document.getElementById(id).value = v ?? '';
  set('mName', r?.title); set('mPrep', r?.prepTime); set('mCook', r?.cookTime); set('mServings', r?.servings); set('mEmoji', r?.emoji);
  set('mIngredients', (r?.ingredients||[]).map(i => [i.amount, i.name].filter(Boolean).join(' ')).join('\n'));
  set('mSteps', (r?.steps||[]).join('\n'));
  set('mPhoto', '');
  document.querySelectorAll('#mCategories input').forEach(c => c.checked = !!r?.categories?.includes(c.value));
  document.getElementById('manualTitle').textContent = r ? 'Edit recipe' : 'Add manually';
}
function editRecipe(id) {
  const r = recipes.find(x => x.id === id); if (!r) return;
  editingId = id;
  fillForm(r);
  closeSheet('detailOverlay');
  setTimeout(()=>document.getElementById('manualOverlay').classList.add('open'),200);
}

async function saveManual() {
  const value = id => document.getElementById(id).value.trim();
  const name = value('mName');
  if (!name) { showToast('Enter a recipe name','error'); return; }
  const lines = id => value(id).split('\n').map(l => l.trim()).filter(Boolean);
  const fields = {
    title: name,
    prepTime: value('mPrep')||null,
    cookTime: value('mCook')||null,
    servings: parseInt(value('mServings'))||4,
    categories: [...document.querySelectorAll('#mCategories input:checked')].map(c => c.value),
    emoji: value('mEmoji')||'🍽',
    ingredients: lines('mIngredients').map(parseIngredient),
    steps: lines('mSteps'),
  };
  const photoFile = document.getElementById('mPhoto').files[0];
  showLoading('Saving…');
  try {
    if (photoFile) {
      try { fields.image = await uploadPhotoFile(photoFile, editingId || 'manual-' + Date.now()); }
      catch { showToast('Photo upload failed, saving without it', 'error'); }
    }
    if (editingId) {
      await dbUpdate(editingId, fields);
      delete views[editingId]; delete currentServings[editingId];
      localStorage.removeItem('cook_' + editingId);
    } else {
      await dbAdd({ source: 'Manual entry', sourceUrl: null, image: null, favourite: false, addedAt: Date.now(), ...fields });
    }
    closeSheet('manualOverlay');
    showToast(`"${name}" saved`,'success');
    editingId = null;
    fillForm(null);
  } catch (err) {
    showToast('Could not save, please try again', 'error');
  } finally {
    hideLoading();
  }
}

// one off tidy up for recipes imported by the old parser
async function repairRecipes() {
  toggleAccountMenu(false);
  const changes = [], updates = [];
  recipes.forEach(r => {
    let changed = false;
    const ingredients = (r.ingredients||[]).map(ing => {
      const fixed = repairIngredient(ing);
      if (!fixed) return ing;
      changed = true;
      changes.push(`${r.title}: ${ing.amount} | ${ing.name}  →  ${fixed.amount} | ${fixed.name}`);
      return fixed;
    });
    if (changed) updates.push([r.id, { ingredients }]);
  });
  if (!changes.length) { showToast('Nothing to repair', 'success'); return; }
  const more = changes.length > 15 ? `\n…and ${changes.length - 15} more` : '';
  if (!confirm(`Fix ${changes.length} ingredient lines?\n\n${changes.slice(0,15).join('\n')}${more}`)) return;
  try {
    for (const [id, data] of updates) await dbUpdate(id, data);
    showToast('Ingredients repaired', 'success');
  } catch {
    showToast('Repair failed part way, try again', 'error');
  }
}

async function changeRecipePhoto(id, inputEl) {
  const file = inputEl.files[0]; if (!file) return;
  showLoading('Uploading photo…');
  try {
    const url = await uploadPhotoFile(file, id);
    await dbUpdate(id, { image: url });
    showToast('Photo updated', 'success');
  } catch (err) {
    showToast('Photo upload failed', 'error');
  }
  hideLoading();
}

// ── DETAIL ─────────────────────────────────────────────────────────────────
function openDetail(id) {
  activeRecipeId = id;
  const r = recipes.find(x=>x.id===id); if(!r) return;
  if (!currentServings[id]) currentServings[id] = r.servings||4;
  renderDetail(r);
  document.getElementById('detailOverlay').classList.add('open');
}


// ticks, finished steps and open tab survive redraws
const views = {};
function view(id) { return views[id] ||= { ticked: new Set(), done: new Set(), open: null, tab: 'ingredients' }; }
function ratioFor(r) { return (currentServings[r.id] || r.servings || 4) / (r.servings || 4); }

function renderDetail(r) {
  const sv = currentServings[r.id] || r.servings || 4;
  const ratio = ratioFor(r), v = view(r.id);
  const steps = r.steps || [], ings = r.ingredients || [];
  const current = v.open ?? steps.findIndex((_, i) => !v.done.has(i));
  const emoji = esc(r.emoji || '🍽');
  const hero = safeUrl(r.image)
    ? `<img src="${safeUrl(r.image)}" alt="${esc(r.title)}" data-emoji="${emoji}" />`
    : `<span style="font-size:80px">${emoji}</span>`;
  const on = t => v.tab === t ? ' active' : '';

  document.getElementById('detailContent').innerHTML = `
    <div class="detail-hero">
      ${hero}
      <button class="hero-close" aria-label="Close" onclick="closeSheet('detailOverlay')">×</button>
      <label class="hero-close" aria-label="Change photo" style="right:66px">📷<input type="file" accept="image/*" style="display:none" onchange="changeRecipePhoto('${r.id}',this)" /></label>
    </div>
    <div class="detail-body">
      <div class="detail-kicker">↳ ${safeUrl(r.sourceUrl) ? `<a href="${safeUrl(r.sourceUrl)}" target="_blank" rel="noopener">${esc(r.source)}</a>` : esc(r.source||'manual entry')}</div>
      <div class="detail-title">${esc(r.title)}</div>
      <div class="detail-chips">
        ${r.prepTime ? `<span class="detail-chip">${esc(r.prepTime)} prep</span>` : ''}
        ${r.cookTime ? `<span class="detail-chip">${esc(r.cookTime)} cook</span>` : ''}
        <span class="detail-chip">serves ${sv}</span>
        ${(r.categories||[]).map(c => `<span class="detail-chip">${esc(c)}</span>`).join('')}
      </div>
      <div class="servings-row">
        <span class="servings-label">Adjust servings</span>
        <div class="servings-ctrl">
          <button class="serv-btn" aria-label="Fewer servings" onclick="changeServings('${r.id}',-1)">−</button>
          <div class="serv-count">${sv}</div>
          <button class="serv-btn" aria-label="More servings" onclick="changeServings('${r.id}',1)">+</button>
        </div>
      </div>

      <div class="detail-panes">
        <div class="detail-tabs">
          <div class="detail-tab${on('ingredients')}" onclick="switchDetailTab('ingredients',this)">Ingredients</div>
          <div class="detail-tab${on('method')}" onclick="switchDetailTab('method',this)">Method</div>
        </div>

        <div id="tab-ingredients" class="detail-tab-content${on('ingredients')}">
          <div class="pane-header">Ingredients</div>
          ${ings.length ? `<div class="ingredient-list">${ings.map((ing,i)=>`
            <div class="ingredient-row${v.ticked.has(i)?' checked':''}" id="ing_${r.id}_${i}" onclick="toggleIng('${r.id}',${i})">
              <div class="ingredient-check" id="chk_${r.id}_${i}">${v.ticked.has(i)?'✓':''}</div>
              <span class="ingredient-name">${esc(ing.name)}</span>
              <span class="ingredient-amount">${esc(scaleAmount(ing.amount, ratio))}</span>
            </div>`).join('')}
          </div>` : '<p style="color:var(--text-dim);font-size:13px;padding:8px 0">No ingredients listed.</p>'}
        </div>

        <div id="tab-method" class="detail-tab-content${on('method')}">
          <div class="pane-header">Method</div>
          ${steps.length ? `<div class="steps-list">${steps.map((s,i)=>`
            <div class="step-item${v.done.has(i)?' done':''}${i===current?' expanded active-step':''}" id="step_${r.id}_${i}">
              <div class="step-header" onclick="toggleStep('${r.id}',${i})">
                <div class="step-num">${v.done.has(i)?'✓':i+1}</div>
                <div class="step-preview">${esc(s.slice(0,55))}${s.length>55?'…':''}</div>
                <div class="step-chevron">▾</div>
              </div>
              <div class="step-body">
                ${linkIngredients(s, ings, r.id)}
                <div style="margin-top:10px">
                  <button class="step-done-btn" onclick="markStepDone(event,'${r.id}',${i})">${v.done.has(i)?'Undo':'Mark done'}</button>
                </div>
              </div>
            </div>`).join('')}
          </div>` : '<p style="color:var(--text-dim);font-size:13px;padding:8px 0">No method listed.</p>'}
        </div>
      </div>

      <div class="detail-actions">
        <button class="action-btn action-primary" onclick="startCook('${r.id}')">🍳 Cook mode</button>
        <button class="action-btn action-chat" onclick="openChat('${r.id}')">💬 Ask AI</button>
      </div>
      <div class="detail-actions">
        <button class="action-btn action-secondary" onclick="editRecipe('${r.id}')">✏️ Edit</button>
        <button class="action-btn action-secondary" onclick="toggleFavDetail('${r.id}')">${r.favourite?'★ Favourited':'☆ Favourite'}</button>
      </div>
      <button class="delete-link" onclick="deleteRecipe('${r.id}')">Delete recipe</button>
    </div>`;
}

function escapeRegExp(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

// splits a step into plain and ingredient parts, longest names first, one pass
function matchIngredients(text, ingredients) {
  const names = ingredients
    .map((ing, idx) => ({ idx, name: (ing.name || '').replace(/[,(].*$/, '').trim().toLowerCase() }))
    .filter(n => n.name.length > 2)
    .sort((a, b) => b.name.length - a.name.length);
  if (!names.length) return [{ text }];
  const re = new RegExp(`\\b(${names.map(n => escapeRegExp(n.name)).join('|')})\\b`, 'gi');
  return text.split(re).map((part, i) => i % 2 ? { text: part, idx: names.find(n => n.name === part.toLowerCase()).idx } : { text: part });
}
function linkIngredients(text, ingredients, rid) {
  return matchIngredients(text || '', ingredients).map(p => p.idx === undefined ? esc(p.text)
    : `<span class="ing-link" onclick="highlightIngredient(event,'${rid}',${p.idx})">${esc(p.text)}</span>`).join('');
}

function highlightIngredient(e, rid, idx) {
  e.stopPropagation();
  const r = recipes.find(x => x.id === rid); if (!r) return;
  const ing = (r.ingredients||[])[idx]; if (!ing) return;
  const sv    = currentServings[rid] || r.servings || 4;
  const ratio = sv / (r.servings || 4);
  const amt   = scaleAmount(ing.amount, ratio);
  showIngredientTip(e.currentTarget, [amt, ing.name].filter(Boolean).join(' '));
}

function showIngredientTip(target, label) {
  document.querySelectorAll('.ing-tip').forEach(t => t.remove());
  if (!label) return;
  const tip = document.createElement('span');
  tip.className = 'ing-tip';
  tip.textContent = label;
  target.appendChild(tip);
  setTimeout(() => tip.remove(), 1800);
}

function switchDetailTab(tab, el) {
  view(activeRecipeId).tab = tab;
  document.querySelectorAll('.detail-tab').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('.detail-tab-content').forEach(t => t.classList.remove('active'));
  el.classList.add('active');
  document.getElementById('tab-' + tab).classList.add('active');
}

function toggleStep(rid, idx) {
  const item = document.getElementById(`step_${rid}_${idx}`);
  if (!item) return;
  item.classList.toggle('expanded');
}

function markStepDone(e, rid, idx) {
  e.stopPropagation();
  const v = view(rid);
  if (!v.done.delete(idx)) v.done.add(idx);
  v.open = null;
  const r = recipes.find(x => x.id === rid);
  if (r) renderDetail(r);
}

function changeServings(id, delta) {
  const r = recipes.find(x=>x.id===id); if(!r) return;
  currentServings[id] = Math.max(1,(currentServings[id]||r.servings||4)+delta);
  renderDetail(r);
}
function toggleIng(rid,idx) {
  const v = view(rid);
  if (!v.ticked.delete(idx)) v.ticked.add(idx);
  document.getElementById(`ing_${rid}_${idx}`).classList.toggle('checked', v.ticked.has(idx));
  document.getElementById(`chk_${rid}_${idx}`).textContent = v.ticked.has(idx) ? '✓' : '';
}
async function toggleFav(e,id) {
  e.stopPropagation();
  const r=recipes.find(x=>x.id===id); if(!r) return;
  await dbUpdate(id,{favourite:!r.favourite});
}
async function toggleFavDetail(id) {
  const r=recipes.find(x=>x.id===id); if(!r) return;
  await dbUpdate(id,{favourite:!r.favourite});
  renderDetail({...r,favourite:!r.favourite});
}
async function deleteRecipe(id) {
  if(!confirm('Delete this recipe?')) return;
  await dbDelete(id);
  closeSheet('detailOverlay');
  showToast('Recipe deleted');
}

// ── CHAT ───────────────────────────────────────────────────────────────────
const SUGGESTIONS = [
  'What can I substitute for pancetta?',
  'Make this dairy-free',
  'Scale up for 8 people',
  'What wine pairs well?',
  'Can I make this ahead?',
  'What sides go with this?',
  'Make this vegetarian',
];

function openChat(id) {
  const r=recipes.find(x=>x.id===id); if(!r) return;
  chatHistory = [];
  activeRecipeId = id;
  document.getElementById('chatRecipeName').textContent = r.title;
  document.getElementById('chatMessages').innerHTML =
    `<div class="chat-msg ai">I've read <strong>${esc(r.title)}</strong>. Ask me anything — substitutions, dietary tweaks, scaling, technique, pairings.</div>`;
  document.getElementById('chatSuggestions').innerHTML =
    SUGGESTIONS.map(s=>`<span class="chat-suggestion" onclick="useSuggestion(this.textContent)">${s}</span>`).join('');
  document.getElementById('chatOverlay').classList.add('open');
}

function useSuggestion(text) {
  document.getElementById('chatInput').value = text;
  document.getElementById('chatSuggestions').innerHTML = '';
  sendChat();
}

async function sendChat() {
  const input = document.getElementById('chatInput');
  const msg   = input.value.trim(); if(!msg) return;
  const r     = recipes.find(x=>x.id===activeRecipeId); if(!r) return;
  input.value=''; autoResize(input);
  document.getElementById('chatSuggestions').innerHTML='';
  appendChat(msg,'user');
  chatHistory.push({role:'user',content:msg});
  const thinking = appendChat('','thinking');
  thinking.innerHTML='<div class="chat-typing"><span></span><span></span><span></span></div>';
  document.getElementById('chatSendBtn').disabled=true;
  try {
    const data = await api('/recipe-chat', { recipe: r, messages: chatHistory });
    thinking.remove();
    chatHistory.push({role:'assistant',content:data.reply});
    appendChat(data.reply + (data.truncated ? ' …' : ''),'ai');
  } catch(err) {
    thinking.remove();
    chatHistory.pop();
    appendChat(err.message || 'Something went wrong, please try again.','ai');
  } finally {
    document.getElementById('chatSendBtn').disabled=false;
  }
}

function appendChat(text, role) {
  const el=document.createElement('div');
  el.className=`chat-msg ${role}`;
  if(text) el.textContent=text;
  const c=document.getElementById('chatMessages');
  c.appendChild(el); c.scrollTop=c.scrollHeight;
  return el;
}
function handleChatKey(e) { if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();sendChat();} }
function autoResize(el) { el.style.height='auto'; el.style.height=Math.min(el.scrollHeight,120)+'px'; }

// ── COOK MODE ──────────────────────────────────────────────────────────────
let cookRecipe = null, wakeLock = null, audio = null;
let timers = [];

async function keepAwake() {
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* not supported or low battery */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && document.getElementById('cookMode').classList.contains('open')) keepAwake();
});

function startCook(id) {
  const r=recipes.find(x=>x.id===id);
  if(!r||!r.steps?.length){showToast('No steps found','error');return;}
  cookRecipe=r; cookSteps=r.steps;
  cookStep=Math.min(Number(localStorage.getItem('cook_'+id))||0, cookSteps.length-1);
  closeSheet('detailOverlay');
  setTimeout(()=>{
    document.getElementById('cookMode').classList.add('open');
    document.getElementById('cookTitle').textContent=r.title;
    updateCookStep();
    keepAwake();
  },300);
}
function updateCookStep() {
  localStorage.setItem('cook_'+cookRecipe.id, cookStep);
  const step = cookSteps[cookStep], ratio = ratioFor(cookRecipe);
  document.getElementById('cookIndicator').textContent=`STEP ${cookStep+1} / ${cookSteps.length}`;
  document.getElementById('cookStep').innerHTML=esc(step)
    .replace(/(\d+\s*(?:g|kg|ml|l|tsp|tbsp|minutes?|mins?|hours?|hrs?|°C|°F)\b)/gi,'<strong>$1</strong>');
  const used = [...new Set(matchIngredients(step, cookRecipe.ingredients||[]).map(p=>p.idx).filter(i=>i!==undefined))];
  document.getElementById('cookIngredients').innerHTML = used.map(i => {
    const ing = cookRecipe.ingredients[i];
    return `<div><span>${esc(ing.name)}</span><strong>${esc(scaleAmount(ing.amount, ratio))}</strong></div>`;
  }).join('');
  document.getElementById('cookTimerButtons').innerHTML = [...step.matchAll(/(\d+)(?:\s*(?:-|–|to)\s*\d+)?\s*(hours?|hrs?|minutes?|mins?)\b/gi)].map(m => {
    const mins = Number(m[1]) * (/^h/i.test(m[2]) ? 60 : 1);
    return `<button class="timer-btn" onclick="startTimer(${mins})">⏱ Start ${esc(m[1])} ${/^h/i.test(m[2])?'hr':'min'}</button>`;
  }).join('');
  document.getElementById('cookNextBtn').textContent=cookStep===cookSteps.length-1?'Done ✓':'Next →';
  renderTimers();
}
function cookNav(dir) {
  if(dir===1&&cookStep===cookSteps.length-1){localStorage.removeItem('cook_'+cookRecipe.id);cookStep=0;closeCookMode();return;}
  cookStep=Math.max(0,Math.min(cookSteps.length-1,cookStep+dir));
  updateCookStep();
}
function closeCookMode(){document.getElementById('cookMode').classList.remove('open'); wakeLock?.release(); wakeLock=null;}

function startTimer(mins) {
  audio ||= new (window.AudioContext || window.webkitAudioContext)();
  audio.resume();
  timers.push({ label: `${cookRecipe.title}, step ${cookStep+1}`, ends: Date.now() + mins*60000 });
  renderTimers();
}
function cancelTimer(i) { timers.splice(i,1); renderTimers(); }
function renderTimers() {
  document.getElementById('cookTimers').innerHTML = timers.map((t,i) => {
    const s = Math.max(0, Math.round((t.ends - Date.now())/1000));
    return `<button onclick="cancelTimer(${i})" aria-label="Cancel timer">${Math.floor(s/60)}:${String(s%60).padStart(2,'0')} · ${esc(t.label)} ×</button>`;
  }).join('');
}
function beep() {
  navigator.vibrate?.([400,200,400]);
  if (!audio) return;
  [0, 0.5, 1].forEach(at => {
    const o = audio.createOscillator();
    o.connect(audio.destination); o.frequency.value = 880;
    o.start(audio.currentTime + at); o.stop(audio.currentTime + at + 0.3);
  });
}
setInterval(() => {
  if (!timers.length) return;
  const finished = timers.filter(t => t.ends <= Date.now());
  if (finished.length) {
    timers = timers.filter(t => t.ends > Date.now());
    beep();
    showToast(`Time's up: ${finished[0].label}`, 'success');
  }
  renderTimers();
}, 1000);

// ── PLANNER ────────────────────────────────────────────────────────────────
function dateKey(d) { return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }
function dateLabel(d, i) {
  const dayName = d.toLocaleDateString('en-GB', { weekday: 'short' });
  const dm = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return `${i===0?'Today · ':i===1?'Tomorrow · ':''}${dayName} ${dm}`;
}
function plannerDayDates() {
  const out = [];
  const start = new Date(); start.setHours(0,0,0,0);
  for (let i = 0; i < plannerData.days; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i);
    out.push(d);
  }
  return out;
}

function openPlanner()  { document.getElementById('plannerMode').classList.add('open'); renderPlanner(); }
function closePlanner() { document.getElementById('plannerMode').classList.remove('open'); }

async function changePlannerDays(delta) {
  plannerData.days = Math.max(3, Math.min(14, (plannerData.days||7) + delta));
  await savePlanner();
}

async function savePlanner() {
  if (!currentUser || !householdId) return;
  const pDoc = window._doc(window._db, 'households', householdId, 'meta', 'planner');
  await window._setDoc(pDoc, plannerData, { merge: false });
}

function renderPlanner() {
  document.getElementById('plannerDaysVal').textContent = `${plannerData.days||7} days`;
  const body = document.getElementById('plannerBody');
  const dates = plannerDayDates();

  const dayCards = dates.map((d, i) => {
    const key = dateKey(d);
    const entries = (plannerData.entries && plannerData.entries[key]) || [];
    const rows = entries.map((entry, ei) => {
      const r = recipes.find(x => x.id === entry.recipeId);
      const title = r ? r.title : '(recipe removed)';
      return `<div class="planner-entry${entry.done?' done':''}">
        <div class="planner-entry-check" onclick="togglePlannerDone('${key}',${ei})">${entry.done?'✓':''}</div>
        <div class="planner-entry-title" onclick="${r?`closePlanner();openDetail('${r.id}')`:''}">${esc(title)}</div>
        <div class="planner-entry-remove" onclick="removePlannerEntry('${key}',${ei})" title="Remove from plan">🗑</div>
      </div>`;
    }).join('');
    return `<div class="planner-day-card">
      <div class="planner-day-head">
        <div class="planner-day-date">${dateLabel(d, i)}</div>
      </div>
      ${rows}
      <div class="planner-add-btn" onclick="addToPlanner('${key}')">+ add a recipe</div>
    </div>`;
  }).join('');

  body.innerHTML = dayCards + renderShopping() + renderLeftoverSection();
}

let plannerPickTargetKey = null;
function addToPlanner(key) {
  plannerPickTargetKey = key;
  document.getElementById('pickerSearch').value = '';
  renderPicker();
  document.getElementById('pickerOverlay').classList.add('open');
}
function renderPicker() {
  const q = document.getElementById('pickerSearch').value.toLowerCase().trim();
  const list = recipes.filter(r => !q || (r.title||'').toLowerCase().includes(q));
  const el = document.getElementById('pickerList');
  if (!list.length) { el.innerHTML = '<p style="color:var(--text-dim);font-size:13px;padding:8px 0">No recipes found.</p>'; return; }
  el.innerHTML = list.map(r => `
    <div class="picker-row" onclick="pickRecipeForPlanner('${r.id}')">
      <div class="recipe-thumb" style="width:38px;height:38px;font-size:18px">${safeUrl(r.image)?`<img src="${safeUrl(r.image)}" alt="" />`:esc(r.emoji||'🍽')}</div>
      <div class="picker-row-title">${esc(r.title)}</div>
    </div>`).join('');
}
async function pickRecipeForPlanner(recipeId) {
  if (!plannerPickTargetKey) return;
  plannerData.entries = plannerData.entries || {};
  const arr = plannerData.entries[plannerPickTargetKey] || [];
  arr.push({ recipeId, done: false });
  plannerData.entries[plannerPickTargetKey] = arr;
  await savePlanner();
  closeSheet('pickerOverlay');
  renderPlanner();
}
async function removePlannerEntry(key, idx) {
  const arr = plannerData.entries[key] || [];
  arr.splice(idx, 1);
  plannerData.entries[key] = arr;
  await savePlanner();
  renderPlanner();
}
async function togglePlannerDone(key, idx) {
  const arr = plannerData.entries[key] || [];
  if (!arr[idx]) return;
  arr[idx].done = !arr[idx].done;
  await savePlanner();
  renderPlanner();
}
async function resetPlanner() {
  if (!confirm('Clear every recipe from the planner? This cannot be undone.')) return;
  plannerData.entries = {};
  plannerData.shopChecked = [];
  await savePlanner();
  renderPlanner();
  showToast('Planner cleared');
}

// ── SHOPPING LIST ──────────────────────────────────────────────────────────
// everything for planned meals not yet ticked off, matching units added together
function shoppingItems() {
  const items = new Map();
  plannerDayDates().forEach(d => (plannerData.entries?.[dateKey(d)] || []).forEach(entry => {
    const r = !entry.done && recipes.find(x => x.id === entry.recipeId);
    if (!r) return;
    (r.ingredients || []).forEach(ing => {
      const key = String(ing.name || '').replace(/,.*$/, '').trim().toLowerCase();
      if (!key) return;
      const item = items.get(key) || { key, totals: {}, other: [] };
      const m = String(ing.amount || '').match(/^([\d\s./½⅓⅔¼¾⅛⅜⅝⅞]+?)\s*([a-z]*)$/i);
      const n = m ? toNumber(m[1]) : NaN;
      if (Number.isFinite(n)) item.totals[m[2].toLowerCase()] = (item.totals[m[2].toLowerCase()] || 0) + n;
      else if (ing.amount) item.other.push(ing.amount);
      items.set(key, item);
    });
  }));
  return [...items.values()].sort((a, b) => a.key.localeCompare(b.key)).map(i => ({
    key: i.key,
    amount: Object.entries(i.totals).map(([u, n]) => formatNumber(n) + (/^(|g|kg|ml|l)$/.test(u) ? u : ' ' + u)).concat(i.other).join(' + '),
  }));
}
function renderShopping() {
  const items = shoppingItems();
  if (!items.length) return '';
  const got = new Set(plannerData.shopChecked || []);
  return `<div class="leftover-section">
    <div class="leftover-title">🛒 Shopping list</div>
    <div class="leftover-sub">For planned meals you haven't ticked off</div>
    ${items.map(i => `<div class="planner-entry${got.has(i.key)?' done':''}" data-key="${esc(i.key)}" onclick="toggleShop(this.dataset.key)">
      <div class="planner-entry-check">${got.has(i.key)?'✓':''}</div>
      <div class="planner-entry-title">${esc(i.key)}</div>
      <span class="ingredient-amount">${esc(i.amount)}</span>
    </div>`).join('')}
    <button class="secondary-btn" style="margin:12px 0 0;width:100%" onclick="copyShopping()">Copy list</button>
  </div>`;
}
async function toggleShop(key) {
  const got = new Set(plannerData.shopChecked || []);
  if (!got.delete(key)) got.add(key);
  plannerData.shopChecked = [...got];
  renderPlanner();
  await savePlanner();
}
function copyShopping() {
  const got = new Set(plannerData.shopChecked || []);
  const text = shoppingItems().filter(i => !got.has(i.key)).map(i => [i.amount, i.key].filter(Boolean).join(' ')).join('\n');
  navigator.clipboard.writeText(text).then(() => showToast('List copied', 'success')).catch(() => showToast('Could not copy', 'error'));
}

// leftover ingredient based recommendations, drawn from recipes ticked off in the current planner window
function renderLeftoverSection() {
  const recs = computeLeftoverRecommendations();
  if (!recs.length) return '';
  return `<div class="leftover-section">
    <div class="leftover-title">🥕 Use it up</div>
    <div class="leftover-sub">Based on ingredients from meals you've ticked off this week</div>
    ${recs.map(({ r, matchCount }) => `
      <div class="leftover-card" onclick="closePlanner();openDetail('${r.id}')">
        <div class="leftover-thumb">${safeUrl(r.image)?`<img src="${safeUrl(r.image)}" alt="" />`:esc(r.emoji||'🍽')}</div>
        <div class="leftover-info">
          <div class="leftover-name">${esc(r.title)}</div>
          <div class="leftover-match">shares ${matchCount} ingredient${matchCount!==1?'s':''}</div>
        </div>
      </div>`).join('')}
  </div>`;
}

function computeLeftoverRecommendations() {
  if (!plannerData.entries) return [];
  const dates = plannerDayDates();
  const validKeys = new Set(dates.map(dateKey));
  const plannedRecipeIds = new Set();
  const doneIngredientNames = new Set();

  Object.entries(plannerData.entries).forEach(([key, arr]) => {
    if (!validKeys.has(key)) return;
    (arr||[]).forEach(entry => {
      plannedRecipeIds.add(entry.recipeId);
      if (!entry.done) return;
      const r = recipes.find(x => x.id === entry.recipeId);
      if (!r) return;
      (r.ingredients||[]).forEach(ing => {
        const n = (ing.name||'').toLowerCase().replace(/,.*$/,'').trim();
        if (n.length > 2) doneIngredientNames.add(n);
      });
    });
  });

  if (!doneIngredientNames.size) return [];

  const scored = recipes
    .filter(r => !plannedRecipeIds.has(r.id))
    .map(r => {
      const names = (r.ingredients||[]).map(ing => (ing.name||'').toLowerCase().replace(/,.*$/,'').trim());
      const matchCount = names.filter(n => doneIngredientNames.has(n)).length;
      return { r, matchCount };
    })
    .filter(x => x.matchCount > 0)
    .sort((a, b) => b.matchCount - a.matchCount)
    .slice(0, 4);

  return scored;
}

// ── LOADING / TOAST ────────────────────────────────────────────────────────
function showLoading(text){
  document.getElementById('loadingText').textContent=text||'Loading…';
  document.getElementById('loadingOverlay').classList.add('show');
}
function hideLoading(){document.getElementById('loadingOverlay').classList.remove('show');}

function showToast(msg,type='default'){
  const t=document.getElementById('toast');
  t.textContent=msg; t.className=`toast ${type} show`;
  clearTimeout(window._tt);
  window._tt=setTimeout(()=>t.className='toast',3000);
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
