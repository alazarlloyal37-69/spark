// Data layer. Two interchangeable backends with the same functions:
//  - supabaseApi: the real, free Supabase backend (used when config.js is filled in)
//  - demoApi: everything in this browser's storage, with fake profiles (used when config.js is empty)
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

export const DEMO = !(SUPABASE_URL && SUPABASE_ANON_KEY);

// ---------- shared helpers ----------
export function ageFrom(dateStr) {
  const b = new Date(dateStr + 'T00:00:00');
  const n = new Date();
  let a = n.getFullYear() - b.getFullYear();
  if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) a--;
  return a;
}

// Shrinks a photo before upload so it loads fast and fits the free storage plan.
export function resizeImage(file, maxSide = 1080, quality = 0.85) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob(b => (b ? resolve(b) : reject(new Error('Could not read that image'))), 'image/jpeg', quality);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file is not an image we can read')); };
    img.src = url;
  });
}

function blobToDataUrl(blob) {
  return new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
}

// ---------- real backend ----------
async function makeSupabaseApi() {
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm');
  const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { flowType: 'pkce' } });
  const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
  const listeners = new Set();
  let channel = null;
  const uid = async () => (await sb.auth.getUser()).data.user?.id;

  return {
    async getUser() { return (await sb.auth.getSession()).data.session?.user ?? null; },
    onRecovery(cb) { sb.auth.onAuthStateChange(evt => { if (evt === 'PASSWORD_RECOVERY') cb(); }); },
    async signUp(email, password) {
      const data = must(await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } }));
      return { needsConfirm: !data.session };
    },
    async signIn(email, password) { must(await sb.auth.signInWithPassword({ email, password })); },
    async signOut() { await sb.auth.signOut(); },
    async resetPassword(email) { must(await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname })); },
    async updatePassword(password) { must(await sb.auth.updateUser({ password })); },
    async updateEmail(email) { must(await sb.auth.updateUser({ email })); },

    async getMyProfile() {
      const id = await uid();
      return must(await sb.from('profiles').select('*').eq('id', id).maybeSingle());
    },
    async saveMyProfile(fields) {
      const id = await uid();
      return must(await sb.from('profiles').update(fields).eq('id', id).select().single());
    },
    async uploadPhoto(file) {
      const blob = await resizeImage(file);
      const path = `${await uid()}/${crypto.randomUUID()}.jpg`;
      must(await sb.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg' }));
      return path;
    },
    async deletePhoto(path) { await sb.storage.from('photos').remove([path]); },
    photoUrl(path) { return sb.storage.from('photos').getPublicUrl(path).data.publicUrl; },

    async discover() { return must(await sb.rpc('discover_profiles')); },
    async swipe(target, isLike) { return must(await sb.rpc('swipe', { target, is_like: isLike })); },
    async myMatches() { return must(await sb.rpc('my_matches')); },
    async messages(matchId) {
      return must(await sb.from('messages').select('*').eq('match_id', matchId).order('created_at').limit(500));
    },
    async sendMessage(matchId, body) {
      must(await sb.from('messages').insert({ match_id: matchId, sender_id: await uid(), body }));
    },
    async markRead(matchId) { await sb.rpc('mark_read', { mid: matchId }); },
    // Calls cb(message) for every new message the user is allowed to see.
    onMessage(cb) {
      listeners.add(cb);
      if (!channel) {
        channel = sb.channel('messages-feed')
          .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' },
            p => listeners.forEach(fn => fn(p.new)))
          .subscribe();
      }
      return () => listeners.delete(cb);
    },
    async unmatch(matchId) { must(await sb.from('matches').delete().eq('id', matchId)); },
    async block(userId) { must(await sb.from('blocks').insert({ blocker_id: await uid(), blocked_id: userId })); },
    async report(userId, reason, note) {
      must(await sb.from('reports').insert({ reporter_id: await uid(), reported_id: userId, reason, note }));
    },
    async myId() { return uid(); },
    async deleteAccount() {
      const p = await this.getMyProfile();
      if (p?.photos?.length) await sb.storage.from('photos').remove(p.photos);
      must(await sb.rpc('delete_my_account'));
      await sb.auth.signOut();
    },
  };
}

