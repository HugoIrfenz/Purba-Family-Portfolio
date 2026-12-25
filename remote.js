/* Remote bootstrap and API adapter. No family data or gate answers are stored here. */
(function () {
  'use strict';

  var context = {
    bootstrap: null,
    family: null,
    adminState: null,
    version: 0,
    queue: Promise.resolve(),
    ready: false,
  };

  function api(path, options) {
    options = options || {};
    options.credentials = 'same-origin';
    options.headers = Object.assign({ 'X-Purba-Client': 'web' }, options.headers || {});
    if (options.body && typeof options.body !== 'string') {
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(options.body);
    }
    return fetch(path, options).then(async function (response) {
      var data = null;
      try { data = await response.json(); } catch (e) { data = {}; }
      if (!response.ok) {
        var error = new Error(data.error || 'Permintaan gagal (' + response.status + ')');
        error.status = response.status;
        error.code = data.code;
        throw error;
      }
      return data;
    });
  }

  function loadApp() {
    var script = document.createElement('script');
    script.src = 'app.js';
    script.onerror = function () {
      var target = document.getElementById('pageLanding') || document.body;
      target.textContent = 'Gagal memuat aplikasi. Muat ulang halaman.';
    };
    document.body.appendChild(script);
  }

  function dtoFromContext() {
    var family = context.family || {};
    var adminState = context.adminState || {};
    return {
      meta: family.meta,
      members: family.members || [],
      version: family.version !== undefined ? family.version : context.version,
      changeRequests: adminState.changeRequests || [],
      admins: adminState.admins || [],
      admin: context.bootstrap && context.bootstrap.admin ? context.bootstrap.admin : null,
    };
  }

  function applyContext(options) {
    if (typeof window.PurbaRemoteApply === 'function') {
      window.PurbaRemoteApply(dtoFromContext(), options || {});
    }
  }

  function applyInitial() {
    var b = context.bootstrap;
    var f = context.family;
    var a = context.adminState;
    window.PURBA_REMOTE_CONTEXT = context;
    window.PURBA_PUBLIC_STATS = b.stats;
    window.FAMILY_DATA = {
      meta: f ? f.meta : b.meta,
      gate: b.gate,
      members: f ? f.members : [],
      admins: a ? a.admins : [],
      changeRequests: a ? a.changeRequests : [],
    };
    context.version = f ? f.version : (a && a.version !== undefined ? a.version : 0);
    context.ready = true;
    loadApp();
  }

  async function refreshFamily(options) {
    var family = await api('/api/family');
    context.family = family;
    context.version = family.version;
    context.bootstrap.gateUnlocked = true;
    if (context.bootstrap.admin) {
      context.adminState = await api('/api/admin/state');
      context.bootstrap.admin = context.adminState.admin;
    } else {
      context.adminState = null;
    }
    applyContext(options);
    return family;
  }

  async function boot() {
    try {
      context.bootstrap = await api('/api/bootstrap');
      if (context.bootstrap.gateUnlocked) {
        context.family = await api('/api/family');
        if (context.bootstrap.admin) context.adminState = await api('/api/admin/state');
      }
      applyInitial();
    } catch (error) {
      var target = document.getElementById('pageLanding') || document.body;
      target.classList.remove('hidden');
      target.textContent = 'Arsip belum dapat dimuat: ' + error.message + '. Periksa konfigurasi Supabase atau muat ulang.';
    }
  }

  function rememberResult(result) {
    if (!result) return;
    if (result.version !== undefined) context.version = result.version;
    if (Array.isArray(result.members)) {
      context.family = Object.assign({}, context.family || {}, {
        meta: result.meta || (context.family && context.family.meta),
        members: result.members,
        version: result.version,
      });
    }
    if (Array.isArray(result.changeRequests) || Array.isArray(result.admins)) {
      context.adminState = Object.assign({}, context.adminState || {}, {
        admin: result.admin || (context.bootstrap && context.bootstrap.admin) || null,
        admins: result.admins || (context.adminState && context.adminState.admins) || [],
        changeRequests: result.changeRequests || (context.adminState && context.adminState.changeRequests) || [],
        version: result.version !== undefined ? result.version : context.version,
      });
    }
  }

  function command(action, payload) {
    payload = payload || {};
    var run = context.queue.catch(function () {}).then(async function () {
      var body = Object.assign({}, payload, {
        action: action,
        expectedVersion: context.version,
      });
      var result = await api('/api/admin/command', { method: 'POST', body: body });
      rememberResult(result);
      return result;
    });
    context.queue = run;
    return run;
  }

  async function uploadPhoto(memberId, dataUrl) {
    return api('/api/admin/photo', { method: 'POST', body: { memberId: memberId, dataUrl: dataUrl } });
  }

  async function preparePayload(payload, memberId) {
    var out = JSON.parse(JSON.stringify(payload || {}));
    if (typeof out.photo === 'string' && out.photo.startsWith('data:')) {
      var uploaded = await uploadPhoto(memberId || 'new', out.photo);
      out.photo = uploaded.photo;
    }
    return out;
  }

  async function saveMember(member, isNew) {
    var input = JSON.parse(JSON.stringify(member));
    if (isNew) delete input.id;
    var prepared = await preparePayload(input, member.id || 'new');
    return command('saveMember', { member: prepared });
  }

  async function createRequest(type, memberId, payload) {
    var prepared = await preparePayload(payload, memberId);
    return command('createRequest', { type: type, memberId: memberId, payload: prepared });
  }

  async function exportData() {
    var data = await api('/api/admin/export');
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'purba-family-backup.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
  }

  window.PurbaRemote = {
    context: context,
    api: api,
    command: command,
    refreshFamily: refreshFamily,
    saveMember: saveMember,
    createRequest: createRequest,
    uploadPhoto: uploadPhoto,
    preparePayload: preparePayload,
    exportData: exportData,
    startGate: function () { return api('/api/gate/answer?action=start', { method: 'POST', body: {} }); },
    answerGate: function (challengeId, questionId, answer) {
      return api('/api/gate/answer', {
        method: 'POST',
        body: { challengeId: challengeId, questionId: questionId, answer: answer },
      });
    },
    logout: function () { return api('/api/auth/logout', { method: 'POST', body: {} }); },
    logoutGate: function () { return api('/api/gate/answer?action=logout', { method: 'POST', body: {} }); },
  };

  boot();
})();
