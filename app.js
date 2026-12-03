import { api, DEMO, ageFrom } from './api.js';

// ---------- constants ----------
const INTERESTS = ['Coffee', 'Hiking', 'Music', 'Travel', 'Art', 'Books', 'Design', 'Chess', 'Science', 'Running',
  'Cooking', 'Food', 'Movies', 'Dancing', 'Tech', 'Podcasts', 'Volunteering', 'Football', 'Gaming', 'Fitness',
  'Photography', 'Dogs', 'Cats', 'Plants', 'Faith', 'Fashion', 'Writing', 'Languages'];
const REPORT_REASONS = { fake: 'Fake profile', photos: 'Inappropriate photos', harassment: 'Harassment',
  scam: 'Scam or spam', underage: 'Looks under 18', other: 'Something else' };

// ---------- tiny helpers ----------
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const app = $('#app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const photo = p => esc(api.photoUrl(p));
const go = path => { if (location.hash !== '#' + path) location.hash = path; else route(); };
const timeOf = iso => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2800);
}

function modal(html, cls = '') {
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal ${cls}" role="dialog" aria-modal="true">${html}</div>`;
  const close = () => bg.remove();
  bg.addEventListener('click', e => { if (e.target === bg) close(); });
  document.body.appendChild(bg);
  return { el: $('.modal', bg), close };
}

async function busy(btn, fn) {
  const label = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<span class="spinner" style="width:18px;height:18px;border-width:3px"></span>';
  try { return await fn(); } finally { btn.disabled = false; btn.innerHTML = label; }
}

const demoBanner = () => DEMO
  ? `<div class="demo-banner"><b>Demo mode.</b> Profiles are fake and everything is saved only in this browser. Connect Supabase in <code>config.js</code> to go live.</div>` : '';

// ---------- state ----------
const state = { user: null, profile: null, cleanup: [] };
function cleanupScreen() { state.cleanup.forEach(fn => fn()); state.cleanup = []; }

// ---------- unread badge (live) ----------
async function refreshUnread() {
  if (!state.profile?.onboarded) return;
  try {
    const n = (await api.myMatches()).reduce((a, m) => a + (m.unread || 0), 0);
    const b = $('#unread'); b.hidden = !n; b.textContent = n > 9 ? '9+' : n;
  } catch { /* offline: keep last value */ }
}

// ---------- router ----------
const routes = {
  '/': landing, '/signup': () => authScreen('signup'), '/login': () => authScreen('login'),
  '/reset': () => authScreen('reset'), '/new-password': newPassword, '/terms': () => legal('terms'), '/privacy': () => legal('privacy'),
  '/onboarding': onboarding, '/discover': discover, '/matches': matches, '/profile': profileScreen,
};
const PUBLIC = ['/', '/signup', '/login', '/reset', '/terms', '/privacy', '/new-password'];

async function route() {
  cleanupScreen();
  const hash = location.hash.slice(1) || '/';
  const [path, param] = hash.startsWith('/chat/') ? ['/chat', decodeURIComponent(hash.slice(6))] : [hash, null];
  state.user = await api.getUser();

  if (state.user && !state.profile) state.profile = await api.getMyProfile().catch(() => null);
  if (!state.user) state.profile = null;

  // Guards: signed-out people only see public pages; new users finish their profile first.
  if (!state.user && !PUBLIC.includes(path)) return go('/');
  if (state.user && state.profile && !state.profile.onboarded && !['/onboarding', '/terms', '/privacy', '/new-password'].includes(path)) return go('/onboarding');
  if (state.user && state.profile?.onboarded && ['/', '/signup', '/login', '/onboarding'].includes(path)) return go('/discover');

  const showNav = !!(state.user && state.profile?.onboarded);
  $('#nav').hidden = !showNav;
  app.classList.toggle('has-nav', showNav);
  app.classList.toggle('wide', path === '/');
  $$('#nav a').forEach(a => a.classList.toggle('on', a.dataset.tab === path.slice(1) || (path === '/chat' && a.dataset.tab === 'matches')));
  window.scrollTo(0, 0);

  try {
    if (path === '/chat') await chat(param);
    else await (routes[path] || landing)();
  } catch (e) {
    app.innerHTML = `<div class="center-screen"><div><h2>Something went wrong</h2><p class="muted">${esc(e.message)}</p>
      <button class="btn primary" onclick="location.reload()">Try again</button></div></div>`;
  }
  refreshUnread();
}