// ---------- demo backend (browser only) ----------
const DEMO_KEY = 'spark-demo-v1';
const NAMES = [
  ['Maya', 'woman', 26, 'Addis Ababa', 'Coffee snob, weekend hiker, terrible at karaoke but I commit.', ['Coffee', 'Hiking', 'Music', 'Travel']],
  ['Liya', 'woman', 29, 'Addis Ababa', 'Architect by day, painter by night. Show me your favorite bookshop.', ['Art', 'Books', 'Design', 'Coffee']],
  ['Sara', 'woman', 24, 'Nairobi', 'Medical student. I will absolutely beat you at chess.', ['Chess', 'Science', 'Running']],
  ['Hanna', 'woman', 31, 'Addis Ababa', 'Cooking big dinners for friends is my love language.', ['Cooking', 'Food', 'Movies', 'Dancing']],
  ['Ruth', 'woman', 27, 'Kigali', 'Startup life, sunrise runs and too many podcasts.', ['Running', 'Tech', 'Podcasts']],
  ['Selam', 'woman', 33, 'Addis Ababa', 'Teacher. Looking for someone kind who laughs easily.', ['Books', 'Travel', 'Volunteering']],
  ['Daniel', 'man', 28, 'Addis Ababa', 'Football on Sundays, jazz on Fridays.', ['Football', 'Music', 'Coffee']],
  ['Yonas', 'man', 30, 'Addis Ababa', 'Software engineer who wants to learn to surf.', ['Tech', 'Travel', 'Gaming', 'Fitness']],
  ['Abel', 'man', 25, 'Nairobi', 'Photographer. Let me take you to the best viewpoint in town.', ['Photography', 'Hiking', 'Art']],
  ['Samuel', 'man', 34, 'Addis Ababa', 'Doctor, dog dad, decent cook.', ['Dogs', 'Cooking', 'Fitness']],
  ['Nati', 'man', 27, 'Kigali', 'Always planning the next road trip.', ['Travel', 'Music', 'Food', 'Movies']],
  ['Alex', 'nonbinary', 26, 'Addis Ababa', 'Musician and plant collector.', ['Music', 'Plants', 'Art']],
];
const COLORS = [['#ff6b6b', '#ffa69e'], ['#f06595', '#ffc9de'], ['#845ef7', '#d0bfff'], ['#339af0', '#a5d8ff'],
  ['#20c997', '#96f2d7'], ['#fab005', '#ffec99'], ['#fd7e14', '#ffd8a8']];
const REPLIES = ['Hey! Nice to match with you 😊', 'Haha I love that. What are you up to this week?',
  'Same here! Coffee sometime?', 'That sounds fun, tell me more', 'Ha! Good one 😄', 'Where is your favorite place in town?'];

