/* Progressive enhancement for the staff console and the pay page:
   copy-to-clipboard buttons and print buttons. Everything still works
   without JavaScript — the values are visible and selectable as plain text. */
(function () {
  'use strict';

  function flash(btn, text) {
    var original = btn.getAttribute('data-label') || btn.textContent;
    btn.setAttribute('data-label', original);
    btn.textContent = text;
    btn.classList.add('copied');
    window.setTimeout(function () {
      btn.textContent = original;
      btn.classList.remove('copied');
    }, 1600);
  }

  function legacyCopy(value) {
    var area = document.createElement('textarea');
    area.value = value;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    document.body.appendChild(area);
    area.select();
    var ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (err) {
      ok = false;
    }
    document.body.removeChild(area);
    return ok;
  }

  document.addEventListener('click', function (event) {
    var copyBtn = event.target.closest('[data-copy]');
    if (copyBtn) {
      var value = copyBtn.getAttribute('data-copy');
      var done = function () { flash(copyBtn, copyBtn.getAttribute('data-copied') || 'Copied'); };
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(value).then(done, function () {
          if (legacyCopy(value)) done();
          else flash(copyBtn, 'Press Ctrl+C');
        });
      } else if (legacyCopy(value)) {
        done();
      } else {
        flash(copyBtn, 'Press Ctrl+C');
      }
      return;
    }

    if (event.target.closest('[data-print]')) {
      window.print();
    }
  });
})();