// ---------- public pages ----------
function landing() {
  app.innerHTML = `${demoBanner()}
  <div class="topbar"><a class="logo" href="#/">spark</a><a class="btn ghost" href="#/login">Log in</a></div>
  <section class="hero">
    <h1>Meet someone real.<br><span class="grad">Free, forever.</span></h1>
    <p class="muted" style="font-size:1.1rem;max-width:460px;margin:12px auto 24px">No paywalls, no premium tier, no ads. Just real people, real matches and real conversations.</p>
    <a class="btn primary" href="#/signup" style="padding:15px 34px;font-size:1.05rem">Create your free profile</a>
  </section>
  <div class="features">
    <div class="card"><h3>💗 Swipe &amp; match</h3><p class="muted">Like someone, and if they like you back, it's a match.</p></div>
    <div class="card"><h3>💬 Live chat</h3><p class="muted">Messages arrive instantly, only between people who matched.</p></div>
    <div class="card"><h3>🛡️ Safe by design</h3><p class="muted">18+ only. Your email and birth date stay private. Block and report anytime.</p></div>
    <div class="card"><h3>🆓 Everything free</h3><p class="muted">Every feature, for everyone. Unlimited likes.</p></div>
  </div>
  <div class="footer-links"><a href="#/terms">Terms</a> · <a href="#/privacy">Privacy</a></div>`;
}

function authScreen(mode) {
  const titles = { signup: 'Create your account', login: 'Welcome back', reset: 'Reset your password' };
  app.innerHTML = `${demoBanner()}
  <div class="topbar"><a class="logo" href="#/">spark</a></div>
  <form class="card" id="f" novalidate>
    <h2>${titles[mode]}</h2>
    <label for="email">Email</label><input id="email" type="email" autocomplete="email" required>
    ${mode !== 'reset' ? `<label for="pw">Password</label>
      <input id="pw" type="password" autocomplete="${mode === 'signup' ? 'new-password' : 'current-password'}" minlength="8" required>
      ${mode === 'signup' ? '<div class="hint">At least 8 characters.</div>' : ''}` : ''}
    ${mode === 'signup' ? `<label class="check"><input id="agree" type="checkbox"> <span>I am 18 or older and agree to the <a href="#/terms" target="_blank">Terms</a> and <a href="#/privacy" target="_blank">Privacy Policy</a>.</span></label>` : ''}
    <div class="error" id="err"></div>
    <button class="btn primary block" id="go">${{ signup: 'Sign up', login: 'Log in', reset: 'Send reset link' }[mode]}</button>
    <p class="muted" style="text-align:center;margin-bottom:0">
      ${mode === 'signup' ? 'Already have an account? <a href="#/login">Log in</a>' : ''}
      ${mode === 'login' ? 'New here? <a href="#/signup">Sign up</a> · <a href="#/reset">Forgot password?</a>' : ''}
      ${mode === 'reset' ? '<a href="#/login">Back to log in</a>' : ''}
    </p>
  </form>`;
  $('#f').onsubmit = e => {
    e.preventDefault();
    const email = $('#email').value.trim(), pw = $('#pw')?.value, err = $('#err');
    err.textContent = '';
    if (!/^\S+@\S+\.\S+$/.test(email)) return (err.textContent = 'Please enter a valid email.');
    if (mode !== 'reset' && (!pw || pw.length < 8)) return (err.textContent = 'Password must be at least 8 characters.');
    if (mode === 'signup' && !$('#agree').checked) return (err.textContent = 'Please confirm you are 18+ and accept the Terms.');
    busy($('#go'), async () => {
      try {
        if (mode === 'signup') {
          const { needsConfirm } = await api.signUp(email, pw);
          if (needsConfirm) {
            app.querySelector('#f').innerHTML = `<h2>Check your email 📬</h2><p>We sent a confirmation link to <b>${esc(email)}</b>. Click it, then come back and log in.</p><a class="btn primary block" href="#/login">Go to log in</a>`;
            return;
          }
        } else if (mode === 'login') await api.signIn(email, pw);
        else { await api.resetPassword(email); toast('If that email has an account, a reset link is on its way.'); return go('/login'); }
        state.profile = null; go('/discover');
      } catch (ex) { err.textContent = ex.message; }
    });
  };
}

