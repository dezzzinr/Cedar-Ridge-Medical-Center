/* SmartSupp's account key is injected from server configuration, never hard-coded. */
(function () {
  'use strict';

  var currentScript = document.currentScript;
  var key = currentScript && currentScript.getAttribute('data-smartsupp-key');
  if (!key || !/^[a-zA-Z0-9_-]+$/.test(key)) return;

  window._smartsupp = window._smartsupp || {};
  window._smartsupp.key = key;

  if (window.smartsupp) return;
  var queue = function () { queue._.push(arguments); };
  queue._ = [];
  window.smartsupp = queue;

  var loader = document.createElement('script');
  loader.type = 'text/javascript';
  loader.charset = 'utf-8';
  loader.async = true;
  loader.src = 'https://www.smartsuppchat.com/loader.js?';
  var firstScript = document.getElementsByTagName('script')[0];
  firstScript.parentNode.insertBefore(loader, firstScript);
})();
