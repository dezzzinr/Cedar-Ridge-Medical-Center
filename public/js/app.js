/* Cedar Ridge Medical Center — client behaviour.
 * Everything degrades gracefully: every form posts to the server normally,
 * this file only upgrades the experience once JS is available. */
(function () {
  'use strict';

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var page = document.body.getAttribute('data-page') || '';

  /* ---------------- toast ---------------- */
  var toastTimer;
  function toast(message) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 3600);
  }

  /* ---------------- full-viewport menu ---------------- */
  (function fullScreenMenu() {
    var menuBtn = $('#menuBtn');
    var panel = $('#navPanel');
    if (!menuBtn || !panel) return;

    var scrim = $('.nav-scrim');
    var closeBtn = $('.nav-close', panel);
    var lastFocused = null;

    function focusables() {
      return $$('a[href], button:not([disabled])', panel);
    }

    function open() {
      lastFocused = document.activeElement;
      if (scrim) scrim.hidden = false;
      document.body.classList.add('nav-open');
      panel.setAttribute('aria-hidden', 'false');
      menuBtn.setAttribute('aria-expanded', 'true');
      menuBtn.setAttribute('aria-label', 'Close menu');
      document.documentElement.style.overflow = 'hidden';
      // wait for the panel to be visible before moving focus into it
      window.setTimeout(function () { (closeBtn || focusables()[0] || panel).focus(); }, 40);
    }

    function close() {
      document.body.classList.remove('nav-open');
      panel.setAttribute('aria-hidden', 'true');
      menuBtn.setAttribute('aria-expanded', 'false');
      menuBtn.setAttribute('aria-label', 'Open menu');
      document.documentElement.style.overflow = '';
      if (scrim) window.setTimeout(function () { scrim.hidden = true; }, 320);
      if (lastFocused && lastFocused.focus) lastFocused.focus();
    }

    var isOpen = function () { return document.body.classList.contains('nav-open'); };

    menuBtn.addEventListener('click', function () { isOpen() ? close() : open(); });

    $$('[data-nav-close]').forEach(function (el) {
      el.addEventListener('click', close);
    });

    // following a link inside the panel always closes it (same-page anchors included)
    panel.addEventListener('click', function (event) {
      if (event.target.closest('a[href]')) close();
    });

    document.addEventListener('keydown', function (event) {
      if (!isOpen()) return;
      if (event.key === 'Escape') { close(); return; }
      if (event.key !== 'Tab') return;
      // keep focus inside the panel while it is open
      var items = focusables();
      if (!items.length) return;
      var first = items[0];
      var last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    });

    // crossing back to the desktop layout should never leave the page locked
    window.addEventListener('resize', function () {
      if (window.innerWidth > 1199 && isOpen()) close();
    });
  })();

  /* ---------------- record viewer tabs: scroll spy ---------------- */
  (function tabSpy() {
    var tabs = $$('.viewer-tabs a');
    if (!tabs.length || !('IntersectionObserver' in window)) return;
    var links = {};
    var sections = [];
    tabs.forEach(function (a) {
      var id = a.getAttribute('href').slice(1);
      var section = document.getElementById(id);
      if (section) { links[id] = a; sections.push(section); }
      a.addEventListener('click', function () {
        tabs.forEach(function (t) { t.removeAttribute('data-active'); });
        a.setAttribute('data-active', 'true');
      });
    });

    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        tabs.forEach(function (t) { t.removeAttribute('data-active'); });
        var link = links[entry.target.id];
        if (link) link.setAttribute('data-active', 'true');
      });
    }, { rootMargin: '-140px 0px -55% 0px', threshold: 0 });

    sections.forEach(function (s) { io.observe(s); });
    if (sections[0] && links[sections[0].id]) links[sections[0].id].setAttribute('data-active', 'true');
  })();

  /* ---------------- scroll reveal ---------------- */
  (function reveal() {
    var els = $$('.reveal:not(.in)');
    if (!els.length) return;
    if (!('IntersectionObserver' in window)) {
      els.forEach(function (el) { el.classList.add('in'); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('in');
          io.unobserve(entry.target);
        }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    els.forEach(function (el) { io.observe(el); });
  })();

  /* ---------------- shared helpers ---------------- */
  function fieldError(id, message) {
    var box = document.querySelector('[data-err="' + id + '"]');
    var input = document.getElementById(id);
    if (box) box.textContent = message || '';
    if (input) input.classList.toggle('invalid', !!message);
  }

  function clearErrors(ids) {
    ids.forEach(function (id) { fieldError(id, ''); });
  }

  function digits(value) {
    var d = String(value || '').replace(/\D/g, '');
    if (d.length === 11 && d.charAt(0) === '1') d = d.slice(1);
    return d;
  }

  function postJSON(url, payload) {
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (body) {
        return { status: res.status, body: body };
      });
    });
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  /* ================= appointments page ================= */
  var bookForm = $('#bookForm');

  if (bookForm) {
    var deptSelect = $('#ptDept');
    var doctorSelect = $('#ptDoctor');
    var dateInput = $('#ptDate');
    var listBox = $('#apptList');
    var endpoint = (listBox && listBox.getAttribute('data-endpoint')) || '/api/appointments';

    /* keep the date picker from offering the past */
    if (dateInput && dateInput.min && !dateInput.value) dateInput.value = dateInput.min;

    /* department -> physician options, fetched from the API */
    if (deptSelect && doctorSelect) {
      var selectedDoctor = doctorSelect.value;
      deptSelect.addEventListener('change', function () {
        var dept = deptSelect.value;
        doctorSelect.innerHTML = '<option value="">Any available physician</option>';
        if (!dept) {
          // no department chosen: offer everyone
          restoreAllDoctors();
          return;
        }
        fetch('/api/doctors?dept=' + encodeURIComponent(dept), { headers: { Accept: 'application/json' } })
          .then(function (r) { return r.json(); })
          .then(function (data) {
            doctorSelect.innerHTML = '<option value="">Any available physician</option>';
            (data.doctors || []).forEach(function (d) {
              var opt = el('option', null, d.name + ' — ' + d.role);
              opt.value = d.name;
              doctorSelect.appendChild(opt);
            });
            doctorSelect.value = selectedDoctor && Array.prototype.some.call(doctorSelect.options, function (o) { return o.value === selectedDoctor; })
              ? selectedDoctor
              : '';
          })
          .catch(function () { /* keep whatever is in the list */ });
      });

      function restoreAllDoctors() {
        fetch('/api/doctors', { headers: { Accept: 'application/json' } })
          .then(function (r) { return r.json(); })
          .then(function (data) {
            doctorSelect.innerHTML = '<option value="">Any available physician</option>';
            (data.doctors || []).forEach(function (d) {
              var opt = el('option', null, d.name + ' — ' + d.role);
              opt.value = d.name;
              doctorSelect.appendChild(opt);
            });
          })
          .catch(function () {});
      }
    }

    /* submit: validate locally, then POST as JSON */
    bookForm.addEventListener('submit', function (event) {
      event.preventDefault();
      var fields = ['name', 'phone', 'email', 'dept', 'doctor', 'date', 'time'];
      var map = { name: 'ptName', phone: 'ptPhone', email: 'ptEmail', dept: 'ptDept', doctor: 'ptDoctor', date: 'ptDate', time: 'ptTime' };
      clearErrors(['name', 'phone', 'email', 'dept', 'doctor', 'date', 'time']);

      var payload = {
        name: $('#ptName').value.trim(),
        phone: $('#ptPhone').value.trim(),
        email: $('#ptEmail').value.trim(),
        patient: $('#ptPatient').value,
        dept: deptSelect.value,
        doctor: doctorSelect.value,
        date: dateInput.value,
        time: $('#ptTime').value,
        reason: $('#ptReason').value.trim()
      };

      var errors = {};
      if (payload.name.length < 3) errors.name = 'Please enter your full name.';
      if (digits(payload.phone).length !== 10) errors.phone = 'Enter a valid 10-digit phone number, e.g. (512) 555-0142.';
      if (payload.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(payload.email)) errors.email = 'That email address looks incomplete.';
      if (!payload.dept) errors.dept = 'Choose a department.';
      if (!payload.date) errors.date = 'Choose a preferred date.';
      else if (dateInput.min && payload.date < dateInput.min) errors.date = 'Please choose today or a future date.';
      if (!payload.time) errors.time = 'Choose a preferred time.';

      if (Object.keys(errors).length) {
        Object.keys(errors).forEach(function (key) { fieldError(map[key], errors[key]); });
        var first = bookForm.querySelector('.invalid');
        if (first) first.focus();
        toast('Please check the highlighted fields.');
        return;
      }

      var submit = $('#bookSubmit');
      submit.disabled = true;
      submit.textContent = 'Sending…';

      postJSON('/api/appointments', payload)
        .then(function (result) {
          if (result.status === 201 && result.body.ok) {
            showSuccess(result.body.appointment);
            loadAppointments();
            toast('Appointment request saved.');
            return;
          }
          var fieldErrors = (result.body && result.body.errors) || {};
          Object.keys(fieldErrors).forEach(function (key) {
            fieldError(map[key] || key, fieldErrors[key]);
          });
          toast((result.body && result.body.message) || 'Please check the highlighted fields.');
        })
        .catch(function () {
          toast('Network problem — please try again, or call reception.');
        })
        .then(function () {
          submit.disabled = false;
          submit.textContent = 'Request appointment';
        });
    });

    function showSuccess(appointment) {
      var wrap = $('#successWrap');
      var formWrap = $('#formWrap');
      if (!wrap || !formWrap) return;

      wrap.innerHTML = '';
      var card = el('div', 'success');
      card.id = 'booked';

      var badge = el('div', 'badge');
      badge.setAttribute('aria-hidden', 'true');
      badge.innerHTML = '<svg width="30" height="30" viewBox="0 0 24 24" fill="none"><path d="M4 12.5l5 5L20 6.5" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      card.appendChild(badge);

      card.appendChild(el('h3', null, 'Request received'));
      var intro = el('p', null, 'Thank you, ' + String(appointment.name || '').split(' ')[0] + '. Our front desk will call you to confirm.');
      intro.style.fontSize = '.92rem';
      card.appendChild(intro);

      var summary = el('div', 'summary');
      [
        ['Reference', appointment.ref],
        ['Department', appointment.deptLabel],
        ['Doctor', appointment.doctor],
        ['Date', appointment.dateLabel || appointment.date],
        ['Time', appointment.time],
        ['Phone', appointment.phone]
      ].forEach(function (row) {
        var line = el('div');
        line.appendChild(el('span', null, row[0]));
        line.appendChild(el('b', null, row[1]));
        summary.appendChild(line);
      });
      card.appendChild(summary);

      var again = el('button', 'btn btn-ghost btn-block', 'Book another appointment');
      again.type = 'button';
      again.addEventListener('click', function () {
        wrap.hidden = true;
        formWrap.hidden = false;
        bookForm.reset();
        if (dateInput.min) dateInput.value = dateInput.min;
        clearErrors(['name', 'phone', 'email', 'dept', 'doctor', 'date', 'time']);
        $('#ptName').focus();
      });
      card.appendChild(again);

      wrap.appendChild(card);
      wrap.hidden = false;
      formWrap.hidden = true;
      wrap.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }

    /* saved requests */
    function loadAppointments() {
      if (!listBox) return;
      fetch(endpoint, { headers: { Accept: 'application/json' } })
        .then(function (r) { return r.json(); })
        .then(function (data) {
          var rows = (data && data.appointments) || [];
          var count = $('#apptCount');
          if (count) count.textContent = String(rows.length);
          listBox.innerHTML = '';

          if (!rows.length) {
            listBox.appendChild(el('p', 'empty', 'No appointment requests yet. Book one and it will appear here.'));
            return;
          }

          rows.forEach(function (item) {
            var wrap = el('div', 'appt-item');

            var main = el('div', 'appt-main');
            main.appendChild(el('b', null, item.deptLabel));
            main.appendChild(el('div', 'ref', item.ref));
            main.appendChild(el('div', 'appt-sub', item.dateLabel + ' at ' + item.time + ' · ' + item.doctor));
            wrap.appendChild(main);

            var btn = el('button', null, 'Cancel');
            btn.type = 'button';
            btn.setAttribute('data-cancel', item.ref);
            btn.addEventListener('click', function () {
              btn.disabled = true;
              fetch(endpoint + '/' + encodeURIComponent(item.ref), { method: 'DELETE', headers: { Accept: 'application/json' } })
                .then(function (r) { return r.json().catch(function () { return {}; }); })
                .then(function (res) {
                  if (res.ok) {
                    toast('Request ' + item.ref + ' cancelled.');
                    loadAppointments();
                  } else {
                    btn.disabled = false;
                    toast(res.message || 'Could not cancel that request.');
                  }
                })
                .catch(function () {
                  btn.disabled = false;
                  toast('Network problem — please try again.');
                });
            });
            wrap.appendChild(btn);
            listBox.appendChild(wrap);
          });
        })
        .catch(function () {
          if (listBox) listBox.innerHTML = '';
          if (listBox) listBox.appendChild(el('p', 'empty', 'Could not load your requests right now.'));
        });
    }

    loadAppointments();
  }

  /* ================= contact page ================= */
  var contactForm = $('#contactForm');
  if (contactForm) {
    var map = { cName: 'cName', cEmail: 'cEmail', cMsg: 'cMsg' };

    contactForm.addEventListener('submit', function (event) {
      event.preventDefault();
      var payload = {
        name: $('#cName').value.trim(),
        email: $('#cEmail').value.trim(),
        subject: $('#cSubject').value,
        message: $('#cMsg').value.trim()
      };
      clearErrors(Object.keys(map));

      var errors = {};
      if (payload.name.length < 2) errors.cName = 'Please tell us your name.';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(payload.email)) errors.cEmail = 'Enter a valid email address.';
      if (payload.message.length < 10) errors.cMsg = 'Please add a little more detail (10+ characters).';
      if (Object.keys(errors).length) {
        Object.keys(errors).forEach(function (key) { fieldError(key, errors[key]); });
        var firstInvalid = contactForm.querySelector('.invalid');
        if (firstInvalid) firstInvalid.focus();
        return;
      }

      var submit = $('#contactSubmit');
      submit.disabled = true;
      submit.textContent = 'Sending…';

      postJSON('/api/contact', payload)
        .then(function (result) {
          if (result.status === 201 && result.body.ok) {
            contactForm.reset();
            var alert = el('div', 'alert alert-ok');
            alert.setAttribute('role', 'status');
            alert.innerHTML = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 12.5l5 5L20 6.5" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
            alert.appendChild(el('span', null, 'Thank you — your message was received. We usually reply within one business day.'));
            contactForm.parentNode.insertBefore(alert, contactForm);
            toast('Message sent.');
            return;
          }
          var fieldErrors = (result.body && result.body.errors) || {};
          Object.keys(fieldErrors).forEach(function (key) { fieldError(key, fieldErrors[key]); });
          toast((result.body && result.body.message) || 'Please check the highlighted fields.');
        })
        .catch(function () { toast('Network problem — please try again.'); })
        .then(function () {
          submit.disabled = false;
          submit.textContent = 'Send message';
        });
    });
  }

  if (page === '/appointments' && location.search.indexOf('booked=') > -1) {
    var booked = $('#booked');
    if (booked) booked.scrollIntoView({ block: 'center' });
  }
})();