function newPassword() {
  app.innerHTML = `<div class="topbar"><a class="logo" href="#/">spark</a></div>
  <form class="card" id="f"><h2>Choose a new password</h2>
    <label for="pw">New password</label><input id="pw" type="password" autocomplete="new-password" minlength="8">
    <div class="error" id="err"></div><button class="btn primary block" id="go">Save password</button></form>`;
  $('#f').onsubmit = e => {
    e.preventDefault();
    const pw = $('#pw').value;
    if (pw.length < 8) return ($('#err').textContent = 'At least 8 characters, please.');
    busy($('#go'), async () => {
      try { await api.updatePassword(pw); toast('Password updated'); go('/discover'); } catch (ex) { $('#err').textContent = ex.message; }
    });
  };
}

function legal(which) {
  const body = which === 'terms' ? `
    <h1>Terms of Use</h1><p class="muted"><b>Draft.</b> Have these reviewed before a public launch.</p>
    <h2>Who can use Spark</h2><p>You must be at least 18 years old. One account per person. Use your real age and your own photos.</p>
    <h2>Be respectful</h2><p>No harassment, hate, threats, nudity, scams, spam, selling, or asking people for money. We may remove content or accounts that break these rules.</p>
    <h2>Your content</h2><p>You own the photos and text you post. You let Spark show them to other users so the app can work.</p>
    <h2>Meeting people</h2><p>Spark does not run background checks. Meet in public places, tell a friend where you are going, and never send money to someone you met online.</p>
    <h2>Free service</h2><p>Spark is free and provided "as is", without warranties. We can change or stop the service at any time.</p>
    <h2>Leaving</h2><p>You can delete your account at any time in Profile → Delete account.</p>` : `
    <h1>Privacy Policy</h1><p class="muted"><b>Draft.</b> Have this reviewed before a public launch.</p>
    <h2>What we collect</h2><p>Your email and password (stored securely by our login provider), your profile (name, birth date, gender, preferences, city, bio, interests, photos), your likes, matches, messages, blocks and reports.</p>
    <h2>What others see</h2><p>Other users see your first name, age (never your birth date), city, bio, interests and photos. Messages are visible only to you and the person you matched with. Your email is never shown.</p>
    <h2>How we use it</h2><p>Only to run the app: showing profiles, creating matches, delivering messages and keeping people safe. We do not sell your data and there are no ads.</p>
    <h2>Where it's stored</h2><p>On Supabase (our database and file host).</p>
    <h2>Your choices</h2><p>Edit your profile any time, pause it to hide from Discover, or delete your account to erase your profile, photos, likes, matches and messages.</p>`;
  app.innerHTML = `<div class="topbar"><a class="logo" href="#/">spark</a><button class="link" onclick="history.back()">← Back</button></div><div class="card legal">${body}</div>`;
}

// ---------- profile form (onboarding + editing) ----------
function profileForm(p, { onboardingMode }) {
  const max = new Date(); max.setFullYear(max.getFullYear() - 18);
  return `
  <label for="name">First name</label><input id="name" type="text" maxlength="50" value="${esc(p.display_name)}" autocomplete="given-name">
  <label for="bd">Birth date <span class="hint">(only your age is shown)</span></label>
  <input id="bd" type="date" max="${max.toISOString().slice(0, 10)}" value="${esc(p.birth_date || '')}">
  <div class="row">
    <div><label for="gender">I am</label><select id="gender">
      <option value="">Choose…</option>
      ${[['man', 'A man'], ['woman', 'A woman'], ['nonbinary', 'Non-binary']].map(([v, t]) => `<option value="${v}" ${p.gender === v ? 'selected' : ''}>${t}</option>`).join('')}
    </select></div>
    <div><label for="pref">Show me</label><select id="pref">
      <option value="">Choose…</option>
      ${[['men', 'Men'], ['women', 'Women'], ['everyone', 'Everyone']].map(([v, t]) => `<option value="${v}" ${p.interested_in === v ? 'selected' : ''}>${t}</option>`).join('')}
    </select></div>
  </div>
  <label for="city">City</label><input id="city" type="text" maxlength="80" value="${esc(p.city)}" autocomplete="address-level2">
  <label for="bio">About me <span class="hint" id="bioCount"></span></label>
  <textarea id="bio" maxlength="300" placeholder="A few lines about you…">${esc(p.bio)}</textarea>
  <label>Interests <span class="hint">(pick up to 6)</span></label>
  <div class="chips" id="interests">${INTERESTS.map(i => `<button type="button" class="chip ${p.interests?.includes(i) ? 'on' : ''}" data-v="${esc(i)}">${esc(i)}</button>`).join('')}</div>
  <label>Photos <span class="hint">(1–6, the first one is your main photo)</span></label>
  <div class="photos" id="photos"></div>
  <input type="file" id="file" accept="image/jpeg,image/png,image/webp" hidden multiple>
  <div class="error" id="err"></div>
  <button class="btn primary block" id="save" type="submit">${onboardingMode ? 'Start meeting people' : 'Save profile'}</button>`;
}

