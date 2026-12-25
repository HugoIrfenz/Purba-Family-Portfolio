/* Purba Sidagambir — Arsip Keluarga
 * Aplikasi lokal tanpa server. Buka index.html di browser.
 * Data: data/family.js (window.FAMILY_DATA)
 * v2: landing page, gate kuis adat (3 benar/akses), login + peran admin,
 *     panel detail samping, toolbar bawah, export PDF, tab Statistik, Admin Center.
 */
(function () {
  'use strict';

  // =====================================================================
  // Pure helpers (diuji via node: tools/smoke-test.cjs)
  // =====================================================================

  function normalize(s) {
    return (s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9 ]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function statusOf(m) {
    return m.isDeceased === true ? 'meninggal' : m.isDeceased === false ? 'hidup' : 'unknown';
  }

  function statusLabel(m) {
    var s = statusOf(m);
    if (s === 'meninggal') return 'Sudah berpulang' + (m.deathYear ? ' (' + m.deathYear + ')' : '');
    if (s === 'hidup') return 'Hidup';
    return 'Belum diisi';
  }

  var MARITAL_LABELS = {
    married: 'Menikah', single: 'Single', divorced: 'Cerai',
    widowed: 'Duda/Janda', partnered: 'Berpasangan', unknown: '—',
  };
  var GENDER_LABELS = { male: 'Laki-laki', female: 'Perempuan', unknown: '—' };
  var ROLE_LABELS = { super_admin: 'Super Admin', admin: 'Admin Cabang' };

  function buildIndex(members) {
    return new Map(members.map(function (m) { return [m.id, m]; }));
  }

  function syncRelations(members, previousMembers) {
    var byId = buildIndex(members);
    members.forEach(function (m) {
      m.parents = (m.parents || []).slice(); m.spouses = (m.spouses || []).slice(); m.children = (m.children || []).slice();
    });
    // Saat sebuah kartu melepas relasi, lepas juga tautan baliknya. Snapshot
    // sebelumnya membedakan penghapusan yang disengaja dari data lama.
    if (Array.isArray(previousMembers)) {
      var previous = buildIndex(previousMembers);
      var pairs = [['parents', 'children'], ['children', 'parents'], ['spouses', 'spouses']];
      members.forEach(function (m) {
        var old = previous.get(m.id);
        if (!old) return;
        pairs.forEach(function (pair) {
          var key = pair[0], reverseKey = pair[1];
          var before = old[key] || [], after = m[key] || [];
          var changed = before.length !== after.length || before.some(function (id, i) { return id !== after[i]; });
          if (!changed) return;
          before.forEach(function (id) {
            if (after.indexOf(id) !== -1) return;
            var other = byId.get(id);
            if (other) other[reverseKey] = (other[reverseKey] || []).filter(function (reverseId) { return reverseId !== m.id; });
          });
        });
      });
    }
    members.forEach(function (m) {
      m.parents.forEach(function (p) {
        var P = byId.get(p);
        if (P && P.children.indexOf(m.id) === -1) P.children.push(m.id);
      });
      m.children.forEach(function (c) {
        var C = byId.get(c);
        if (C && C.parents.indexOf(m.id) === -1) C.parents.push(m.id);
      });
      m.spouses.forEach(function (s) {
        var S = byId.get(s);
        if (S && S.spouses.indexOf(m.id) === -1) S.spouses.push(m.id);
      });
    });
    return members;
  }

  function matchMember(m, query) {
    var q = normalize(query);
    if (!q) return true;
    return normalize(m.name).indexOf(q) !== -1 ||
      normalize(m.nickname).indexOf(q) !== -1 ||
      normalize(m.city).indexOf(q) !== -1 ||
      normalize(m.branch).indexOf(q) !== -1;
  }

  // Saran anggota untuk dropdown relasi (mencari, mengecualikan diri & yang sudah terhubung)
  function relationSuggestions(members, selfId, currentIds, query, limit) {
    var q = normalize(query);
    var cur = new Set(currentIds || []);
    var out = members.filter(function (m) {
      return m.id !== selfId && !cur.has(m.id) && matchMember(m, q);
    });
    out.sort(function (a, b) { return a.name.localeCompare(b.name); });
    return out.slice(0, limit || 8);
  }

  function filterMembers(members, opts) {
    opts = opts || {};
    return members.filter(function (m) {
      if (!matchMember(m, opts.query)) return false;
      if (opts.status && opts.status !== 'all' && statusOf(m) !== opts.status) return false;
      if (opts.gen && opts.gen !== 'all' && String(m.generation) !== String(opts.gen)) return false;
      return true;
    });
  }

  function initials(name) {
    var parts = (name || '?').trim().split(/\s+/).filter(Boolean);
    return ((parts[0] || '?')[0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
  }

  function ancestorsOf(m, byId) {
    var seen = new Set(), queue = [m], out = new Set();
    while (queue.length) {
      var cur = queue.shift();
      (cur.parents || []).forEach(function (p) {
        if (seen.has(p)) return;
        seen.add(p);
        var P = byId.get(p);
        if (P) { out.add(p); queue.push(P); }
      });
    }
    return out;
  }

  function extractYear(s) {
    var match = (s || '').match(/\d{4}/);
    return match ? match[0] : '';
  }

  var GEN_COLORS = ['#8d6e63', '#b96f42', '#c9a227', '#59a14f', '#2f6f73', '#4e79a7', '#7b6bab', '#b5567a'];
  function genColor(g) {
    var n = parseInt(g, 10);
    if (!n || n < 1) return '#9aa7b0';
    return GEN_COLORS[(n - 1) % GEN_COLORS.length];
  }

  function countDescendants(m, byId, seen) {
    seen = seen || new Set();
    if (seen.has(m.id)) return 0;
    seen.add(m.id);
    var total = 0;
    (m.children || []).forEach(function (cid) {
      var c = byId.get(cid);
      if (c) total += 1 + countDescendants(c, byId, seen);
    });
    return total;
  }

  function getVisualRoots(members, byId, mainRootId) {
    byId = byId || buildIndex(members);
    var roots = members.filter(function (m) {
      return !(m.parents || []).some(function (p) { return byId.has(p); });
    });
    roots.sort(function (a, b) {
      if (a.id === mainRootId) return -1;
      if (b.id === mainRootId) return 1;
      return countDescendants(b, byId) - countDescendants(a, byId) || a.name.localeCompare(b.name);
    });
    return roots;
  }

  function escapeHtml(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // ---------- Auth (demo lokal) ----------
  function findAdmin(admins, email, password) {
    var e = (email || '').trim().toLowerCase();
    if (!e || !password) return null;
    return (admins || []).find(function (a) {
      return (a.email || '').toLowerCase() === e && a.password === password;
    }) || null;
  }

  // ---------- Gate kuis adat ----------
  function pickGateQuestions(questions, count, rng) {
    rng = rng || Math.random;
    var arr = (questions || []).slice();
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
    }
    return arr.slice(0, Math.max(0, Math.min(count, arr.length)));
  }

  function checkGateAnswer(question, answer) {
    var a = normalize(answer);
    if (!a) return false;
    if (a.length < 3 && !/^\d+$/.test(a)) return false; // jawaban angka (mis. "8") boleh pendek
    // Terima jawaban persis, atau jawaban yang LEBIH LENGKAP dan mengandung
    // frase kunci yang dikonfigurasi oleh administrator keluarga.
    return (question.answers || []).some(function (x) {
      var n = normalize(x);
      return n && (a === n || a.indexOf(n) !== -1);
    });
  }

  // ---------- Statistik ----------
  function computeStats(members) {
    var st = {
      total: members.length, living: 0, deceased: 0, unknown: 0, withPhoto: 0,
      byGeneration: [], byCity: [], byMarital: [],
      byGender: { male: 0, female: 0, unknown: 0 },
      branchCount: 0, cityCount: 0,
    };
    var gens = new Map(), cities = new Map(), branches = new Set(), marital = new Map();
    members.forEach(function (m) {
      var s = statusOf(m);
      if (s === 'hidup') st.living++; else if (s === 'meninggal') st.deceased++; else st.unknown++;
      if (m.photo) st.withPhoto++;
      gens.set(m.generation, (gens.get(m.generation) || 0) + 1);
      if (m.city) cities.set(m.city, (cities.get(m.city) || 0) + 1);
      if (m.branch) branches.add(m.branch);
      var g = m.gender || 'unknown';
      st.byGender[g] = (st.byGender[g] || 0) + 1;
      var ms = m.maritalStatus || 'unknown';
      marital.set(ms, (marital.get(ms) || 0) + 1);
    });
    st.byGeneration = Array.from(gens.entries())
      .map(function (e) { return { gen: e[0], count: e[1] }; })
      .sort(function (a, b) { return a.gen - b.gen; });
    st.byCity = Array.from(cities.entries())
      .map(function (e) { return { city: e[0], count: e[1] }; })
      .sort(function (a, b) { return b.count - a.count || a.city.localeCompare(b.city); });
    st.byMarital = Array.from(marital.entries())
      .map(function (e) { return { status: e[0], label: MARITAL_LABELS[e[0]] || e[0], count: e[1] }; })
      .sort(function (a, b) { return b.count - a.count; });
    st.branchCount = branches.size;
    st.cityCount = cities.size;
    return st;
  }

  // Lengkap = 5 field inti terisi (lahir, kota, status, gender, status nikah)
  function isCompleteMember(m) {
    return !!(m.birthYear || m.birthDate) && !!m.city &&
      m.isDeceased !== null && m.isDeceased !== undefined &&
      !!m.gender && m.gender !== 'unknown' &&
      !!m.maritalStatus && m.maritalStatus !== 'unknown';
  }

  // ---------- Permintaan perubahan (approval workflow) ----------
  var DIFF_FIELDS = [
    ['name', 'Nama'], ['nickname', 'Julukan'], ['gender', 'Gender'], ['birthDate', 'Lahir'],
    ['birthPlace', 'Tempat lahir'], ['isDeceased', 'Status hidup'], ['deathDate', 'Wafat'],
    ['maritalStatus', 'Pernikahan'], ['city', 'Kota'], ['branch', 'Cabang'],
    ['generation', 'Generasi'], ['bio', 'Bio'], ['reviewNotes', 'Catatan review'], ['photo', 'Foto'],
    ['parents', 'Orang tua'], ['spouses', 'Pasangan'], ['children', 'Anak'],
  ];

  function diffMember(before, after) {
    before = before || {}; after = after || {};
    var out = [];
    DIFF_FIELDS.forEach(function (f) {
      var k = f[0];
      if (!(k in after)) return;
      var a = before[k], b = after[k];
      var na = Array.isArray(a) ? a.join(',') : (a === null || a === undefined ? '' : String(a));
      var nb = Array.isArray(b) ? b.join(',') : (b === null || b === undefined ? '' : String(b));
      if (na !== nb) out.push(f[1]);
    });
    return out;
  }

  function applyChangeRequest(members, req) {
    var previousMembers = JSON.parse(JSON.stringify(members));
    var byId = buildIndex(members);
    if (req.type === 'edit') {
      var m = byId.get(req.memberId);
      if (m) Object.assign(m, req.payload || {});
    } else if (req.type === 'add') {
      if (!byId.get(req.memberId)) {
        members.push(Object.assign({
          id: req.memberId, source: 'html', provisional: false, reviewNotes: '',
          parents: [], spouses: [], children: [],
        }, req.payload || {}, { id: req.memberId }));
      }
    } else if (req.type === 'delete') {
      for (var i = members.length - 1; i >= 0; i--) {
        if (members[i].id === req.memberId) members.splice(i, 1);
      }
      members.forEach(function (m) {
        m.parents = (m.parents || []).filter(function (id) { return id !== req.memberId; });
        m.spouses = (m.spouses || []).filter(function (id) { return id !== req.memberId; });
        m.children = (m.children || []).filter(function (id) { return id !== req.memberId; });
      });
    }
    return syncRelations(members, previousMembers);
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      normalize: normalize, statusOf: statusOf, statusLabel: statusLabel,
      buildIndex: buildIndex, syncRelations: syncRelations, matchMember: matchMember,
      filterMembers: filterMembers, initials: initials, ancestorsOf: ancestorsOf,
      extractYear: extractYear, countDescendants: countDescendants, getVisualRoots: getVisualRoots,
      genColor: genColor, GEN_COLORS: GEN_COLORS, escapeHtml: escapeHtml,
      findAdmin: findAdmin, pickGateQuestions: pickGateQuestions, checkGateAnswer: checkGateAnswer,
      computeStats: computeStats, diffMember: diffMember, applyChangeRequest: applyChangeRequest,
      relationSuggestions: relationSuggestions,
      isCompleteMember: isCompleteMember,
      MARITAL_LABELS: MARITAL_LABELS, GENDER_LABELS: GENDER_LABELS, ROLE_LABELS: ROLE_LABELS,
    };
    return;
  }
  if (typeof document === 'undefined') return;

  // =====================================================================
  // Aplikasi browser
  // =====================================================================

  var KEY_MEMBERS = 'purbaFamilyData_v1';
  var KEY_ADMINS = 'purbaAdmins_v1';
  var KEY_REQUESTS = 'purbaRequests_v1';
  var REMOTE = window.PURBA_MODE === 'remote';
  var remoteContext = window.PURBA_REMOTE_CONTEXT || null;
  var SOURCE_DATA = window.FAMILY_DATA || { meta: { title: 'Purba Sidagambir', subtitle: 'Arsip Keluarga & Silsilah' }, gate: { enabled: true, requiredCorrect: 3 }, members: [], admins: [], changeRequests: [] };
  var remoteState = {
    familyLoaded: !!(remoteContext && remoteContext.family),
    publicStats: window.PURBA_PUBLIC_STATS || null,
    snapshotMembers: JSON.parse(JSON.stringify(SOURCE_DATA.members || [])),
    snapshotRequests: JSON.parse(JSON.stringify(SOURCE_DATA.changeRequests || [])),
    queue: Promise.resolve(), qfDirty: new Map(),
  };

  function cloneData(value) { return JSON.parse(JSON.stringify(value)); }
  function loadJSON(key, fallback) {
    if (REMOTE) return fallback;
    try {
      var s = localStorage.getItem(key);
      if (s) { var v = JSON.parse(s); if (v) return v; }
    } catch (e) { /* pakai default */ }
    return fallback;
  }

  function loadMembers() {
    if (REMOTE) return cloneData(SOURCE_DATA.members || []);
    var v = loadJSON(KEY_MEMBERS, null);
    if (Array.isArray(v)) return v;
    return JSON.parse(JSON.stringify(SOURCE_DATA.members || []));
  }

  var members = loadMembers();
  var byId = buildIndex(members);
  var state = {
    page: 'landing',
    view: 'tree', query: '', status: 'all', gen: 'all',
    editMode: false, collapsed: new Set(), searchMatches: new Set(),
    selectedId: null, draftId: null,
    treeMode: 'visual',
    tv: { scale: 0.6, x: 40, y: 30 },
    tvFitDone: false, tvViewport: null, tvApply: null,
    tvSuppressClick: false, tvDrag: null,
    tvPointers: new Map(), tvPinch: null, tvSetScale: null,
    pendingFocusId: null,
    qf: { source: 'html', onlyIncomplete: false },
    admins: REMOTE ? cloneData(SOURCE_DATA.admins || []) : (loadJSON(KEY_ADMINS, null) || JSON.parse(JSON.stringify(SOURCE_DATA.admins || []))),
    requests: REMOTE ? cloneData(SOURCE_DATA.changeRequests || []) : (loadJSON(KEY_REQUESTS, null) || JSON.parse(JSON.stringify(SOURCE_DATA.changeRequests || []))),
    currentAdmin: REMOTE && remoteContext && remoteContext.bootstrap ? remoteContext.bootstrap.admin : null,
    gateQuiz: null,
  };

  function remoteVersion(dto) {
    if (dto && dto.version !== undefined && remoteContext) remoteContext.version = dto.version;
  }
  function refreshRemotePage() {
    byId = buildIndex(members);
    if (state.page === 'app') {
      renderStats(); renderGenFilter(); updateTabsActive(); renderView();
    } else if (state.page === 'landing') renderLanding();
    else if (state.page === 'admin') renderAdmin();
    renderAuthUI();
  }
  function applyRemoteDto(dto, options) {
    if (!dto) return;
    options = options || {};
    if (Array.isArray(dto.members)) {
      remoteState.snapshotMembers = cloneData(dto.members);
      remoteState.familyLoaded = true;
      if (dto.meta) SOURCE_DATA.meta = dto.meta;
      if (!options.preserveMembers) {
        members = dto.members;
        SOURCE_DATA.members = members;
      }
    }
    if (Array.isArray(dto.changeRequests)) {
      state.requests = dto.changeRequests;
      SOURCE_DATA.changeRequests = state.requests;
      remoteState.snapshotRequests = cloneData(dto.changeRequests);
    }
    if (Array.isArray(dto.admins)) { state.admins = dto.admins; SOURCE_DATA.admins = state.admins; }
    if (Object.prototype.hasOwnProperty.call(dto, 'admin')) {
      state.currentAdmin = dto.admin;
      if (remoteContext && remoteContext.bootstrap) remoteContext.bootstrap.admin = dto.admin;
    }
    remoteVersion(dto);
    state.tvFitDone = false;
    if (!options.noRefresh) refreshRemotePage();
  }
  window.PurbaRemoteApply = function (dto, options) { applyRemoteDto(dto, options); };
  function remoteFailure(error) {
    toast(error && error.message ? error.message : 'Permintaan ke server gagal.');
    if (error && error.code === 'VERSION_CONFLICT' && window.PurbaRemote) {
      window.PurbaRemote.refreshFamily({ preserveMembers: state.view === 'quickfill' }).catch(function () {});
    }
  }
  function remoteCommand(action, payload) {
    return window.PurbaRemote.command(action, payload).then(function (dto) {
      applyRemoteDto(dto); return dto;
    }).catch(function (error) { remoteFailure(error); throw error; });
  }
  function memberDiff(before, after) {
    var fields = ['name', 'nickname', 'gender', 'birthDate', 'birthYear', 'birthPlace', 'isDeceased', 'deathDate', 'deathYear', 'maritalStatus', 'city', 'branch', 'generation', 'bio', 'reviewNotes', 'photo', 'parents', 'spouses', 'children'];
    var out = {};
    fields.forEach(function (field) {
      if (JSON.stringify(before && before[field]) !== JSON.stringify(after && after[field])) out[field] = after[field];
    });
    return out;
  }
  function queueRemoteMemberDiff() {
    if (!REMOTE) return Promise.resolve();
    var before = remoteState.snapshotMembers || [];
    var commands = [];
    // Quick Fill is for editing existing cards. Structural changes use the
    // explicit save/delete commands so a server-generated ID cannot be duplicated.
    var structuralChange = members.some(function (m) { return !before.some(function (old) { return old.id === m.id; }); }) ||
      before.some(function (old) { return !members.some(function (m) { return m.id === old.id; }); });
    if (structuralChange) return Promise.reject(new Error('Tambah atau hapus anggota melalui form edit, bukan Isi Cepat.'));
    members.forEach(function (m) {
      var old = before.find(function (x) { return x.id === m.id; });
      var fields = memberDiff(old, m);
      if (Object.keys(fields).length) commands.push({ action: 'patchMember', payload: { memberId: m.id, fields: fields } });
    });
    if (!commands.length) return Promise.resolve();
    var chain = remoteState.queue;
    commands.forEach(function (cmd) {
      chain = chain.then(function () { return window.PurbaRemote.command(cmd.action, cmd.payload); }).then(function (dto) {
        if (Array.isArray(dto.members)) remoteState.snapshotMembers = cloneData(dto.members);
        remoteVersion(dto);
        return dto;
      });
    });
    remoteState.queue = chain.catch(function (error) { remoteFailure(error); });
    return chain;
  }

  function persistMembers() {
    if (REMOTE) return queueRemoteMemberDiff();
    try { localStorage.setItem(KEY_MEMBERS, JSON.stringify(members)); }
    catch (e) { toast('Penyimpanan browser penuh! Export sekarang atau kurangi foto.'); }
    return Promise.resolve();
  }
  function persistAdmins() {
    if (REMOTE) return Promise.resolve();
    try { localStorage.setItem(KEY_ADMINS, JSON.stringify(state.admins)); }
    catch (e) { toast('Gagal menyimpan data admin.'); }
    return Promise.resolve();
  }
  function persistRequests() {
    if (REMOTE) return Promise.resolve();
    try { localStorage.setItem(KEY_REQUESTS, JSON.stringify(state.requests)); }
    catch (e) { toast('Gagal menyimpan permintaan.'); }
    return Promise.resolve();
  }

  function rebuild() {
    byId = buildIndex(members);
    if (state.page === 'app') {
      renderStats();
      renderGenFilter();
      renderView();
    } else if (REMOTE && state.page === 'landing') renderLanding();
    else if (REMOTE && state.page === 'admin') renderAdmin();
  }

  // ---------- Util DOM ----------
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }
  function $(id) { return document.getElementById(id); }

  var toastTimer = null;
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.add('hidden'); }, 4000);
  }

  function avatarEl(m, xl) {
    var av = el('span', 'avatar' + (xl ? ' xl' : ''));
    av.style.setProperty('--gen', genColor(m.generation));
    if (m.photo) {
      var img = document.createElement('img');
      img.src = m.photo; img.alt = m.name;
      av.appendChild(img);
    } else {
      av.textContent = initials(m.name);
    }
    return av;
  }

  // ---------- Ikon SVG (pengganti emoji, konsisten di semua perangkat) ----------
  var ICONS = {
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M20 13.5A8 8 0 0 1 10.5 4 7 7 0 1 0 20 13.5Z"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    unlock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2M12 15v2"/>',
    network: '<rect x="9" y="3" width="6" height="5" rx="1"/><rect x="3" y="16" width="6" height="5" rx="1"/><rect x="15" y="16" width="6" height="5" rx="1"/><path d="M12 8v4M6 16v-2h12v2"/>',
    branch: '<circle cx="6" cy="5" r="2.5"/><circle cx="6" cy="19" r="2.5"/><circle cx="18" cy="9" r="2.5"/><path d="M6 7.5v9M18 11.5c0 4-6 3.5-6 7.5"/>',
    list: '<path d="M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.5 3-5.5 6.5-5.5s6.5 2 6.5 5.5M16 5a3.5 3.5 0 0 1 0 7M18.5 14.7c2 .7 3 2.3 3 5.3"/>',
    'bar-chart': '<path d="M3 3v18h18M7 15v3M12 10v8M17 6v12"/>',
    download: '<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>',
    upload: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
    crosshair: '<circle cx="12" cy="12" r="7"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="1.5"/>',
    maximize: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    pencil: '<path d="M4 20l4-1L19.5 7.5a2.1 2.1 0 0 0-3-3L5 16l-1 4Z"/><path d="M13.5 6.5l3 3"/>',
    eye: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.5"/>',
    shield: '<path d="M12 3l7 3v5c0 5-3.5 8-7 10-3.5-2-7-5-7-10V6l7-3Z"/><path d="M9 12l2 2 4-4"/>',
    logout: '<path d="M9 4H5v16h4M13 8l4 4-4 4M17 12H9"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    alert: '<path d="M12 3L2 21h20L12 3Z"/><path d="M12 10v5M12 17.5v.5"/>',
    check: '<path d="M4 12.5l5 5L20 6.5"/>',
    'check-circle': '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/>',
    'x-circle': '<circle cx="12" cy="12" r="9"/><path d="M8.5 8.5l7 7M15.5 8.5l-7 7"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
    'chevron-down': '<path d="M6 9l6 6 6-6"/>',
    'chevron-right': '<path d="M9 6l6 6-6 6"/>',
    'arrow-left': '<path d="M19 12H5M11 6l-6 6 6 6"/>',
    home: '<path d="M3 11l9-8 9 8M5 10v10h14V10"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6"/>',
    save: '<path d="M5 3h12l4 4v14H5V3Z"/><path d="M8 3v5h7V3M8 21v-7h8v7"/>',
    send: '<path d="M21 3L3 10.5l7 2.5 2.5 7L21 3Z"/><path d="M10 13l5-5"/>',
    heart: '<path d="M12 20s-7-4.5-9-9c-1.5-3.5 1-7 4.5-7 2 0 3.5 1 4.5 2.5C13 5 14.5 4 16.5 4c3.5 0 6 3.5 4.5 7-2 4.5-9 9-9 9Z"/>',
    reset: '<path d="M4 10a8 8 0 1 1 2 7M4 4v6h6"/>',
  };
  function iconSvg(name, size) {
    var s = size || 16;
    return '<svg class="ico" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';
  }
  function setIcon(elm, name, text, size) {
    elm.innerHTML = iconSvg(name, size) + (text ? '<span>' + escapeHtml(text) + '</span>' : '');
  }
  function iconHeading(tag, iconName, text, cls) {
    var h = el(tag, cls);
    h.innerHTML = iconSvg(iconName, 20) + '<span>' + escapeHtml(text) + '</span>';
    return h;
  }

  // ---------- Tema terang / gelap ----------
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    var btn = $('themeToggle');
    if (btn) {
      btn.innerHTML = iconSvg(theme === 'dark' ? 'sun' : 'moon', 18);
      btn.title = theme === 'dark' ? 'Ganti ke mode terang' : 'Ganti ke mode gelap';
    }
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#121a21' : '#2f6f73');
    try { localStorage.setItem('purbaTheme', theme); } catch (e) { /* abaikan */ }
  }
  function initTheme() {
    var saved = null;
    try { saved = localStorage.getItem('purbaTheme'); } catch (e) { /* abaikan */ }
    var prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    applyTheme(saved || (prefersDark ? 'dark' : 'light'));
  }
  function toggleTheme() {
    var cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    applyTheme(cur === 'dark' ? 'light' : 'dark');
  }

  // ---------- Routing ----------
  function navigate(path) { location.hash = '#' + path; }

  function handleHash() {
    var h = location.hash || '#/';
    if (h.indexOf('#/admin') === 0) setPage('admin');
    else if (h.indexOf('#/arsip') === 0) setPage('app');
    else setPage('landing');
  }

  function setPage(page) {
    state.page = page;
    $('pageLanding').classList.toggle('hidden', page !== 'landing');
    $('pageApp').classList.toggle('hidden', page !== 'app');
    $('pageAdmin').classList.toggle('hidden', page !== 'admin');
    if (page === 'landing') { hideGate(); renderLanding(); }
    if (page === 'app') {
      renderStats();
      renderGenFilter();
      updateTabsActive();
      if (REMOTE && !remoteState.familyLoaded) {
        $('view').innerHTML = '';
        $('view').appendChild(el('p', 'muted', 'Verifikasi akses untuk memuat arsip keluarga.'));
      } else renderView();
      maybeShowGate();
    }
    if (page === 'admin') { hideGate(); renderAdmin(); }
    renderAuthUI();
    window.scrollTo(0, 0);
  }

  // ---------- Landing ----------
  function renderLanding() {
    var page = $('pageLanding');
    var st = REMOTE && !remoteState.familyLoaded && remoteState.publicStats ? remoteState.publicStats : computeStats(members);
    page.innerHTML = '';
    var hero = el('div', 'landing-hero');
    var heroMark = el('div', 'brand-mark large');
    var heroImg = document.createElement('img');
    heroImg.src = 'assets/batak-house.png';
    heroImg.alt = 'Rumah adat Batak';
    heroMark.appendChild(heroImg);
    hero.appendChild(heroMark);
    hero.appendChild(el('p', 'eyebrow', 'Arsip Digital Keluarga Besar'));
    hero.appendChild(el('h1', null, SOURCE_DATA.meta.title));
    hero.appendChild(el('p', 'tagline', 'Satu keluarga, lintas generasi — ' + st.byGeneration.length + ' generasi dalam satu arsip digital.'));
    var stats = el('div', 'stats landing-stats');
    statChips(stats, st);
    hero.appendChild(stats);
    var actions = el('div', 'landing-actions');
    var enter = el('button', 'btn primary big');
    setIcon(enter, 'network', 'Masuk ke Pohon Keluarga');
    enter.type = 'button';
    enter.addEventListener('click', function () { navigate('/arsip'); });
    var login = el('button', 'btn big');
    setIcon(login, 'user', 'Login Admin');
    login.type = 'button';
    login.addEventListener('click', openLogin);
    actions.appendChild(enter); actions.appendChild(login);
    hero.appendChild(actions);
    var gateNote = el('p', 'muted small landing-note');
    gateNote.innerHTML = iconSvg('lock', 14) + '<span>Khusus keluarga — pintu masuk dilindungi 3 pertanyaan adat Batak per akses.</span>';
    hero.appendChild(gateNote);
    page.appendChild(hero);

    var feats = el('div', 'landing-features');
    [
      ['network', 'Pohon Interaktif', 'Telusuri ' + st.byGeneration.length + ' generasi dalam kanvas top-to-bottom. Drag, zoom, dan klik kartu untuk detail.'],
      ['users', 'Direktori & Kota', 'Cari anggota dan temukan keluarga di kota yang kamu kunjungi.'],
      ['bar-chart', 'Statistik & PDF', 'Lihat pertumbuhan keluarga dan unduh laporan PDF untuk acara keluarga.'],
    ].forEach(function (f) {
      var c = el('div', 'feature-card');
      var fi = el('div', 'feature-icon');
      fi.innerHTML = iconSvg(f[0], 30);
      c.appendChild(fi);
      c.appendChild(el('h3', null, f[1]));
      c.appendChild(el('p', 'muted small', f[2]));
      feats.appendChild(c);
    });
    page.appendChild(feats);
    var about = el('div', 'about-strip');
    var aboutImg = document.createElement('img');
    aboutImg.src = 'assets/rumah-bolon.jpg';
    aboutImg.alt = 'Rumah adat Batak Toba';
    aboutImg.className = 'about-img';
    var aboutText = el('div', 'about-text');
    aboutText.appendChild(iconHeading('h3', 'home', 'Rumah adat, akar kami'));
    aboutText.appendChild(el('p', 'muted small', 'Dari rumah-rumah panggung Batak Toba di tepian Danau Toba, keluarga Purba Sidagambir menyebar ke berbagai kota — dan arsip ini menyatukan kembali semuanya.'));
    about.appendChild(aboutImg);
    about.appendChild(aboutText);
    page.appendChild(about);

    var foot = el('footer', 'landing-footer muted small');
    foot.innerHTML = 'Dibuat dengan ' + iconSvg('heart', 13) + ' oleh keluarga · Data diverifikasi oleh keluarga';
    page.appendChild(foot);
    page.appendChild(el('p', 'photo-credit muted small', 'Foto: “Bakkara Village” © EmicoS (CC BY-SA 4.0) · “Batak Toba House” © Mr. Wabu (CC BY-SA 2.0) — via Wikimedia Commons'));
  }

  // ---------- Gate kuis adat ----------
  function gateUnlocked() {
    if (REMOTE) return !!(remoteContext && remoteContext.bootstrap && remoteContext.bootstrap.gateUnlocked);
    try { return !!sessionStorage.getItem('purbaGateOk'); } catch (e) { return false; }
  }
  function hideGate() { $('gate').classList.add('hidden'); }

  function maybeShowGate() {
    var g = SOURCE_DATA.gate;
    if (!g || !g.enabled || gateUnlocked()) { hideGate(); return; }
    $('gate').classList.remove('hidden');
    if (!state.gateQuiz) startGateQuiz(); else renderGateQuestion();
  }

  function startGateQuiz() {
    if (REMOTE) {
      if (state.gateQuiz && state.gateQuiz.loading) return;
      state.gateQuiz = { list: [], index: 0, loading: true, remote: true };
      renderGateQuestion();
      window.PurbaRemote.startGate().then(function (quiz) {
        state.gateQuiz = { list: quiz.questions, index: 0, challengeId: quiz.challengeId, remote: true };
        renderGateQuestion();
      }).catch(function (error) {
        state.gateQuiz = null;
        setGateThemeState('error', 'Verifikasi tidak dapat dimuat. Coba lagi.');
        $('gateQuestion').textContent = error.message || 'Gate tidak dapat dimuat.';
        $('gateError').classList.remove('hidden');
      });
      return;
    }
    var g = SOURCE_DATA.gate;
    var count = Math.min(g.requiredCorrect || 3, (g.questions || []).length);
    state.gateQuiz = { list: pickGateQuestions(g.questions, count), index: 0 };
    renderGateQuestion();
  }

  function setGateThemeState(state, message) {
    var widget = $('captchaWidget');
    var status = $('gateCaptchaStatus');
    var answer = $('gateAnswer');
    var submit = $('gateSubmit');
    var busy = state === 'loading' || state === 'success';
    if (widget) widget.setAttribute('data-state', state);
    if (status && message) status.textContent = message;
    if (answer) answer.disabled = busy;
    if (submit) submit.disabled = busy;
  }

  function renderGateQuestion() {
    var quiz = state.gateQuiz;
    if (!quiz) return;
    if (quiz.loading || !quiz.list.length) {
      setGateThemeState('loading', 'Menyiapkan verifikasi keluarga...');
      $('gateProgress').textContent = 'Menyiapkan pertanyaan...';
      $('gateQuestion').textContent = 'Memuat pertanyaan adat dari server...';
      return;
    }
    var q = quiz.list[quiz.index];
    setGateThemeState('idle', 'Jawab pertanyaan adat untuk melanjutkan');
    $('gateProgress').textContent = 'Pertanyaan ' + (quiz.index + 1) + ' dari ' + quiz.list.length;
    $('gateQuestion').textContent = q.q;
    $('gateAnswer').value = '';
    $('gateError').classList.add('hidden');
    $('gateAnswer').focus();
  }

  function submitGateAnswer() {
    var quiz = state.gateQuiz;
    if (!quiz || !quiz.list.length || quiz.loading || quiz.busy) return;
    var q = quiz.list[quiz.index];
    if (REMOTE) {
      quiz.busy = true;
      setGateThemeState('loading', 'Memeriksa jawaban...');
      var answer = $('gateAnswer').value;
      window.PurbaRemote.answerGate(quiz.challengeId, q.id, answer).then(async function (result) {
        if (state.gateQuiz !== quiz) return;
        if (!result.correct) {
          quiz.busy = false;
          setGateThemeState('error', 'Jawaban belum tepat — coba lagi.');
          $('gateError').textContent = 'Jawaban belum tepat. Sisa percobaan: ' + result.attemptsLeft + '.';
          $('gateError').classList.remove('hidden');
          $('gateAnswer').value = '';
          $('gateAnswer').focus();
          return;
        }
        setGateThemeState('success', result.completed ? 'Terverifikasi — membuka arsip...' : 'Jawaban benar — menyiapkan pertanyaan berikutnya...');
        await new Promise(function (resolve) { setTimeout(resolve, 450); });
        if (state.gateQuiz !== quiz) return;
        if (result.completed) {
          state.gateQuiz = null;
          await window.PurbaRemote.refreshFamily();
          hideGate();
          refreshRemotePage();
          toast('Terverifikasi. Selamat datang di arsip keluarga!');
        } else {
          quiz.index = result.nextIndex;
          quiz.busy = false;
          renderGateQuestion();
          toast('Benar! Lanjut ke pertanyaan berikutnya.');
        }
      }).catch(function (error) {
        quiz.busy = false;
        setGateThemeState('error', error.message || 'Jawaban tidak dapat diverifikasi.');
        $('gateError').textContent = error.message || 'Jawaban tidak dapat diverifikasi.';
        $('gateError').classList.remove('hidden');
        if (error.status === 410 || error.status === 409) state.gateQuiz = null;
      });
      return;
    }
    if (checkGateAnswer(q, $('gateAnswer').value)) {
      quiz.busy = true;
      setGateThemeState('success', quiz.index + 1 >= quiz.list.length ? 'Terverifikasi — membuka arsip...' : 'Jawaban benar — menyiapkan pertanyaan berikutnya...');
      setTimeout(function () {
        if (state.gateQuiz !== quiz) return;
        quiz.index++;
        quiz.busy = false;
        if (quiz.index >= quiz.list.length) {
          try { sessionStorage.setItem('purbaGateOk', '1'); } catch (e) { /* abaikan */ }
          state.gateQuiz = null;
          hideGate();
          renderAuthUI();
          toast('Terverifikasi. Selamat datang di arsip keluarga!');
        } else {
          renderGateQuestion();
          toast('Benar! Lanjut ke pertanyaan berikutnya.');
        }
      }, 450);
    } else {
      setGateThemeState('error', 'Jawaban belum tepat — coba lagi.');
      $('gateError').classList.remove('hidden');
      var card = document.querySelector('.gate-card');
      card.classList.remove('shake');
      void card.offsetWidth;
      card.classList.add('shake');
      $('gateAnswer').value = '';
      $('gateAnswer').focus();
    }
  }

  // ---------- Auth & UI per peran ----------
  function restoreSession() {
    if (REMOTE) {
      state.currentAdmin = remoteContext && remoteContext.bootstrap ? remoteContext.bootstrap.admin : null;
      if (remoteContext && remoteContext.adminState) {
        state.admins = remoteContext.adminState.admins || [];
        state.requests = remoteContext.adminState.changeRequests || [];
      }
      return;
    }
    try {
      var id = sessionStorage.getItem('purbaAdminId');
      if (id) state.currentAdmin = state.admins.find(function (a) { return a.id === id; }) || null;
    } catch (e) { /* abaikan */ }
  }

  function updateEditToggle() {
    var a = state.currentAdmin, et = $('editToggle');
    et.classList.toggle('hidden', !a);
    if (!a) { setIcon(et, 'pencil', 'Mode Edit'); return; }
    var isAdmin = a.role === 'admin';
    if (state.editMode) setIcon(et, 'eye', isAdmin ? 'Selesai Mengusul' : 'Mode Lihat');
    else setIcon(et, 'pencil', isAdmin ? 'Mode Edit (usulan)' : 'Mode Edit');
  }

  function renderAuthUI() {
    var a = state.currentAdmin;
    var area = $('authArea');
    area.innerHTML = '';
    if (!a) {
      var btn = el('button', 'btn small login-btn');
      setIcon(btn, 'user', 'Login Admin');
      btn.type = 'button';
      btn.addEventListener('click', openLogin);
      area.appendChild(btn);
    } else {
      var chip = el('span', 'admin-chip');
      var av = el('span', 'avatar small-avatar', initials(a.name));
      chip.appendChild(av);
      chip.appendChild(el('span', 'admin-name', a.name));
      chip.appendChild(el('span', 'badge ' + (a.role === 'super_admin' ? 'accent' : 'gray'), ROLE_LABELS[a.role] || a.role));
      area.appendChild(chip);
      if (a) {
        var adm = el('button', 'btn small');
        setIcon(adm, 'shield', 'Admin Center');
        adm.type = 'button';
        adm.addEventListener('click', function () { navigate('/admin'); });
        area.appendChild(adm);
      }
      var out = el('button', 'btn small');
      setIcon(out, 'logout', 'Keluar');
      out.type = 'button';
      out.addEventListener('click', logout);
      area.appendChild(out);
    }

    var g = SOURCE_DATA.gate;
    $('gateStatus').innerHTML = g && g.enabled
      ? iconSvg(gateUnlocked() ? 'unlock' : 'lock', 14) + '<span>' + (gateUnlocked() ? 'Akses terverifikasi' : 'Arsip terkunci') + '</span>'
      : '';

    if (!a && state.editMode) {
      state.editMode = false;
      $('editBar').classList.add('hidden');
    }
    updateEditToggle();

    var isSuper = a && a.role === 'super_admin';
    $('quickfillTab').classList.toggle('hidden', !isSuper);
    if (!isSuper && state.view === 'quickfill') {
      state.view = 'tree';
      updateTabsActive();
      if (state.page === 'app') renderView();
    }
    $('exportData').classList.toggle('hidden', !isSuper);
    $('importBtn').classList.toggle('hidden', !isSuper || REMOTE);
    $('resetData').classList.toggle('hidden', !isSuper || REMOTE);
    $('editBarNote').textContent = !a ? ''
      : isSuper ? (REMOTE ? 'Perubahan diverifikasi dan disimpan di Supabase.' : 'Perubahan langsung tersimpan di browser. Export ke data/family.js agar permanen.')
      : 'Mode usulan: setiap perubahan masuk antrian persetujuan super admin.';
  }

  function openLogin() {
    if (REMOTE) {
      var remoteBody = $('modalBody');
      remoteBody.innerHTML = '';
      remoteBody.appendChild(iconHeading('h2', 'user', 'Login Admin dengan Google'));
      remoteBody.appendChild(el('p', 'muted small', 'Gunakan akun Google yang sudah didaftarkan oleh super admin. Peran admin diverifikasi di server, bukan di browser.'));
      var google = el('a', 'btn primary', 'Lanjutkan dengan Google');
      google.href = '/api/auth/google/start?next=' + encodeURIComponent(location.hash || '#/');
      remoteBody.appendChild(google);
      $('modal').classList.remove('hidden');
      return;
    }
    var body = $('modalBody');
    body.innerHTML = '';
    body.appendChild(iconHeading('h2', 'user', 'Login Admin'));
    body.appendChild(el('p', 'muted small', 'Super admin menyetujui perubahan; admin cabang mengusulkan perubahan.'));
    var form = el('form', 'login-form');
    var email = textInput('', 'Email');
    email.type = 'email'; email.required = true;
    var pass = document.createElement('input');
    pass.type = 'password'; pass.placeholder = 'Kata sandi'; pass.required = true;
    form.appendChild(field('Email', email));
    form.appendChild(field('Kata sandi', pass));
    var err = el('p', 'gate-error hidden', 'Email atau kata sandi salah.');
    form.appendChild(err);
    var submit = el('button', 'btn primary', 'Masuk');
    submit.type = 'submit';
    form.appendChild(submit);
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var a = findAdmin(state.admins, email.value, pass.value);
      if (!a) { err.classList.remove('hidden'); return; }
      state.currentAdmin = a;
      try { sessionStorage.setItem('purbaAdminId', a.id); } catch (e) { /* abaikan */ }
      $('modal').classList.add('hidden');
      renderAuthUI();
      if (state.page === 'admin') renderAdmin();
      toast('Selamat datang, ' + a.name + ' (' + (ROLE_LABELS[a.role] || a.role) + ').');
    });
    body.appendChild(form);
    body.appendChild(el('p', 'muted small', 'Mode lokal hanya untuk pengembangan privat — bukan autentikasi produksi.'));
    $('modal').classList.remove('hidden');
    email.focus();
  }

  function logout() {
    if (REMOTE) {
      window.PurbaRemote.logout().then(function () {
        if (remoteContext) {
          remoteContext.bootstrap.admin = null;
          remoteContext.adminState = null;
        }
        window.location.reload();
      }).catch(remoteFailure);
      return;
    }
    state.currentAdmin = null;
    try { sessionStorage.removeItem('purbaAdminId'); } catch (e) { /* abaikan */ }
    if (state.editMode) {
      state.editMode = false;
      $('editBar').classList.add('hidden');
    }
    closePanel();
    renderAuthUI();
    if (state.page === 'admin') navigate('/arsip');
    toast('Keluar dari akun admin.');
  }

  function toggleEditMode() {
    if (!state.currentAdmin) { openLogin(); return; }
    state.editMode = !state.editMode;
    $('editBar').classList.toggle('hidden', !state.editMode);
    updateEditToggle();
    if (state.selectedId) renderPanel();
    toast(state.editMode
      ? (state.currentAdmin.role === 'admin' ? 'Mode usulan aktif: perubahan dikirim ke super admin.' : 'Mode Edit aktif: klik anggota untuk mengubah data.')
      : 'Mode Lihat aktif.');
  }

  // ---------- Stats chips & filter ----------
  function statChips(container, st) {
    container.innerHTML = '';
    [['jiwa', st.total], ['generasi', st.byGeneration.length], ['cabang', st.branchCount], ['kota', st.cityCount]]
      .forEach(function (pair) {
        var chip = el('span', 'stat-chip');
        chip.appendChild(el('b', null, String(pair[1])));
        chip.appendChild(document.createTextNode(' ' + pair[0]));
        container.appendChild(chip);
      });
  }

  function renderStats() {
    var st = REMOTE && !remoteState.familyLoaded && remoteState.publicStats ? remoteState.publicStats : computeStats(members);
    statChips($('stats'), st);
  }

  function renderGenFilter() {
    var sel = $('genFilter');
    var current = sel.value;
    var gens = Array.from(new Set(members.map(function (m) { return m.generation; }))).sort(function (a, b) { return a - b; });
    sel.innerHTML = '<option value="all">Semua generasi</option>';
    gens.forEach(function (g) {
      var opt = el('option', null, 'Generasi ' + g);
      opt.value = String(g);
      sel.appendChild(opt);
    });
    sel.value = current;
    state.gen = sel.value;
  }

  function updateTabsActive() {
    Array.from($('viewTabs').children).forEach(function (b) {
      b.classList.toggle('active', b.dataset.view === state.view);
    });
  }

  function selectView(view) {
    state.view = view;
    updateTabsActive();
    renderView();
  }

  // ---------- Kartu anggota ----------
  function memberCard(m, subtitle) {
    var cls = 'card';
    if (state.searchMatches.has(m.id)) cls += ' match';
    if (m.isDeceased === true) cls += ' deceased';
    if (m.provisional) cls += ' provisional';
    var card = el('button', cls);
    card.type = 'button';
    card.dataset.id = m.id;
    card.style.setProperty('--gen', genColor(m.generation));
    card.appendChild(avatarEl(m));
    var info = el('span', 'card-info');
    info.appendChild(el('span', 'card-name', m.name + (m.isDeceased === true ? ' †' : '')));
    var meta = [];
    if (m.nickname) meta.push('"' + m.nickname + '"');
    meta.push('Gen ' + m.generation);
    if (m.city) meta.push(m.city);
    info.appendChild(el('span', 'card-meta', meta.join(' · ')));
    if (subtitle) info.appendChild(el('span', 'card-sub', subtitle));
    card.appendChild(info);
    card.addEventListener('click', function () { openMember(m.id); });
    return card;
  }

  // ---------- View: Pohon Daftar (bertingkat) ----------
  function renderUnit(person, visited) {
    visited.add(person.id);
    var wrap = el('div', 'unit');
    var row = el('div', 'family-row');
    row.appendChild(memberCard(person));

    (person.spouses || []).forEach(function (sid) {
      var s = byId.get(sid);
      if (!s || visited.has(sid)) return;
      visited.add(sid);
      row.appendChild(el('span', 'plus', '+'));
      row.appendChild(memberCard(s));
    });

    var kids = (person.children || []).map(function (id) { return byId.get(id); }).filter(Boolean);
    if (kids.length) {
      var collapseBtn = el('button', 'collapse-btn');
      collapseBtn.innerHTML = iconSvg(state.collapsed.has(person.id) ? 'chevron-right' : 'chevron-down', 14);
      collapseBtn.type = 'button';
      collapseBtn.title = 'Buka/ciutkan cabang';
      row.appendChild(collapseBtn);

      var kidWrap = el('div', 'children');
      if (state.collapsed.has(person.id)) kidWrap.classList.add('hidden');
      collapseBtn.addEventListener('click', function () {
        if (state.collapsed.has(person.id)) state.collapsed.delete(person.id);
        else state.collapsed.add(person.id);
        renderView();
      });

      var groups = new Map();
      kids.forEach(function (k) {
        var coParent = (k.parents || []).find(function (p) {
          return p !== person.id && (person.spouses || []).indexOf(p) !== -1;
        });
        var key = coParent || '_single';
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(k);
      });
      groups.forEach(function (list, key) {
        if (key !== '_single' && byId.get(key)) {
          kidWrap.appendChild(el('div', 'kid-group-label', 'Anak dari ' + byId.get(key).name));
        }
        list.forEach(function (k) {
          if (!visited.has(k.id)) kidWrap.appendChild(renderUnit(k, visited));
        });
      });
      wrap.appendChild(row);
      wrap.appendChild(kidWrap);
      return wrap;
    }
    wrap.appendChild(row);
    return wrap;
  }

  function renderTreeList(container) {
    var head = el('div', 'view-head');
    var actions = el('div', 'family-row');
    var expandAll = el('button', 'btn small', 'Buka semua');
    var collapseAll = el('button', 'btn small', 'Ciutkan semua');
    expandAll.type = collapseAll.type = 'button';
    expandAll.addEventListener('click', function () { state.collapsed.clear(); renderView(); });
    collapseAll.addEventListener('click', function () {
      members.forEach(function (m) { if ((m.children || []).length) state.collapsed.add(m.id); });
      renderView();
    });
    actions.appendChild(expandAll); actions.appendChild(collapseAll);
    head.appendChild(actions);
    container.appendChild(head);

    var visited = new Set();
    var roots = members.filter(function (m) {
      return !(m.parents || []).some(function (p) { return byId.has(p); });
    });
    roots.sort(function (a, b) {
      var ac = (a.children || []).length ? 0 : 1, bc = (b.children || []).length ? 0 : 1;
      return ac - bc || a.generation - b.generation || a.name.localeCompare(b.name);
    });
    roots.forEach(function (r) {
      if (!visited.has(r.id)) container.appendChild(renderUnit(r, visited));
    });

    var leftovers = members.filter(function (m) { return !visited.has(m.id); });
    if (leftovers.length) {
      var sec = el('section');
      sec.appendChild(el('h2', null, 'Anggota lain (belum terhubung)'));
      var row = el('div', 'family-row');
      leftovers.forEach(function (m) { row.appendChild(memberCard(m)); visited.add(m.id); });
      sec.appendChild(row);
      container.appendChild(sec);
    }
  }

  // ---------- View: Pohon Visual (top-to-bottom, zoom & pan) ----------
  function renderVisualUnit(person, shown, expanded, subtitle) {
    shown.add(person.id);
    var li = document.createElement('li');
    var node = el('div', 'tv-node');
    var row = el('div', 'family-row');
    row.appendChild(memberCard(person, subtitle));
    (person.spouses || []).forEach(function (sid) {
      var s = byId.get(sid);
      if (!s) return;
      shown.add(sid);
      row.appendChild(el('span', 'plus', '+'));
      row.appendChild(memberCard(s));
    });
    node.appendChild(row);
    li.appendChild(node);

    if (!expanded.has(person.id)) {
      expanded.add(person.id);
      var kids = (person.children || []).map(function (id) { return byId.get(id); }).filter(Boolean);
      if (kids.length) {
        var ul = document.createElement('ul');
        var multi = (person.spouses || []).length > 1;
        kids.forEach(function (k) {
          var sub = null;
          if (multi) {
            var co = (k.parents || []).find(function (p) {
              return p !== person.id && (person.spouses || []).indexOf(p) !== -1;
            });
            if (co && byId.get(co)) sub = 'dari ' + byId.get(co).name;
          }
          ul.appendChild(renderVisualUnit(k, shown, expanded, sub));
        });
        li.appendChild(ul);
      }
    }
    return li;
  }

  function renderTreeVisual(container) {
    var tv = state.tv;

    var stage = el('div', 'tv-stage');
    var viewport = el('div', 'tv-viewport');
    var canvas = el('div', 'tv-canvas');
    viewport.appendChild(canvas);
    stage.appendChild(viewport);

    // Toolbar mengambang di bawah kanvas
    var zoomBar = el('div', 'tv-zoom');
    var btnOut = el('button', 'btn'); setIcon(btnOut, 'minus', '');
    var btnIn = el('button', 'btn'); setIcon(btnIn, 'plus', '');
    var btnFit = el('button', 'btn'); setIcon(btnFit, 'maximize', 'Sesuaikan');
    var btnPdf = el('button', 'btn pdf'); setIcon(btnPdf, 'download', 'Unduh PDF');
    var zoomLabel = el('span', 'zoom-label', '100%');
    btnOut.type = btnIn.type = btnFit.type = btnPdf.type = 'button';
    btnOut.title = 'Perkecil'; btnIn.title = 'Perbesar';
    btnFit.title = 'Muat seluruh pohon';
    btnPdf.title = 'Buka dialog cetak — pilih "Save as PDF"';
    zoomBar.appendChild(btnOut);
    zoomBar.appendChild(zoomLabel);
    zoomBar.appendChild(btnIn);

    var focusId = SOURCE_DATA.meta && SOURCE_DATA.meta.focusMemberId;
    var focusMember = focusId && byId.get(focusId);
    var btnFocus = null;
    if (focusMember) {
      btnFocus = el('button', 'btn focus');
      setIcon(btnFocus, 'crosshair', 'Fokus');
      btnFocus.type = 'button';
      btnFocus.title = 'Kembali ke tampilan awal: ' + focusMember.name;
      zoomBar.appendChild(btnFocus);
    }
    zoomBar.appendChild(btnFit);
    zoomBar.appendChild(btnPdf);
    stage.appendChild(zoomBar);

    // Legenda warna generasi + jumlah anggota
    var genCounts = {};
    members.forEach(function (m) { genCounts[m.generation] = (genCounts[m.generation] || 0) + 1; });
    var gens = Object.keys(genCounts).map(Number).sort(function (a, b) { return a - b; });
    var legend = el('div', 'gen-legend');
    gens.forEach(function (g) {
      var chip = el('span', 'gen-chip');
      var dot = el('i', 'gen-dot');
      dot.style.background = genColor(g);
      chip.appendChild(dot);
      chip.appendChild(document.createTextNode('Gen ' + g + ' · ' + genCounts[g]));
      legend.appendChild(chip);
    });
    stage.appendChild(legend);
    container.appendChild(stage);

    var treesWrap = el('div', 'tv-trees');
    var shown = new Set(), expanded = new Set();
    var mainRootId = SOURCE_DATA.meta && SOURCE_DATA.meta.mainRootId;
    var roots = getVisualRoots(members, byId, mainRootId);
    var firstTree = true;
    roots.forEach(function (r) {
      if (shown.has(r.id)) return;
      var sec = el('section', 'tv-tree-section');
      sec.appendChild(iconHeading('h3', firstTree ? 'network' : 'branch', (firstTree ? 'Silsilah Utama — ' : 'Cabang terkait — ') + r.name));
      firstTree = false;
      var tree = el('div', 'tv-tree');
      var rootUl = document.createElement('ul');
      rootUl.appendChild(renderVisualUnit(r, shown, expanded, null));
      tree.appendChild(rootUl);
      sec.appendChild(tree);
      treesWrap.appendChild(sec);
    });

    var leftovers = members.filter(function (m) { return !shown.has(m.id); });
    if (leftovers.length) {
      var sec2 = el('section', 'tv-tree-section');
      sec2.appendChild(el('h3', null, 'Belum terhubung (' + leftovers.length + ')'));
      var row2 = el('div', 'family-row');
      row2.style.justifyContent = 'center';
      leftovers.forEach(function (m) {
        shown.add(m.id);
        row2.appendChild(memberCard(m));
      });
      sec2.appendChild(row2);
      treesWrap.appendChild(sec2);
    }
    canvas.appendChild(treesWrap);

    function applyTv() {
      canvas.style.transform = 'translate(' + tv.x + 'px,' + tv.y + 'px) scale(' + tv.scale + ')';
      zoomLabel.textContent = Math.round(tv.scale * 100) + '%';
    }
    function setScale(ns, cx, cy) {
      ns = Math.min(2, Math.max(0.1, ns));
      if (cx === undefined) cx = viewport.clientWidth / 2;
      if (cy === undefined) cy = viewport.clientHeight / 2;
      var k = ns / tv.scale;
      tv.x = cx - (cx - tv.x) * k;
      tv.y = cy - (cy - tv.y) * k;
      tv.scale = ns;
      applyTv();
    }
    function fitTv() {
      var vw = viewport.clientWidth, vh = viewport.clientHeight;
      var cw = canvas.scrollWidth, ch = canvas.scrollHeight;
      if (!cw || !ch || !vw || !vh) return;
      tv.scale = Math.max(0.1, Math.min(vw / (cw + 60), vh / (ch + 60), 1.1));
      tv.x = Math.max(20, (vw - cw * tv.scale) / 2);
      tv.y = 20;
      applyTv();
    }
    function centerOnId(id) {
      var card = canvas.querySelector('[data-id="' + id + '"]');
      if (!card) return;
      var r = card.getBoundingClientRect(), v = viewport.getBoundingClientRect();
      tv.x += (v.left + v.width / 2) - (r.left + r.width / 2);
      tv.y += (v.top + v.height / 2) - (r.top + r.height / 2);
      applyTv();
    }
    function focusTv() {
      var card = focusId ? canvas.querySelector('[data-id="' + focusId + '"]') : null;
      if (!card) { fitTv(); return; }
      tv.scale = Math.min(2, Math.max(0.1, (SOURCE_DATA.meta && SOURCE_DATA.meta.focusScale) || 0.95));
      applyTv();
      var r = card.getBoundingClientRect(), v = viewport.getBoundingClientRect();
      tv.x += (v.left + v.width / 2) - (r.left + r.width / 2);
      tv.y += (v.top + v.height * 0.30) - (r.top + r.height / 2);
      applyTv();
    }
    btnIn.addEventListener('click', function () { setScale(tv.scale + 0.15); });
    btnOut.addEventListener('click', function () { setScale(tv.scale - 0.15); });
    btnFit.addEventListener('click', fitTv);
    btnPdf.addEventListener('click', printReport);
    if (btnFocus) btnFocus.addEventListener('click', focusTv);

    viewport.addEventListener('wheel', function (e) {
      e.preventDefault();
      var r = viewport.getBoundingClientRect();
      setScale(tv.scale * (e.deltaY > 0 ? 0.92 : 1.08), e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });

    viewport.addEventListener('pointerdown', function (e) {
      state.tvPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (state.tvPointers.size === 1) {
        state.tvDrag = { x: e.clientX, y: e.clientY, ox: tv.x, oy: tv.y, moved: false };
        state.tvPinch = null;
      } else if (state.tvPointers.size === 2) {
        var pts = Array.from(state.tvPointers.values());
        state.tvPinch = {
          dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1,
          scale: tv.scale,
        };
        state.tvDrag = null;
      }
    });
    viewport.addEventListener('click', function (e) {
      if (state.tvSuppressClick) {
        e.stopPropagation();
        e.preventDefault();
        state.tvSuppressClick = false;
      }
    }, true);

    state.tvViewport = viewport;
    state.tvApply = applyTv;
    state.tvSetScale = setScale;
    applyTv();

    if (state.pendingFocusId) {
      var pid = state.pendingFocusId;
      state.pendingFocusId = null;
      requestAnimationFrame(function () {
        if (state.tvViewport !== viewport) return;
        if (!viewport.clientWidth) { state.pendingFocusId = pid; return; }
        centerOnId(pid);
      });
    }
    if (!state.tvFitDone) {
      state.tvFitDone = true;
      requestAnimationFrame(function () {
        if (state.tvViewport !== viewport || !viewport.clientWidth) return;
        if (focusId) focusTv(); else fitTv();
      });
    }
    if (state.query && state.searchMatches.size) {
      requestAnimationFrame(function () {
        if (state.tvViewport !== viewport) return;
        var card = viewport.querySelector('.card.match');
        if (!card) return;
        var r = card.getBoundingClientRect(), v = viewport.getBoundingClientRect();
        tv.x += (v.left + v.width / 2) - (r.left + r.width / 2);
        tv.y += (v.top + v.height / 2) - (r.top + r.height / 2);
        applyTv();
      });
    }
  }

  // ---------- View: Direktori ----------
  function renderDirectory(container, filtered) {
    var head = el('div', 'view-head');
    head.appendChild(el('h2', null, 'Direktori Anggota (' + filtered.length + ')'));
    container.appendChild(head);

    var wrap = el('div', 'table-wrap');
    var table = el('table', 'directory');
    table.innerHTML = '<thead><tr><th>Nama</th><th>Gen</th><th>Cabang</th><th>Kota</th><th>Status</th><th>Pernikahan</th></tr></thead>';
    var tbody = document.createElement('tbody');
    filtered.slice().sort(function (a, b) {
      return a.generation - b.generation || a.name.localeCompare(b.name);
    }).forEach(function (m) {
      var tr = document.createElement('tr');
      if (state.searchMatches.has(m.id)) tr.style.background = 'var(--match)';
      var tdName = el('td');
      var nameCell = el('div', 'name-cell');
      nameCell.appendChild(avatarEl(m));
      nameCell.appendChild(el('span', null, m.name + (m.nickname ? ' ("' + m.nickname + '")' : '')));
      tdName.appendChild(nameCell);
      tr.appendChild(tdName);
      var tdGen = el('td');
      var dotG = el('span', 'gen-dot');
      dotG.style.background = genColor(m.generation);
      tdGen.appendChild(dotG);
      tdGen.appendChild(document.createTextNode(' ' + m.generation));
      tr.appendChild(tdGen);
      tr.appendChild(el('td', null, m.branch || '—'));
      tr.appendChild(el('td', null, m.city || '—'));
      tr.appendChild(el('td', null, statusLabel(m)));
      tr.appendChild(el('td', null, MARITAL_LABELS[m.maritalStatus] || '—'));
      tr.addEventListener('click', function () { openMember(m.id); });
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    wrap.appendChild(table);
    container.appendChild(wrap);
  }

  // ---------- View: Kota ----------
  function renderCities(container, filtered) {
    var head = el('div', 'view-head');
    head.appendChild(el('h2', null, 'Keluarga per Kota'));
    head.appendChild(el('p', 'muted small', 'Berguna saat berkunjung: cari kota, temukan keluarga terdekat.'));
    container.appendChild(head);

    var groups = new Map();
    filtered.forEach(function (m) {
      var key = m.city || '';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(m);
    });
    var keys = Array.from(groups.keys()).filter(Boolean).sort(function (a, b) {
      return groups.get(b).length - groups.get(a).length || a.localeCompare(b);
    });

    var grid = el('div', 'city-grid');
    keys.forEach(function (city) {
      var list = groups.get(city);
      var card = el('div', 'city-card');
      card.appendChild(el('h3', null, city));
      card.appendChild(el('div', 'count', list.length + ' anggota keluarga'));
      list.sort(function (a, b) { return a.name.localeCompare(b.name); })
        .forEach(function (m) {
          var chip = el('button', 'chip', m.name + (m.isDeceased === true ? ' †' : ''));
          chip.type = 'button';
          chip.addEventListener('click', function () { openMember(m.id); });
          card.appendChild(chip);
        });
      grid.appendChild(card);
    });
    container.appendChild(grid);

    var noCity = groups.get('') || [];
    if (noCity.length) {
      var sec = el('section');
      sec.style.marginTop = '22px';
      sec.appendChild(el('h2', null, 'Belum diisi kota (' + noCity.length + ')'));
      var row = el('div', 'family-row');
      noCity.forEach(function (m) {
        var chip = el('button', 'chip', m.name);
        chip.type = 'button';
        chip.addEventListener('click', function () { openMember(m.id); });
        row.appendChild(chip);
      });
      sec.appendChild(row);
      container.appendChild(sec);
    }
  }

  // ---------- View: Statistik ----------
  function barRow(label, count, max, color) {
    var row = el('div', 'bar-row');
    row.appendChild(el('span', 'bar-label', label));
    var track = el('div', 'bar-track');
    var fill = el('div', 'bar-fill');
    fill.style.width = Math.max(2, Math.round((count / max) * 100)) + '%';
    fill.style.background = color;
    track.appendChild(fill);
    row.appendChild(track);
    row.appendChild(el('span', 'bar-count', String(count)));
    return row;
  }

  function renderStatsView(container) {
    var st = computeStats(members);
    container.appendChild(el('h2', null, 'Statistik Keluarga'));
    var cards = el('div', 'stats stat-cards');
    [['Total jiwa', st.total], ['Hidup', st.living], ['Sudah berpulang', st.deceased], ['Status belum diisi', st.unknown], ['Berfoto', st.withPhoto]]
      .forEach(function (pair) {
        var chip = el('span', 'stat-chip');
        chip.appendChild(el('b', null, String(pair[1])));
        chip.appendChild(document.createTextNode(' ' + pair[0]));
        cards.appendChild(chip);
      });
    container.appendChild(cards);

    var maxGen = Math.max.apply(null, st.byGeneration.map(function (g) { return g.count; }).concat([1]));
    var sec1 = el('section', 'stats-section');
    sec1.appendChild(el('h3', null, 'Anggota per Generasi'));
    st.byGeneration.forEach(function (g) {
      sec1.appendChild(barRow('Gen ' + g.gen, g.count, maxGen, genColor(g.gen)));
    });
    container.appendChild(sec1);

    if (st.byCity.length) {
      var sec2 = el('section', 'stats-section');
      sec2.appendChild(el('h3', null, 'Kota dengan Keluarga Terbanyak'));
      st.byCity.slice(0, 8).forEach(function (c) {
        sec2.appendChild(barRow(c.city, c.count, st.byCity[0].count, 'var(--primary)'));
      });
      container.appendChild(sec2);
    }

    var cols = el('div', 'stats-cols');
    var gSec = el('section', 'stats-section');
    gSec.appendChild(el('h3', null, 'Gender'));
    [['Laki-laki', st.byGender.male || 0], ['Perempuan', st.byGender.female || 0], ['Belum diisi', st.byGender.unknown || 0]]
      .forEach(function (pair) { gSec.appendChild(el('p', 'stat-line', pair[0] + ': ' + pair[1])); });
    var mSec = el('section', 'stats-section');
    mSec.appendChild(el('h3', null, 'Status Pernikahan'));
    st.byMarital.forEach(function (mr) { mSec.appendChild(el('p', 'stat-line', mr.label + ': ' + mr.count)); });
    cols.appendChild(gSec); cols.appendChild(mSec);
    container.appendChild(cols);
  }

  // ---------- View: Isi Cepat (Quick Fill, khusus super admin) ----------
  var qfPersistTimer = null;

  function qfChanged() {
    var ss = $('qfSaveState');
    if (ss) ss.textContent = 'Menyimpan...';
    clearTimeout(qfPersistTimer);
    qfPersistTimer = setTimeout(function () {
      var saved = persistMembers();
      Promise.resolve(saved).then(function () {
        var el2 = $('qfSaveState');
        if (el2) el2.textContent = REMOTE ? 'Tersimpan di Supabase.' : 'Tersimpan di browser — Export untuk permanen.';
      }).catch(function () {
        var el2 = $('qfSaveState');
        if (el2) el2.textContent = 'Gagal menyimpan — coba lagi.';
      });
    }, 400);
  }

  function qfBaseMembers() {
    return filterMembers(members, { query: state.query, status: state.status, gen: state.gen })
      .filter(function (m) { return state.qf.source === 'all' || m.source === state.qf.source; });
  }

  function updateQfProgress() {
    var base = qfBaseMembers();
    var done = base.filter(isCompleteMember).length;
    var txt = $('qfProgressText'), fill = $('qfProgressFill');
    if (txt) txt.textContent = 'Lengkap: ' + done + ' dari ' + base.length + ' (5 field inti)';
    if (fill) fill.style.width = (base.length ? Math.round((done / base.length) * 100) : 0) + '%';
  }

  function qfInputCell(m, field, placeholder, width, onChanged) {
    var td = el('td');
    var inp = document.createElement('input');
    inp.type = 'text';
    inp.value = m[field] || '';
    inp.placeholder = placeholder;
    inp.className = 'qf-input';
    inp.style.width = width + 'px';
    inp.addEventListener('change', function () {
      m[field] = inp.value.trim();
      onChanged();
    });
    td.appendChild(inp);
    return td;
  }

  function qfBirthCell(m, onChanged) {
    var td = el('td');
    var inp = document.createElement('input');
    inp.type = 'text';
    inp.value = m.birthYear || '';
    inp.placeholder = 'cth 1958';
    inp.className = 'qf-input';
    inp.style.width = '84px';
    inp.addEventListener('change', function () {
      var v = inp.value.trim();
      m.birthYear = v;
      // Jangan timpa tanggal lengkap yang sudah ada; isi jika masih kosong/tahun saja
      if (!m.birthDate || /^\d{4}$/.test(m.birthDate)) m.birthDate = v;
      onChanged();
    });
    td.appendChild(inp);
    return td;
  }

  function qfSelectCell(m, field, options, current, width, onChanged, mapValue) {
    var td = el('td');
    var sel = document.createElement('select');
    sel.className = 'qf-input';
    sel.style.width = width + 'px';
    options.forEach(function (o) {
      var opt = el('option', null, o[1]);
      opt.value = o[0];
      if (o[0] === current) opt.selected = true;
      sel.appendChild(opt);
    });
    sel.addEventListener('change', function () {
      m[field] = mapValue ? mapValue(sel.value) : sel.value;
      onChanged();
    });
    td.appendChild(sel);
    return td;
  }

  function renderQuickFill(container) {
    var a = state.currentAdmin;
    if (!a || a.role !== 'super_admin') {
      container.appendChild(el('p', 'muted', 'Isi Cepat khusus super admin. Admin cabang: gunakan Mode Edit (usulan) per anggota.'));
      return;
    }

    var head = el('div', 'view-head');
    head.appendChild(iconHeading('h2', 'pencil', 'Isi Cepat Data Anggota'));
    var exp = el('button', 'btn');
    setIcon(exp, 'download', 'Export data');
    exp.type = 'button';
    exp.addEventListener('click', exportData);
    head.appendChild(exp);
    container.appendChild(head);

    var tools = el('div', 'qf-tools');
    var srcLabel = el('label', 'qf-label', 'Sisi: ');
    var srcSel = document.createElement('select');
    [['html', 'Arsip HTML'], ['app', 'Aplikasi silsilah'], ['all', 'Semua']].forEach(function (o) {
      var opt = el('option', null, o[1]);
      opt.value = o[0];
      if (state.qf.source === o[0]) opt.selected = true;
      srcSel.appendChild(opt);
    });
    srcSel.addEventListener('change', function () { state.qf.source = srcSel.value; renderView(); });
    srcLabel.appendChild(srcSel);
    tools.appendChild(srcLabel);

    var incLabel = el('label', 'qf-label qf-check');
    var inc = document.createElement('input');
    inc.type = 'checkbox';
    inc.checked = state.qf.onlyIncomplete;
    inc.addEventListener('change', function () { state.qf.onlyIncomplete = inc.checked; renderView(); });
    incLabel.appendChild(inc);
    incLabel.appendChild(document.createTextNode(' Hanya yang belum lengkap'));
    tools.appendChild(incLabel);

    var saveState = el('span', 'muted small');
    saveState.id = 'qfSaveState';
    saveState.textContent = REMOTE ? 'Perubahan tersimpan otomatis di Supabase.' : 'Perubahan tersimpan otomatis di browser.';
    tools.appendChild(saveState);
    container.appendChild(tools);

    var prog = el('div', 'qf-progress');
    var progText = el('span', 'qf-progress-text');
    progText.id = 'qfProgressText';
    var track = el('div', 'qf-progress-track');
    var fill = el('div', 'qf-progress-fill');
    fill.id = 'qfProgressFill';
    track.appendChild(fill);
    prog.appendChild(progText);
    prog.appendChild(track);
    container.appendChild(prog);

    var base = qfBaseMembers();
    var rows = state.qf.onlyIncomplete ? base.filter(function (m) { return !isCompleteMember(m); }) : base;

    container.appendChild(el('p', 'muted small', 'Klik nama untuk detail. Tombol pensil untuk foto, pasangan, dan bio. Kolom pencarian di atas juga menyaring tabel ini.'));

    var wrap = el('div', 'table-wrap');
    var table = el('table', 'directory qf-table');
    table.innerHTML = '<thead><tr><th>Nama</th><th>Gen</th><th>Lahir</th><th>Kota</th><th>Status</th><th>Gender</th><th>Nikah</th><th></th></tr></thead>';
    var tbody = document.createElement('tbody');

    rows.sort(function (x, y) { return x.generation - y.generation || x.name.localeCompare(y.name); })
      .forEach(function (m) {
        var tr = document.createElement('tr');
        var complete = isCompleteMember(m);
        tr.className = complete ? 'qf-complete' : 'qf-incomplete';

        function changed() {
          var nowComplete = isCompleteMember(m);
          tr.className = nowComplete ? 'qf-complete' : 'qf-incomplete';
          mark.innerHTML = iconSvg(nowComplete ? 'check-circle' : 'alert', 16);
          mark.title = nowComplete ? 'Lengkap' : 'Belum lengkap';
          qfChanged();
          updateQfProgress();
        }

        var tdName = el('td');
        var nameCell = el('div', 'name-cell');
        nameCell.appendChild(avatarEl(m));
        var nameBtn = el('button', 'qf-name', m.name);
        nameBtn.type = 'button';
        nameBtn.title = 'Lihat detail';
        nameBtn.addEventListener('click', function () { openMember(m.id); });
        nameCell.appendChild(nameBtn);
        tdName.appendChild(nameCell);
        tr.appendChild(tdName);
        tr.appendChild(el('td', 'qf-gen', 'G' + m.generation));

        tr.appendChild(qfBirthCell(m, changed));
        tr.appendChild(qfInputCell(m, 'city', 'Kota', 130, changed));
        tr.appendChild(qfSelectCell(m, 'isDeceased', [['unknown', '—'], ['hidup', 'Hidup'], ['meninggal', 'Wafat']], statusOf(m), 100, changed, function (v) {
          return v === 'unknown' ? null : v === 'meninggal';
        }));
        tr.appendChild(qfSelectCell(m, 'gender', [['unknown', '—'], ['male', 'Laki'], ['female', 'Perempuan']], m.gender || 'unknown', 100, changed));
        tr.appendChild(qfSelectCell(m, 'maritalStatus', Object.keys(MARITAL_LABELS).map(function (k) { return [k, MARITAL_LABELS[k]]; }), m.maritalStatus || 'unknown', 120, changed));

        var tdAct = el('td', 'qf-act');
        var mark = el('span', 'qf-mark');
        mark.innerHTML = iconSvg(complete ? 'check-circle' : 'alert', 16);
        mark.title = complete ? 'Lengkap' : 'Belum lengkap';
        tdAct.appendChild(mark);
        var editBtn = el('button', 'btn small');
        setIcon(editBtn, 'pencil', '');
        editBtn.type = 'button';
        editBtn.title = 'Lengkapi detail (foto, pasangan, bio)';
        editBtn.addEventListener('click', function () {
          state.selectedId = m.id;
          state.draftId = null;
          renderEditForm(m);
          $('panel').classList.remove('hidden');
        });
        tdAct.appendChild(editBtn);
        tr.appendChild(tdAct);

        tbody.appendChild(tr);
      });

    if (!rows.length) {
      var trEmpty = document.createElement('tr');
      var tdEmpty = el('td', 'muted', 'Tidak ada anggota pada filter ini.');
      tdEmpty.colSpan = 8;
      trEmpty.appendChild(tdEmpty);
      tbody.appendChild(trEmpty);
    }

    table.appendChild(tbody);
    wrap.appendChild(table);
    container.appendChild(wrap);
    updateQfProgress();
  }

  // ---------- Panel detail / edit (samping) ----------
  function openMember(id) {
    state.selectedId = id;
    state.draftId = null;
    renderPanel();
  }

  function closePanel() {
    if (state.draftId) {
      members = members.filter(function (m) { return m.id !== state.draftId; });
      state.draftId = null;
      rebuild();
    }
    state.selectedId = null;
    $('panel').classList.add('hidden');
  }

  function renderPanel() {
    var m = byId.get(state.selectedId);
    if (!m) { closePanel(); return; }
    if (state.editMode && state.currentAdmin) renderEditForm(m);
    else renderDetail(m);
    $('panel').classList.remove('hidden');
  }

  function focusInTree(id) {
    state.pendingFocusId = id;
    state.treeMode = 'visual';
    state.view = 'tree';
    if (state.page === 'app') selectView('tree');
    else navigate('/arsip'); // setPage akan me-render dengan pendingFocusId
  }

  function relationChips(label, ids) {
    var group = el('div', 'relation-group');
    group.appendChild(el('h4', null, label + ' (' + ids.length + ')'));
    if (!ids.length) {
      group.appendChild(el('span', 'muted small', '—'));
      return group;
    }
    ids.forEach(function (id) {
      var m = byId.get(id);
      if (!m) return;
      var chip = el('button', 'chip', m.name);
      chip.type = 'button';
      chip.addEventListener('click', function () { openMember(id); });
      group.appendChild(chip);
    });
    return group;
  }

  function detailField(label, value) {
    var wrap = el('div');
    wrap.appendChild(el('div', 'label', label));
    wrap.appendChild(el('div', 'value', value || '—'));
    return wrap;
  }

  function renderDetail(m) {
    var body = $('panelBody');
    body.innerHTML = '';

    var head = el('div', 'detail-head');
    head.appendChild(avatarEl(m, true));
    var headText = el('div');
    headText.appendChild(el('h2', null, m.name));
    if (m.nickname) headText.appendChild(el('p', 'nick', '"' + m.nickname + '"'));
    var badges = el('div');
    badges.appendChild(el('span', 'badge', 'Generasi ' + m.generation));
    badges.appendChild(el('span', 'badge ' + (m.isDeceased === true ? 'gray' : 'accent'), statusLabel(m)));
    badges.appendChild(el('span', 'badge gray', MARITAL_LABELS[m.maritalStatus] || '—'));
    if (m.provisional) {
      var prov = el('span', 'badge danger');
      prov.innerHTML = iconSvg('alert', 13) + '<span>Perlu verifikasi</span>';
      badges.appendChild(prov);
    }
    badges.appendChild(el('span', 'badge gray', m.source === 'app' ? 'dari app AncestryLine' : 'dari arsip HTML lama'));
    headText.appendChild(badges);
    head.appendChild(headText);
    body.appendChild(head);

    var grid = el('div', 'detail-grid');
    grid.appendChild(detailField('Lahir', (m.birthDate || m.birthYear || '') + (m.birthPlace ? ' — ' + m.birthPlace : '')));
    grid.appendChild(detailField('Wafat', m.isDeceased === true ? (m.deathDate || m.deathYear || '') : '—'));
    grid.appendChild(detailField('Kota / daerah', m.city));
    grid.appendChild(detailField('Cabang', m.branch));
    grid.appendChild(detailField('Gender', GENDER_LABELS[m.gender] || '—'));
    body.appendChild(grid);

    if (m.bio) {
      body.appendChild(el('h4', 'muted', 'Catatan / biografi'));
      body.appendChild(el('div', 'bio', m.bio));
    }
    if (m.reviewNotes) {
      var rn = el('div', 'review-note');
      rn.innerHTML = iconSvg('alert', 15) + '<span>' + escapeHtml(m.reviewNotes) + '</span>';
      body.appendChild(rn);
    }

    body.appendChild(relationChips('Orang tua', m.parents || []));
    body.appendChild(relationChips('Pasangan', m.spouses || []));
    body.appendChild(relationChips('Anak', m.children || []));

    var actions = el('div', 'form-actions');
    var focusBtn = el('button', 'btn primary');
    setIcon(focusBtn, 'crosshair', 'Fokus di Pohon');
    focusBtn.type = 'button';
    focusBtn.addEventListener('click', function () { focusInTree(m.id); });
    actions.appendChild(focusBtn);
    if (state.editMode && state.currentAdmin) {
      var editBtn = el('button', 'btn');
      setIcon(editBtn, 'pencil', 'Edit anggota ini');
      editBtn.type = 'button';
      editBtn.addEventListener('click', function () { renderEditForm(m); });
      actions.appendChild(editBtn);
    }
    body.appendChild(actions);
  }

  // Dropdown pencarian untuk menghubungkan relasi (orang tua / pasangan / anak)
  function connectionEditor(labelText, selfId, relationKey, draft) {
    var wrap = el('div', 'field full conn-editor');
    wrap.appendChild(el('label', null, labelText));
    var box = el('div', 'conn-box');
    var chips = el('div', 'conn-chips');
    var input = textInput('', 'Ketik nama untuk menambah relasi...');
    input.classList.add('conn-input');
    input.autocomplete = 'off';
    var sugg = el('div', 'conn-suggest hidden');
    box.appendChild(chips);
    box.appendChild(input);
    box.appendChild(sugg);
    wrap.appendChild(box);

    function renderChips() {
      chips.innerHTML = '';
      var ids = Array.from(draft[relationKey]);
      if (!ids.length) {
        chips.appendChild(el('span', 'muted small', 'Belum ada — ketik nama di bawah untuk menambah.'));
        return;
      }
      ids.forEach(function (id) {
        var m = byId.get(id);
        var chip = el('span', 'conn-chip');
        chip.appendChild(el('span', null, m ? m.name : id));
        var x = el('button', 'conn-remove');
        x.innerHTML = iconSvg('x', 12);
        x.type = 'button';
        x.title = 'Lepas relasi';
        x.addEventListener('click', function () {
          draft[relationKey].delete(id);
          renderChips();
        });
        chip.appendChild(x);
        chips.appendChild(chip);
      });
    }

    function addId(id) {
      draft[relationKey].add(id);
      input.value = '';
      renderChips();
      renderSuggestions();
      input.focus();
    }

    function renderSuggestions() {
      var list = relationSuggestions(members, selfId, Array.from(draft[relationKey]), input.value, 8);
      sugg.innerHTML = '';
      if (!list.length) {
        sugg.appendChild(el('div', 'conn-sugg-empty muted small', 'Tidak ada nama yang cocok.'));
      } else {
        list.forEach(function (m) {
          var b = el('button', 'conn-sugg', m.name + ' · Gen ' + m.generation);
          b.type = 'button';
          b.addEventListener('mousedown', function (e) {
            e.preventDefault(); // agar input tidak blur sebelum klik diproses
            addId(m.id);
          });
          sugg.appendChild(b);
        });
      }
      sugg.classList.remove('hidden');
    }

    input.addEventListener('input', renderSuggestions);
    input.addEventListener('focus', renderSuggestions);
    input.addEventListener('blur', function () {
      setTimeout(function () { sugg.classList.add('hidden'); }, 150);
    });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        var list = relationSuggestions(members, selfId, Array.from(draft[relationKey]), input.value, 1);
        if (list.length) addId(list[0].id);
      } else if (e.key === 'Escape') {
        sugg.classList.add('hidden');
      }
    });

    renderChips();
    return wrap;
  }

  // ---------- Form edit ----------
  function field(labelText, inputEl, full) {
    var wrap = el('div', 'field' + (full ? ' full' : ''));
    wrap.appendChild(el('label', null, labelText));
    wrap.appendChild(inputEl);
    return wrap;
  }
  function textInput(value, placeholder) {
    var i = document.createElement('input');
    i.type = 'text'; i.value = value || '';
    if (placeholder) i.placeholder = placeholder;
    return i;
  }
  function selectInput(options, value, multiple) {
    var s = document.createElement('select');
    if (multiple) s.multiple = true;
    options.forEach(function (o) {
      var opt = el('option', null, o.label);
      opt.value = o.value;
      if (multiple ? (value || []).indexOf(o.value) !== -1 : o.value === value) opt.selected = true;
      s.appendChild(opt);
    });
    return s;
  }

  function renderEditForm(m) {
    var body = $('panelBody');
    body.innerHTML = '';
    body.appendChild(el('h2', null, state.draftId === m.id ? 'Tambah Anggota Baru' : 'Edit Anggota'));
    if (state.currentAdmin && state.currentAdmin.role === 'admin') {
      var adminNote = el('div', 'review-note');
      adminNote.innerHTML = iconSvg('send', 15) + '<span>Mode usulan: perubahan TIDAK langsung diterapkan. Super admin akan meninjau permintaanmu di Admin Center.</span>';
      body.appendChild(adminNote);
    }

    var form = el('div', 'form-grid');
    var inName = textInput(m.name, 'Nama lengkap (wajib)');
    var inNick = textInput(m.nickname, 'Julukan / panggilan');
    var inGender = selectInput([
      { value: 'unknown', label: '—' }, { value: 'male', label: 'Laki-laki' }, { value: 'female', label: 'Perempuan' },
    ], m.gender);
    var inBirth = textInput(m.birthDate || m.birthYear, 'Contoh: 1958 atau 1958-03-29');
    var inBirthPlace = textInput(m.birthPlace, 'Tempat lahir');
    var inStatus = selectInput([
      { value: 'unknown', label: 'Belum diisi' }, { value: 'hidup', label: 'Hidup' }, { value: 'meninggal', label: 'Sudah berpulang' },
    ], statusOf(m));
    var inDeath = textInput(m.deathDate || m.deathYear, 'Tahun/tanggal wafat (jika sudah berpulang)');
    var inMarital = selectInput(Object.keys(MARITAL_LABELS).map(function (k) {
      return { value: k, label: MARITAL_LABELS[k] };
    }), m.maritalStatus);
    var inCity = textInput(m.city, 'Contoh: Kota Medan, Jakarta, Bogor...');
    var inBranch = textInput(m.branch, 'Cabang keluarga');
    var inGen = document.createElement('input');
    inGen.type = 'number'; inGen.min = '1'; inGen.max = '20'; inGen.value = String(m.generation || 1);
    var inBio = document.createElement('textarea');
    inBio.value = m.bio || ''; inBio.placeholder = 'Catatan, biografi, cerita keluarga...';
    var inNotes = document.createElement('textarea');
    inNotes.value = m.reviewNotes || ''; inNotes.placeholder = 'Catatan review / yang perlu diverifikasi...';

    form.appendChild(field('Nama lengkap *', inName));
    form.appendChild(field('Julukan', inNick));
    form.appendChild(field('Gender', inGender));
    form.appendChild(field('Status hidup', inStatus));
    form.appendChild(field('Lahir (tanggal/tahun)', inBirth));
    form.appendChild(field('Tempat lahir', inBirthPlace));
    form.appendChild(field('Wafat (tanggal/tahun)', inDeath));
    form.appendChild(field('Status pernikahan', inMarital));
    form.appendChild(field('Kota / daerah', inCity));
    form.appendChild(field('Cabang', inBranch));
    form.appendChild(field('Generasi (angka)', inGen));
    form.appendChild(field('Bio / catatan', inBio, true));
    form.appendChild(field('Catatan review', inNotes, true));

    // Foto
    var photoWrap = el('div', 'field full');
    photoWrap.appendChild(el('label', null, 'Foto'));
    var photoRow = el('div', 'photo-row');
    var preview = avatarEl(m, true);
    var inPhoto = textInput(m.photo, 'URL foto, atau upload file di samping');
    inPhoto.style.flex = '1';
    var fileInput = document.createElement('input');
    fileInput.type = 'file'; fileInput.accept = 'image/*';
    fileInput.addEventListener('change', function () {
      var file = fileInput.files && fileInput.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        var img = new Image();
        img.onload = function () {
          var size = 256;
          var canvas = document.createElement('canvas');
          var scale = Math.min(1, size / Math.max(img.width, img.height));
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
          inPhoto.value = canvas.toDataURL('image/jpeg', 0.82);
          preview.innerHTML = '';
          var im = document.createElement('img');
          im.src = inPhoto.value;
          preview.appendChild(im);
          toast('Foto siap — klik Simpan untuk menerapkan.');
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
    inPhoto.addEventListener('input', function () {
      preview.innerHTML = '';
      if (inPhoto.value) {
        var im = document.createElement('img');
        im.src = inPhoto.value;
        preview.appendChild(im);
      } else {
        preview.textContent = initials(inName.value);
      }
    });
    photoRow.appendChild(preview);
    photoRow.appendChild(inPhoto);
    photoRow.appendChild(fileInput);
    photoWrap.appendChild(photoRow);
    form.appendChild(photoWrap);

    // Relasi — dropdown pencarian (lebih mudah di desktop & mobile)
    var draftRel = {
      parents: new Set(m.parents || []),
      spouses: new Set(m.spouses || []),
      children: new Set(m.children || []),
    };
    form.appendChild(connectionEditor('Orang tua', m.id, 'parents', draftRel));
    form.appendChild(connectionEditor('Pasangan', m.id, 'spouses', draftRel));
    form.appendChild(connectionEditor('Anak', m.id, 'children', draftRel));

    body.appendChild(form);

    var actions = el('div', 'form-actions');
    var saveBtn = el('button', 'btn primary');
    var isAdminRole = state.currentAdmin && state.currentAdmin.role === 'admin';
    setIcon(saveBtn, isAdminRole ? 'send' : 'save', isAdminRole ? 'Kirim Usulan' : 'Simpan');
    var cancelBtn = el('button', 'btn', 'Batal');
    saveBtn.type = cancelBtn.type = 'button';
    saveBtn.addEventListener('click', function () {
      if (!inName.value.trim()) { toast('Nama wajib diisi.'); return; }
      var payload = {
        name: inName.value.trim(),
        nickname: inNick.value.trim(),
        gender: inGender.value,
        birthDate: inBirth.value.trim(),
        birthYear: extractYear(inBirth.value),
        birthPlace: inBirthPlace.value.trim(),
        isDeceased: inStatus.value === 'unknown' ? null : inStatus.value === 'meninggal',
        deathDate: inDeath.value.trim(),
        deathYear: extractYear(inDeath.value),
        maritalStatus: inMarital.value,
        city: inCity.value.trim(),
        branch: inBranch.value.trim(),
        generation: parseInt(inGen.value, 10) || 1,
        bio: inBio.value.trim(),
        reviewNotes: inNotes.value.trim(),
        photo: inPhoto.value.trim(),
        parents: Array.from(draftRel.parents),
        spouses: Array.from(draftRel.spouses),
        children: Array.from(draftRel.children),
      };
      var isSuper = state.currentAdmin && state.currentAdmin.role === 'super_admin';
      if (REMOTE) {
        saveBtn.disabled = true;
        var typeRemote = state.draftId === m.id ? 'add' : 'edit';
        var requestRemote = isSuper
          ? window.PurbaRemote.saveMember(Object.assign({}, m, payload), typeRemote === 'add')
          : window.PurbaRemote.createRequest(typeRemote, m.id, payload);
        requestRemote.then(function (dto) {
          applyRemoteDto(dto);
          state.draftId = null;
          if (isSuper) {
            state.selectedId = dto.memberId || m.id;
            var savedMember = byId.get(state.selectedId);
            if (savedMember) renderDetail(savedMember);
            toast('Tersimpan di Supabase: ' + (savedMember ? savedMember.name : m.name));
          } else {
            closePanel();
            rebuild();
            toast(typeRemote === 'add' ? 'Usulan anggota baru dikirim ke super admin.' : 'Usulan perubahan dikirim ke super admin.');
          }
        }).catch(remoteFailure).finally(function () { saveBtn.disabled = false; });
        return;
      }
      if (isSuper) {
        var previousMembers = JSON.parse(JSON.stringify(members));
        Object.assign(m, payload);
        if (state.draftId === m.id) { members.push(m); state.draftId = null; }
        syncRelations(members, previousMembers);
        persistMembers();
        rebuild();
        state.selectedId = m.id;
        renderDetail(m);
        toast('Tersimpan: ' + m.name);
      } else {
        var type = state.draftId === m.id ? 'add' : 'edit';
        state.requests.push({
          id: 'req-' + Date.now().toString(36),
          type: type,
          memberId: m.id,
          before: type === 'edit' ? JSON.parse(JSON.stringify(m)) : null,
          payload: payload,
          requestedBy: state.currentAdmin ? state.currentAdmin.name : 'Admin',
          requestedAt: new Date().toISOString(),
          status: 'pending',
        });
        persistRequests();
        state.draftId = null;
        closePanel();
        rebuild();
        toast(type === 'add' ? 'Usulan anggota baru dikirim ke super admin.' : 'Usulan perubahan dikirim ke super admin.');
      }
    });
    cancelBtn.addEventListener('click', function () {
      if (state.draftId) { closePanel(); return; }
      state.selectedId = m.id;
      renderDetail(m);
    });
    actions.appendChild(saveBtn);
    actions.appendChild(cancelBtn);

    if (state.draftId !== m.id) {
      var delBtn = el('button', 'btn danger');
      setIcon(delBtn, 'trash', 'Hapus anggota');
      delBtn.type = 'button';
      delBtn.addEventListener('click', function () {
        var isSuper = state.currentAdmin && state.currentAdmin.role === 'super_admin';
        if (REMOTE) {
          if (isSuper && !confirm('Hapus ' + m.name + '? Relasi ke anggota lain juga akan dilepas.')) return;
          if (!isSuper && !confirm('Kirim usulan hapus ' + m.name + ' ke super admin?')) return;
          delBtn.disabled = true;
          var deleteRemote = isSuper
            ? window.PurbaRemote.command('deleteMember', { memberId: m.id })
            : window.PurbaRemote.createRequest('delete', m.id, {});
          deleteRemote.then(function (dto) {
            applyRemoteDto(dto);
            state.selectedId = null;
            closePanel();
            rebuild();
            toast(isSuper ? 'Dihapus dari Supabase: ' + m.name : 'Usulan hapus dikirim ke super admin.');
          }).catch(remoteFailure).finally(function () { delBtn.disabled = false; });
          return;
        }
        if (isSuper) {
          if (!confirm('Hapus ' + m.name + '? Relasi ke anggota lain juga akan dilepas.')) return;
          members = members.filter(function (x) { return x.id !== m.id; });
          members.forEach(function (x) {
            x.parents = (x.parents || []).filter(function (id) { return id !== m.id; });
            x.spouses = (x.spouses || []).filter(function (id) { return id !== m.id; });
            x.children = (x.children || []).filter(function (id) { return id !== m.id; });
          });
          persistMembers();
          state.selectedId = null;
          $('panel').classList.add('hidden');
          rebuild();
          toast('Dihapus: ' + m.name);
        } else {
          if (!confirm('Kirim usulan hapus ' + m.name + ' ke super admin?')) return;
          state.requests.push({
            id: 'req-' + Date.now().toString(36),
            type: 'delete',
            memberId: m.id,
            before: JSON.parse(JSON.stringify(m)),
            payload: {},
            requestedBy: state.currentAdmin ? state.currentAdmin.name : 'Admin',
            requestedAt: new Date().toISOString(),
            status: 'pending',
          });
          persistRequests();
          closePanel();
          toast('Usulan hapus dikirim ke super admin.');
        }
      });
      actions.appendChild(delBtn);
    }
    body.appendChild(actions);
  }

  // ---------- Admin Center & approval workflow ----------
  function requestItem(req) {
    var item = el('div', 'queue-item');
    var top = el('div', 'queue-top');
    var title = req.type === 'add' ? 'Anggota baru: ' + ((req.payload && req.payload.name) || '—')
      : req.type === 'delete' ? 'Hapus: ' + ((req.before && req.before.name) || req.memberId)
      : 'Ubah: ' + ((req.payload && req.payload.name) || (req.before && req.before.name) || req.memberId);
    var titleIcon = req.type === 'add' ? 'plus' : req.type === 'delete' ? 'trash' : 'pencil';
    var strong = el('strong');
    strong.innerHTML = iconSvg(titleIcon, 15) + '<span>' + escapeHtml(title) + '</span>';
    top.appendChild(strong);
    var badgeCls = req.status === 'pending' ? 'accent' : req.status === 'approved' ? 'approved' : 'danger';
    var badgeIcon = req.status === 'pending' ? 'clock' : req.status === 'approved' ? 'check-circle' : 'x-circle';
    var badgeTxt = req.status === 'pending' ? 'Menunggu' : req.status === 'approved' ? 'Disetujui' : 'Ditolak';
    var badgeEl = el('span', 'badge ' + badgeCls);
    badgeEl.innerHTML = iconSvg(badgeIcon, 13) + '<span>' + badgeTxt + '</span>';
    top.appendChild(badgeEl);
    item.appendChild(top);
    item.appendChild(el('div', 'muted small', 'Oleh ' + req.requestedBy + ' · ' + new Date(req.requestedAt).toLocaleString('id-ID')));
    var diffs = req.type === 'edit' ? diffMember(req.before, req.payload) : [];
    if (diffs.length) {
      var dl = el('div', 'queue-diffs');
      diffs.forEach(function (d) { dl.appendChild(el('span', 'badge gray', d)); });
      item.appendChild(dl);
    }
    if (req.reviewedBy) item.appendChild(el('div', 'muted small', 'Ditinjau oleh ' + req.reviewedBy));
    if (req.status === 'pending' && state.currentAdmin && state.currentAdmin.role === 'super_admin') {
      var actions = el('div', 'form-actions');
      var ok = el('button', 'btn primary small'); setIcon(ok, 'check', 'Setujui');
      var no = el('button', 'btn danger small'); setIcon(no, 'x', 'Tolak');
      ok.type = no.type = 'button';
      ok.addEventListener('click', function () { approveRequest(req.id); });
      no.addEventListener('click', function () { rejectRequest(req.id); });
      actions.appendChild(ok); actions.appendChild(no);
      item.appendChild(actions);
    }
    return item;
  }

  function approveRequest(id) {
    var req = state.requests.find(function (r) { return r.id === id; });
    if (!req || req.status !== 'pending') return;
    if (!confirm('Setujui permintaan ini dan terapkan ke data?')) return;
    if (REMOTE) {
      remoteCommand('reviewRequest', { requestId: id, decision: 'approve' }).then(function () {
        renderAdmin();
        toast('Permintaan disetujui & diterapkan di Supabase.');
      }).catch(function () {});
      return;
    }
    members = applyChangeRequest(members, req);
    req.status = 'approved';
    req.reviewedBy = state.currentAdmin.name;
    req.reviewedAt = new Date().toISOString();
    persistMembers();
    persistRequests();
    rebuild();
    renderAdmin();
    toast('Permintaan disetujui & diterapkan.');
  }

  function rejectRequest(id) {
    var req = state.requests.find(function (r) { return r.id === id; });
    if (!req || req.status !== 'pending') return;
    if (!confirm('Tolak permintaan ini?')) return;
    if (REMOTE) {
      remoteCommand('reviewRequest', { requestId: id, decision: 'reject' }).then(function () {
        renderAdmin();
        toast('Permintaan ditolak di Supabase.');
      }).catch(function () {});
      return;
    }
    req.status = 'rejected';
    req.reviewedBy = state.currentAdmin.name;
    req.reviewedAt = new Date().toISOString();
    persistRequests();
    renderAdmin();
    toast('Permintaan ditolak.');
  }

  function addAdmin(name, email, password, role) {
    if (REMOTE) {
      name = (name || '').trim(); email = (email || '').trim().toLowerCase();
      if (!name || !email) { toast('Lengkapi nama dan email Google.'); return; }
      window.PurbaRemote.command('addAdmin', { name: name, email: email, role: role, memberId: '' }).then(function (result) {
        if (result.admin) state.admins.push(result.admin);
        renderAdmin();
        toast('Admin Google ditambahkan: ' + name);
      }).catch(remoteFailure);
      return;
    }
    name = (name || '').trim();
    email = (email || '').trim().toLowerCase();
    if (!name || !email || !password) { toast('Lengkapi nama, email, dan kata sandi.'); return; }
    if (state.admins.some(function (a) { return (a.email || '').toLowerCase() === email; })) {
      toast('Email sudah terdaftar.');
      return;
    }
    state.admins.push({
      id: 'adm-' + Date.now().toString(36),
      name: name, email: email, password: password,
      role: role === 'super_admin' ? 'super_admin' : 'admin',
      memberId: '',
    });
    persistAdmins();
    renderAdmin();
    toast('Admin ditambahkan: ' + name);
  }

  function renderAdmin() {
    var page = $('pageAdmin');
    page.innerHTML = '';
    var wrap = el('div', 'admin-wrap');
    var head = el('div', 'view-head');
    head.appendChild(iconHeading('h2', 'shield', 'Admin Center'));
    var back = el('button', 'btn');
    setIcon(back, 'arrow-left', 'Kembali ke Arsip');
    back.type = 'button';
    back.addEventListener('click', function () { navigate('/arsip'); });
    head.appendChild(back);
    wrap.appendChild(head);

    var a = state.currentAdmin;
    if (!a) {
      var locked = el('div', 'admin-card');
      locked.appendChild(iconHeading('h3', 'lock', 'Khusus admin'));
      locked.appendChild(el('p', 'muted', 'Silakan login untuk membuka Admin Center.'));
      var b = el('button', 'btn primary');
      setIcon(b, 'user', 'Login Admin');
      b.type = 'button';
      b.addEventListener('click', openLogin);
      locked.appendChild(b);
      wrap.appendChild(locked);
      page.appendChild(wrap);
      return;
    }

    var prof = el('div', 'admin-card');
    prof.appendChild(iconHeading('h3', 'user', 'Profil Admin'));
    prof.appendChild(el('p', null, a.name + ' · ' + a.email));
    prof.appendChild(el('span', 'badge ' + (a.role === 'super_admin' ? 'accent' : 'gray'), ROLE_LABELS[a.role] || a.role));
    if (a.memberId && byId.get(a.memberId)) {
      var link = el('button', 'chip', 'Lihat kartu: ' + byId.get(a.memberId).name);
      link.type = 'button';
      link.style.marginLeft = '8px';
      link.addEventListener('click', function () { navigate('/arsip'); openMember(a.memberId); });
      prof.appendChild(link);
    }
    wrap.appendChild(prof);

    if (a.role === 'super_admin') {
      var pending = state.requests.filter(function (r) { return r.status === 'pending'; })
        .sort(function (x, y) { return String(y.requestedAt).localeCompare(String(x.requestedAt)); });
      var secP = el('section', 'admin-card');
      secP.appendChild(iconHeading('h3', 'clock', 'Permintaan Perubahan (' + pending.length + ')'));
      if (!pending.length) secP.appendChild(el('p', 'muted', 'Tidak ada permintaan menunggu.'));
      pending.forEach(function (r) { secP.appendChild(requestItem(r)); });
      wrap.appendChild(secP);

      var history = state.requests.filter(function (r) { return r.status !== 'pending'; })
        .sort(function (x, y) { return String(y.requestedAt).localeCompare(String(x.requestedAt)); }).slice(0, 20);
      if (history.length) {
        var secH = el('section', 'admin-card');
        secH.appendChild(iconHeading('h3', 'list', 'Riwayat Permintaan'));
        history.forEach(function (r) { secH.appendChild(requestItem(r)); });
        wrap.appendChild(secH);
      }

      var secA = el('section', 'admin-card');
      secA.appendChild(iconHeading('h3', 'users', 'Kelola Admin'));
      var table = el('table', 'admin-table');
      table.innerHTML = '<thead><tr><th>Nama</th><th>Email</th><th>Peran</th><th>Terkait</th></tr></thead>';
      var tb = document.createElement('tbody');
      state.admins.forEach(function (adm) {
        var tr = document.createElement('tr');
        tr.appendChild(el('td', null, adm.name));
        tr.appendChild(el('td', null, adm.email));
        tr.appendChild(el('td', null, ROLE_LABELS[adm.role] || adm.role));
        tr.appendChild(el('td', null, adm.memberId && byId.get(adm.memberId) ? byId.get(adm.memberId).name : '—'));
        tb.appendChild(tr);
      });
      table.appendChild(tb);
      secA.appendChild(table);

      var form = el('div', 'form-grid admin-add-form');
      var inName = textInput('', 'Nama');
      var inEmail = textInput('', 'Email');
      var inPass = textInput('', 'Kata sandi');
      var inRole = selectInput([
        { value: 'admin', label: 'Admin Cabang' },
        { value: 'super_admin', label: 'Super Admin' },
      ], 'admin');
      form.appendChild(field('Nama', inName));
      form.appendChild(field('Email', inEmail));
      if (!REMOTE) form.appendChild(field('Kata sandi', inPass));
      form.appendChild(field('Peran', inRole));
      secA.appendChild(form);
      var addBtn = el('button', 'btn primary');
      setIcon(addBtn, 'plus', 'Tambah Admin');
      addBtn.type = 'button';
      addBtn.addEventListener('click', function () {
        addAdmin(inName.value, inEmail.value, inPass.value, inRole.value);
      });
      secA.appendChild(addBtn);
      wrap.appendChild(secA);

      var note = el('div', 'admin-card muted small');
      note.textContent = REMOTE ? 'Mode online: admin baru harus login dengan email Google yang didaftarkan. Tidak ada kata sandi yang disimpan di aplikasi.' : 'Mode demo lokal: autentikasi & data tersimpan di browser ini (bukan keamanan sungguhan). Saat publish ke Supabase, login diganti Google SSO dan peran ditegakkan di server.';
      wrap.appendChild(note);
    } else {
      var info = el('section', 'admin-card');
      info.appendChild(iconHeading('h3', 'send', 'Cara Mengusulkan Perubahan'));
      info.appendChild(el('p', 'muted small', 'Buka arsip, aktifkan Mode Edit (usulan), klik anggota, lalu tekan Kirim Usulan. Semua usulan masuk antrian super admin untuk disetujui.'));
      var go = el('button', 'btn primary');
      setIcon(go, 'pencil', 'Buka Arsip & Mode Usulan');
      go.type = 'button';
      go.addEventListener('click', function () {
        navigate('/arsip');
        if (!state.editMode) toggleEditMode();
      });
      info.appendChild(go);
      wrap.appendChild(info);

      var mine = state.requests.filter(function (r) { return REMOTE ? (r.requestedById === a.id || r.requestedBy === a.email || r.requestedBy === a.name) : r.requestedBy === a.name; })
        .sort(function (x, y) { return String(y.requestedAt).localeCompare(String(x.requestedAt)); });
      var secM = el('section', 'admin-card');
      secM.appendChild(iconHeading('h3', 'list', 'Permintaan Saya (' + mine.length + ')'));
      if (!mine.length) secM.appendChild(el('p', 'muted', 'Belum ada permintaan.'));
      mine.forEach(function (r) { secM.appendChild(requestItem(r)); });
      wrap.appendChild(secM);
    }

    page.appendChild(wrap);
  }

  // ---------- Export / Import / Reset ----------
  function exportData() {
    if (REMOTE) {
      window.PurbaRemote.exportData().catch(remoteFailure);
      return;
    }
    var out = Object.assign({}, SOURCE_DATA, {
      members: members,
      admins: state.admins,
      changeRequests: state.requests,
    });
    var text = 'window.FAMILY_DATA = ' + JSON.stringify(out, null, 2) + ';\n';
    var blob = new Blob([text], { type: 'text/javascript' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'family.js';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
    toast('family.js terdownload. Pindahkan ke folder data/ (timpa file lama) agar permanen.');
  }

  function importData(file) {
    if (REMOTE) { toast('Import massal hanya tersedia dalam mode lokal. Gunakan edit per anggota pada mode online.'); return; }
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var text = String(reader.result);
        var data;
        if (text.indexOf('FAMILY_DATA') !== -1) {
          var jsonStart = text.indexOf('{');
          var jsonEnd = text.lastIndexOf('}');
          if (jsonStart < 0 || jsonEnd < jsonStart) throw new Error('format salah');
          data = JSON.parse(text.slice(jsonStart, jsonEnd + 1));
        } else {
          data = JSON.parse(text);
        }
        if (!data || !Array.isArray(data.members)) throw new Error('format salah');
        members = data.members;
        if (Array.isArray(data.admins)) state.admins = data.admins;
        if (Array.isArray(data.changeRequests)) state.requests = data.changeRequests;
        syncRelations(members);
        persistMembers();
        persistAdmins();
        persistRequests();
        rebuild();
        renderAuthUI();
        if (state.page === 'admin') renderAdmin();
        toast('Import berhasil: ' + members.length + ' anggota.');
      } catch (e) {
        toast('Import gagal: file tidak dikenali.');
      }
    };
    reader.readAsText(file);
  }

  function resetData() {
    if (REMOTE) { toast('Reset online dinonaktifkan agar data keluarga tidak terhapus tidak sengaja.'); return; }
    if (!confirm('Kembalikan semua data ke kondisi asli? Perubahan, admin, dan permintaan di browser ini akan hilang.')) return;
    localStorage.removeItem(KEY_MEMBERS);
    localStorage.removeItem(KEY_ADMINS);
    localStorage.removeItem(KEY_REQUESTS);
    members = JSON.parse(JSON.stringify(SOURCE_DATA.members));
    state.admins = JSON.parse(JSON.stringify(SOURCE_DATA.admins || []));
    state.requests = JSON.parse(JSON.stringify(SOURCE_DATA.changeRequests || []));
    state.currentAdmin = null;
    try { sessionStorage.removeItem('purbaAdminId'); } catch (e) { /* abaikan */ }
    state.editMode = false;
    $('editBar').classList.add('hidden');
    closePanel();
    rebuild();
    renderAuthUI();
    if (state.page === 'admin') renderAdmin();
    toast('Data direset ke kondisi asli.');
  }

  // ---------- Laporan cetak / PDF ----------
  function printReport() {
    var st = computeStats(members);
    var html = '<h1>' + escapeHtml(SOURCE_DATA.meta.title) + '</h1>';
    html += '<p>' + escapeHtml(SOURCE_DATA.meta.subtitle) + '</p>';
    html += '<p class="print-meta">Dicetak ' + new Date().toLocaleString('id-ID') + ' · ' + st.total + ' jiwa · ' + st.byGeneration.length + ' generasi · ' + st.branchCount + ' cabang</p>';
    st.byGeneration.forEach(function (g) {
      html += '<h2>Generasi ' + g.gen + ' (' + g.count + ' jiwa)</h2>';
      html += '<table><thead><tr><th>Nama</th><th>Julukan</th><th>Lahir</th><th>Wafat</th><th>Kota</th><th>Cabang</th><th>Status</th><th>Pasangan</th></tr></thead><tbody>';
      members.filter(function (m) { return m.generation === g.gen; })
        .sort(function (a, b) { return a.name.localeCompare(b.name); })
        .forEach(function (m) {
          var spouses = (m.spouses || []).map(function (id) {
            var s = byId.get(id);
            return s ? s.name : '';
          }).filter(Boolean).join(', ');
          html += '<tr><td>' + escapeHtml(m.name) + '</td><td>' + escapeHtml(m.nickname || '—') + '</td>'
            + '<td>' + escapeHtml(m.birthDate || m.birthYear || '—') + '</td>'
            + '<td>' + escapeHtml(m.isDeceased ? (m.deathDate || m.deathYear || '—') : '—') + '</td>'
            + '<td>' + escapeHtml(m.city || '—') + '</td><td>' + escapeHtml(m.branch || '—') + '</td>'
            + '<td>' + escapeHtml(statusLabel(m)) + '</td><td>' + escapeHtml(spouses || '—') + '</td></tr>';
        });
      html += '</tbody></table>';
    });
    $('printReport').innerHTML = html;
    window.print();
  }

  // ---------- Render utama ----------
  function renderView() {
    var container = $('view');
    container.innerHTML = '';
    if (REMOTE && !remoteState.familyLoaded) {
      container.appendChild(el('p', 'muted', 'Arsip terkunci. Selesaikan verifikasi atau login admin untuk memuat data.'));
      return;
    }
    state.tvViewport = null;
    state.tvApply = null;
    state.tvSetScale = null;
    state.tvPointers = new Map();
    state.tvPinch = null;
    state.tvDrag = null;
    var q = state.query;
    state.searchMatches = new Set(
      q ? members.filter(function (m) { return matchMember(m, q); }).map(function (m) { return m.id; }) : []
    );
    if (q) {
      state.searchMatches.forEach(function (id) {
        var m = byId.get(id);
        if (m) ancestorsOf(m, byId).forEach(function (a) { state.collapsed.delete(a); });
      });
    }

    if (state.view === 'quickfill') {
      $('searchStatus').textContent = '';
      renderQuickFill(container);
      return;
    }

    if (state.view === 'stats') {
      $('searchStatus').textContent = '';
      renderStatsView(container);
      return;
    }

    var filtered = filterMembers(members, { query: q, status: state.status, gen: state.gen });
    var statusEl = $('searchStatus');
    if (q) {
      statusEl.textContent = state.searchMatches.size
        ? state.searchMatches.size + ' nama ditemukan untuk "' + q + '".'
        : 'Tidak ada nama yang cocok untuk "' + q + '".';
    } else {
      statusEl.textContent = '';
    }

    if (state.view === 'tree') {
      var treeHead = el('div', 'view-head');
      treeHead.appendChild(el('h2', null, 'Pohon Keluarga'));
      var modeTabs = el('div', 'tabs');
      [['visual', 'network', 'Visual'], ['list', 'list', 'Daftar']].forEach(function (pair) {
        var b = el('button', state.treeMode === pair[0] ? 'active' : '');
        setIcon(b, pair[1], pair[2]);
        b.type = 'button';
        b.addEventListener('click', function () { state.treeMode = pair[0]; renderView(); });
        modeTabs.appendChild(b);
      });
      treeHead.appendChild(modeTabs);
      container.appendChild(treeHead);
      if (state.treeMode === 'list') renderTreeList(container);
      else renderTreeVisual(container);
    }
    else if (state.view === 'directory') renderDirectory(container, filtered);
    else renderCities(container, filtered);

    if (q && state.searchMatches.size && !(state.view === 'tree' && state.treeMode === 'visual')) {
      var first = container.querySelector('.match');
      if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  // ---------- Init ----------
  function init() {
    initTheme();
    $('appTitle').textContent = SOURCE_DATA.meta.title;
    $('appSubtitle').textContent = SOURCE_DATA.meta.subtitle;
    document.title = SOURCE_DATA.meta.title + ' — ' + SOURCE_DATA.meta.subtitle;

    restoreSession();
    syncRelations(members);
    if (REMOTE) {
      var authError = new URLSearchParams(location.search).get('auth_error');
      if (authError) {
        toast(authError === 'not_admin' ? 'Akun Google ini belum didaftarkan sebagai admin.' : 'Login Google belum berhasil. Coba lagi.');
        history.replaceState(null, '', location.pathname + location.hash);
      }
    }

    $('search').addEventListener('input', function (e) {
      state.query = e.target.value;
      renderView();
    });
    $('viewTabs').addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-view]');
      if (!btn) return;
      selectView(btn.dataset.view);
    });
    $('statusFilter').addEventListener('change', function (e) {
      state.status = e.target.value;
      renderView();
    });
    $('genFilter').addEventListener('change', function (e) {
      state.gen = e.target.value;
      renderView();
    });
    $('editToggle').addEventListener('click', toggleEditMode);
    $('addMember').addEventListener('click', function () {
      if (!state.currentAdmin) { openLogin(); return; }
      var draft = {
        id: REMOTE && window.crypto && window.crypto.randomUUID ? window.crypto.randomUUID() : 'm-' + Date.now().toString(36), name: '', nickname: '', photo: '',
        gender: 'unknown', birthDate: '', birthYear: '', birthPlace: '',
        isDeceased: null, deathDate: '', deathYear: '', maritalStatus: 'unknown',
        city: '', bio: '', branch: '', generation: 1,
        parents: [], spouses: [], children: [],
        source: 'html', provisional: false, reviewNotes: 'Anggota baru — lengkapi datanya.',
      };
      byId.set(draft.id, draft);
      state.selectedId = draft.id;
      state.draftId = draft.id;
      renderEditForm(draft);
      $('panel').classList.remove('hidden');
    });
    $('exportData').addEventListener('click', exportData);
    $('importFile').addEventListener('change', function (e) {
      if (e.target.files && e.target.files[0]) importData(e.target.files[0]);
      e.target.value = '';
    });
    $('resetData').addEventListener('click', resetData);
    $('panelClose').addEventListener('click', closePanel);
    $('modalClose').addEventListener('click', function () { $('modal').classList.add('hidden'); });
    $('modal').addEventListener('click', function (e) {
      if (e.target === $('modal')) $('modal').classList.add('hidden');
    });
    $('gateForm').addEventListener('submit', function (e) {
      e.preventDefault();
      submitGateAnswer();
    });
    $('gateBack').addEventListener('click', function () { navigate('/'); });
    $('themeToggle').addEventListener('click', toggleTheme);
    setIcon($('addMember'), 'plus', 'Tambah Anggota');
    setIcon($('exportData'), 'download', 'Export data');
    setIcon($('importBtn'), 'upload', 'Import data');
    setIcon($('resetData'), 'reset', 'Reset');
    setIcon($('panelClose'), 'x', '');
    setIcon($('modalClose'), 'x', '');
    setIcon($('gateBack'), 'arrow-left', 'Kembali ke beranda');
    setIcon($('quickfillTab'), 'pencil', 'Isi Cepat');

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (!$('modal').classList.contains('hidden')) { $('modal').classList.add('hidden'); return; }
      if (!$('panel').classList.contains('hidden')) closePanel();
    });

    // Drag & pinch-zoom pohon visual (listener global, dipasang sekali)
    document.addEventListener('pointermove', function (e) {
      var vp = state.tvViewport;
      if (!vp) return;
      if (state.tvPointers.has(e.pointerId)) {
        state.tvPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }
      // Pinch: dua jari
      if (state.tvPinch && state.tvPointers.size >= 2 && state.tvSetScale) {
        var pts = Array.from(state.tvPointers.values());
        var dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
        var r = vp.getBoundingClientRect();
        var cx = (pts[0].x + pts[1].x) / 2 - r.left;
        var cy = (pts[0].y + pts[1].y) / 2 - r.top;
        state.tvSuppressClick = true;
        state.tvSetScale(state.tvPinch.scale * (dist / state.tvPinch.dist), cx, cy);
        return;
      }
      // Pan: satu jari / mouse
      var d = state.tvDrag;
      if (!d) return;
      var dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (!d.moved && Math.abs(dx) + Math.abs(dy) > 4) {
        d.moved = true;
        vp.classList.add('dragging');
      }
      if (d.moved && state.tvApply) {
        state.tv.x = d.ox + dx;
        state.tv.y = d.oy + dy;
        state.tvApply();
      }
    });
    function endPointer(e) {
      state.tvPointers.delete(e.pointerId);
      if (state.tvPinch) {
        if (state.tvPointers.size < 2) {
          state.tvPinch = null;
          state.tvSuppressClick = true;
          if (state.tvPointers.size === 1) {
            // Sisa satu jari: lanjut pan tanpa loncat
            var p = Array.from(state.tvPointers.values())[0];
            state.tvDrag = { x: p.x, y: p.y, ox: state.tv.x, oy: state.tv.y, moved: true };
          }
        }
        return;
      }
      if (!state.tvDrag) return;
      if (state.tvDrag.moved) state.tvSuppressClick = true;
      state.tvDrag = null;
      if (state.tvViewport) state.tvViewport.classList.remove('dragging');
    }
    document.addEventListener('pointerup', endPointer);
    document.addEventListener('pointercancel', endPointer);

    window.addEventListener('hashchange', handleHash);

    renderAuthUI();
    handleHash();
  }

  init();
})();
