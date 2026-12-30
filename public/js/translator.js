/* On-device page translation using the browser Translator API. */
(function () {
  'use strict';

  var root = document.documentElement;
  var controls = Array.prototype.slice.call(document.querySelectorAll('[data-translator-ui]'));
  if (!controls.length) return;

  var originalTargets = null;
  var working = false;
  var currentLanguage = 'en';
  var languageStorageKey = 'cedar-ridge-language';
  var allowedLanguages = ['en', 'es', 'de', 'fr', 'zh', 'ru', 'ar', 'pt'];
  var preferredLanguage = 'en';
  try {
    var savedLanguage = window.localStorage.getItem(languageStorageKey);
    if (allowedLanguages.indexOf(savedLanguage) !== -1) preferredLanguage = savedLanguage;
  } catch (_) {}
  var skipSelector = 'script,style,noscript,code,pre,[translate="no"],[data-no-translate],[data-translator-ui]';

  function parts(control) {
    return {
      toggle: control.querySelector('[data-translate-toggle]'),
      popover: control.querySelector('[data-translate-popover]'),
      status: control.querySelector('[data-translate-status]'),
      message: control.querySelector('[data-translate-message]')
    };
  }

  function setStatus(message) {
    controls.forEach(function (control) {
      var item = parts(control);
      if (item.status) item.status.textContent = message;
    });
  }

  function setMessage(message) {
    controls.forEach(function (control) {
      var item = parts(control);
      if (item.message) item.message.textContent = message || '';
    });
  }

  function setSelected(language) {
    controls.forEach(function (control) {
      Array.prototype.forEach.call(control.querySelectorAll('[data-translate-language]'), function (button) {
        var active = button.getAttribute('data-translate-language') === language;
        button.classList.toggle('selected', active);
        button.setAttribute('aria-pressed', String(active));
      });
    });
  }

  function setBusy(busy) {
    controls.forEach(function (control) {
      Array.prototype.forEach.call(control.querySelectorAll('[data-translate-language]'), function (button) {
        button.disabled = busy;
      });
      var item = parts(control);
      if (item.toggle) item.toggle.disabled = busy;
    });
  }

  function closeMenus() {
    controls.forEach(function (control) {
      var item = parts(control);
      if (item.popover) item.popover.hidden = true;
      if (item.toggle) item.toggle.setAttribute('aria-expanded', 'false');
    });
  }

  function getTargets() {
    var targets = [{ type: 'title', original: document.title }];
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    var node;
    while ((node = walker.nextNode())) {
      var value = node.nodeValue || '';
      var parent = node.parentElement;
      if (!parent || !value.trim() || parent.closest(skipSelector)) continue;
      targets.push({ type: 'text', node: node, original: value });
    }

    var elements = document.body.querySelectorAll('[placeholder],[title],[aria-label],[alt]');
    Array.prototype.forEach.call(elements, function (element) {
      if (element.closest(skipSelector)) return;
      ['placeholder', 'title', 'aria-label', 'alt'].forEach(function (name) {
        var value = element.getAttribute(name);
        if (value && value.trim()) targets.push({ type: 'attribute', element: element, name: name, original: value });
      });
    });
    var description = document.querySelector('meta[name="description"]');
    if (description && description.content) targets.push({ type: 'attribute', element: description, name: 'content', original: description.content });
    return targets;
  }

  function splitLongText(text, maxLength) {
    var chunks = [];
    var rest = text;
    while (rest.length > maxLength) {
      var cut = rest.lastIndexOf(' ', maxLength);
      if (cut < maxLength * 0.55) cut = maxLength;
      chunks.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    if (rest) chunks.push(rest);
    return chunks;
  }

  async function translateText(translator, value) {
    var match = value.match(/^(\s*)([\s\S]*?)(\s*)$/);
    var leading = match ? match[1] : '';
    var content = match ? match[2] : value;
    var trailing = match ? match[3] : '';
    if (!content) return value;
    var chunks = splitLongText(content, 700);
    var translated = [];
    for (var i = 0; i < chunks.length; i += 1) translated.push(await translator.translate(chunks[i]));
    return leading + translated.join('') + trailing;
  }

  function applyTargets(targets, values) {
    targets.forEach(function (item, index) {
      if (item.type === 'title') document.title = values[index];
      else if (item.type === 'text') item.node.nodeValue = values[index];
      else item.element.setAttribute(item.name, values[index]);
    });
  }

  async function translatePage(targetLanguage, control, automatic) {
    if (working || targetLanguage === currentLanguage) {
      if (!working) closeMenus();
      return;
    }
    if (targetLanguage === 'en') {
      showOriginal();
      closeMenus();
      return;
    }
    if (!('Translator' in window)) {
      setMessage('On-device translation is not available in this browser.');
      if (automatic) {
        var unavailableParts = parts(control);
        if (unavailableParts.popover) unavailableParts.popover.hidden = false;
        if (unavailableParts.toggle) unavailableParts.toggle.setAttribute('aria-expanded', 'true');
      }
      return;
    }

    working = true;
    setBusy(true);
    setMessage('');
    setStatus('Translating…');
    setSelected(targetLanguage);
    var itemParts = parts(control);
    if (itemParts.popover) itemParts.popover.hidden = false;
    if (itemParts.toggle) itemParts.toggle.setAttribute('aria-expanded', 'true');

    try {
      var options = { sourceLanguage: 'en', targetLanguage: targetLanguage };
      var availability = window.Translator.availability(options);
      var createPromise = window.Translator.create({
        sourceLanguage: 'en',
        targetLanguage: targetLanguage,
        monitor: function (monitor) {
          monitor.addEventListener('downloadprogress', function (event) {
            setStatus('Preparing… ' + Math.round(event.loaded * 100) + '%');
          });
        }
      });
      createPromise.catch(function () {});
      var state = await availability;
      if (state === 'unavailable') throw new Error('This language is unavailable on this device.');
      var translator = await createPromise;
      if (!originalTargets) originalTargets = getTargets();

      var translatedValues = [];
      for (var index = 0; index < originalTargets.length; index += 1) {
        translatedValues.push(await translateText(translator, originalTargets[index].original));
        if (index === 0 || (index + 1) % 20 === 0 || index + 1 === originalTargets.length) {
          setStatus('Translating… ' + (index + 1) + '/' + originalTargets.length);
        }
      }
      applyTargets(originalTargets, translatedValues);
      root.lang = targetLanguage;
      root.dir = targetLanguage === 'ar' ? 'rtl' : 'ltr';
      currentLanguage = targetLanguage;
      preferredLanguage = targetLanguage;
      setSelected(targetLanguage);
      try { window.localStorage.setItem(languageStorageKey, targetLanguage); } catch (_) {}
      setStatus('');
      closeMenus();
    } catch (error) {
      setSelected(currentLanguage);
      setStatus('');
      if (automatic) {
        setMessage(error && error.name === 'NotAllowedError' ? 'Tap this language to translate this page.' : (error && error.message ? error.message : 'Translation is unavailable right now.'));
        if (itemParts.popover) itemParts.popover.hidden = false;
        if (itemParts.toggle) itemParts.toggle.setAttribute('aria-expanded', 'true');
      } else {
        setMessage(error && error.message ? error.message : 'Translation is unavailable right now.');
      }
    } finally {
      working = false;
      setBusy(false);
    }
  }

  function showOriginal() {
    if (originalTargets) {
      var originalValues = originalTargets.map(function (item) { return item.original; });
      applyTargets(originalTargets, originalValues);
    }
    root.lang = 'en';
    root.dir = 'ltr';
    currentLanguage = 'en';
    preferredLanguage = 'en';
    setSelected('en');
    try { window.localStorage.setItem(languageStorageKey, 'en'); } catch (_) {}
    setStatus('');
    setMessage('');
  }

  controls.forEach(function (control) {
    var item = parts(control);
    if (item.toggle) {
      item.toggle.addEventListener('click', function () {
        var open = item.popover && item.popover.hidden;
        closeMenus();
        if (open) {
          item.popover.hidden = false;
          item.toggle.setAttribute('aria-expanded', 'true');
        }
      });
    }
    Array.prototype.forEach.call(control.querySelectorAll('[data-translate-language]'), function (button) {
      button.addEventListener('click', function () {
        void translatePage(button.getAttribute('data-translate-language'), control);
      });
    });
  });

  document.addEventListener('click', function (event) {
    if (!event.target.closest('[data-translator-ui]')) closeMenus();
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') closeMenus();
  });

  setSelected(preferredLanguage);
  if (preferredLanguage !== 'en') {
    window.setTimeout(function () { void translatePage(preferredLanguage, controls[0], true); }, 0);
  }
})();