function wireProfileForm(root, p, onSaved) {
  let photos = [...(p.photos || [])];
  const removed = [];
  const bio = $('#bio', root), count = $('#bioCount', root);
  const upd = () => (count.textContent = `${bio.value.length}/300`); bio.oninput = upd; upd();

  $$('#interests .chip', root).forEach(c => c.onclick = () => {
    if (!c.classList.contains('on') && $$('#interests .chip.on', root).length >= 6) return toast('You can pick up to 6 interests');
    c.classList.toggle('on');
  });

  const drawPhotos = () => {
    $('#photos', root).innerHTML = photos.map((ph, i) => `<div class="ph"><img src="${photo(ph)}" alt="Photo ${i + 1}">
      ${i === 0 ? '<span class="main-tag">Main</span>' : ''}
      <div class="acts">${i > 0 ? `<button type="button" data-left="${i}" aria-label="Move earlier">◀</button>` : ''}
      <button type="button" data-del="${i}" aria-label="Remove photo">✕</button></div></div>`).join('')
      + (photos.length < 6 ? '<button type="button" class="ph add" id="addPh" aria-label="Add photo">+</button>' : '');
    $('#addPh', root)?.addEventListener('click', () => $('#file', root).click());
    $$('[data-del]', root).forEach(b => b.onclick = () => { removed.push(...photos.splice(+b.dataset.del, 1)); drawPhotos(); });
    $$('[data-left]', root).forEach(b => b.onclick = () => { const i = +b.dataset.left; [photos[i - 1], photos[i]] = [photos[i], photos[i - 1]]; drawPhotos(); });
  };
  drawPhotos();

  $('#file', root).onchange = async e => {
    const files = [...e.target.files].slice(0, 6 - photos.length); e.target.value = '';
    for (const f of files) {
      try { toast('Uploading photo…'); photos.push(await api.uploadPhoto(f)); drawPhotos(); toast('Photo added'); }
      catch (ex) { toast(ex.message); }
    }
  };

  root.onsubmit = e => {
    e.preventDefault();
    const err = $('#err', root); err.textContent = '';
    const fields = {
      display_name: $('#name', root).value.trim(), birth_date: $('#bd', root).value || null,
      gender: $('#gender', root).value || null, interested_in: $('#pref', root).value || null,
      city: $('#city', root).value.trim(), bio: bio.value.trim(),
      interests: $$('#interests .chip.on', root).map(c => c.dataset.v), photos,
    };
    if (!fields.display_name) return (err.textContent = 'Please add your first name.');
    if (!fields.birth_date) return (err.textContent = 'Please add your birth date.');
    if (ageFrom(fields.birth_date) < 18) return (err.textContent = 'Sorry, you must be 18 or older to use Spark.');
    if (!fields.gender || !fields.interested_in) return (err.textContent = 'Please choose who you are and who you want to see.');
    if (!fields.city) return (err.textContent = 'Please add your city.');
    if (!photos.length) return (err.textContent = 'Please add at least one photo.');
    busy($('#save', root), async () => {
      try {
        state.profile = await api.saveMyProfile({ ...fields, onboarded: true });
        removed.forEach(ph => api.deletePhoto(ph)); removed.length = 0;
        onSaved();
      } catch (ex) { err.textContent = ex.message; }
    });
  };
}

function onboarding() {
  app.innerHTML = `${demoBanner()}<div class="topbar"><a class="logo" href="#/">spark</a>
    <button class="link" id="out">Log out</button></div>
    <form class="card" id="pf"><h2>Set up your profile</h2><p class="muted">This is what people will see. You can change it anytime.</p>
    ${profileForm(state.profile, { onboardingMode: true })}</form>`;
  $('#out').onclick = async () => { await api.signOut(); state.profile = null; go('/'); };
  wireProfileForm($('#pf'), state.profile, () => { toast('Welcome to Spark! 🎉'); go('/discover'); });
}

