/**
 * Builds the DOM-filling IIFE script that the extension injects into the page.
 * Receives AI-resolved fill mappings [{selector, name, id, value}] —
 * no static key matching here; Mistral already decided the values.
 */

function buildAutoFillScript(mappings, resumeProfile, meta) {
    const safeMappings = Array.isArray(mappings) ? mappings : [];
    const safeMeta = meta || {};
    const safeProfile = resumeProfile || {};

    return [
        "(function () {",
        "  'use strict';",
        `  var mappings = ${JSON.stringify(safeMappings)};`,
        `  var meta     = ${JSON.stringify(safeMeta)};`,
        `  var profile  = ${JSON.stringify(safeProfile)};`,
        "",
        "  function findEl(entry) {",
        "    var el = null;",
        "    if (entry.selector) {",
        "      try { el = document.querySelector(entry.selector); } catch (e) {}",
        "    }",
        "    if (!el && entry.id) {",
        "      el = document.getElementById(entry.id);",
        "    }",
        "    if (!el && entry.name) {",
        "      try {",
        "        el = document.querySelector('[name=\"' + entry.name.replace(/\"/g, '\\\\\"') + '\"]');",
        "      } catch (e) {}",
        "    }",
        "    return el;",
        "  }",
        "",
        "  function assignValue(el, value) {",
        "    var tag  = (el.tagName  || '').toLowerCase();",
        "    var type = (el.type     || '').toLowerCase();",
        "    var str  = String(value);",
        "",
        "    if (tag === 'select') {",
        "      var opts = Array.from(el.options || []);",
        "      var match = opts.find(function (o) {",
        "        return o.value.toLowerCase() === str.toLowerCase();",
        "      }) || opts.find(function (o) {",
        "        return o.textContent.trim().toLowerCase() === str.toLowerCase();",
        "      });",
        "      if (match) el.value = match.value;",
        "    } else if (type === 'checkbox') {",
        "      el.checked = ['true', '1', 'yes', 'on'].indexOf(str.toLowerCase()) !== -1;",
        "    } else if (type === 'radio') {",
        "      var nameEsc = (el.name || '').replace(/\"/g, '\\\\\"');",
        "      Array.from(document.querySelectorAll('[name=\"' + nameEsc + '\"]')).forEach(function (r) {",
        "        if (r.value.toLowerCase() === str.toLowerCase()) r.checked = true;",
        "      });",
        "    } else {",
        "      el.value = str;",
        "    }",
        "",
        "    el.dispatchEvent(new Event('input',  { bubbles: true }));",
        "    el.dispatchEvent(new Event('change', { bubbles: true }));",
        "  }",
        "",
        "  var filled = 0;",
        "  mappings.forEach(function (entry) {",
        "    if (!entry || entry.value === undefined || entry.value === null || entry.value === '') return;",
        "    var el = findEl(entry);",
        "    if (!el) return;",
        "    assignValue(el, entry.value);",
        "    filled += 1;",
        "  });",
        "",
        "  window.__AUTO_FILL_PLAN__         = meta;",
        "  window.__AUTO_FILL_PROFILE__      = profile;",
        "  window.__AUTO_FILL_MAPPINGS__     = mappings;",
        "  window.__AUTO_FILL_FILLED_COUNT__ = filled;",
        "",
        "  console.log('[Auto-Fill] Filled ' + filled + ' of ' + mappings.length + ' fields');",
        "  if (mappings.length) console.log('[Auto-Fill][Mappings]', mappings);",
        "  if (!meta.isVacationPage) console.warn('[Auto-Fill] Page not detected as a vacation page — no fields filled.');",
        "})();",
    ].join("\n");
}

module.exports = {
    buildAutoFillScript,
};