function avatar(name, i, variant = 0) {
  const [a, b] = COLORS[(i + variant * 3) % COLORS.length];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800" viewBox="0 0 600 800">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>
<rect width="600" height="800" fill="url(#g)"/><circle cx="300" cy="320" r="130" fill="#ffffff" fill-opacity=".35"/>
<rect x="140" y="480" width="320" height="260" rx="160" fill="#ffffff" fill-opacity=".35"/>
<text x="300" y="365" font-family="Helvetica,Arial" font-size="130" font-weight="700" text-anchor="middle" fill="#fff">${name[0]}</text></svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

function seed() {
  const yr = new Date().getFullYear();
  return {
    user: null, password: null,
    profile: null,
    people: NAMES.map(([name, gender, age, city, bio, interests], i) => ({
      id: 'demo-' + i, display_name: name, gender, age, city, bio, interests,
      interested_in: 'everyone', photos: [avatar(name, i), avatar(name, i, 1)], likesYou: i % 3 !== 2,
      birth_year: yr - age,
    })),
    likes: {}, matches: [], messages: {}, blocks: [], reports: [],
  };
}

function makeDemoApi() {
  let s;
  try { s = JSON.parse(localStorage.getItem(DEMO_KEY)) || seed(); } catch { s = seed(); }
  const save = () => { try { localStorage.setItem(DEMO_KEY, JSON.stringify(s)); } catch { /* storage full or blocked */ } };
  const listeners = new Set();
  const wait = (ms = 150) => new Promise(r => setTimeout(r, ms));
  const pub = p => ({ id: p.id, display_name: p.display_name, age: p.age, city: p.city, bio: p.bio, interests: p.interests, photos: p.photos });
  const wants = (pref, gender) => pref === 'everyone' || (pref === 'men' && gender === 'man') || (pref === 'women' && gender === 'woman');

  return {
    async getUser() { return s.user; },
    onRecovery() {},
    async signUp(email, password) {
      s = seed(); s.user = { id: 'me', email }; s.password = password;
      s.profile = { id: 'me', display_name: '', birth_date: null, gender: null, interested_in: null, city: '', bio: '',
        interests: [], photos: [], onboarded: false, paused: false, age_min: 18, age_max: 99, same_city: false };
      save(); await wait(); return { needsConfirm: false };
    },
    async signIn(email, password) {
      await wait();
      if (!s.profile || s.password !== password) throw new Error('Wrong email or password. (Demo mode: sign up first.)');
      s.user = { id: 'me', email }; save();
    },
    async signOut() { s.user = null; save(); },
    async resetPassword() { await wait(); },
    async updatePassword(password) { s.password = password; save(); },
    async updateEmail(email) { s.user.email = email; save(); },
    async getMyProfile() { return s.profile; },
    async saveMyProfile(fields) {
      const next = { ...s.profile, ...fields };
      if (next.birth_date && ageFrom(next.birth_date) < 18) throw new Error('You must be 18 or older to use Spark');
      s.profile = next; save(); return next;
    },
    async uploadPhoto(file) { return blobToDataUrl(await resizeImage(file, 600, 0.8)); },
    async deletePhoto() {},
    photoUrl(path) { return path; },
    async discover() {
      await wait();
      const me = s.profile;
      return s.people.filter(p => !(p.id in s.likes) && !s.blocks.includes(p.id)
        && wants(me.interested_in, p.gender) && p.age >= me.age_min && p.age <= me.age_max
        && (!me.same_city || p.city.trim().toLowerCase() === me.city.trim().toLowerCase())).map(pub);
    },
    async swipe(target, isLike) {
      s.likes[target] = isLike;
      const p = s.people.find(x => x.id === target);
      let mid = null;
      if (isLike && p?.likesYou) {
        mid = 'm-' + target;
        if (!s.matches.find(m => m.id === mid)) s.matches.push({ id: mid, other_id: target, created_at: new Date().toISOString() });
      }
      save(); return mid;
    },
    async myMatches() {
      return s.matches.map(m => {
        const p = s.people.find(x => x.id === m.other_id);
        const msgs = s.messages[m.id] || [];
        const last = msgs[msgs.length - 1];
        return { match_id: m.id, other_id: p.id, ...pub(p), last_message: last?.body ?? null,
          last_at: last?.created_at ?? m.created_at, created_at: m.created_at,
          unread: msgs.filter(x => x.sender_id !== 'me' && !x.read_at).length };
      }).sort((a, b) => b.last_at.localeCompare(a.last_at));
    },
    async messages(matchId) { return s.messages[matchId] || []; },
    async sendMessage(matchId, body) {
      const m = s.matches.find(x => x.id === matchId);
      if (!m) throw new Error('This match no longer exists');
      const list = (s.messages[matchId] ||= []);
      const mine = { id: Date.now(), match_id: matchId, sender_id: 'me', body, created_at: new Date().toISOString(), read_at: null };
      list.push(mine); save(); listeners.forEach(fn => fn(mine));
      setTimeout(() => {
        if (!s.matches.find(x => x.id === matchId)) return;
        const reply = { id: Date.now() + 1, match_id: matchId, sender_id: m.other_id,
          body: REPLIES[Math.floor(Math.random() * REPLIES.length)], created_at: new Date().toISOString(), read_at: null };
        (s.messages[matchId] ||= []).push(reply); save(); listeners.forEach(fn => fn(reply));
      }, 1500);
    },
    async markRead(matchId) { (s.messages[matchId] || []).forEach(x => { if (x.sender_id !== 'me') x.read_at ||= new Date().toISOString(); }); save(); },
    onMessage(cb) { listeners.add(cb); return () => listeners.delete(cb); },
    async unmatch(matchId) { s.matches = s.matches.filter(m => m.id !== matchId); delete s.messages[matchId]; save(); },
    async block(userId) {
      s.blocks.push(userId);
      s.matches.filter(m => m.other_id === userId).forEach(m => delete s.messages[m.id]);
      s.matches = s.matches.filter(m => m.other_id !== userId); save();
    },
    async report(userId, reason, note) { s.reports.push({ userId, reason, note, at: new Date().toISOString() }); save(); },
    async myId() { return 'me'; },
    async deleteAccount() { s = seed(); save(); },
  };
}

export const api = DEMO ? makeDemoApi() : await makeSupabaseApi();