// ---------- discover ----------
async function discover() {
  app.innerHTML = `<div class="topbar"><span class="logo">spark</span><button class="btn ghost" id="filters">⚙︎ Filters</button></div>
    <div class="deck" id="deck"><div class="center-screen"><div class="spinner"></div></div></div>
    <div class="actions" id="acts" hidden><button class="round nope" id="nope" aria-label="Pass">✕</button><button class="round like" id="like" aria-label="Like">♥</button></div>`;
  $('#filters').onclick = openFilters;
  if (state.profile.paused) {
    $('#deck').innerHTML = `<div class="center-screen"><div><h2>Your profile is paused</h2><p class="muted">People can't see you and you can't swipe. Unpause it in Profile.</p><a class="btn primary" href="#/profile">Go to Profile</a></div></div>`;
    return;
  }
  let queue = await api.discover();
  const deck = $('#deck');

  const render = () => {
    if (!queue.length) {
      $('#acts').hidden = true;
      deck.innerHTML = `<div class="center-screen"><div><div style="font-size:3rem">🌱</div><h2>You've seen everyone for now</h2>
        <p class="muted">New people join all the time. Try widening your filters or check back later.</p>
        <button class="btn primary" id="reload">Refresh</button></div></div>`;
      $('#reload').onclick = async () => { queue = await api.discover(); render(); };
      return;
    }
    $('#acts').hidden = false;
    deck.innerHTML = queue.slice(0, 2).reverse().map((p, i, arr) => cardHtml(p, i !== arr.length - 1)).join('');
    attachCard(deck.lastElementChild, queue[0]);
  };

  const decide = async (p, like, cardEl) => {
    const dir = like ? 1 : -1;
    cardEl.style.transition = 'transform .35s ease, opacity .35s'; cardEl.style.transform = `translateX(${dir * 140}%) rotate(${dir * 25}deg)`; cardEl.style.opacity = 0;
    queue.shift();
    setTimeout(render, 250);
    try {
      const matchId = await api.swipe(p.id, like);
      if (matchId) showMatch(p, matchId);
    } catch (ex) { toast(ex.message); }
  };

  const attachCard = (el, p) => {
    let idx = 0, startX = 0, startY = 0, dx = 0, dragging = false;
    const img = $('img', el), bars = $$('.bars i', el), like = $('.stamp.like', el), nope = $('.stamp.nope', el);
    const show = i => { idx = i; img.src = api.photoUrl(p.photos[i]); bars.forEach((b, j) => b.classList.toggle('on', j === i)); };
    el.addEventListener('pointerdown', e => {
      if (e.target.closest('.more')) return;
      dragging = true; startX = e.clientX; startY = e.clientY; dx = 0; el.setPointerCapture(e.pointerId); el.style.transition = 'none';
    });
    el.addEventListener('pointermove', e => {
      if (!dragging) return;
      dx = e.clientX - startX;
      el.style.transform = `translateX(${dx}px) rotate(${dx / 18}deg)`;
      like.style.opacity = Math.max(0, Math.min(1, dx / 100)); nope.style.opacity = Math.max(0, Math.min(1, -dx / 100));
    });
    const end = e => {
      if (!dragging) return; dragging = false;
      if (Math.abs(dx) > 110) return decide(p, dx > 0, el);
      el.style.transition = 'transform .25s'; el.style.transform = ''; like.style.opacity = nope.style.opacity = 0;
      if (Math.abs(dx) < 6 && Math.abs(e.clientY - startY) < 6 && p.photos.length > 1) {
        const r = el.getBoundingClientRect();
        show(e.clientX - r.left > r.width / 2 ? Math.min(idx + 1, p.photos.length - 1) : Math.max(idx - 1, 0));
      }
    };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    $('.more', el).onclick = () => safetyMenu(p, async () => { queue.shift(); render(); });
    $('#like').onclick = () => decide(p, true, el);
    $('#nope').onclick = () => decide(p, false, el);
  };

  const onKey = e => {
    if (!queue.length || document.querySelector('.modal-bg') || e.target.matches('input,textarea')) return;
    if (e.key === 'ArrowRight') $('#like')?.click();
    if (e.key === 'ArrowLeft') $('#nope')?.click();
  };
  document.addEventListener('keydown', onKey);
  state.cleanup.push(() => document.removeEventListener('keydown', onKey));
  render();
}

