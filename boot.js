/* Mode selector: local file uses private data; HTTPS uses the remote API. */
(function () {
  'use strict';
  function load(src, done) {
    var script = document.createElement('script');
    script.src = src;
    script.onload = done || function () {};
    script.onerror = function () {
      var target = document.getElementById('pageLanding') || document.body;
      target.textContent = 'Gagal memuat ' + src + '. Jalankan build publik atau buka index.html secara lokal.';
    };
    document.body.appendChild(script);
  }
  if (window.PURBA_MODE === 'remote') load('remote.js');
  else load('data/family.js', function () { load('app.js'); });
})();
