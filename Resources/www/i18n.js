// JEIL 오피스 다국어 표시
// 화면 글자(한국어 원문)를 고른 언어로 바꿔 보여 줍니다. 사용자가 만든 문서 내용은 바꾸지 않습니다.
// 사전: i18n/<언어>.js (window.JEIL_I18N_DICT = {"한국어 원문": "번역", ...}), 원문의 {} 는 바뀌는 값 자리입니다.
(function () {
  'use strict';
  var LANGS = [
    ['ko', '한국어'], ['en', 'English'], ['ja', '日本語'], ['zh-CN', '简体中文'], ['zh-TW', '繁體中文'],
    ['es', 'Español'], ['fr', 'Français'], ['de', 'Deutsch'], ['pt', 'Português'], ['ru', 'Русский'],
    ['it', 'Italiano'], ['vi', 'Tiếng Việt'], ['th', 'ไทย'], ['id', 'Bahasa Indonesia'], ['ar', 'العربية'],
    ['hi', 'हिन्दी'], ['tr', 'Türkçe']
  ];
  var CODES = LANGS.map(function (l) { return l[0]; });
  var KEY = 'jeil-lang';

  function fromLocale(tag) {
    tag = String(tag || '').toLowerCase();
    if (!tag) return null;
    if (/^zh[-_](tw|hk|mo|hant)/.test(tag)) return 'zh-TW';
    if (/^zh/.test(tag)) return 'zh-CN';
    var base = tag.split(/[-_]/)[0];
    return CODES.indexOf(base) >= 0 ? base : null;
  }
  function deviceLang() {
    var list = [];
    try { list = (navigator.languages && navigator.languages.length) ? navigator.languages : [navigator.language]; } catch (e) {}
    for (var i = 0; i < list.length; i++) { var c = fromLocale(list[i]); if (c) return c; }
    return 'en';
  }
  function saved() { try { return localStorage.getItem(KEY) || 'auto'; } catch (e) { return 'auto'; } }
  var choice = saved();
  var lang = choice !== 'auto' && CODES.indexOf(choice) >= 0 ? choice : deviceLang();

  var HANGUL = /[가-힣]/;
  var exact = null, templates = [], frags = [];
  var api = {
    langs: LANGS, lang: lang, choice: choice,
    locale: lang === 'ko' ? 'ko-KR' : lang,
    t: function (s) { return s; },
    setLang: setLang, openPicker: openPicker, name: nameOf
  };
  window.JeilI18n = api;
  document.documentElement.lang = lang;

  if (lang !== 'ko') {
    // 사전은 화면을 그리기 전에 읽어야 하므로 같은 자리에서 바로 불러옵니다.
    document.write('<script src="./i18n/' + lang + '.js"><\/script>');
  }

  function nameOf(code) { for (var i = 0; i < LANGS.length; i++) if (LANGS[i][0] === code) return LANGS[i][1]; return code; }

  function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function build(dict) {
    exact = new Map();
    Object.keys(dict).forEach(function (k) {
      var v = dict[k];
      if (typeof v !== 'string' || !v) return;
      if (k.indexOf('{}') >= 0) {
        var parts = k.split('{}');
        var re = new RegExp('^' + parts.map(esc).join('([\\s\\S]+?)') + '$');
        templates.push({ re: re, out: v, len: k.length - (parts.length - 1) * 2 });
        // "{}전체 문서"처럼 앞·뒤 자리에 아이콘이 오는 문구는 글자만 따로 놓여도 알아보게 합니다.
        if (parts.length === 2) {
          var vv = v.replace(/\{0?\}/, '\u0000');
          if (!parts[0] && vv.charAt(0) === '\u0000' && parts[1].trim() && !(parts[1].trim() in dict)) exact.set(parts[1].trim(), vv.slice(1).trim());
          if (!parts[1] && vv.charAt(vv.length - 1) === '\u0000' && parts[0].trim() && !(parts[0].trim() in dict)) exact.set(parts[0].trim(), vv.slice(0, -1).trim());
        }
      } else {
        exact.set(k, v);
        var h = (k.match(/[가-힣]/g) || []).length;
        if (h >= 4) frags.push([k, v]);
      }
    });
    templates.sort(function (a, b) { return b.len - a.len; });
    frags.sort(function (a, b) { return b[0].length - a[0].length; });
  }
  function fill(out, args) {
    var n = 0;
    return out.replace(/\{(\d*)\}/g, function (_, d) { var i = d === '' ? n++ : +d; return args[i] != null ? args[i] : ''; });
  }
  function core(s, depth) {
    var v = exact.get(s);
    if (v != null) return v;
    for (var i = 0; i < templates.length; i++) {
      var m = templates[i].re.exec(s);
      if (m) {
        var args = m.slice(1).map(function (a) { return depth < 2 && HANGUL.test(a) ? tr(a, depth + 1) : a; });
        return fill(templates[i].out, args);
      }
    }
    if (depth > 0) return null;
    // 원문 조각을 이어 만든 문장: 아는 조각만 바꿉니다.
    var out = s, hit = false;
    for (var j = 0; j < frags.length && HANGUL.test(out); j++) {
      if (out.indexOf(frags[j][0]) >= 0) { out = out.split(frags[j][0]).join(frags[j][1]); hit = true; }
    }
    return hit ? out : null;
  }
  function tr(s, depth) {
    if (!exact || typeof s !== 'string' || !HANGUL.test(s)) return s;
    var m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
    var r = core(m[2].replace(/\s+/g, ' '), depth || 0);
    return r == null ? s : m[1] + r + m[3];
  }

  // 사용자 문서·파일 이름처럼 바꾸면 안 되는 곳
  var SKIP = '[data-i18n-skip],[contenteditable="true"],textarea,script,style,.paper,.text-editor,.slide-stage,.slide-canvas,.slide-list .thumb,.pdf-pages,.pdf-thumbs,.sheet-grid,.document-scaled,.file-name strong,.doc-card strong,.doc-name,.jeil-stamp,.pv-fit,.pv-next,.pv-notes,.pv-grid-list,.aud-stage';
  // 문서 내용 영역(안의 글자·속성 모두 그대로 둠)
  var CONTENT = '[data-i18n-skip],.paper,.slide-stage,.slide-canvas,.slide-list .thumb,.pdf-pages,.sheet-grid,.document-scaled,.jeil-stamp,.pv-fit,.pv-next,.pv-notes,.pv-grid-list,.aud-stage';
  var ATTRS = ['title', 'placeholder', 'aria-label', 'alt'];
  function skipped(el) { return !!(el && el.closest && el.closest(SKIP)); }
  function attrSkipped(el) { return !!(el && el.closest && el.closest(CONTENT)); }
  function textNode(n) {
    var v = n.nodeValue;
    if (!v || !HANGUL.test(v)) return;
    var o = tr(v);
    if (o !== v) n.nodeValue = o;
  }
  function attrs(el) {
    for (var i = 0; i < ATTRS.length; i++) {
      var a = el.getAttribute(ATTRS[i]);
      if (a && HANGUL.test(a)) { var o = tr(a); if (o !== a) el.setAttribute(ATTRS[i], o); }
    }
  }
  function walk(root) {
    if (root.nodeType === 3) { if (!skipped(root.parentElement)) textNode(root); return; }
    if (root.nodeType !== 1 && root.nodeType !== 11) return;
    if (root.nodeType === 1) {
      if (skipped(root)) { if (!attrSkipped(root)) attrs(root); return; }
      attrs(root);
    }
    var w = document.createTreeWalker(root, 5, {
      acceptNode: function (n) {
        if (n.nodeType === 1 && n.matches(SKIP)) { if (!n.matches(CONTENT)) attrs(n); return 2; }
        return 1;
      }
    });
    var n;
    while ((n = w.nextNode())) { if (n.nodeType === 3) textNode(n); else attrs(n); }
  }
  function start() {
    var dict = window.JEIL_I18N_DICT;
    if (lang === 'ko' || !dict) return;
    build(dict);
    api.t = function (s) { return tr(s); };
    document.title = tr(document.title);
    walk(document.body);
    new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        var m = muts[i];
        if (m.type === 'childList') { for (var j = 0; j < m.addedNodes.length; j++) walk(m.addedNodes[j]); }
        else if (m.type === 'characterData') { if (!skipped(m.target.parentElement)) textNode(m.target); }
        else if (m.type === 'attributes' && !attrSkipped(m.target)) attrs(m.target);
      }
    }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    new MutationObserver(function () { var t = tr(document.title); if (t !== document.title) document.title = t; })
      .observe(document.querySelector('title') || document.head, { childList: true, subtree: true, characterData: true });
  }
  // 사전 파일은 document.write 로 바로 뒤에 실행되므로, 본문이 준비되면 시작합니다.
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  // 사전이 늦게 오는 경우(웹 캐시 등)를 위해 한 번 더 확인합니다.
  if (lang !== 'ko') {
    document.addEventListener('DOMContentLoaded', function () {
      if (!exact) setTimeout(function () { if (!exact) start(); }, 300);
    });
  }

  function setLang(code) {
    try { localStorage.setItem(KEY, code); } catch (e) {}
    try { window.JeilDesktop && window.JeilDesktop.setLang && window.JeilDesktop.setLang(code === 'auto' ? deviceLang() : code); } catch (e) {}
    try { window.JeilNative && window.JeilNative.setLang && window.JeilNative.setLang(code); } catch (e) {}
    location.reload();
  }
  function openPicker() {
    var old = document.getElementById('jeilLangPicker');
    if (old) old.remove();
    var d = document.createElement('dialog');
    d.id = 'jeilLangPicker'; d.className = 'lang-picker'; d.setAttribute('data-i18n-skip', '');
    var auto = 'Auto · ' + nameOf(deviceLang());
    var html = '<h2>🌐 Language · 언어</h2><div class="lang-list">' +
      '<button data-lang="auto" class="' + (choice === 'auto' ? 'on' : '') + '">' + auto + '</button>' +
      LANGS.map(function (l) { return '<button data-lang="' + l[0] + '" class="' + (choice === l[0] ? 'on' : '') + '" lang="' + l[0] + '">' + l[1] + '</button>'; }).join('') +
      '</div><div class="dialog-actions"><button class="secondary" data-close>✕</button></div>';
    d.innerHTML = html;
    d.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) { if (e.target === d) d.close(); return; }
      if (b.hasAttribute('data-close')) { d.close(); return; }
      var code = b.getAttribute('data-lang');
      if (code && code !== choice) setLang(code); else d.close();
    });
    d.addEventListener('close', function () { d.remove(); });
    document.body.appendChild(d);
    d.showModal();
  }
  // 처음 쓰는 언어 표시(앱이 시작될 때 기기 언어와 함께 알려 줌)
  try { window.JeilDesktop && window.JeilDesktop.setLang && window.JeilDesktop.setLang(lang); } catch (e) {}
})();