function cardHtml(p, behind) {
  return `<div class="pcard ${behind ? 'behind' : ''}">
    <img src="${photo(p.photos[0])}" alt="${esc(p.display_name)}" draggable="false">
    ${p.photos.length > 1 ? `<div class="bars">${p.photos.map((_, i) => `<i class="${i === 0 ? 'on' : ''}"></i>`).join('')}</div>` : ''}
    <div class="stamp like">LIKE</div><div class="stamp nope">NOPE</div>
    <button class="more" aria-label="Block or report">⋯</button>
    <div class="info"><h2>${esc(p.display_name)}, ${esc(p.age)}</h2>
      <div style="opacity:.9">📍 ${esc(p.city)}</div>
      ${p.bio ? `<p>${esc(p.bio)}</p>` : ''}
      <div class="chips">${(p.interests || []).map(i => `<span class="chip static">${esc(i)}</span>`).join('')}</div>
    </div></div>`;
}

function showMatch(p, matchId) {
  const me = state.profile.photos[0];
  const m = modal(`<h2>It's a match!</h2><p>You and ${esc(p.display_name)} like each other.</p>
    <div class="pair"><img src="${photo(me)}" alt="You"><img src="${photo(p.photos[0])}" alt="${esc(p.display_name)}"></div>
    <div class="stack"><button class="btn primary block" id="msg">Send a message</button><button class="btn ghost block" id="keep">Keep swiping</button></div>`, 'match-modal');
  $('#msg', m.el).onclick = () => { m.close(); go('/chat/' + encodeURIComponent(matchId)); };
  $('#keep', m.el).onclick = m.close;
  refreshUnread();
}

function openFilters() {
  const p = state.profile;
  const m = modal(`<h2>Filters</h2>
    <div class="row"><div><label for="amin">Min age</label><input id="amin" type="number" min="18" max="99" value="${p.age_min}"></div>
    <div><label for="amax">Max age</label><input id="amax" type="number" min="18" max="99" value="${p.age_max}"></div></div>
    <label class="check" style="margin-top:16px"><input id="same" type="checkbox" ${p.same_city ? 'checked' : ''}> <span>Only show people in ${esc(p.city || 'my city')}</span></label>
    <div class="error" id="err"></div>
    <button class="btn primary block" id="apply">Apply</button>`);
  $('#apply', m.el).onclick = () => {
    const age_min = +$('#amin', m.el).value, age_max = +$('#amax', m.el).value;
    if (!(age_min >= 18 && age_max <= 99 && age_min <= age_max)) return ($('#err', m.el).textContent = 'Ages must be between 18 and 99, min not above max.');
    busy($('#apply', m.el), async () => {
      state.profile = await api.saveMyProfile({ age_min, age_max, same_city: $('#same', m.el).checked });
      m.close(); route();
    });
  };
}

// ---------- safety: block & report ----------
function safetyMenu(p, after) {
  const m = modal(`<h3>${esc(p.display_name)}</h3><div class="menu-list">
    <button id="rep">🚩 Report ${esc(p.display_name)}</button>
    <button id="blk" class="danger">⛔ Block ${esc(p.display_name)}</button>
    <button id="cancel">Cancel</button></div>`);
  $('#cancel', m.el).onclick = m.close;
  $('#blk', m.el).onclick = async () => {
    if (!confirm(`Block ${p.display_name}? You won't see each other again and any match and chat will be removed.`)) return;
    try { await api.block(p.id); m.close(); toast('Blocked'); after?.(); } catch (ex) { toast(ex.message); }
  };
  $('#rep', m.el).onclick = () => { m.close(); reportDialog(p, after); };
}

function reportDialog(p, after) {
  const m = modal(`<h3>Report ${esc(p.display_name)}</h3><p class="muted">Reports are private. ${esc(p.display_name)} won't know who reported them.</p>
    ${Object.entries(REPORT_REASONS).map(([v, t], i) => `<label class="check"><input type="radio" name="r" value="${v}" ${i === 0 ? 'checked' : ''}> <span>${t}</span></label>`).join('')}
    <label for="note">Anything else? <span class="hint">(optional)</span></label><textarea id="note" maxlength="1000"></textarea>
    <label class="check"><input type="checkbox" id="alsoBlock" checked> <span>Also block ${esc(p.display_name)}</span></label>
    <div class="error" id="err"></div><button class="btn primary block" id="send">Send report</button>`);
  $('#send', m.el).onclick = () => busy($('#send', m.el), async () => {
    try {
      await api.report(p.id, $('input[name=r]:checked', m.el).value, $('#note', m.el).value.trim());
      if ($('#alsoBlock', m.el).checked) await api.block(p.id);
      m.close(); toast('Thanks. Your report was sent.'); if ($('#alsoBlock', m.el).checked) after?.();
    } catch (ex) { $('#err', m.el).textContent = ex.message; }
  });
}

