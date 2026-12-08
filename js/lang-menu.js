/* ================================================
   漫旅中国 ManTravel — Language menu keyboard support
   Enhances the existing dropdown without changing
   the per-page language-switching logic.
   ================================================ */
(function () {
  'use strict';

  var switcher = document.getElementById('langSwitcher');
  var button = document.getElementById('langDropdownBtn');
  var list = document.getElementById('langOptions');
  if (!switcher || !button || !list) return;

  var options = Array.prototype.slice.call(list.querySelectorAll('.lang-option'));
  if (!options.length) return;

  if (!list.id) list.id = 'langOptions';
  button.setAttribute('aria-haspopup', 'listbox');
  button.setAttribute('aria-controls', list.id);

  function isOpen() {
    return switcher.classList.contains('open');
  }

  function selectedOption() {
    return options.filter(function (o) { return o.classList.contains('active'); })[0] || options[0];
  }

  function syncSelected() {
    options.forEach(function (opt) {
      opt.setAttribute('aria-selected', opt.classList.contains('active') ? 'true' : 'false');
    });
  }

  function focusOption(opt) {
    options.forEach(function (o) { o.tabIndex = -1; });
    opt.tabIndex = 0;
    opt.focus();
  }

  function closeMenu() {
    switcher.classList.remove('open');
    button.setAttribute('aria-expanded', 'false');
    options.forEach(function (o) { o.tabIndex = -1; });
    syncSelected();
  }

  // Keep aria-selected in sync when the page code changes the active option.
  options.forEach(function (opt) {
    new MutationObserver(syncSelected).observe(opt, {
      attributes: true,
      attributeFilter: ['class']
    });
  });
  syncSelected();

  // Keep the button's expanded state in sync when page code toggles .open.
  new MutationObserver(function () {
    var open = isOpen();
    button.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
      selectedOption().tabIndex = 0;
    } else {
      options.forEach(function (o) { o.tabIndex = -1; });
    }
    syncSelected();
  }).observe(switcher, { attributes: true, attributeFilter: ['class'] });

  button.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen()) button.click();
      focusOption(selectedOption());
    } else if (e.key === 'Escape' && isOpen()) {
      e.preventDefault();
      closeMenu();
      button.focus();
    }
  });

  list.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeMenu();
      button.focus();
      return;
    }
    if (e.key === 'Tab') {
      closeMenu();
      return;
    }
    if (!isOpen()) return;

    var current = options.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      var dir = e.key === 'ArrowDown' ? 1 : -1;
      focusOption(options[(current + dir + options.length) % options.length]);
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      focusOption(e.key === 'Home' ? options[0] : options[options.length - 1]);
    } else if ((e.key === 'Enter' || e.key === ' ') && current !== -1) {
      e.preventDefault();
      options[current].click();
      closeMenu();
      button.focus();
    }
  });

  // After a click (mouse or keyboard), close and return focus to the trigger.
  options.forEach(function (opt) {
    opt.addEventListener('click', function () {
      setTimeout(function () {
        closeMenu();
        button.focus();
      }, 0);
    });
  });
})();