// ---------- matches ----------
async function matches() {
  app.innerHTML = `<div class="topbar"><span class="logo">Matches</span></div><div id="list"><div class="center-screen"><div class="spinner"></div></div></div>`;
  const draw = async () => {
    const list = await api.myMatches();
    if (!list.length) {
      $('#list').innerHTML = `<div class="center-screen"><div><div style="font-size:3rem">💌</div><h2>No matches yet</h2><p class="muted">When someone you liked likes you back, they'll show up here.</p><a class="btn primary" href="#/discover">Start swiping</a></div></div>`;
      return;
    }
    const fresh = list.filter(m => !m.last_message), talking = list.filter(m => m.last_message);
    $('#list').innerHTML = (fresh.length ? `<h3 class="section-title" style="margin-top:0">New matches</h3><div class="new-matches">${fresh.map(m =>
      `<a href="#/chat/${encodeURIComponent(m.match_id)}"><img class="av" src="${photo(m.photos[0])}" alt=""><div>${esc(m.display_name)}</div></a>`).join('')}</div>` : '')
      + (talking.length ? `<h3 class="section-title">Messages</h3><div class="mlist">${talking.map(m =>
      `<a href="#/chat/${encodeURIComponent(m.match_id)}"><img class="av" src="${photo(m.photos[0])}" alt="">
        <div class="txt"><div><b>${esc(m.display_name)}</b>, ${esc(m.age)}</div><div>${esc(m.last_message)}</div></div>
        ${m.unread ? `<span class="dot">${m.unread}</span>` : ''}</a>`).join('')}</div>` : '');
  };
  await draw();
  state.cleanup.push(api.onMessage(() => draw()));
}

// ---------- chat ----------
async function chat(matchId) {
  const m = (await api.myMatches()).find(x => x.match_id === matchId);
  if (!m) { toast('This match is no longer available'); return go('/matches'); }
  const me = await api.myId();
  app.innerHTML = `<div class="chat">
    <div class="chat-head"><a href="#/matches" class="link" aria-label="Back">←</a>
      <img class="av" src="${photo(m.photos[0])}" alt=""><div class="name">${esc(m.display_name)}, ${esc(m.age)}<div class="hint">📍 ${esc(m.city)}</div></div>
      <button class="link" id="menu" aria-label="Options" style="font-size:1.4rem">⋯</button></div>
    <div class="msgs" id="msgs"></div>
    <form class="composer" id="comp"><input type="text" id="txt" maxlength="2000" placeholder="Type a message…" autocomplete="off">
      <button class="btn primary" id="send">Send</button></form></div>`;
  const box = $('#msgs');
  const seen = new Set();
  const add = msg => {
    if (seen.has(msg.id)) return; seen.add(msg.id);
    const d = document.createElement('div');
    d.className = 'bub' + (msg.sender_id === me ? ' me' : '');
    d.innerHTML = `${esc(msg.body)}<time>${timeOf(msg.created_at)}</time>`;
    box.appendChild(d); box.scrollTop = box.scrollHeight;
  };
  const history = await api.messages(matchId);
  if (!history.length) box.innerHTML = `<p class="muted" style="text-align:center;margin:auto" id="empty">You matched with ${esc(m.display_name)}. Say hi 👋</p>`;
  history.forEach(add);
  api.markRead(matchId).then(refreshUnread);

  state.cleanup.push(api.onMessage(msg => {
    if (msg.match_id !== matchId) return refreshUnread();
    $('#empty')?.remove(); add(msg); api.markRead(matchId);
  }));

  $('#comp').onsubmit = async e => {
    e.preventDefault();
    const t = $('#txt'), body = t.value.trim();
    if (!body) return;
    t.value = '';
    try { await api.sendMessage(matchId, body); } catch (ex) { toast(ex.message); t.value = body; }
    t.focus();
  };

  const person = { id: m.other_id, display_name: m.display_name };
  $('#menu').onclick = () => {
    const mm = modal(`<h3>${esc(m.display_name)}</h3><div class="menu-list">
      <button id="un">💔 Unmatch</button><button id="rep">🚩 Report</button><button id="blk" class="danger">⛔ Block</button><button id="cancel">Cancel</button></div>`);
    $('#cancel', mm.el).onclick = mm.close;
    $('#un', mm.el).onclick = async () => {
      if (!confirm(`Unmatch ${m.display_name}? Your chat will be deleted for both of you.`)) return;
      try { await api.unmatch(matchId); mm.close(); toast('Unmatched'); go('/matches'); } catch (ex) { toast(ex.message); }
    };
    $('#rep', mm.el).onclick = () => { mm.close(); reportDialog(person, () => go('/matches')); };
    $('#blk', mm.el).onclick = async () => {
      if (!confirm(`Block ${m.display_name}? You won't see each other again and this chat will be removed.`)) return;
      try { await api.block(m.other_id); mm.close(); toast('Blocked'); go('/matches'); } catch (ex) { toast(ex.message); }
    };
  };
}

// ---------- my profile & settings ----------
async function profileScreen() {
  state.profile = await api.getMyProfile();
  const p = state.profile;
  app.innerHTML = `${demoBanner()}<div class="topbar"><span class="logo">Profile</span></div>
    <form class="card" id="pf"><h3>Edit profile</h3>${profileForm(p, { onboardingMode: false })}</form>
    <h3 class="section-title">Settings</h3>
    <div class="card stack">
      <label class="check" style="margin:0"><input type="checkbox" id="pause" ${p.paused ? 'checked' : ''}>
        <span><b>Pause my profile</b><br><span class="hint">Hide me from Discover. Matches and chats stay.</span></span></label>
      <div><label for="em">Email</label><div class="row"><input id="em" type="email" value="${esc(state.user.email)}"><button class="btn ghost" id="emSave" style="flex:none">Change</button></div></div>
      <div><label for="npw">New password</label><div class="row"><input id="npw" type="password" autocomplete="new-password" placeholder="At least 8 characters"><button class="btn ghost" id="pwSave" style="flex:none">Change</button></div></div>
      <button class="btn ghost block" id="out">Log out</button>
      <button class="btn danger block" id="del">Delete my account</button>
    </div>
    <div class="footer-links"><a href="#/terms">Terms</a> · <a href="#/privacy">Privacy</a></div>`;
  wireProfileForm($('#pf'), p, () => toast('Profile saved'));
  $('#pause').onchange = async e => {
    try { state.profile = await api.saveMyProfile({ paused: e.target.checked }); toast(e.target.checked ? 'Profile paused' : 'Profile visible again'); }
    catch (ex) { toast(ex.message); e.target.checked = !e.target.checked; }
  };
  $('#emSave').onclick = () => busy($('#emSave'), async () => {
    const v = $('#em').value.trim();
    if (!/^\S+@\S+\.\S+$/.test(v)) return toast('Please enter a valid email');
    try { await api.updateEmail(v); toast(DEMO ? 'Email updated' : 'Check both inboxes to confirm the change'); } catch (ex) { toast(ex.message); }
  });
  $('#pwSave').onclick = () => busy($('#pwSave'), async () => {
    const v = $('#npw').value;
    if (v.length < 8) return toast('Password must be at least 8 characters');
    try { await api.updatePassword(v); $('#npw').value = ''; toast('Password changed'); } catch (ex) { toast(ex.message); }
  });
  $('#out').onclick = async () => { await api.signOut(); state.profile = null; go('/'); };
  $('#del').onclick = () => {
    const m = modal(`<h3>Delete your account?</h3><p>This permanently deletes your profile, photos, likes, matches and messages. It can't be undone.</p>
      <label for="conf">Type <b>DELETE</b> to confirm</label><input id="conf" type="text" autocomplete="off">
      <div class="error" id="err"></div><div class="stack" style="margin-top:12px"><button class="btn danger block" id="yes">Delete forever</button><button class="btn ghost block" id="no">Cancel</button></div>`);
    $('#no', m.el).onclick = m.close;
    $('#yes', m.el).onclick = () => {
      if ($('#conf', m.el).value.trim() !== 'DELETE') return ($('#err', m.el).textContent = 'Type DELETE to confirm.');
      busy($('#yes', m.el), async () => {
        try { await api.deleteAccount(); m.close(); state.profile = null; toast('Your account was deleted'); go('/'); }
        catch (ex) { $('#err', m.el).textContent = ex.message; }
      });
    };
  };
}

// ---------- start ----------
api.onRecovery(() => go('/new-password'));
window.addEventListener('hashchange', route);
api.onMessage(() => { if (!location.hash.startsWith('#/chat/')) refreshUnread(); });
route();
