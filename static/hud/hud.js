/* LeelaMaps HUD open/close stack. Same path for scrim, X, Escape, Android back. */
(function (w) {
  function llBootClose() {
    ['feedbackOverlay', 'archiveOverlay', 'historyOverlay', 'dpOverlay',
     'notifSettingsOverlay', 'groupsPanelOverlay'].forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      el.classList.remove('ll-open');
      el.style.display = 'none';
    });
    var fb = document.getElementById('feedbackSheet');
    if (fb) fb.classList.remove('fb-open');
    var ns = document.getElementById('notifSettingsPanel');
    if (ns) ns.style.right = '-420px';
    var gp = document.getElementById('groupsPanel');
    if (gp) gp.style.right = '-420px';
    var ml = document.getElementById('meetLocalsPanel');
    if (ml) ml.style.right = '-420px';
    var hp = document.getElementById('historyPanel');
    if (hp) hp.classList.remove('hp-open', 'll-open');
    var ar = document.getElementById('archiveSheet');
    if (ar) { ar.classList.remove('ll-open'); ar.style.display = 'none'; }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', llBootClose);
  } else {
    llBootClose();
  }

  var stack = [];

  function el(id) {
    return typeof id === "string" ? document.getElementById(id) : id;
  }

  function isOpen(node) {
    return !!(node && node.classList && node.classList.contains("ll-open"));
  }

  w.llOpenSheet = function (id) {
    var node = el(id);
    if (!node) return;
    node.classList.add("ll-open");
    var scrim = node.previousElementSibling;
    if (scrim && scrim.classList.contains("ll-scrim")) scrim.classList.add("ll-open");
    if (stack.indexOf(node) === -1) stack.push(node);
    llSweepCloseMarks(node);
  };

  w.llCloseSheet = function (id) {
    var node = el(id);
    if (!node) return;
    node.classList.remove("ll-open");
    var scrim = node.previousElementSibling;
    if (scrim && scrim.classList.contains("ll-scrim")) scrim.classList.remove("ll-open");
    stack = stack.filter(function (n) { return n !== node; });
  };

  // The panels that sit over the map without a <dialog> of their own: [id,
  // open class, close function]. One list, two readers: back closes the first
  // one up (llCloseTop), and the map card steps aside while any is up
  // (llPanelUp, static/map-card.js) — so they cannot disagree about what
  // counts as a panel. Studio and Map View are closed by llCloseTop before
  // the card is asked; they are listed here for the card's sake.
  var PANELS = [
    ["hudStudio", "ll-open", "llCloseStudio"],
    ["mapViewPanel", "mvp-open", "toggleMapViewPanel"],
    ["historyPanel", "hp-open", "_closeHistoryPanel"],
    // The archive opens with ll-open, never "open" — under the old name back
    // skipped it and closed whatever lay beneath.
    ["archiveSheet", "ll-open", "_closeArchivePanel"],
    ["dpPanel", "dp-open", "_closeDayPlanner"],
    ["feedbackSheet", "fb-open", "closeFeedbackSheet"],
    ["notifDrawer", "nd-open", null],
    ["filterPanel", "open", "toggleFilterPanel"],
    ["qsEditPanel", "qsep-open", "_closeQSEditPanel"],
    // No scrim (it closes on an outside click caught at the document), so
    // the sweep cannot find it, and the shell's own step 5c runs too late:
    // a map popup underneath was taken first. Named here, it goes first.
    ["qsLayerPicker", "open", null],
  ];
  // Slide-ins: up when parked at right:0 or carrying "open".
  var SLIDERS = ["groupsPanel", "notifSettingsPanel", "meetLocalsPanel", "cartPanel", "leelayPanel"];
  // The id of the first panel up, or null.
  w.llPanelUp = function () {
    var i, node;
    for (i = 0; i < PANELS.length; i++) {
      node = document.getElementById(PANELS[i][0]);
      if (node && node.classList && node.classList.contains(PANELS[i][1])) return PANELS[i][0];
    }
    for (i = 0; i < SLIDERS.length; i++) {
      node = document.getElementById(SLIDERS[i]);
      if (node && (node.style.right === "0px" || node.classList.contains("open"))) return SLIDERS[i];
    }
    return null;
  };
  w.llPanelIds = PANELS.map(function (p) { return p[0]; }).concat(SLIDERS);

  w.llCloseTop = function () {
    if (stack.length) {
      w.llCloseSheet(stack[stack.length - 1]);
      return true;
    }
    var pv = document.getElementById("mdPhotoViewer");
    if (pv && pv.open) { pv.close(); return true; }

    var dlgs = document.querySelectorAll("dialog[open]");
    if (dlgs.length) {
      var d = dlgs[dlgs.length - 1];
      if (d.id === "messengerPanel" && w._currentConvId && w.messengerBack) {
        w.messengerBack();
        return true;
      }
      if (d.close) d.close();
      return true;
    }

    var studio = document.getElementById("hudStudio");
    if (studio && studio.classList.contains("ll-open")) {
      if (w.llCloseStudio) w.llCloseStudio();
      return true;
    }
    var mvp = document.getElementById("mapViewPanel");
    if (mvp && mvp.classList.contains("mvp-open")) {
      if (w.toggleMapViewPanel) w.toggleMapViewPanel();
      return true;
    }
    // The phone's search list (index.html, 10-27) sits over the cards: an
    // open list tucks first, then the cards close, then the tucked list goes.
    if (w._srSheetBack && w._srSheetBack(false)) return true;
    // The map card (static/map-card.js) has no scrim for the sweep below to
    // find — the map stays live around it — so it is named here. While the
    // full note is open over it, isOpen() is false and back closes the sheet.
    if (w.llMapCard && w.llMapCard.isOpen && w.llMapCard.isOpen()) {
      // An open folder closes first, then the card (back()).
      if (w.llMapCard.back) w.llMapCard.back(); else w.llMapCard.close();
      return true;
    }
    if (w._srSheetBack && w._srSheetBack(true)) return true;
    var i, id, cls, fn, node;
    for (i = 0; i < PANELS.length; i++) {
      id = PANELS[i][0]; cls = PANELS[i][1]; fn = PANELS[i][2];
      node = document.getElementById(id);
      if (node && node.classList && node.classList.contains(cls)) {
        if (fn && typeof w[fn] === "function") w[fn]();
        else node.classList.remove(cls);
        return true;
      }
    }

    for (i = 0; i < SLIDERS.length; i++) {
      node = document.getElementById(SLIDERS[i]);
      if (!node) continue;
      if (node.style.right === "0px" || node.classList.contains("open")) {
        if (SLIDERS[i] === "groupsPanel" && w.closeGroupsPanel) w.closeGroupsPanel();
        else if (SLIDERS[i] === "notifSettingsPanel" && w.closeNotifSettings) w.closeNotifSettings();
        else if (SLIDERS[i] === "meetLocalsPanel" && w.closeMeetLocalsPanel) w.closeMeetLocalsPanel();
        else if (SLIDERS[i] === "cartPanel" && w._closeCartPanel) w._closeCartPanel();
        else if (SLIDERS[i] === "leelayPanel" && w._closeLeelayPanel) w._closeLeelayPanel();
        else node.style.right = "";
        return true;
      }
    }

    var nr = document.querySelector(".nr-shell");
    if (nr && nr.offsetParent !== null) {
      if (typeof w._nrClose === "function") { w._nrClose(); return true; }
      nr.remove();
      return true;
    }

    var popup = document.querySelector(".mapboxgl-popup");
    if (popup) { popup.remove(); return true; }

    var scrims = [].slice.call(document.querySelectorAll("[onclick]")).filter(function (el) {
      var s = getComputedStyle(el);
      if (s.position !== "fixed" && s.position !== "absolute") return false;
      if (s.display === "none" || s.visibility === "hidden") return false;
      var b = el.getBoundingClientRect();
      return b.width >= innerWidth * 0.6 && b.height >= innerHeight * 0.6;
    }).sort(function (a, b) {
      return (parseInt(getComputedStyle(b).zIndex, 10) || 0) - (parseInt(getComputedStyle(a).zIndex, 10) || 0);
    });
    if (scrims.length) { scrims[0].click(); return true; }
    return false;
  };

  function llSweepCloseMarks(root) {
    root = root || document;
    if (!root.querySelectorAll) return;
    var buttons = root.querySelectorAll("button");
    var i, b, t;
    for (i = 0; i < buttons.length; i++) {
      b = buttons[i];
      if (b.querySelector(".ll-i")) continue;
      if (b.children.length) continue;
      t = (b.textContent || "").trim();
      if (t !== "\u2715" && t !== "\u00d7" && t !== "\u2716" && t !== "✕") continue;
      if (!b.getAttribute("aria-label") && !b.getAttribute("title")) {
        b.setAttribute("aria-label", "Close");
      }
      b.classList.add("ll-x");
      b.innerHTML = '<i class="ll-i ll-i-close" aria-hidden="true"></i>';
    }
  }
  w.llSweepCloseMarks = llSweepCloseMarks;
  w.llI = function (name) {
    return '<i class="ll-i ll-i-' + name + '" aria-hidden="true"></i>';
  };
  w.llPriv = function (priv, variant) {
    var icons = {
      public: 'find',
      friends_of_friends: 'share',
      friends: 'user',
      private: 'lock',
      secret: 'eye'
    };
    var labels = {
      public: 'Public',
      friends_of_friends: variant === 'short' ? 'FoF' : 'Friends of friends',
      friends: 'Friends',
      private: variant === 'you' ? 'Only you' : variant === 'me' ? 'Only Me' : 'Private',
      secret: 'Secret'
    };
    return (w.llI(icons[priv] || 'lock') || '') + ' ' + (labels[priv] || priv);
  };

  w.llSheetStack = function () { return stack.slice(); };

  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    if (w.llCloseTop()) e.preventDefault();
  });

  document.addEventListener("click", function (e) {
    if (e.target && e.target.classList && e.target.classList.contains("ll-scrim")) {
      w.llCloseTop();
    }
  });

  /* ── Custom tooltips (replace native title=) ── */
  var tipEl = null;
  var tipHide = null;
  function ensureTip() {
    if (tipEl) return tipEl;
    tipEl = document.createElement("div");
    tipEl.id = "llTip";
    document.body.appendChild(tipEl);
    return tipEl;
  }
  function hideTip() {
    if (tipEl) tipEl.classList.remove("ll-tip-on");
  }
  // A removed anchor fires no mouseout, so a tip can outlive its element —
  // e.g. clearing category-search pins left the selected marker's title
  // floating on screen. Teardown paths call this.
  w.llHideTip = hideTip;
  document.addEventListener("mouseover", function (e) {
    // Touch taps fire a synthetic mouseover: the tip would pop over the
    // neighbouring dock button and stick (no real mouseout ever comes).
    // Tooltips are a hover affordance — hover-incapable devices get none.
    if (w.matchMedia && w.matchMedia("(hover: none)").matches) return;
    var t = e.target && e.target.closest ? e.target.closest("[title], [data-ll-tip]") : null;
    if (!t || t.id === "llTip") return;
    var text = t.getAttribute("data-ll-tip") || t.getAttribute("title");
    if (!text) return;
    if (t.getAttribute("title")) {
      t.setAttribute("data-ll-tip", text);
      t.removeAttribute("title");
    }
    var box = ensureTip();
    box.textContent = text;
    var ctrl = (t.querySelector && (t.querySelector(".mvp-switch") || t.querySelector(".ll-i"))) || t;
    var r = ctrl.getBoundingClientRect();
    box.classList.add("ll-tip-on");
    function placeTip() {
      var pw = box.offsetWidth || 160, ph = box.offsetHeight || 28;
      if (w._llPeekPlace) {
        var pos = w._llPeekPlace(
          { left: r.left, top: r.top, width: r.width, height: r.height },
          pw, ph,
          { width: innerWidth, height: innerHeight, saTop: 0, saBottom: 0 },
          { beside: true, gap: 12 }
        );
        box.style.left = pos.left + "px";
        box.style.top = pos.top + "px";
        return;
      }
      var left = r.right + 12;
      if (left + pw > innerWidth - 8) left = r.left - pw - 12;
      box.style.left = Math.max(8, left) + "px";
      box.style.top = Math.max(8, r.top + (r.height - ph) / 2) + "px";
    }
    placeTip();
    requestAnimationFrame(placeTip);
    clearTimeout(tipHide);
  });
  document.addEventListener("mouseout", function (e) {
    var t = e.target && e.target.closest ? e.target.closest("[data-ll-tip]") : null;
    if (!t) return;
    tipHide = setTimeout(hideTip, 80);
  });
  // Hybrid devices (hover:none false with a touchscreen): a tap must never
  // leave a tip stranded over the chrome.
  document.addEventListener("touchstart", hideTip, { passive: true });

  /* ── HUD Studio (per-surface colour, trim, glass, font, icon set + material) ── */
  var PACKS = [
    { id: "brass", label: "Brass" },
    { id: "steel", label: "Steel" },
    { id: "copper", label: "Copper" },
    { id: "jade", label: "Jade" },
    { id: "bone", label: "Bone" }
  ];
  var ICON_SETS = [
    { id: "classic", label: "Classic (filled)" },
    { id: "relief", label: "Relief (cut)" },
    { id: "outline", label: "Outline" },
    { id: "soft", label: "Soft glow" },
    { id: "stamp", label: "Stamp" },
    { id: "bold", label: "Bold" },
    { id: "duo", label: "Duo" }
  ];
  var PIN_STYLE_OPTS = [
    { id: "circle", label: "Disc" },
    { id: "glow", label: "Glow" },
    { id: "ring", label: "Outline" },
    { id: "pin", label: "Teardrop" },
    { id: "diamond", label: "Diamond" },
    { id: "dot", label: "Dot" }
  ];
  var PIN_COLOR_OPTS = [
    { id: "profile", label: "Profile colour" },
    { id: "", label: "Auto (privacy)" },
    { id: "#ef4444", label: "Red" },
    { id: "#f97316", label: "Orange" },
    { id: "#eab308", label: "Yellow" },
    { id: "#22c55e", label: "Green" },
    { id: "#14b8a6", label: "Teal" },
    { id: "#3b82f6", label: "Blue" },
    { id: "#8b5cf6", label: "Purple" },
    { id: "#ec4899", label: "Pink" },
    { id: "#374151", label: "Dark" }
  ];
  var FONTS = [
    { id: "DM Sans", label: "DM Sans" },
    { id: "Cinzel", label: "Cinzel" },
    { id: "JetBrains Mono", label: "JetBrains Mono" },
    { id: "Georgia, serif", label: "Georgia" },
    { id: "system-ui, sans-serif", label: "System" }
  ];
  var SURFACES = [
    { id: "root", label: "Whole app" },
    { id: "docks", label: "Left & right docks" },
    { id: "sheets", label: "Sheets & drawers" },
    { id: "composer", label: "Composer" },
    { id: "dialogs", label: "Dialogs" },
    { id: "browse", label: "Browse" },
    { id: "search", label: "Advanced search" }
  ];
  var SURFACE_HOSTS = {
    docks: ["#mapFabStack", "#mapFabStackLeft", "#llFeatureBtn", "#llBar",
            "#llFeatureWheel", "#llFeatureOpts",
            "#mapFabStackTop", "#llMapMenuBtn", "#llMapMenuWheel",
            // The upper-left rail. Unnamed here it inherited only root tokens,
            // so theming one surface differently left this corner behind — and
            // per-surface icon sets never resolved on it, because that selector
            // is [data-ll-surface][data-ll-set].
            "#mapFabStackLeftTop", "#qsLayerBtn", "#qsLayerPicker", "#navCompass"],
    sheets: ["#historyPanel", "#archiveSheet", "#dpPanel", "#feedbackSheet",
             "#notifDrawer", "#mapViewPanel", "#groupsPanel", "#meetLocalsPanel",
             "#hudStudio", "#notifSettingsPanel", "#noteListPanel"],
    composer: ["#noteModal", "#statusSheet", "#fabTplMenu", "#postKindMenu"],
    dialogs: ["#gameModal", "#gameBuilderModal", "#shareToSheet", "#boostSheet",
              "#buyLoopsModal", "#csvWizard", "#evtModal", "#coverageModal",
              "#aiCreditsModal", "#editProfileModal", "#friendsModal", "#inviteModal", "#tipsModal"],
    browse: ["#fsOverlay"],
    search: ["#filterPanel", "#qsEditPanel"]
  };
  var studioSurface = "root";
  // A view preference, not a theme value — never persisted into t. The
  // Quick panel writes the exact same bg/accent/text fields Advanced does,
  // so switching tabs mid-edit never loses anything.
  var studioMode = "advanced";
  // Whether the Quick text/icon swatch has been hand-picked this Studio
  // session — untouched means "still following the background suggestion,"
  // so dragging the background keeps recomputing it; touched means the
  // person chose their own and a new background must not silently undo it.
  var hqTextTouched = false, hqIconTouched = false;

  function loadTheme() {
    try { return JSON.parse(localStorage.getItem("ll_hud_theme") || "{}"); }
    catch (e) { return {}; }
  }
  function saveTheme(t) {
    try { localStorage.setItem("ll_hud_theme", JSON.stringify(t)); } catch (e) {}
  }
  function hexToRgb(hex) {
    var h = (hex || "#fd9e02").replace("#", "");
    if (h.length === 3) h = h[0]+h[0]+h[1]+h[1]+h[2]+h[2];
    return [parseInt(h.slice(0,2),16), parseInt(h.slice(2,4),16), parseInt(h.slice(4,6),16)];
  }
  // Matches THEME_PRESETS' "paper" preset's own bg — an uncustomized visitor
  // in Light now sees Paper by construction, not a separate generic tint,
  // and it still blends smoothly toward DARK_SLATE for any darkness value
  // in between (a manually-dragged slider, Auto on a light system, etc.).
  var LIGHT_SLATE = "#fdf9e3";
  var LIGHT_PAPER = "#1a1c22";
  var LIGHT_PAPER_DIM = "#5c564c";
  var DARK_SLATE = "#0c0e14";
  var DARK_PAPER = "#ece6da";
  var DARK_PAPER_DIM = "#b4aa96";
  var DARKNESS_LIGHT = 12;
  var DARKNESS_DARK = 88;
  var DARKNESS_FLIP = 55;
  var LOOK_PRESETS = [
    { id: "auto", label: "Auto", icon: "night-auto" },
    { id: "light", label: "Light", icon: "basemap-light" },
    { id: "dark", label: "Dark", icon: "basemap-dark" }
  ];
  // ── Preset looks ─────────────────────────────────────────────────────────
  // One tap sets a whole coordinated look — accent, ground, gradient, glass,
  // trim, darkness — instead of five knobs that only read well in certain
  // combinations. Every knob still works afterwards: a preset is a starting
  // point, not a mode.
  //
  // bg2 is the gradient's far stop; null means a flat ground. The dark five
  // keep the accent light and the ground deep (contrast is the accent's job),
  // the light three invert that: a dark accent on paper, and more trim,
  // because a pale edge on a pale ground is no edge at all.
  var THEME_PRESETS = [
    { id: "foundry",  label: "Foundry",   accent: "#fd9e02", bg: "#0c0e14", bg2: null,      glass: 78, trim: 28, darkness: 88 },
    { id: "glacier",  label: "Glacier",   accent: "#7dd3fc", bg: "#0a1526", bg2: "#12304e", glass: 82, trim: 34, darkness: 88 },
    { id: "aurora",   label: "Aurora",    accent: "#6ee7b7", bg: "#08201c", bg2: "#134039", glass: 82, trim: 34, darkness: 88 },
    { id: "orchid",   label: "Orchid",    accent: "#c4b5fd", bg: "#171030", bg2: "#311b56", glass: 82, trim: 34, darkness: 88 },
    { id: "ember",    label: "Ember",     accent: "#fdba74", bg: "#200e0a", bg2: "#3c1a10", glass: 82, trim: 34, darkness: 88 },
    { id: "paper",    label: "Paper",     accent: "#b45309", bg: "#fdf9e3", bg2: "#f3ead0", glass: 92, trim: 45, darkness: 12 },
    { id: "dawn",     label: "Dawn",      accent: "#7c3aed", bg: "#f6f1ff", bg2: "#ffe9f2", glass: 92, trim: 40, darkness: 12 },
    { id: "seaglass", label: "Sea glass", accent: "#0f766e", bg: "#ecfaf6", bg2: "#e3f1fd", glass: 92, trim: 40, darkness: 12 }
  ];
  // ── Text size ────────────────────────────────────────────────────────────
  // The app writes font sizes in px, so a root font-size cannot reach them.
  // zoom can — applied to the SCROLL BODIES of sheets and to popup content,
  // never to the fixed containers, whose vw/dvh-derived geometry would
  // overflow the screen at 1.3x. Text and tap targets grow; the frames stay
  // where they are and the scrollbars absorb the difference.
  // Default is 1: tuned for average sight, and the larger steps are the
  // accessibility path, not the norm.
  var TEXT_SCALES = [
    { id: 1,    label: "Default" },
    { id: 1.15, label: "Large" },
    { id: 1.3,  label: "Larger" },
    { id: 1.5,  label: "Largest" }
  ];
  // ── Controls (layout) ────────────────────────────────────────────────────
  // The floating map controls: how big, which side, which ones. Stored as
  // ll_hud_theme.layout.{size, mirror, hidden} beside layout.wheel, applied
  // as html[data-ll-size], html[data-ll-mirror] and html.ll-hide-<key>; the
  // CSS lives in hud.css under "Controls". Root-only, like text size: one
  // pair of hands per person. Account sync stays parked (CHROME_LAYOUT_PLAN
  // step 4) — this is local, like everything else in this blob.
  var CTRL_SIZES = [
    { id: "compact", label: "Compact", dot: 12 },
    { id: "default", label: "Default", dot: 15 },
    { id: "large",   label: "Large",   dot: 19 }
  ];
  // What can be taken off the map. Not here on purpose: the palette (the way
  // to Customize and to AR), the ＋ and the centre button.
  // Messages left this list 10-31: it is one of the bottom bar's five, and
  // swapping it off the bar is how it comes off the map now. A "messages"
  // already saved here is read once, by _llBarSeed, so it stays off.
  var HIDEABLE = [
    { key: "findme",   label: "Find me",                     icon: "ll-i-find" },
    { key: "north",    label: "Point north",                 icon: "ll-i-north" },
    { key: "panels",   label: "Panels rail (layer + quick searches)", icon: "ll-i-layers" },
    { key: "compass",  label: "Compass rose (Orient and AR)", icon: "ll-i-orient" }
  ];
  function layoutOf(t) {
    var l = (t && t.layout) || {};
    var size = CTRL_SIZES.some(function (c) { return c.id === l.size; }) ? l.size : "default";
    return { size: size, mirror: !!l.mirror, hidden: Array.isArray(l.hidden) ? l.hidden : [] };
  }
  function applyLayout(t) {
    var root = document.documentElement;
    var l = layoutOf(t);
    if (l.size !== "default") root.setAttribute("data-ll-size", l.size);
    else root.removeAttribute("data-ll-size");
    if (l.mirror) root.setAttribute("data-ll-mirror", "1");
    else root.removeAttribute("data-ll-mirror");
    HIDEABLE.forEach(function (h) {
      root.classList.toggle("ll-hide-" + h.key, l.hidden.indexOf(h.key) !== -1);
    });
    // The pill bar is measured off the rails, and a rail may just have been
    // hidden, moved or resized.
    if (w.llSyncUnderHeader) w.llSyncUnderHeader();
  }
  w.llLayout = function () { return layoutOf(loadTheme()); };
  function mixHex(a, b, u) {
    var A = hexToRgb(a), B = hexToRgb(b);
    u = Math.max(0, Math.min(1, Number(u) || 0));
    return "#" + [0, 1, 2].map(function (i) {
      var n = Math.round(A[i] + (B[i] - A[i]) * u);
      return ("0" + n.toString(16)).slice(-2);
    }).join("");
  }
  function srgbLum(rgb) {
    function ch(c) {
      c = Number(c) / 255;
      return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    }
    return 0.2126 * ch(rgb[0]) + 0.7152 * ch(rgb[1]) + 0.0722 * ch(rgb[2]);
  }
  function contrastRatio(a, b) {
    var L1 = srgbLum(a), L2 = srgbLum(b);
    var hi = Math.max(L1, L2), lo = Math.min(L1, L2);
    return (hi + 0.05) / (lo + 0.05);
  }
  function fieldFill(slate, paper) {
    /* Inset well on the chrome (slate) side. If Light↔Dark mid-mix makes
       slate and paper both muddy, pick the endpoint with ≥4.5:1 vs paper. */
    var paperRgb = hexToRgb(paper);
    var hex = mixHex(slate, paper, 0.14);
    if (contrastRatio(hexToRgb(hex), paperRgb) < 4.5) {
      var cLight = contrastRatio(hexToRgb(LIGHT_SLATE), paperRgb);
      var cDark = contrastRatio(hexToRgb(DARK_SLATE), paperRgb);
      hex = cLight >= cDark ? LIGHT_SLATE : DARK_SLATE;
    }
    return hex;
  }
  // ── HSL, and holding a colour's hue while fixing its contrast ────────────
  // hexToRgb/mixHex/contrastRatio above are enough for MIXING two known
  // endpoints (Light↔Dark, the field-fill pick) — they say nothing about
  // taking an ARBITRARY colour someone just chose and making it legible.
  // That needs a hue-preserving move, which RGB has no axis for: HSL does.
  function hexToHsl(hex) {
    var rgb = hexToRgb(hex);
    var r = rgb[0] / 255, g = rgb[1] / 255, b = rgb[2] / 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b);
    var l = (max + min) / 2, d = max - min, h = 0, s = 0;
    if (d !== 0) {
      s = d / (1 - Math.abs(2 * l - 1));
      if (max === r) h = 60 * (((g - b) / d) % 6);
      else if (max === g) h = 60 * ((b - r) / d + 2);
      else h = 60 * ((r - g) / d + 4);
      if (h < 0) h += 360;
    }
    return [h, s * 100, l * 100];
  }
  function hslToHex(h, s, l) {
    h = ((h % 360) + 360) % 360;
    s = Math.max(0, Math.min(100, Number(s) || 0)) / 100;
    l = Math.max(0, Math.min(100, Number(l) || 0)) / 100;
    var c = (1 - Math.abs(2 * l - 1)) * s;
    var x = c * (1 - Math.abs((h / 60) % 2 - 1));
    var m = l - c / 2;
    var r, g, b;
    if (h < 60)       { r = c; g = x; b = 0; }
    else if (h < 120) { r = x; g = c; b = 0; }
    else if (h < 180) { r = 0; g = c; b = x; }
    else if (h < 240) { r = 0; g = x; b = c; }
    else if (h < 300) { r = x; g = 0; b = c; }
    else              { r = c; g = 0; b = x; }
    return "#" + [r, g, b].map(function (v) {
      return ("0" + Math.round((v + m) * 255).toString(16)).slice(-2);
    }).join("");
  }
  // Keeps colorHex's own hue and saturation — a privacy pill's blue, a vote
  // button's green, the accent itself — and moves ONLY its lightness until
  // it reads against bgHex. Binary search because contrastRatio is monotonic
  // in L once you know which direction (toward 0 or toward 100) increases
  // it, and 14 steps is ~0.03% precision: closer than any hex digit needs.
  // minRatio: 4.5 for text (WCAG AA normal text), 3.0 for icons/large marks
  // (WCAG's large-text/graphical-object bar — icons carry shape too, not
  // color alone).
  function ensureContrast(colorHex, bgHex, minRatio) {
    minRatio = minRatio || 4.5;
    var hsl = hexToHsl(colorHex);
    var bgRgb = hexToRgb(bgHex);
    var bgIsLight = srgbLum(bgRgb) > 0.5;
    var target = bgIsLight ? 0 : 100;
    function tryToward(tgt) {
      var extreme = hslToHex(hsl[0], hsl[1], tgt);
      if (contrastRatio(hexToRgb(extreme), bgRgb) < minRatio) return null;
      var a = hsl[2], b = tgt, best = extreme;
      for (var i = 0; i < 14; i++) {
        var mid = (a + b) / 2;
        var midHex = hslToHex(hsl[0], hsl[1], mid);
        if (contrastRatio(hexToRgb(midHex), bgRgb) >= minRatio) { best = midHex; b = mid; }
        else { a = mid; }
      }
      return best;
    }
    // L=0/L=100 are literal black/white for any hue, so the extreme is
    // reachable unless bgHex is itself near that same extreme — try the
    // other direction first, then flat black-or-white, same fallback
    // fieldFill already uses.
    return tryToward(target) || tryToward(bgIsLight ? 100 : 0) || (function () {
      var cBlack = contrastRatio([0, 0, 0], bgRgb), cWhite = contrastRatio([255, 255, 255], bgRgb);
      return cBlack >= cWhite ? "#000000" : "#ffffff";
    })();
  }
  // The whole "pick a background, everything else suggests itself" flow.
  // Seeds a hue from the live accent (falling back to the same gold
  // hexToRgb already defaults to) so the suggestion is "dark/light AND
  // colorful," never flat grey — then leans on ensureContrast per output so
  // text and icon can land at different lightnesses on the SAME hue, which
  // is the point: a big glyph reads fine less dark than small text needs.
  function suggestFromBackground(bgHex, opts) {
    opts = opts || {};
    var seedHue = opts.seedHue != null ? opts.seedHue : hexToHsl(opts.currentAccent || "#fd9e02")[0];
    var bgRgb = hexToRgb(bgHex);
    var bgIsLight = srgbLum(bgRgb) > 0.5;
    // Dark+colorful on a light ground, light+colorful on a dark one — the
    // seed is a starting guess; ensureContrast is what actually guarantees
    // the ratio, this just points it the right way first.
    var seedHex = hslToHex(seedHue, 62, bgIsLight ? 28 : 78);
    var text = ensureContrast(seedHex, bgHex, 4.5);
    var icon = ensureContrast(seedHex, bgHex, 3.0);
    return { text: text, icon: icon, glow: glowFromColor(icon) };
  }
  // A glow is a decorative halo, not a contrast-bound element — it does not
  // need to survive against any particular background the way text/icon do.
  // So it is not run through ensureContrast; it is the SAME hue, clamped
  // into a lightness band that reads as "glowing" (45–75%) rather than a
  // dim smudge or a blown-out wash. The default amber #fd9e02 is L≈50, which
  // already sits inside that band — clamping only MOVES a color when it is
  // outside it, so the shipped default glow is byte-identical to today's
  // hardcoded --ll-glow-brass, and only a suggested color that landed very
  // dark or very pale (to satisfy contrast against an extreme background)
  // gets pulled back into a visible range.
  // The baked art's own mark colour (measured: brass classic/compose.png
  // samples to ~(255,224,160), H≈40°) — named packs (hud.css) are already
  // hue-rotate() from this exact point: copper is -28deg landing on ~12°
  // (orange-red), jade is +88deg landing on ~128° (green). A COMPUTED pack
  // is the same trick, just solved for an arbitrary target hue instead of
  // one of five fixed ones.
  var BAKED_ICON_HUE = 40;
  function iconFilterFor(hex) {
    var targetHue = hexToHsl(hex)[0];
    var delta = targetHue - BAKED_ICON_HUE;
    return "hue-rotate(" + Math.round(delta) + "deg) saturate(1.15) brightness(1.0)";
  }
  function glowFromColor(hex) {
    var hsl = hexToHsl(hex);
    var l = Math.max(45, Math.min(75, hsl[2]));
    var glowHex = hslToHex(hsl[0], Math.max(hsl[1], 55), l);
    var rgb = hexToRgb(glowHex);
    return "0 0 1px rgba(" + rgb.join(",") + ",.65), 0 0 18px rgba(" + rgb.join(",") + ",.22)";
  }
  function systemDark() {
    try { return window.matchMedia("(prefers-color-scheme: dark)").matches; }
    catch (e) { return true; }
  }
  function lookMode() {
    var v = localStorage.getItem("ll_theme");
    if (v) return v;
    // First visit, nothing chosen yet: light. Anyone who already has an
    // ll_theme value — light, dark, or auto — never reaches this branch, so
    // this only changes what a brand-new visitor sees, never an existing
    // choice.
    try { localStorage.setItem("ll_theme", "light"); } catch (e) {}
    return "light";
  }
  function defaultDarkness(mode) {
    mode = mode || lookMode();
    if (mode === "light") return DARKNESS_LIGHT;
    if (mode === "dark") return DARKNESS_DARK;
    return systemDark() ? DARKNESS_DARK : DARKNESS_LIGHT;
  }
  function resolvedDarkness(t) {
    t = t || {};
    var mode = lookMode();
    if (mode === "auto") return defaultDarkness("auto");
    var n = Number(t.darkness);
    if (t.darkness == null || t.darkness === "" || isNaN(n)) return defaultDarkness(mode);
    return Math.max(0, Math.min(100, n));
  }
  // --ll-panel is a colour on a flat ground and a linear-gradient() on a
  // two-colour one (bg2: seven of the eight presets). A surface that wants the
  // panel tint over solid slate cannot wrap it in linear-gradient() itself —
  // with a gradient ground that nests a gradient in a gradient, the browser
  // drops the whole background and the surface paints NOTHING (the map card
  // and the note sheet, owner 10-07: "completely transparent"). So every
  // write of a panel also writes its -img twin, which is always an image:
  // background: var(--ll-panel-img); background-color: var(--ll-slate).
  function panelImg(p) {
    return /gradient\(/.test(p) ? p : "linear-gradient(" + p + "," + p + ")";
  }
  function setPanel(root, name, p) {
    root.style.setProperty(name, p);
    root.style.setProperty(name + "-img", panelImg(p));
  }
  function applyLuminance(darkness, glass) {
    var u = Number(darkness);
    if (isNaN(u)) u = DARKNESS_DARK;
    u = Math.max(0, Math.min(100, u));
    var root = document.documentElement;
    var slate = mixHex(LIGHT_SLATE, DARK_SLATE, u / 100);
    var paper = mixHex(LIGHT_PAPER, DARK_PAPER, u / 100);
    var dim = mixHex(LIGHT_PAPER_DIM, DARK_PAPER_DIM, u / 100);
    var sRgb = hexToRgb(slate);
    var g = Number(glass);
    if (isNaN(g)) g = 78;
    var panel = "rgba(" + sRgb.join(",") + "," + (g / 100) + ")";
    root.style.setProperty("--ll-slate", slate);
    root.style.setProperty("--ll-paper", paper);
    root.style.setProperty("--ll-paper-dim", dim);
    setPanel(root, "--ll-panel", panel);
    setPanel(root, "--ll-panel-root", panel);
    var paperRgb = hexToRgb(paper);
    root.style.setProperty("--ll-field", fieldFill(slate, paper));
    root.style.setProperty("--ll-field-border", "rgba(" + paperRgb.join(",") + ",0.28)");
    // A step past --ll-field: the hover/active shade the 917-rule hardcoded
    // dark-mode system used a distinct colour for everywhere (buttons, list
    // rows, a tapped tile) — one recurring role the original 5 tokens had no
    // answer for. Same mixing approach as fieldFill, just a bigger step
    // toward paper, so it reads as "lifted" rather than "recessed."
    root.style.setProperty("--ll-panel-hover", mixHex(slate, paper, 0.22));
    root.setAttribute("data-ll-lum", String(Math.round(u)));
    if (document.body) document.body.classList.toggle("dark", u >= DARKNESS_FLIP);
  }
  function mergedSpec(t, id) {
    // Accent/glass/trim have no interpolation mechanism of their own (unlike
    // bg, which blends via LIGHT_SLATE↔DARK_SLATE at any darkness in
    // between) — an uncustomized visitor gets Paper's own values in Light,
    // the same brass/Foundry-ish values as before in Dark, split at the
    // same DARKNESS_FLIP threshold applyLuminance() already uses for
    // body.dark. Only THIS pair of defaults changed; a real "paper" preset
    // click still writes its own accent/glass/trim explicitly either way.
    var lightDefault = resolvedDarkness(t) < DARKNESS_FLIP;
    var base = {
      accent: t.accent || (lightDefault ? "#b45309" : "#fd9e02"),
      // Empty bg follows Light↔Dark amount. Do not pin to foundry #0c0e14 —
      // that left docks/sheets dark while Mapbox/root went warm paper in Light.
      bg: t.bg || "",
      // The gradient's far stop. Empty = a flat ground, "solid" on a surface =
      // explicitly flat even though the root has a gradient.
      bg2: t.bg2 || "",
      textScale: t.textScale == null ? 1 : Number(t.textScale),
      glass: t.glass == null ? (lightDefault ? 92 : 78) : Number(t.glass),
      trim: t.trim == null ? (lightDefault ? 45 : 28) : Number(t.trim),
      font: t.font || "DM Sans",
      displayFont: t.displayFont || "Cinzel",
      pack: t.pack || "brass",
      iconSet: t.iconSet || "classic",
      // Empty follows Light↔Dark exactly as it always did — this is the
      // Quick picker's escape hatch, not a new required knob. Set only when
      // someone accepts a Quick suggestion (or hand-overrides one), so an
      // Advanced-only theme is byte-for-byte what applyLuminance() already
      // computed before this field existed.
      text: t.text || ""
    };
    if (id === "root") return base;
    var over = (t.surfaces && t.surfaces[id]) || {};
    var out = {};
    Object.keys(base).forEach(function (k) {
      out[k] = over[k] == null || over[k] === "" ? base[k] : over[k];
    });
    out._inherited = !t.surfaces || !t.surfaces[id] || !Object.keys(t.surfaces[id]).length;
    return out;
  }
  function applySurfaceVars(prefix, spec) {
    var root = document.documentElement;
    var rgb = hexToRgb(spec.accent);
    var u = Number(spec.darkness);
    if (isNaN(u)) u = resolvedDarkness(loadTheme());
    u = Math.max(0, Math.min(100, u));
    var slateRgb = hexToRgb(mixHex(LIGHT_SLATE, DARK_SLATE, u / 100));
    var bgRgb = hexToRgb(spec.bg || mixHex(LIGHT_SLATE, DARK_SLATE, u / 100));
    var alpha = Number(spec.glass) / 100;
    var panel = "rgba(" + bgRgb.join(",") + "," + alpha + ")";
    // A gradient ground rides the SAME custom property. Nearly every consumer
    // says `background: var(--ll-panel)`, and that shorthand takes a gradient
    // as readily as a colour — the two background-color: holdouts in hud.css
    // were rewritten for exactly this. The glass opacity is folded into both
    // stops, so a gradient is still glass.
    if (spec.bg2 && spec.bg2 !== "solid") {
      var bg2Rgb = hexToRgb(spec.bg2);
      panel = "linear-gradient(165deg, rgba(" + bgRgb.join(",") + "," + alpha +
              "), rgba(" + bg2Rgb.join(",") + "," + alpha + "))";
    }
    var border = "rgba(" + rgb.join(",") + "," + (Number(spec.trim) / 100) + ")";
    if (!prefix) {
      root.style.setProperty("--ll-brass-root", spec.accent);
      root.style.setProperty("--ll-brass", spec.accent);
      root.style.setProperty("--ll-brass-hot", spec.accent);
      // Glow used to be a flat gold rgba() no matter the accent, so a
      // Glacier/Orchid/etc preset still glowed brass everywhere --ll-glow-
      // brass is used (~60 places in hud.css). It now tracks the live
      // accent on every apply — Quick, Advanced, or a preset tap alike,
      // since they all funnel through here.
      root.style.setProperty("--ll-glow-brass", glowFromColor(spec.accent));
      setPanel(root, "--ll-panel-root", panel);
      setPanel(root, "--ll-panel", panel);
      root.style.setProperty("--ll-border-root", border);
      root.style.setProperty("--ll-panel-border", border);
      if (spec.font) root.style.setProperty("--ll-font", spec.font);
      if (spec.displayFont) root.style.setProperty("--ll-font-display", spec.displayFont);
      root.setAttribute("data-ll-pack", spec.pack || "brass");
      // "custom" is not one of the five named PACKS a person picks from
      // #hsPacks — it is what the Quick picker sets (see bindStudio) when it
      // wants icons to match a colour that isn't any of Steel/Copper/Jade/
      // Bone/Brass. Named packs still win the moment someone picks one in
      // Advanced, because that write goes through the exact same spec.pack
      // field and simply replaces "custom".
      if (spec.pack === "custom") {
        root.style.setProperty("--ll-icon-filter", iconFilterFor(spec.accent));
      }
      root.setAttribute("data-ll-set", spec.iconSet || "classic");
      // Text size is root-only: one reading distance per person, not one per
      // surface. hud.css applies it as zoom on scroll bodies and popups.
      var ts = Number(spec.textScale) || 1;
      root.style.setProperty("--ll-zoom", String(ts));
      root.setAttribute("data-ll-zoom", String(ts));
      applyLuminance(u, spec.glass);
      // applyLuminance just rewrote --ll-panel with the darkness-mixed slate —
      // its job when the ground is automatic, and a stomp when the person (or
      // a preset) chose one. It ran last, so a custom whole-app ground never
      // actually took at root; only the surfaces saw it, through inheritance.
      // Re-assert the chosen ground after the mix.
      if (spec.bg) {
        setPanel(root, "--ll-panel", panel);
        setPanel(root, "--ll-panel-root", panel);
      }
      // The solid tokens have to follow a chosen ground too. --ll-slate (the
      // header, search results, menus, dialogs: every surface that must be
      // opaque to read), --ll-field (the search box and other inputs) and
      // --ll-panel-hover were still the Light↔Dark mix, so a custom
      // background coloured the glass panels while search stayed plain
      // slate (owner, 12-08). The ground is the gradient's first stop.
      var ground = spec.bg || mixHex(LIGHT_SLATE, DARK_SLATE, u / 100);
      // Text: the Quick picker's suggested (or hand-overridden) colour, else
      // the darkness-derived paper, nudged until it reads on a custom ground.
      var ink = spec.text ||
        (spec.bg ? ensureContrast(mixHex(LIGHT_PAPER, DARK_PAPER, u / 100), ground, 4.5)
                 : "");
      if (spec.bg) {
        root.style.setProperty("--ll-slate", ground);
      }
      if (ink) {
        root.style.setProperty("--ll-paper", ink);
        root.style.setProperty("--ll-paper-dim",
          ensureContrast(mixHex(ink, ground, 0.35), ground, 3.0));
        root.style.setProperty("--ll-field", fieldFill(ground, ink));
        root.style.setProperty("--ll-panel-hover", mixHex(ground, ink, 0.22));
        root.style.setProperty("--ll-field-border", "rgba(" + hexToRgb(ink).join(",") + ",0.28)");
      }
      return;
    }
    root.style.setProperty("--ll-" + prefix + "-brass", spec.accent);
    setPanel(root, "--ll-" + prefix + "-panel", panel);
    root.style.setProperty("--ll-" + prefix + "-border", border);
  }
  function stampSurfaces(t) {
    Object.keys(SURFACE_HOSTS).forEach(function (id) {
      var spec = mergedSpec(t, id);
      SURFACE_HOSTS[id].forEach(function (sel) {
        var node = document.querySelector(sel);
        if (!node) return;
        node.setAttribute("data-ll-surface", id);
        node.setAttribute("data-ll-pack", spec.pack || "brass");
        node.setAttribute("data-ll-set", spec.iconSet || "classic");
      });
    });
  }
  function applyTheme() {
    var t = loadTheme();
    var rootSpec = mergedSpec(t, "root");
    rootSpec.darkness = resolvedDarkness(t);
    applySurfaceVars("", rootSpec);
    SURFACES.forEach(function (s) {
      if (s.id === "root") return;
      var spec = mergedSpec(t, s.id);
      spec.darkness = rootSpec.darkness;
      applySurfaceVars(s.id, spec);
    });
    stampSurfaces(t);
    applyLayout(t);
  }
  // A PAINT, not a persisted choice — for something that owns its own colour
  // for as long as it's active and nothing longer, like a Quick Search Panel
  // with its own saved HUD spec (templates/index.html _switchLayer). Merges
  // over the CURRENT persisted spec (so a partial override — bg alone, say —
  // still gets a sensible accent/glass/trim instead of hard defaults), and
  // repaints root + every surface the same way applyTheme() does, so a
  // panel's override does not leave surfaces showing the old global theme
  // while root shows the new one. loadTheme()/saveTheme() are never touched:
  // llClearThemeOverride() below is just applyTheme() again, and it puts
  // things back exactly as they were, override or no override.
  w.llApplyThemeOverride = function (overrideSpec) {
    if (!overrideSpec) return;
    var t = loadTheme();
    var rootSpec = mergedSpec(t, "root");
    rootSpec.darkness = resolvedDarkness(t);
    Object.keys(overrideSpec).forEach(function (k) {
      if (overrideSpec[k] != null && overrideSpec[k] !== "") rootSpec[k] = overrideSpec[k];
    });
    applySurfaceVars("", rootSpec);
    SURFACES.forEach(function (s) {
      if (s.id === "root") return;
      var spec = mergedSpec(t, s.id);
      Object.keys(overrideSpec).forEach(function (k) {
        if (overrideSpec[k] != null && overrideSpec[k] !== "") spec[k] = overrideSpec[k];
      });
      spec.darkness = rootSpec.darkness;
      applySurfaceVars(s.id, spec);
    });
    stampSurfaces(t);
  };
  w.llClearThemeOverride = function () { applyTheme(); };
  w.llSuggestFromBackground = suggestFromBackground;

  w.llSyncUnderHeader = function () {
    var h = document.querySelector("header");
    // This script is loaded from <head>, ABOVE the <header> element it wants to
    // measure, so the first synchronous call finds nothing and falls back. The
    // fallback used to be a bare 56, which is the header's height on a phone
    // with no status bar to clear — so on a full-bleed device every HUD row
    // painted under the clock for the first frames of every cold start, then
    // jumped once DOMContentLoaded re-ran this. Add the inset to the fallback
    // and the guess is at worst slightly wrong instead of visibly wrong.
    var bottom;
    if (h) {
      bottom = Math.round(h.getBoundingClientRect().bottom);
    } else {
      var sa = 0;
      try {
        sa = parseInt(getComputedStyle(document.documentElement)
                        .getPropertyValue("--sa-top")) || 0;
      } catch (e) {}
      bottom = 56 + sa;
    }
    var bar = document.getElementById("quickSearchBar");
    var qs = 0, _barH = 0;
    if (bar && bar.children.length && document.documentElement.classList.contains("ll-qs-on")) {
      var _br = bar.getBoundingClientRect();
      var _bvis = true;
      try { _bvis = getComputedStyle(bar).display !== "none"; } catch (e) {}
      if (_bvis && _br.height > 0) _barH = Math.ceil(_br.height);
      qs = _barH || 36;
    }
    // The rail, not the button inside it: --ll-qs-all-w positions the quick-search
    // pill bar, which has to clear the whole tray, and the tray is wider than the
    // button by the dock's padding. Falls back to the button so this keeps working
    // wherever the rail is absent — preview.html shares this file and has neither.
    var all = document.getElementById("mapFabStackLeftTop")
              || document.getElementById("qsLayerBtn");
    if (all) {
      var ar = all.getBoundingClientRect();
      var vis = ar.width > 0 && ar.height > 0;
      try { vis = vis && getComputedStyle(all).display !== "none"; } catch (e) {}
      if (ar.width > 0) {
        document.documentElement.style.setProperty("--ll-qs-all-w", Math.ceil(ar.width) + "px");
      }
      if (ar.height > 0) {
        document.documentElement.style.setProperty("--ll-qs-all-h", Math.ceil(ar.height) + "px");
      }
      // Taken off the map on purpose (Customize HUD → Controls): the bar and
      // the compass slide over to the edge. Only then — a rail hidden by a
      // sheet or the composer keeps its measure, so nothing under it jumps
      // when the sheet closes.
      if (!vis && document.documentElement.classList.contains("ll-hide-panels")) {
        document.documentElement.style.setProperty("--ll-qs-all-w", "0px");
        document.documentElement.style.setProperty("--ll-qs-all-h", "0px");
      }
    }
    // The right rail, the same way (index.html also keeps a ResizeObserver on
    // it). Mirrored, the bar's paddings swap sides, so both widths matter to
    // both templates.
    var rr = document.getElementById("mapFabStackTop");
    if (rr) {
      var rw = rr.getBoundingClientRect().width;
      if (rw > 0) document.documentElement.style.setProperty("--ll-right-rail-w", Math.ceil(rw) + "px");
      // All is on the left HUD row even when #quickSearchBar is empty / not .ll-qs-on.
      if (vis) qs = Math.max(qs, Math.ceil(ar.height));
    }
    document.documentElement.style.setProperty("--ll-under-header", (bottom + 8) + "px");
    document.documentElement.style.setProperty("--ll-qs-band", qs + "px");
    // The BAR alone, without the left rail folded in. --ll-qs-band answers
    // "how tall is row 1", which has to include the rail because the rail is
    // in it; but a consumer that only has to clear the full-WIDTH pill bar —
    // the flight chrome, which sits in the channel beside the rail — needs the
    // bar on its own, or it drops ninety pixels for a tower it already avoids.
    document.documentElement.style.setProperty("--ll-qs-bar-h", _barH + "px");
    // Fly's panel band stands in for an EMPTY bar only (index.html); with
    // pills showing it drew over them, at the same top.
    document.documentElement.classList.toggle("ll-qs-bar-empty", !_barH);
    if (w.LLLane) w.LLLane.sync();
  };

  /* ── The top lane: everything that hangs under the header (owner, 10-09) ──
     "Review all the panels that occupy this space, temporarily or during
     modes, and create a system for properly displaying / ordering them for
     maximum map visibility." Before this, each notice picked its own `top`
     (a CSS row, a hard-coded px, or a sum someone remembered to update), so
     a toast sat on the "look on OpenStreetMap?" button, and every centred
     notice ran over the right-hand column, whose height nothing measured.

     One owner now. Each occupant is listed below with a tier and a priority;
     nothing at a creation site has to remember anything.

       tier A  mode bar        the mode you are in says what to do (directions,
                               add-to-line, planner pick, drag hint); first,
                               always shown, outside the cap
       tier B  session chips   state you are in (hangout, Close N notes)
       tier C  one card        something asking for you; one at a time
       tier D  search answer   what your search said; one at a time
       tier E  messages        toasts; brief, so always shown

     Rules (owner's choices):
     - The lane starts right under the header / pill bar (or the fly bar) and
       runs in the channel BETWEEN the side columns: while a notice is beside
       a column it is capped to the gap and centred in it; below both it may
       widen. Sides are measured rects, so Mirror, size presets and the hide
       toggles need nothing. A notice that needs more than the gap (minW)
       drops below the columns instead of being crushed.
     - Anything whose content would overflow the gap (one-line banners that
       cannot wrap) also drops below the columns.
     - At most MAX notices at once. A toast always shows and takes a slot;
       the rest go by priority, and a held one comes back when a slot frees.
     - Long-lived ones (min:) shrink to a one-line chip on the first map
       pan you make; a tap opens them again.
     Held = [data-ll-held] (hud.css): hidden, untappable, still laid out. */
  w.LLLane = (function () {
    var D = document;
    var REG = [
      {sel: "#navStepBanner",   tier: "A", prio: 100, minW: 280},
      {sel: "#navSignPill",     tier: "A", prio: 99},
      {sel: "#lmLineAddBanner", tier: "A", prio: 98},
      {sel: "#dpPickLocBanner", tier: "A", prio: 97},
      {sel: "#llDragHint",      tier: "A", prio: 96},
      {sel: "#hgChip",          tier: "B", prio: 75, minW: 300},
      {sel: "#closeNotesChip",  tier: "B", prio: 70},
      {sel: "#flMineChip",      tier: "B", prio: 60},
      {sel: "#skyMeetCard",     tier: "C", prio: 92},
      {sel: "#hgInviteCard",    tier: "C", prio: 90},
      {sel: "#landingChip",     tier: "C", prio: 40},
      {sel: "#slowMapChip",     tier: "C", prio: 39},
      {sel: "#siteFundBar",     tier: "C", prio: 10, min: "💝 Support LeelaMaps"},
      {sel: "#geoNavToast",     tier: "D", prio: 65,
       wants: function (el) { return el.classList.contains("active"); }},
      {sel: "#qsLowResultsBar", tier: "D", prio: 60, min: "✏️ Nothing here yet · options"},
      {sel: "#srAreaChip",      tier: "D", prio: 55},
      {sel: "#webSearchNotif",  tier: "D", prio: 50},
      // The logged-out map (preview.html), same lane:
      {sel: "#pv-welcome",      tier: "C", prio: 50},
      {sel: "#pvFundBar",       tier: "C", prio: 10, min: "\uD83D\uDC9D Support LeelaMaps"},
      {sel: "#pv-count-pill",   tier: "D", prio: 30},
      {sel: ".ll-toast",        tier: "E", prio: 80},
      {sel: ".ll-lane-flash",   tier: "E", prio: 80}
    ];
    var TIERS = ["A", "B", "C", "D", "E"];
    var MAX = 2, GAP = 6, SIDE = 8, MINW = 200, WIDE = 460;
    // What the lane starts under, and what it must keep beside.
    var TOPS = ["#quickSearchBar", ".pp-bar", ".pp-panel-band", "#pv-search-banner"];
    var SIDES = ["#mapFabStackLeftTop", "#qsLayerName", "#mapFabStackTop", "#navCompass"];
    // Mid-screen asks (Fly's sky question and intro, the loop placer, My
    // loops, a hangout peer's menu): while one is up the person is answering
    // it, so chips and cards wait; a mode's bar and toasts still show.
    var SHEETS = ["#skyIntroSheet", "#flyIntroSheet", "#flPlacer", "#flMine", "#hgPeerMenu"];

    var info = new WeakMap(), seq = 0, queued = false, mapBound = false, lastShown = [];
    var ro = null, mo = null;
    try { ro = new ResizeObserver(function () { schedule(); }); } catch (e) {}
    try {
      mo = new MutationObserver(function () { schedule(); });
    } catch (e) {}

    function schedule() {
      if (queued) return;
      queued = true;
      (w.requestAnimationFrame || setTimeout)(function () { queued = false; sync(); });
    }
    function rectOf(el) {
      if (!el) return null;
      var cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") return null;
      var r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 ? r : null;
    }
    function observe(el, attrs) {
      var s = info.get(el);
      if (!s) { s = {seq: 0, was: false}; info.set(el, s); }
      if (s.watched) return s;
      s.watched = true;
      if (ro) ro.observe(el);
      if (mo && attrs) mo.observe(el, {attributes: true, attributeFilter: ["style", "class", "hidden"]});
      return s;
    }
    function wants(el, r) {
      if (!el.isConnected || el.classList.contains("ll-toast-out")) return false;
      var cs = getComputedStyle(el);
      if (cs.display === "none") return false;
      if (r.wants) return r.wants(el);
      // Hidden by its own rules (the guest count pill while the welcome strip
      // is up), not by us: it isn't asking for room.
      if (cs.visibility === "hidden" && !el.hasAttribute("data-ll-held")) return false;
      return el.getBoundingClientRect().height > 0;
    }
    function imp(el, prop, val) {
      if (el.style.getPropertyValue(prop) !== val || el.style.getPropertyPriority(prop) !== "important")
        el.style.setProperty(prop, val, "important");
    }
    function hold(el, on) {
      if (on) { if (!el.hasAttribute("data-ll-held")) el.setAttribute("data-ll-held", ""); }
      else if (el.hasAttribute("data-ll-held")) el.removeAttribute("data-ll-held");
    }
    function cssPx(name) {
      var v = parseFloat(getComputedStyle(D.documentElement).getPropertyValue(name));
      return isFinite(v) ? v : 0;
    }

    function sync() {
      if (!D.body) return;
      bindMap();
      var vw = w.innerWidth;
      // Where the lane starts: under the header (its measured under-header,
      // which already adds 8), the pill bar, and in flight the fly bar.
      var y0 = cssPx("--ll-under-header");
      var hd = rectOf(D.querySelector("header"));
      if (hd) y0 = Math.max(y0, hd.bottom + 8);
      TOPS.forEach(function (sel) {
        var el = D.querySelector(sel);
        if (!el) return;
        observe(el);
        if (sel === "#quickSearchBar" && !(el.children.length &&
            D.documentElement.classList.contains("ll-qs-on"))) return;
        var r = rectOf(el);
        if (r) y0 = Math.max(y0, r.bottom);
      });
      var sides = [];
      SIDES.forEach(function (sel) {
        var el = D.querySelector(sel);
        if (!el) return;
        observe(el);
        var r = rectOf(el);
        if (r) sides.push(r);
      });
      function channel(a, b) {
        var L = 0, R = vw, hit = false, low = 0;
        sides.forEach(function (r) {
          if (r.bottom <= a || r.top >= b) return;
          hit = true;
          low = Math.max(low, r.bottom);
          if (r.left + r.width / 2 < vw / 2) L = Math.max(L, r.right);
          else R = Math.min(R, r.left);
        });
        if (!hit) return {cx: vw / 2, w: Math.min(vw * 0.92, WIDE), low: 0};
        L += SIDE; R -= SIDE;
        return {cx: (L + R) / 2, w: Math.min(R - L, WIDE), low: low};
      }

      // Who wants to be up.
      var groups = {A: [], B: [], C: [], D: [], E: []};
      REG.forEach(function (r) {
        var list = D.querySelectorAll(r.sel);
        for (var i = 0; i < list.length; i++) {
          var el = list[i];
          var s = observe(el, true);
          if (r.min && !el.hasAttribute("data-ll-min")) {
            el.setAttribute("data-ll-min", r.min);
            el.addEventListener("click", expand, true);
          }
          var on = wants(el, r);
          // Freshly up: a new search, a new card — full size again.
          if (on && !s.was) { s.seq = ++seq; el.classList.remove("ll-lane-min"); }
          s.was = on;
          if (on) groups[r.tier].push({el: el, r: r, seq: s.seq});
          else hold(el, false);
        }
      });
      // One at a time in C and D: the highest priority, then the newest.
      ["C", "D"].forEach(function (t) {
        var g = groups[t];
        if (g.length < 2) return;
        g.sort(function (a, b) { return (b.r.prio - a.r.prio) || (b.seq - a.seq); });
        g.slice(1).forEach(function (o) { hold(o.el, true); });
        groups[t] = [g[0]];
      });
      groups.B.sort(function (a, b) { return b.r.prio - a.r.prio; });
      groups.E.sort(function (a, b) { return a.seq - b.seq; });
      // The cap: toasts always; then the most important of the rest.
      var picked = {A: true};   // a mode's own bar is not a notice
      var n = 0;
      if (groups.E.length) { picked.E = true; n++; }
      var asks = [];
      SHEETS.forEach(function (sel) { var r = rectOf(D.querySelector(sel)); if (r) asks.push(r); });
      if (asks.length) n = MAX;
      ["B", "C", "D"].filter(function (t) { return groups[t].length; })
        .sort(function (a, b) { return groups[b][0].r.prio - groups[a][0].r.prio; })
        .forEach(function (t) { if (n < MAX) { picked[t] = true; n++; } });

      var y = Math.round(y0 + GAP);
      D.documentElement.style.setProperty("--ll-lane-top", y + "px");
      var shown = [], below = {y: 0};
      TIERS.forEach(function (t) {
        groups[t].forEach(function (o) {
          if (!picked[t]) { hold(o.el, true); return; }
          hold(o.el, false);
          shown.push(o.el);
          var y1 = place(o.el, y, o.r.minW || MINW, channel);
          // A toast must not sit on the sheet being answered: above it if
          // there is room, else under it, else (no room either side) over it.
          if (asks.length && t === "E") y1 = clearAsk(o.el, y, y1, asks, below);
          y = y1 + GAP;
        });
      });
      lastShown = shown;
      D.documentElement.style.setProperty("--ll-lane-bottom", y + "px");
    }

    // Width follows the space free at the notice's own height; its height
    // follows its width; settle in a couple of passes.
    function place(el, y, minW, channel) {
      var h = el.getBoundingClientRect().height || 30;
      var c = channel(y, y + h);
      if (c.low && c.w < minW) { y = Math.round(c.low + GAP); c = channel(y, y + h); }
      // The cap is the whole box: a padded content-box chip came out 24px
      // wider than its gap (the landing chip did).
      imp(el, "box-sizing", "border-box");
      for (var i = 0; i < 3; i++) {
        imp(el, "top", y + "px");
        imp(el, "left", Math.round(c.cx) + "px");
        imp(el, "max-width", Math.floor(c.w) + "px");
        var h2 = el.getBoundingClientRect().height;
        var c2 = channel(y, y + h2);
        // Too narrow for it, or its content won't fit the gap (a one-line
        // banner that can't wrap): below the columns, where it may widen.
        var spill = el.scrollWidth > el.clientWidth + 1;
        if (c2.low && (c2.w < minW || spill)) { y = Math.round(c2.low + GAP); c2 = channel(y, y + h2); }
        var same = Math.abs(c2.cx - c.cx) < 1 && Math.abs(c2.w - c.w) < 1 && Math.abs(h2 - h) < 1;
        h = h2; c = c2;
        if (same) break;
      }
      return y + h;
    }

    function clearAsk(el, y, y1, asks, below) {
      var h = y1 - y, vh = w.innerHeight;
      for (var i = 0; i < asks.length; i++) {
        var a = asks[i];
        if (y1 <= a.top || y >= a.bottom) continue;
        var at = Math.round(Math.max(a.bottom + GAP, below.y));
        if (at + h <= vh - 8) {
          imp(el, "top", at + "px");
          below.y = at + h + GAP;   // the next toast stacks under this one
          return y - GAP;           // and the lane up top doesn't move
        }
        return y1;
      }
      return y1;
    }

    function expand(e) {
      var el = e.currentTarget;
      if (!el.classList.contains("ll-lane-min")) return;
      e.stopPropagation();
      e.preventDefault();
      el.classList.remove("ll-lane-min");
      schedule();
    }
    // Shrink on a pan the person made — not on the app's own flyTo/easeTo.
    function bindMap() {
      if (mapBound || !w.map || typeof w.map.on !== "function") return;
      mapBound = true;
      w.map.on("movestart", function (e) {
        if (!e || !e.originalEvent) return;
        REG.forEach(function (r) {
          if (!r.min) return;
          var list = D.querySelectorAll(r.sel);
          for (var i = 0; i < list.length; i++) {
            var s = info.get(list[i]);
            if (s && s.was) list[i].classList.add("ll-lane-min");
          }
        });
        schedule();
      });
    }

    function start() {
      if (mo && D.body) {
        mo.observe(D.body, {childList: true, attributes: true, attributeFilter: ["class"]});
        mo.observe(D.documentElement, {attributes: true, attributeFilter: ["class"]});
      }
      w.addEventListener("resize", schedule);
      schedule();
    }
    if (D.readyState === "loading") D.addEventListener("DOMContentLoaded", start);
    else start();
    // What is on screen right now, for anything that must keep clear of the
    // lane without being in it (AR's captions).
    function shownNow() {
      return lastShown.filter(function (el) { return el.isConnected && !el.hasAttribute("data-ll-held"); });
    }
    return {sync: schedule, now: sync, shown: shownNow, REG: REG, MAX: MAX};
  })();

  function studioHTML(t, surfId) {
    t = t || loadTheme();
    surfId = surfId || studioSurface || "root";
    var spec = mergedSpec(t, surfId);
    function opts(list, cur) {
      return list.map(function (x) {
        return "<option value=\"" + x.id + "\"" + (cur === x.id ? " selected" : "") + ">" + x.label + "</option>";
      }).join("");
    }
    var inherit = surfId !== "root" && spec._inherited;
    var darkness = resolvedDarkness(t);
    var look = lookMode();
    // ── Quick: pick a background, everything else is suggested ─────────────
    // Additive, not a replacement — every Advanced control below still does
    // exactly what it always did. Quick only ever writes bg/accent/text,
    // the same fields Advanced's own colour inputs write, through the same
    // writeSpec() — so a theme built in Quick is a perfectly normal theme
    // Advanced can keep editing, and vice versa.
    var quickBg = spec.bg || mixHex(LIGHT_SLATE, DARK_SLATE, darkness / 100);
    var sugg = suggestFromBackground(quickBg, { currentAccent: spec.accent });
    var quickText = hqTextTouched && spec.text ? spec.text : sugg.text;
    var quickIcon = hqIconTouched && spec.accent ? spec.accent : sugg.icon;
    var quickGlow = glowFromColor(quickIcon);
    var modeHTML =
      "<div class=\"hs-mode\" id=\"hsMode\">" +
        "<button type=\"button\" class=\"hs-mode-btn" + (studioMode === "quick" ? " on" : "") +
          "\" data-hsmode=\"quick\" aria-pressed=\"" + (studioMode === "quick" ? "true" : "false") + "\">Quick</button>" +
        "<button type=\"button\" class=\"hs-mode-btn" + (studioMode === "advanced" ? " on" : "") +
          "\" data-hsmode=\"advanced\" aria-pressed=\"" + (studioMode === "advanced" ? "true" : "false") + "\">Advanced</button>" +
      "</div>";
    if (studioMode === "quick") {
      return modeHTML +
        "<p class=\"hs-lead\">Pick a background. Text, icon and glow are suggested with " +
        "enough contrast to read — tap either swatch to pick your own instead.</p>" +
        "<label class=\"hs-lab\">Background colour</label>" +
        "<input type=\"color\" id=\"hqBg\" value=\"" + quickBg + "\">" +
        "<label class=\"hs-lab\">Suggested</label>" +
        "<div class=\"hq-preview\" id=\"hqPreview\" style=\"background:" + quickBg + ";\">" +
          "<button type=\"button\" class=\"hq-swatch\" id=\"hqTextSwatch\" " +
            "style=\"color:" + quickText + ";\" title=\"Tap to pick your own text colour\">Aa Text</button>" +
          "<button type=\"button\" class=\"hq-swatch\" id=\"hqIconSwatch\" " +
            "style=\"color:" + quickIcon + ";\" title=\"Tap to pick your own icon colour\">" +
            "<i class=\"ll-i ll-i-compose\" aria-hidden=\"true\"></i> Icon</button>" +
          "<span class=\"hq-swatch hq-glow\" id=\"hqGlowSwatch\" " +
            "style=\"background:" + quickIcon + ";box-shadow:" + quickGlow + ";\" " +
            "title=\"Glow — follows the icon colour\"></span>" +
        "</div>" +
        "<input type=\"color\" id=\"hqTextPick\" value=\"" + quickText + "\" style=\"display:none;\">" +
        "<input type=\"color\" id=\"hqIconPick\" value=\"" + quickIcon + "\" style=\"display:none;\">" +
        "<button type=\"button\" class=\"hs-reset\" id=\"hqUnpick\"" +
          (hqTextTouched || hqIconTouched ? "" : " style=\"display:none;\"") +
          ">Back to suggested</button>";
    }
    return (
      modeHTML +
      "<p class=\"hs-lead\">Pick a surface, then restyle it. Look packs recolour metal. Icon sets are different drawings (Classic, Relief, Outline, Soft, Stamp, Bold, Duo) — not a tint. Emoji packs are for note pins, not chrome. Light ↔ Dark dials how foundry the chrome is.</p>" +
      "<label class=\"hs-lab\">Preset looks</label>" +
      "<div class=\"hs-hint\">A whole coordinated look in one tap — every dial below still works afterwards.</div>" +
      "<div class=\"hs-presets\" id=\"hsPresets\">" +
        THEME_PRESETS.map(function (pr) {
          var g = pr.bg2
            ? "linear-gradient(165deg," + pr.bg + "," + pr.bg2 + ")"
            : pr.bg;
          return "<button type=\"button\" class=\"hs-preset\" data-preset=\"" + pr.id + "\"" +
            " style=\"background:" + g + ";border-color:" + pr.accent + ";\">" +
            "<span class=\"hs-preset-dot\" style=\"background:" + pr.accent + ";\"></span>" +
            "<span class=\"hs-preset-lbl\" style=\"color:" + pr.accent + ";\">" + pr.label + "</span>" +
            "</button>";
        }).join("") +
      "</div>" +
      "<label class=\"hs-lab\">Look / Day–Night</label>" +
      "<div class=\"hs-look\" id=\"hsLook\">" +
        LOOK_PRESETS.map(function (p) {
          return "<button type=\"button\" class=\"hs-look-btn" + (look === p.id ? " on" : "") +
            "\" data-look=\"" + p.id + "\" aria-pressed=\"" + (look === p.id ? "true" : "false") + "\">" +
            "<i class=\"ll-i ll-i-" + p.icon + "\" aria-hidden=\"true\"></i>" +
            "<span>" + p.label + "</span></button>";
        }).join("") +
      "</div>" +
      "<label class=\"hs-lab\">Light ↔ Dark <span id=\"hsDarkVal\">" + Math.round(darkness) + "%</span></label>" +
      "<input type=\"range\" id=\"hsDarkness\" min=\"0\" max=\"100\" value=\"" + Math.round(darkness) + "\">" +
      "<label class=\"hs-lab\">Surface</label>" +
      "<div class=\"hs-surfs\" id=\"hsSurfs\">" +
        SURFACES.map(function (s) {
          return "<button type=\"button\" class=\"hs-surf" + (surfId === s.id ? " on" : "") + "\" data-surf=\"" + s.id + "\">" + s.label + "</button>";
        }).join("") +
      "</div>" +
      (surfId === "root" ? "" :
        "<label class=\"hs-inherit\"><input type=\"checkbox\" id=\"hsInherit\"" + (inherit ? " checked" : "") + "> Inherit from Whole app</label>") +
      "<div id=\"hsControls\" style=\"" + (inherit ? "opacity:.45;pointer-events:none;" : "") + "\">" +
      "<label class=\"hs-lab\">Accent / trim colour</label>" +
      "<input type=\"color\" id=\"hsAccent\" value=\"" + spec.accent + "\">" +
      "<label class=\"hs-lab\">Background colour</label>" +
      "<input type=\"color\" id=\"hsBg\" value=\"" + (spec.bg || mixHex(LIGHT_SLATE, DARK_SLATE, darkness / 100)) + "\">" +
      "<label class=\"hs-lab\">Glass opacity <span id=\"hsGlassVal\">" + spec.glass + "%</span></label>" +
      "<input type=\"range\" id=\"hsGlass\" min=\"35\" max=\"95\" value=\"" + spec.glass + "\">" +
      "<label class=\"hs-lab\">Trim strength <span id=\"hsTrimVal\">" + spec.trim + "%</span></label>" +
      "<input type=\"range\" id=\"hsTrim\" min=\"8\" max=\"80\" value=\"" + spec.trim + "\">" +
      (surfId === "root"
        ? "<label class=\"hs-lab\">Text size</label>" +
          "<div class=\"hs-hint\">Bigger text in sheets, cards and note popups — the map and its controls stay put. Default is tuned for average sight.</div>" +
          "<div class=\"hs-scales\" id=\"hsScales\">" +
          TEXT_SCALES.map(function (sc) {
            var on = Math.abs((Number(t.textScale) || 1) - sc.id) < 0.01;
            return "<button type=\"button\" class=\"hs-scale" + (on ? " on" : "") +
              "\" data-scale=\"" + sc.id + "\" aria-pressed=\"" + (on ? "true" : "false") + "\">" +
              "<span class=\"hs-scale-a\" style=\"font-size:" + Math.round(13 * sc.id) + "px\">A</span>" +
              "<span>" + sc.label + "</span></button>";
          }).join("") +
          "</div>"
        : "") +
      (surfId === "root"
        ? (function () {
            var lay = layoutOf(t);
            return "<label class=\"hs-lab\">Controls</label>" +
              "<div class=\"hs-hint\">The floating buttons over the map: how big, which side, and which ones.</div>" +
              "<div class=\"hs-scales\" id=\"hsCtrlSize\">" +
              CTRL_SIZES.map(function (c) {
                var on = lay.size === c.id;
                return "<button type=\"button\" class=\"hs-scale" + (on ? " on" : "") +
                  "\" data-size=\"" + c.id + "\" aria-pressed=\"" + (on ? "true" : "false") + "\">" +
                  "<span class=\"hs-size-dot\" style=\"width:" + c.dot + "px;height:" + c.dot + "px\"></span>" +
                  "<span>" + c.label + "</span></button>";
              }).join("") +
              "</div>" +
              "<label class=\"hs-toggle\"><input type=\"checkbox\" id=\"hsMirror\"" + (lay.mirror ? " checked" : "") +
                "> Mirror left and right, for the left hand</label>" +
              "<div class=\"hs-show\" id=\"hsShow\">" +
              HIDEABLE.map(function (h) {
                var shown = lay.hidden.indexOf(h.key) === -1;
                return "<label class=\"hs-show-row" + (shown ? "" : " hs-show-off") + "\">" +
                  "<input type=\"checkbox\" data-hide=\"" + h.key + "\"" + (shown ? " checked" : "") + ">" +
                  "<i class=\"ll-i " + h.icon + "\" aria-hidden=\"true\"></i>" +
                  "<span>" + h.label + "</span></label>";
              }).join("") +
              "</div>";
          })()
        : "") +
      // The bottom bar's five, as pickers: the same swap a hold on the map
      // does, for a keyboard, a screen reader, or someone who has not found
      // the hold yet.
      (surfId === "root" && document.getElementById("llBar") && w.llBarPool
        ? "<label class=\"hs-lab\">Bottom bar</label>" +
          "<div class=\"hs-hint\">Hold a middle button on the map to swap it, or choose here. Hold Messages or New note for more.</div>" +
          "<div class=\"hs-bar\" id=\"hsBar\">" +
          (function () {
            var pool = w.llBarPool(), keys = w.llBarKeys();
            var corner = w.llBarIsCorner || function () { return false; };
            pool = pool.filter(function (v) { return !corner(v.key); });
            return keys.map(function (k, i) {
              if (corner(k)) return "";
              return "<select data-bar-slot=\"" + i + "\" aria-label=\"Bottom bar button " + (i + 1) + "\">" +
                pool.map(function (v) {
                  return "<option value=\"" + v.key + "\"" + (v.key === k ? " selected" : "") + ">" +
                    String(v.label).replace(/</g, "&lt;") + "</option>";
                }).join("") + "</select>";
            }).join("");
          })() +
          "</div>" +
          (w.llBarSwapCorners
            ? "<label class=\"hs-toggle\"><input type=\"checkbox\" id=\"hsBarSwap\"" +
              (w.llBarCornersSwapped && w.llBarCornersSwapped() ? " checked" : "") +
              "> Swap Messages and New note</label>"
            : "") +
          // The first-visit questionnaire again (index.html _llInterestQuiz).
          (w._llInterestQuiz
            ? "<button type=\"button\" class=\"hs-redo\" id=\"hsBarQuiz\">Pick for me again…</button>"
            : "")
        : "") +
      (surfId === "root" && window.LL_VIEWS && window.LL_VIEWS.length
        ? "<label class=\"hs-lab\">" + (document.getElementById("llBar") ? "Bottom bar menu" : "Centre button") + "</label>" +
          "<div class=\"hs-hint\">" + (document.getElementById("llBar")
            ? "What holding a bottom button offers, in this order. The eye takes a thing out of that menu — it stays reachable everywhere else it lives."
            : "Drag to reorder the wheel. The eye takes a spoke off the wheel — the feature stays reachable everywhere else it lives.") + "</div>" +
          "<div class=\"hs-wheel\" id=\"hsWheel\">" +
          (function () {
            var lay = (function () {
              var w = (t.layout && t.layout.wheel) || {};
              return { order: Array.isArray(w.order) ? w.order : [],
                       hidden: Array.isArray(w.hidden) ? w.hidden : [] };
            })();
            var byKey = {};
            window.LL_VIEWS.forEach(function (v) { byKey[v.key] = v; });
            var ordered = [];
            lay.order.forEach(function (k) {
              if (byKey[k]) { ordered.push(byKey[k]); delete byKey[k]; }
            });
            window.LL_VIEWS.forEach(function (v) { if (byKey[v.key]) ordered.push(v); });
            return ordered.map(function (v) {
              var off = lay.hidden.indexOf(v.key) !== -1;
              return "<div class=\"hs-spoke" + (off ? " hs-spoke-off" : "") +
                "\" data-spoke=\"" + v.key + "\">" +
                "<span class=\"ll-grip hs-spoke-grip\" aria-hidden=\"true\"></span>" +
                "<i class=\"ll-i " + v.icon + "\" aria-hidden=\"true\"></i>" +
                "<span class=\"hs-spoke-lbl\">" + v.label + "</span>" +
                "<button type=\"button\" class=\"hs-spoke-eye\" title=\"" +
                  (off ? "Show on the wheel" : "Hide from the wheel") +
                "\" aria-pressed=\"" + (off ? "true" : "false") + "\">" +
                "<i class=\"ll-i ll-i-eye\" aria-hidden=\"true\"></i>" +
                "</button></div>";
            }).join("");
          })() +
          "</div>"
        : "") +
      "<label class=\"hs-lab\">UI font</label>" +
      "<select id=\"hsFont\">" + opts(FONTS, spec.font) + "</select>" +
      "<label class=\"hs-lab\">Title font</label>" +
      "<select id=\"hsDisplay\">" + opts(FONTS, spec.displayFont) + "</select>" +
      "<label class=\"hs-lab\">Icon set (drawings)</label>" +
      "<div class=\"hs-sets\" id=\"hsSets\">" +
        ICON_SETS.map(function (p) {
          return "<button type=\"button\" class=\"hs-set" + (spec.iconSet === p.id ? " on" : "") +
            "\" data-set=\"" + p.id + "\" aria-pressed=\"" + (spec.iconSet === p.id ? "true" : "false") + "\">" +
            "<i class=\"ll-i ll-i-compose hs-set-preview\" style=\"background-image:url(/static/hud/icons/sets/" +
            p.id + "/compose.png)\" aria-hidden=\"true\"></i>" +
            "<span class=\"hs-set-lab\">" + p.label + "</span></button>";
        }).join("") +
      "</div>" +
      "<label class=\"hs-lab\">Icon material (look pack)</label>" +
      "<div class=\"hs-packs\" id=\"hsPacks\">" +
        PACKS.map(function (p) {
          return "<button type=\"button\" class=\"hs-pack" + (spec.pack === p.id ? " on" : "") + "\" data-pack=\"" + p.id + "\">" + p.label + "</button>";
        }).join("") +
      "</div>" +
      "</div>" +
      "<label class=\"hs-lab\">Default pin style</label>" +
      "<select id=\"hsPinStyle\">" + opts(PIN_STYLE_OPTS, t.pinStyle || "circle") + "</select>" +
      "<label class=\"hs-lab\">Default pin colour</label>" +
      "<select id=\"hsPinColor\">" +
        PIN_COLOR_OPTS.map(function (x) {
          var cur = (t.pinColor === undefined || t.pinColor === null) ? "profile" : t.pinColor;
          return "<option value=\"" + x.id + "\"" + (cur === x.id ? " selected" : "") + ">" + x.label + "</option>";
        }).join("") +
      "</select>" +
      "<button type=\"button\" class=\"hs-reset\" id=\"hsReset\">Reset to Brass / Classic / Auto</button>"
    );
  }

  function writeSpec(t, surfId, k, v) {
    if (surfId === "root") {
      t[k] = v;
    } else {
      t.surfaces = t.surfaces || {};
      t.surfaces[surfId] = t.surfaces[surfId] || {};
      t.surfaces[surfId][k] = v;
    }
    saveTheme(t);
    applyTheme();
  }

  function bindStudio() {
    var t = loadTheme();
    var surfId = studioSurface || "root";
    // One redraw helper, since every Quick control needs the same "apply,
    // then rebuild the body so the preview reflects what was just written"
    // sequence a preset click already uses below.
    // Reuses the SAME t every other handler in this function mutates —
    // writeSpec() writes into it directly rather than a copy, exactly like
    // the preset handler below already relies on — so this stays consistent
    // with every other "apply, then rebuild" call in this file rather than
    // re-parsing localStorage a second time.
    function redrawStudio() {
      var body = document.getElementById("hudStudioBody");
      if (body) { body.innerHTML = studioHTML(t, surfId); bindStudio(); }
    }
    document.querySelectorAll("#hsMode .hs-mode-btn").forEach(function (b) {
      b.onclick = function () {
        studioMode = b.getAttribute("data-hsmode") === "quick" ? "quick" : "advanced";
        redrawStudio();
      };
    });
    var hqBg = document.getElementById("hqBg");
    if (hqBg) hqBg.oninput = function () {
      var spec = mergedSpec(t, surfId);
      var sugg = suggestFromBackground(hqBg.value, { currentAccent: spec.accent });
      writeSpec(t, surfId, "bg", hqBg.value);
      // A background someone is actively dragging writes bg alone on every
      // tick; text/icon only move with it while neither has been hand-picked
      // — the same "untouched follows, touched sticks" rule the swatches use.
      if (!hqTextTouched) writeSpec(t, surfId, "text", sugg.text);
      if (!hqIconTouched) {
        writeSpec(t, surfId, "accent", sugg.icon);
        // Icons stay literal baked brass unless something claims the custom
        // pack — Quick does, since "the icon colour I just suggested" is
        // exactly what it means by icon colour, not what the FIVE named
        // finishes happen to land on. Picking a named pack in Advanced later
        // simply overwrites this field with theirs.
        writeSpec(t, surfId, "pack", "custom");
      }
      redrawStudio();
    };
    var hqTextSwatch = document.getElementById("hqTextSwatch");
    var hqIconSwatch = document.getElementById("hqIconSwatch");
    var hqTextPick = document.getElementById("hqTextPick");
    var hqIconPick = document.getElementById("hqIconPick");
    if (hqTextSwatch && hqTextPick) hqTextSwatch.onclick = function () { hqTextPick.click(); };
    if (hqIconSwatch && hqIconPick) hqIconSwatch.onclick = function () { hqIconPick.click(); };
    if (hqTextPick) hqTextPick.oninput = function () {
      hqTextTouched = true;
      writeSpec(t, surfId, "text", hqTextPick.value);
      redrawStudio();
    };
    if (hqIconPick) hqIconPick.oninput = function () {
      hqIconTouched = true;
      writeSpec(t, surfId, "accent", hqIconPick.value);
      writeSpec(t, surfId, "pack", "custom");
      redrawStudio();
    };
    var hqUnpick = document.getElementById("hqUnpick");
    if (hqUnpick) hqUnpick.onclick = function () {
      hqTextTouched = false;
      hqIconTouched = false;
      var spec = mergedSpec(t, surfId);
      var bg = spec.bg || mixHex(LIGHT_SLATE, DARK_SLATE, resolvedDarkness(t) / 100);
      var sugg = suggestFromBackground(bg, { currentAccent: spec.accent });
      writeSpec(t, surfId, "text", sugg.text);
      writeSpec(t, surfId, "accent", sugg.icon);
      writeSpec(t, surfId, "pack", "custom");
      redrawStudio();
    };
    // A preset writes its whole coordinated set at once. On the root that
    // includes darkness — the mood is part of the look — but on a single
    // surface it stays colour-only: darkness is one dial for the whole app,
    // and a preset chosen for the composer has no business flipping night on
    // everything else.
    document.querySelectorAll("#hsPresets .hs-preset").forEach(function (b) {
      b.onclick = function () {
        var pr = null;
        for (var i = 0; i < THEME_PRESETS.length; i++) {
          if (THEME_PRESETS[i].id === b.getAttribute("data-preset")) pr = THEME_PRESETS[i];
        }
        if (!pr) return;
        var keys = { accent: pr.accent, bg: pr.bg,
                     bg2: pr.bg2 || (surfId === "root" ? "" : "solid"),
                     glass: pr.glass, trim: pr.trim };
        if (surfId === "root") {
          Object.keys(keys).forEach(function (k) { t[k] = keys[k]; });
          t.darkness = pr.darkness;
          try { localStorage.setItem("ll_theme", pr.darkness >= DARKNESS_FLIP ? "dark" : "light"); } catch (e) {}
        } else {
          t.surfaces = t.surfaces || {};
          t.surfaces[surfId] = t.surfaces[surfId] || {};
          Object.keys(keys).forEach(function (k) { t.surfaces[surfId][k] = keys[k]; });
        }
        saveTheme(t);
        applyTheme();
        var body = document.getElementById("hudStudioBody");
        if (body) { body.innerHTML = studioHTML(t, surfId); bindStudio(); }
      };
    });
    // ── Bottom bar: one picker per slot ───────────────────────────────────
    (function () {
      var bar = document.getElementById("hsBar");
      if (!bar || !w.llBarSet) return;
      bar.querySelectorAll("select[data-bar-slot]").forEach(function (sel) {
        sel.onchange = function () {
          w.llBarSet(parseInt(sel.getAttribute("data-bar-slot"), 10), sel.value);
          // Picking a key another slot held trades the two — redraw to show it.
          var body = document.getElementById("hudStudioBody");
          if (body) { body.innerHTML = studioHTML(loadTheme(), surfId); bindStudio(); }
        };
      });
    })();
    (function () {
      var sw = document.getElementById("hsBarSwap");
      if (!sw || !w.llBarSwapCorners) return;
      sw.onchange = function () { w.llBarSwapCorners(!!sw.checked); };
    })();
    (function () {
      var q = document.getElementById("hsBarQuiz");
      if (!q || !w._llInterestQuiz) return;
      q.onclick = function () {
        if (w.llCloseStudio) w.llCloseStudio();
        w._llInterestQuiz();
      };
    })();
    // ── Centre button: reorder and hide the wheel's spokes ────────────────
    // Uniform-height rows, so the reorder is the simple pointer form: track
    // dy, slot = round(dy / rowHeight). No HTML5 DnD — dragstart never fires
    // from a touchscreen, and this sheet is used mostly from one.
    (function () {
      var wrap = document.getElementById("hsWheel");
      if (!wrap) return;
      function readLay() {
        var w = (t.layout && t.layout.wheel) || {};
        return { order: Array.isArray(w.order) ? w.order.slice() : [],
                 hidden: Array.isArray(w.hidden) ? w.hidden.slice() : [] };
      }
      function writeLay(lay) {
        t.layout = t.layout || {};
        t.layout.wheel = lay;
        saveTheme(t);
        // The wheel rebuilds per open, but the button's face and badge are
        // live now — the current view may just have been hidden from under it.
        if (w.llSyncFeatureBtn) w.llSyncFeatureBtn();
        if (w._llFeatureBadgeSync) w._llFeatureBadgeSync();
        var body = document.getElementById("hudStudioBody");
        if (body) { body.innerHTML = studioHTML(t, surfId); bindStudio(); }
      }
      function domOrder() {
        return Array.prototype.map.call(
          wrap.querySelectorAll(".hs-spoke"),
          function (r) { return r.getAttribute("data-spoke"); });
      }
      wrap.querySelectorAll(".hs-spoke").forEach(function (row) {
        var eye = row.querySelector(".hs-spoke-eye");
        if (eye) eye.onclick = function () {
          var lay = readLay();
          var key = row.getAttribute("data-spoke");
          var i = lay.hidden.indexOf(key);
          if (i !== -1) lay.hidden.splice(i, 1);
          else {
            // The last visible spoke stays: a wheel with no spokes is a
            // button that opens nothing.
            var visible = domOrder().filter(function (k) {
              return lay.hidden.indexOf(k) === -1;
            });
            if (visible.length <= 1) return;
            lay.hidden.push(key);
          }
          lay.order = domOrder();
          writeLay(lay);
        };
        var grip = row.querySelector(".hs-spoke-grip");
        if (grip) grip.addEventListener("pointerdown", function (e) {
          e.preventDefault();
          var rows = Array.prototype.slice.call(wrap.querySelectorAll(".hs-spoke"));
          var idx = rows.indexOf(row);
          var h = row.offsetHeight + 6;   // row + gap
          var y0 = e.clientY, to = idx;
          row.classList.add("hs-spoke-drag");
          function mv(ev) {
            var dy = ev.clientY - y0;
            to = Math.max(0, Math.min(rows.length - 1, idx + Math.round(dy / h)));
            row.style.transform = "translateY(" + dy + "px)";
            rows.forEach(function (r, i) {
              if (r === row) return;
              var shift = 0;
              if (idx < to && i > idx && i <= to) shift = -h;
              if (idx > to && i >= to && i < idx) shift = h;
              r.style.transform = shift ? "translateY(" + shift + "px)" : "";
            });
          }
          function upEnd() {
            document.removeEventListener("pointermove", mv);
            document.removeEventListener("pointerup", upEnd);
            document.removeEventListener("pointercancel", upEnd);
            rows.forEach(function (r) { r.style.transform = ""; r.classList.remove("hs-spoke-drag"); });
            if (to !== idx) {
              var keys = domOrder();
              var k = keys.splice(idx, 1)[0];
              keys.splice(to, 0, k);
              var lay = readLay();
              lay.order = keys;
              writeLay(lay);
            }
          }
          document.addEventListener("pointermove", mv);
          document.addEventListener("pointerup", upEnd);
          document.addEventListener("pointercancel", upEnd);
        });
      });
    })();
    // ── Controls: size / mirror / shown ────────────────────────────────────
    function writeLayout(k, v) {
      t.layout = t.layout || {};
      t.layout[k] = v;
      saveTheme(t);
      applyTheme();
      redrawStudio();
    }
    document.querySelectorAll("#hsCtrlSize .hs-scale").forEach(function (b) {
      b.onclick = function () { writeLayout("size", b.getAttribute("data-size") || "default"); };
    });
    var mir = document.getElementById("hsMirror");
    if (mir) mir.onchange = function () { writeLayout("mirror", !!mir.checked); };
    document.querySelectorAll("#hsShow input[data-hide]").forEach(function (cb) {
      cb.onchange = function () {
        var key = cb.getAttribute("data-hide");
        var hidden = layoutOf(t).hidden.slice();
        var i = hidden.indexOf(key);
        if (cb.checked && i !== -1) hidden.splice(i, 1);
        if (!cb.checked && i === -1) hidden.push(key);
        writeLayout("hidden", hidden);
      };
    });
    document.querySelectorAll("#hsScales .hs-scale").forEach(function (b) {
      b.onclick = function () {
        t.textScale = Number(b.getAttribute("data-scale")) || 1;
        saveTheme(t);
        applyTheme();
        var body = document.getElementById("hudStudioBody");
        if (body) { body.innerHTML = studioHTML(t, surfId); bindStudio(); }
      };
    });
    document.querySelectorAll("#hsSurfs .hs-surf").forEach(function (b) {
      b.onclick = function () {
        studioSurface = b.getAttribute("data-surf");
        var body = document.getElementById("hudStudioBody");
        if (body) { body.innerHTML = studioHTML(t, studioSurface); bindStudio(); }
      };
    });
    var inh = document.getElementById("hsInherit");
    if (inh) inh.onchange = function () {
      t.surfaces = t.surfaces || {};
      if (inh.checked) delete t.surfaces[surfId];
      else t.surfaces[surfId] = JSON.parse(JSON.stringify(mergedSpec(t, "root")));
      saveTheme(t);
      applyTheme();
      var body = document.getElementById("hudStudioBody");
      if (body) { body.innerHTML = studioHTML(t, surfId); bindStudio(); }
    };
    document.querySelectorAll("#hsLook .hs-look-btn").forEach(function (b) {
      b.onclick = function () {
        var val = b.getAttribute("data-look") || "auto";
        localStorage.setItem("ll_theme", val);
        // 'auto' means follow the system, so it has no amount of its own — but
        // it should not destroy one either. Overwriting here meant a custom
        // darkness was gone the moment someone tried Auto, with no way back to
        // it; resolvedDarkness already returns the system value while auto is
        // selected, so leaving the stored amount alone costs nothing and
        // restores it the moment they choose Light or Dark again.
        if (val !== "auto") t.darkness = defaultDarkness(val);
        saveTheme(t);
        applyTheme();
        if (typeof w._applyTheme === "function") w._applyTheme(val);
        var body = document.getElementById("hudStudioBody");
        if (body) { body.innerHTML = studioHTML(t, surfId); bindStudio(); }
      };
    });
    var dk = document.getElementById("hsDarkness");
    if (dk) dk.oninput = function () {
      var n = Math.max(0, Math.min(100, Number(dk.value) || 0));
      var was = lookMode();
      var now = n >= DARKNESS_FLIP ? "dark" : "light";
      t.darkness = n;
      localStorage.setItem("ll_theme", now);
      saveTheme(t);
      applyTheme();
      // The Light/Dark buttons above call w._applyTheme; this path never did,
      // so dragging across the flip repainted the panels and left the rest of
      // the app on the old theme — the basemap style, _linesApplyTheme() on
      // drawn lines, the Mapbox popup tips, and the teardown of the
      // prefers-color-scheme listener, which then sat live and could stomp
      // this choice later.
      //
      // Edge-triggered on purpose: oninput fires for every pixel of the drag
      // and _applyTheme swaps the basemap, so calling it per tick would thrash
      // the map. Only the crossing matters.
      if (now !== was && typeof w._applyTheme === "function") w._applyTheme(now);
      var el = document.getElementById("hsDarkVal");
      if (el) el.textContent = Math.round(n) + "%";
      document.querySelectorAll("#hsLook .hs-look-btn").forEach(function (x) {
        var on = x.getAttribute("data-look") === lookMode();
        x.classList.toggle("on", on);
        x.setAttribute("aria-pressed", on ? "true" : "false");
      });
    };
    var acc = document.getElementById("hsAccent");
    var gl = document.getElementById("hsGlass");
    var tr = document.getElementById("hsTrim");
    var fo = document.getElementById("hsFont");
    var di = document.getElementById("hsDisplay");
    if (acc) acc.oninput = function () { writeSpec(t, surfId, "accent", acc.value); };
    var bgc = document.getElementById("hsBg");
    if (bgc) bgc.oninput = function () { writeSpec(t, surfId, "bg", bgc.value); };
    if (gl) gl.oninput = function () {
      writeSpec(t, surfId, "glass", gl.value);
      var el = document.getElementById("hsGlassVal");
      if (el) el.textContent = gl.value + "%";
    };
    if (tr) tr.oninput = function () {
      writeSpec(t, surfId, "trim", tr.value);
      var el = document.getElementById("hsTrimVal");
      if (el) el.textContent = tr.value + "%";
    };
    if (fo) fo.onchange = function () { writeSpec(t, surfId, "font", fo.value); };
    if (di) di.onchange = function () { writeSpec(t, surfId, "displayFont", di.value); };
    document.querySelectorAll("#hsPacks .hs-pack").forEach(function (b) {
      b.onclick = function () {
        writeSpec(t, surfId, "pack", b.getAttribute("data-pack"));
        document.querySelectorAll("#hsPacks .hs-pack").forEach(function (x) { x.classList.toggle("on", x === b); });
      };
    });
    document.querySelectorAll("#hsSets .hs-set").forEach(function (b) {
      b.onclick = function () {
        writeSpec(t, surfId, "iconSet", b.getAttribute("data-set"));
        document.querySelectorAll("#hsSets .hs-set").forEach(function (x) {
          var on = x === b;
          x.classList.toggle("on", on);
          x.setAttribute("aria-pressed", on ? "true" : "false");
        });
      };
    });
    var ps = document.getElementById("hsPinStyle");
    if (ps) ps.onchange = function () {
      t.pinStyle = ps.value || "circle";
      saveTheme(t);
    };
    var pc = document.getElementById("hsPinColor");
    if (pc) pc.onchange = function () {
      t.pinColor = pc.value;
      saveTheme(t);
    };
    var rs = document.getElementById("hsReset");
    if (rs) rs.onclick = function () {
      t = {};
      studioSurface = "root";
      localStorage.setItem("ll_theme", "auto");
      saveTheme(t);
      applyTheme();
      if (typeof w._applyTheme === "function") w._applyTheme("auto");
      var body = document.getElementById("hudStudioBody");
      if (body) { body.innerHTML = studioHTML(t, "root"); bindStudio(); }
    };
  }

  w.llOpenStudio = function () {
    if (w._ftMarkUsed) w._ftMarkUsed("customize");
    var ov = document.getElementById("hudStudioOverlay");
    var st = document.getElementById("hudStudio");
    var body = document.getElementById("hudStudioBody");
    if (body) body.innerHTML = studioHTML();
    bindStudio();
    if (ov) { ov.style.display = "block"; ov.classList.add("ll-open"); }
    if (st) st.classList.add("ll-open");
  };
  w._llPinDefaults = function () {
    var t = loadTheme();
    return {
      style: t.pinStyle || "circle",
      color: (t.pinColor === undefined || t.pinColor === null) ? "profile" : t.pinColor
    };
  };
  w.llCloseStudio = function () {
    var ov = document.getElementById("hudStudioOverlay");
    var st = document.getElementById("hudStudio");
    if (st) st.classList.remove("ll-open");
    if (ov) { ov.style.display = "none"; ov.classList.remove("ll-open"); }
  };

  function installThemeBridge() {
    if (typeof w._applyTheme !== "function") {
      setTimeout(installThemeBridge, 80);
      return;
    }
    if (w._applyTheme._llHud) return;
    var orig = w._applyTheme;
    function bridged(theme) {
      orig(theme);
      applyTheme();
    }
    bridged._llHud = true;
    w._applyTheme = bridged;
  }
  installThemeBridge();

  applyTheme();
  w.llSyncUnderHeader();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      applyTheme();
      w.llSyncUnderHeader();
      llSweepCloseMarks(document);
    });
  }
  window.addEventListener("resize", function () { w.llSyncUnderHeader(); });
  /* …and whenever the header itself changes size, for whatever reason. Parse
     time, DOMContentLoaded, resize and fonts.ready between them cover a
     rotation and a font swap — but NOT a safe-area inset that arrives after
     first paint, which is what a notched phone does. Measured with a 59px
     inset: the header stood 132px tall while --ll-top-chrome still said 81,
     and the flight bar sat across the search field and the avatar. An observer
     on the element cannot go stale, whatever moved it. */
  try {
    if (typeof ResizeObserver !== "undefined") {
      var _hdrRO = new ResizeObserver(function () {
        try { w.llSyncUnderHeader(); } catch (e) {}
      });
      var _hdrWatch = function () {
        var h = document.querySelector("header");
        if (h) _hdrRO.observe(h);
        // The pill bar too: it wraps, and its pills arrive after boot. Only
        // re-measured on a rebuild before, so in flight --ll-qs-bar-h could
        // lag the real bar and the fly bar overlapped it (3px on desktop).
        var qb = document.getElementById("quickSearchBar");
        if (qb) _hdrRO.observe(qb);
      };
      if (document.readyState === "loading")
        document.addEventListener("DOMContentLoaded", _hdrWatch);
      else _hdrWatch();
    }
  } catch (e) {}
  /* The display faces are font-display:swap, so the header can be laid out
     once with fallback metrics and again when the real face arrives — a
     reflow that lands after DOMContentLoaded and moves the very thing this
     measures. Cheap to re-read, and it is the last thing that can move. */
  try {
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () { w.llSyncUnderHeader(); });
    }
  } catch (e) {}

  /* ── Feature button engine (moved out of templates/index.html) ─────
     It was inline in the signed-in template, which is why the
     logged-out map could never have it: preview.html and index.html
     share only this file and hud.css. Geometry lives in hud.css for
     the same reason. */

  // ── The feature button: one control for "where am I working" ─────────────
  // Lives here, not in a template, because there are two maps: the signed-in
  // app and the logged-out one are separate templates that share only this file
  // and hud.css. The engine is the same in both; the VIEWS are not, so each
  // page supplies its own window.LL_VIEWS and this drives whatever it finds.
  //
  // It replaced two things in the signed-in app: the left grid popover (eight
  // icon rows, opened by a button whose own icon never said what it did) and
  // the centred Browse pill. Thirteen controls were permanently on screen and
  // none of them said which part of the app you were in.
  //
  // The contract is the one _modeSwitchTo already states for map/orient/AR: the
  // views own their own transitions, and this only picks the entry point for the
  // current → desired pair and mirrors the result onto the button. Nothing here
  // reimplements a panel; every open/close below is the function that already
  // existed, and each view reports its own open-ness because the panels signal
  // it four different ways (a bespoke class, dialog.open, .ll-open, and Browse's
  // display) and unifying them would mean editing seven working panels.
  const LL_FEATURE_KEY = 'll_feature';

  // Per-view "something new" counts, published by whoever counts them
  // (index.html's _fsUpdateBrowseBadge and _setGameIntroBadge) and read by the
  // button and the wheel. A count painted directly on the button was the old
  // behaviour and it lied as soon as the button read "Planner".
  // Additive, not a fresh object: a page may already have published a count
  // before this file's own bookkeeping runs.
  window._llUnseen = window._llUnseen || {};

  function _llHasCls(id, cls) {
      const n = document.getElementById(id);
      return !!n && n.classList.contains(cls);
  }
  function _llDlgOpen(id) {
      const n = document.getElementById(id);
      return !!n && !!n.open;
  }
  function _llDlgClose(id) {
      const n = document.getElementById(id);
      if (n && n.open && n.close) { try { n.close(); } catch (e) {} }
  }
  // Exported because the descriptors live in the PAGE, not in here: index.html
  // supplies seven views, preview.html supplies the handful a logged-out
  // visitor can actually use, and both write their isOpen tests with these.
  window.llHasCls = _llHasCls;
  window.llDlgOpen = _llDlgOpen;
  window.llDlgClose = _llDlgClose;

  // Every view the button can wear: the spokes, then the centre button's
  // People ring (10-08: "selecting from this new tier should also set the
  // center button"). The ring is built per call, so its gates are read now.
  function _llAllViews() {
      var all = (window.LL_VIEWS || []).slice();
      // …and the bottom bar's extras that are views (Messages). Post is an
      // action, with no open-ness to read, so it never joins this list.
      (window.LL_BAR_EXTRAS || []).forEach(function (x) {
          if (x && x.open && x.isOpen && x.close) all.push(x);
      });
      var up = window._llPeopleTier ? (window._llPeopleTier() || []) : [];
      up.forEach(function (u) { if (u && u.open && u.isOpen && u.close) all.push(u); });
      return all;
  }
  function _llView(key) {
      var all = _llAllViews();
      for (let i = 0; i < all.length; i++) {
          if (all[i].key === key) return all[i];
      }
      return null;
  }
  // ── Whose wheel is it, anyway ────────────────────────────────────────────
  // The spokes a person actually uses are not the spokes we shipped, and the
  // order they reach for them in is not registry order. `layout.wheel` in the
  // theme blob holds their answer: an order array and a hidden set, edited in
  // Customize HUD. The REGISTRY is untouched — a hidden spoke is off the
  // wheel, not out of the app, so every other door to that feature (quick
  // links, panels, other menus) keeps working.
  function _llWheelLayout() {
      try {
          var t = JSON.parse(localStorage.getItem('ll_hud_theme') || '{}');
          var w = (t.layout && t.layout.wheel) || {};
          return { order: Array.isArray(w.order) ? w.order : [],
                   hidden: Array.isArray(w.hidden) ? w.hidden : [] };
      } catch (e) { return { order: [], hidden: [] }; }
  }
  // The registry, in the person's order, minus what they hid. Keys the order
  // does not know (a spoke added after they arranged things — Admin is pushed
  // late for admins) append in registry order rather than vanishing; keys the
  // registry does not know (this page has fewer views than the one where the
  // order was saved) are ignored rather than crashing.
  function _llOrderedViews() {
      var views = window.LL_VIEWS || [];
      var lay = _llWheelLayout();
      var byKey = {};
      views.forEach(function (v) { byKey[v.key] = v; });
      var out = [];
      lay.order.forEach(function (k) {
          if (byKey[k]) { out.push(byKey[k]); delete byKey[k]; }
      });
      views.forEach(function (v) { if (byKey[v.key]) out.push(v); });
      var vis = out.filter(function (v) { return lay.hidden.indexOf(v.key) === -1; });
      // Everything hidden is a wheel with no spokes and a button that opens
      // nothing. The full list is the only sane reading of that state.
      return vis.length ? vis : out;
  }
  window._llOrderedViews = _llOrderedViews;
  function _llCur() {
      let k = null;
      try { k = localStorage.getItem(LL_FEATURE_KEY); } catch (e) {}
      if (!_llView(k)) return 'browse';
      // The remembered view may have been hidden since. The button must not
      // keep pointing at a spoke the wheel no longer offers — fall back to
      // the first visible one.
      var lay = _llWheelLayout();
      if (lay.hidden.indexOf(k) !== -1) {
          var vis = _llOrderedViews();
          return vis.length ? vis[0].key : k;
      }
      return k;
  }
  function _llSetCur(key) {
      if (!_llView(key)) return;
      try { localStorage.setItem(LL_FEATURE_KEY, key); } catch (e) {}
  }
  function _llIsOpen(v) {
      try { return !!v.isOpen(); } catch (e) { return false; }
  }

  // ── The button's own state ───────────────────────────────────────────────
  // While a view is open the button is not the way back out of it, and cannot
  // be: every one of these panels lays a .ll-scrim over the whole viewport at
  // z-index 8200, and the button sits in the map-chrome band at 4500. Raising it
  // above the scrim would only put it on top of the panel's own content. So it
  // steps aside, and the panel's X / scrim / Escape / hardware back close it —
  // which is exactly what Browse already did for itself with _fsCollapseFeed.
  let _llWatch = null;
  function _llWatchViews() {
      // Views closed by their own X or scrim never call back here, so the class
      // would latch on and the button would never return. This runs only while
      // something is open and stops itself the moment nothing is.
      if (_llWatch) return;
      _llWatch = setInterval(function () {
          if (!_llAllViews().some(_llIsOpen)) {
              clearInterval(_llWatch);
              _llWatch = null;
              window.llSyncFeatureBtn();
          }
      }, 350);
  }

  window.llSyncFeatureBtn = function () {
      if (_llSyncBar()) return;
      const btn = document.getElementById('llFeatureBtn');
      if (!btn) return;
      const v = _llView(_llCur());
      if (!v) return;
      const anyOpen = _llAllViews().some(_llIsOpen);
      document.body.classList.toggle('ll-view-open', anyOpen);
      if (anyOpen) { _llWatchViews(); _llWheelDown(); _llOptsDown(); }
      const ico = document.getElementById('llFeatureIcon');
      const lbl = document.getElementById('llFeatureLabel');
      if (ico) ico.className = 'll-i ' + v.icon;
      if (lbl) lbl.textContent = v.label;
      const tip = (_llIsOpen(v) ? 'Close ' : 'Open ') + v.label +
                  ' · hold to switch view · swipe up for options';
      btn.title = tip;
      // hud.js rewrites title into data-ll-tip the first time it is hovered, and
      // reads that in preference afterwards — so a title-only update would leave
      // the tip naming whichever view was current when the page loaded.
      if (btn.hasAttribute('data-ll-tip')) btn.setAttribute('data-ll-tip', tip);
      btn.classList.toggle('llf-open', _llIsOpen(v));
      window._llFeatureBadgeSync();
  };

  // The current view's count reads as a number; anything waiting in one of the
  // other six reads as a dot, because a number on a button labelled something
  // else is a claim about the wrong view.
  window._llFeatureBadgeSync = function () {
      if (_llBarBadges()) return;
      const btn = document.getElementById('llFeatureBtn');
      if (!btn) return;
      const u0 = window._llUnseen || {};
      // A count on a hidden spoke would put an unclearable number on the button.
      // Only keys that are still spokes: 'people' was one until 10-08, and a
      // person who hid it then would otherwise lose every friend request and
      // notification from this badge, with no spoke left to un-hide.
      const _hid = _llWheelLayout().hidden.filter(function (k) { return !!_llView(k); });
      let total = 0;
      Object.keys(u0).forEach(function (k) {
          if (_hid.indexOf(k) === -1) total += (u0[k] || 0);
      });
      let b = document.getElementById('llFeatureBadge');
      if (!total) { if (b) b.remove(); return; }
      if (!b) {
          b = document.createElement('span');
          b.id = 'llFeatureBadge';
          btn.appendChild(b);
      }
      // The SUM across every visible spoke, always as a number. It used to
      // show only the current view's count and a bare dot for everything
      // else — a dot that says "something, somewhere" answers nothing, and
      // the wheel's per-spoke chips now say exactly where.
      b.classList.remove('llf-dot');
      b.textContent = total > 99 ? '99+' : String(total);
  };

  // ── Open / close / toggle ────────────────────────────────────────────────
  window.llOpenView = function (key) {
      const v = _llView(key);
      if (!v) return;
      _llSetCur(v.key);
      // Peer views close first. Games and Lists are modal <dialog>s, and a
      // dialog opened over a dialog puts the older one in the top layer
      // underneath the new one, where its buttons still take clicks nobody can
      // see landing — the same trap documented at the live-profile hand-off.
      _llAllViews().forEach(function (o) {
          if (o.key !== v.key && _llIsOpen(o)) { try { o.close(); } catch (e) {} }
      });
      // The discovery chips watch for a feature being *used*. _openDayPlanner
      // marked the planner; _openDayPlannerFull does not, so the switch above
      // would otherwise leave the day-3 chip knocking at someone who lives in
      // the planner.
      if (window._ftMarkUsed) { try { window._ftMarkUsed(v.ftKey || v.key); } catch (e) {} }
      try { v.open(); } catch (e) {}
      // Some openers are async (Games). Read open-ness after the frame they
      // paint in, not off a Promise nobody awaited.
      window.llSyncFeatureBtn();
      requestAnimationFrame(function () { window.llSyncFeatureBtn(); });
  };
  window.llCloseView = function (key) {
      const v = _llView(key || _llCur());
      if (!v) return;
      try { v.close(); } catch (e) {}
      window.llSyncFeatureBtn();
  };
  let _llBusyUntil = 0;
  window.llToggleView = function (key) {
      const v = _llView(key || _llCur());
      if (!v) return;
      // Views that animate themselves shut are still mid-exit for a while after
      // close() returns, and reopening inside that window lets the exit's own
      // timer land on the freshly opened panel — Lists closes 310ms late and
      // would reopen off-screen. One guard, long enough to cover the longest.
      if (Date.now() < _llBusyUntil) return;
      if (_llIsOpen(v)) {
          _llBusyUntil = Date.now() + (v.closeMs || 0);
          window.llCloseView(v.key);
      } else {
          window.llOpenView(v.key);
      }
  };

  // ── The wheel ────────────────────────────────────────────────────────────
  // Built on open and removed on close rather than hidden: a body-appended
  // layer that outlives the gesture that made it strands over the map
  // (docs/z-index.md rule 3).
  // Always <body>, never re-parented into an open modal. The usual escape
  // hatch — hosting a body-appended popover inside whichever modal <dialog>
  // owns the top layer — does not work for a bottom-centre arc: #gameModal is
  // overflow:hidden at 540x680 and #noteListPanel is a 340px left drawer, so
  // either one clips the wheel to nothing. It is moot anyway, because while a
  // modal dialog is up its ::backdrop sits above this whole band and the button
  // cannot be pressed at all. _llModalUp() is the guard that says so out loud.
  function _llWheelHost() { return document.body; }

  function _llModalUp() {
      try { return !!document.querySelector('dialog[open]:modal'); } catch (e) {}
      return false;
  }
  // ── One click, eaten ─────────────────────────────────────────────────────
  // A release the engine has already answered (a tap, a hold's pick, a
  // swipe) must not ALSO fire the click the browser synthesises for it. One
  // capture-phase swallow, armed for a single event.
  //
  // It is disarmed by whichever comes first: that click; 400ms; or a NEW
  // pointerdown anywhere. The third is what makes the next tap safe. A finger
  // that drifted past the browser's own tap slop still lifts on the button —
  // the engine runs the tap (the ＋ fans) — but Safari and Chrome then
  // synthesise no click at all, so the eater used to sit armed for 400ms and
  // eat the next thing tapped: the spoke, the chip, the tile. Owner, 11-04:
  // "the note form is often insensitive / a single tap often doesn't open the
  // new item". A fresh press means the release's click is never coming.
  // `keep(ev)` — optional — says a click is NOT ours to eat (a multi anchor's
  // wheel, which stays up to be tapped again).
  function _llEatNextClick(keep) {
      var t = 0;
      function off() {
          document.removeEventListener('click', eat, true);
          document.removeEventListener('pointerdown', off, true);
          if (t) { clearTimeout(t); t = 0; }
      }
      function eat(ev) {
          if (keep && keep(ev)) return;
          ev.stopPropagation();
          ev.preventDefault();
          off();
      }
      document.addEventListener('click', eat, true);
      document.addEventListener('pointerdown', off, true);
      t = setTimeout(off, 400);
  }
  // "Is the finger still on the button?" — measured at the press and asked on
  // every move and at the lift, so the answer must not cost a layout read.
  function _llBtnRect(btn) {
      try { return btn.getBoundingClientRect(); } catch (e) { return null; }
  }
  function _llOnRect(r, x, y, pad) {
      if (!r || x == null || y == null) return false;
      return x >= r.left - pad && x <= r.right + pad &&
             y >= r.top - pad && y <= r.bottom + pad;
  }
  // ── The arc engine ───────────────────────────────────────────────────────
  // This began as one hard-coded gesture on #llFeatureBtn. The map button now
  // wants the same hold-fan-drag-pick, from a different corner, over a
  // different list — so every literal that used to sit inline is a spec field.
  //
  // The feature spec below restates today's constants exactly (ax .5 / ay 0 /
  // 198-342 / 84-118 / pad 44 / clamp off), which is what makes this a
  // refactor rather than a redesign: with those values the arithmetic below
  // reduces, term for term, to the code it replaced. The static test pins
  // every one of those numbers for that reason.
  var _llArcs = [];
  // Named key by key on purpose, and shared by both arcs a spec can carry:
  // normalising into a FRESH object silently drops anything unlisted, which is
  // how the first attempt at rMaxWide changed nothing at all.
  function _llArcNorm(a) {
      a = a || {};
      return {
          ax:   a.ax   == null ? 0.5 : a.ax,   // fraction of width  → origin x
          ay:   a.ay   == null ? 0   : a.ay,   // fraction of height → origin y
          a0:   a.a0   == null ? 198 : a.a0,   // screen degrees, y down, 270 = up
          a1:   a.a1   == null ? 342 : a.a1,
          rMin: a.rMin == null ? 84  : a.rMin,
          rMax: a.rMax == null ? 118 : a.rMax,
          rPad: a.rPad == null ? 44  : a.rPad,
          clamp: !!a.clamp,
          // Optional: a larger cap used only once the wheel is crowded
          // (> 6 items). Normalising into a FRESH object means every key has
          // to be named here — an unlisted one is silently dropped, which is
          // how the first attempt at this changed nothing at all.
          rMaxWide: a.rMaxWide == null ? null : a.rMaxWide
      };
  }
  function _llArcDefaults(spec) {
      spec.arc = _llArcNorm(spec.arc);
      // Optional second geometry, used only when the wheel is opened at a
      // POINT rather than off its button — a spot in the middle of the map has
      // room on every side, so a fan that hangs off a corner is the wrong
      // shape for it. Falls back to the anchor's own arc.
      spec.arcAt = spec.arcAt ? _llArcNorm(spec.arcAt) : null;
      if (spec.blockWhenViewOpen == null) spec.blockWhenViewOpen = true;
      if (spec.surface == null) spec.surface = 'docks';
      if (!spec.unavailable) {
          // Guarded, because preview.html has no showToast at all.
          spec.unavailable = function (item) {
              if (item && item.why && window.showToast) window.showToast(item.why);
          };
      }
      return spec;
  }
  function _llArcSpec(id) {
      for (var i = 0; i < _llArcs.length; i++) if (_llArcs[i].id === id) return _llArcs[i];
      return null;
  }
  // Copy the docks surface's theming onto a layer that did not exist at boot.
  // SURFACE_HOSTS is stamped by querySelector inside applyTheme(), and the arc
  // layers are built on arm and removed on release — so they were never in the
  // DOM when the stamping ran, and never picked up the surface's icon set or
  // pack. Stamping at build time is the only moment they exist.
  function _llStamp(el, surface) {
      var host = document.getElementById('mapFabStack') ||
                 document.getElementById('llBar') ||
                 document.getElementById('llFeatureBtn');
      if (!host || !el) return;
      ['data-ll-surface', 'data-ll-pack', 'data-ll-set'].forEach(function (k) {
          var v = host.getAttribute(k);
          if (v) el.setAttribute(k, v);
      });
      if (!el.getAttribute('data-ll-surface')) el.setAttribute('data-ll-surface', surface);
  }

  // Reveal a freshly-built layer on the next frame — with a timer behind it.
  //
  // The rAF is what gives the browser a paint boundary between display:none
  // and display:block, so the layer's transition actually runs. But rAF does
  // not fire in a page the browser is not painting: a backgrounded tab, a
  // restored-from-bfcache view, an inactive PWA window. When that happened
  // the layer was fully built, correctly positioned, and permanently
  // invisible — a hold that did nothing, with no error to find.
  //
  // classList.add is idempotent, so whichever lands first wins and the other
  // is a no-op. Timers are throttled too, but they are not SUSPENDED the way
  // rAF is, so this is strictly the more reliable of the two.
  function _llReveal(el) {
      if (!el) return;
      var on = function () { if (el.isConnected) el.classList.add('llf-on'); };
      requestAnimationFrame(on);
      setTimeout(on, 60);
  }

  function _llArcDown(spec) {
      var w = document.getElementById(spec.wheel);
      if (w) w.remove();
      // A wheel opened at a point can leave state behind it — a dropped pin,
      // a place the next note would otherwise inherit. Deferred a turn because
      // this runs BEFORE pick() on the commit path: the spoke has to read that
      // state before it is cleared, and a task queued here lands after it.
      if (spec._atClose) {
          var _f = spec._atClose;
          spec._atClose = null;
          setTimeout(function () { try { _f(); } catch (e) {} }, 0);
      }
      var btn = document.getElementById(spec.btn);
      if (btn) {
          btn.classList.remove('llf-armed');
          btn.setAttribute('aria-expanded', 'false');
      }
  }
  // `at` — {x, y, onClose} — hangs the wheel off a point instead of a button.
  // The biggest radius that still lands every item on screen, for a given
  // origin and sweep. `slack` ignores an axis an item barely reaches toward:
  // on a clamped fan such an item gets nudged a pixel or two by the clamp,
  // and letting it veto the whole circle is how a corner anchor ends up with
  // its items on top of each other.
  function _llArcRoom(cx, cy, a0, a1, n, hdr, slack) {
      var M = 34, W = window.innerWidth, H = window.innerHeight;
      var lo = M, hi = W - M, top = (hdr || 0) + M, bot = H - M;
      var step = n > 1 ? (a1 - a0) / (n - 1) : 0, best = 1e9;
      for (var i = 0; i < n; i++) {
          var a = (a0 + i * step) * Math.PI / 180;
          var c = Math.cos(a), s2 = Math.sin(a);
          if (Math.abs(c)  > slack) best = Math.min(best, ((c  > 0 ? hi : lo) - cx) / c);
          if (Math.abs(s2) > slack) best = Math.min(best, ((s2 > 0 ? bot : top) - cy) / s2);
      }
      return Math.max(0, best);
  }

  function _llArcUp(spec, at) {
      _llArcDown(spec);
      var btn = document.getElementById(spec.btn);
      if (!btn && !at) return null;
      var items = spec.items() || [];
      if (!items.length) return null;
      if (at) spec._atClose = at.onClose || null;
      // spec.anchorRect: fan off something other than the pressed button —
      // the bottom bar's five slots all fan from the bar's middle.
      var r = btn ? ((spec.anchorRect && spec.anchorRect()) || btn.getBoundingClientRect())
                  : { left: at.x, top: at.y, width: 0, height: 0 };
      // The arc hangs off an EDGE of the button, not its centre: measured from
      // the centre, the two end items sit only ~30px away and land in whatever
      // band the button itself is in. ay 0 = top edge (the feature button fans
      // upward), ay 1 = bottom edge (the map button fans downward).
      var A  = at ? (spec.arcAt || spec.arc) : spec.arc;
      var cx = at ? at.x : r.left + r.width  * A.ax;
      var cy = at ? at.y : r.top  + r.height * A.ay;
      // spec.itemSize: a wheel whose items should read larger than the 58px
      // every other wheel uses (the composer's ＋, 10-21). The 46px floor
      // the layout falls back to is the same for every wheel.
      var ITEM = spec.itemSize || 58, AIR = 10, NEED = ITEM + AIR;
      var _hdr2 = parseFloat(getComputedStyle(document.documentElement)
                    .getPropertyValue('--ll-under-header')) || 56;
      // An upper tier (the centre button's People row) is a second, outer
      // ring of actions above the spokes. Fitted after the inner ring; when
      // the screen has no height for two rings, its items join the inner one.
      var upper = spec.upper ? (spec.upper() || []) : [];
      upper.forEach(function (u) { u._llUpper = true; });
      var L = _llArcLayInner(items.length), U = null;
      if (upper.length) {
          var R2 = L.R + L.size + 16;
          if (A.ay === 0) R2 = Math.min(R2, cy - _hdr2 - 34);
          if (R2 - L.R >= 46 + 8) U = _llArcLayUpper(upper.length, R2, L);
          if (!U) {
              items = items.concat(upper);
              upper = [];
              L = _llArcLayInner(items.length);
          }
      }
      var R = L.R, a0 = L.a0, a1 = L.a1, step = L.step, _size = L.size;

      function _llArcLayInner(nItems) {
      // A crowded wheel needs a bigger circle, not just a wider sweep: the
      // items are a fixed 58px, so past six of them the arc has to grow or
      // neighbours overlap — and an item's unseen badge sits exactly where
      // the next item lands, which is how five counts became two.
      var rCap = (nItems > 6 && A.rMaxWide) ? A.rMaxWide : A.rMax;
      var R  = Math.min(rCap, Math.max(A.rMin, window.innerWidth / 2 - A.rPad));
      // …but never past the header. Growing R eats the vertical room an
      // upward arc has, and in landscape there is little of it: without this
      // the top of the fan would sit under the header, unreachable. Only
      // binds when the room is genuinely short, so portrait is unchanged.
      if (A.ay === 0) {
          var _hdr = parseFloat(getComputedStyle(document.documentElement)
                       .getPropertyValue('--ll-under-header')) || 56;
          R = Math.min(R, Math.max(A.rMin, cy - _hdr - 34));
      }
      // ── Air between the items ───────────────────────────────────────────
      // An item is a 58px circle with its WORD inside it, so two centres less
      // than 58px apart are one circle sitting on its neighbour's label. The
      // old rule — open the sweep once there are more than six — counted items
      // instead of measuring them, and six on a corner anchor came out 42px
      // apart: a measured 16px overlap. Eight on the centre button had 4px of
      // air, which is not air.
      //
      // The spacing IS the rule now. The chord between neighbours is
      // 2·R·sin(step/2), and it has to clear an item plus a little.
      var a0 = A.a0, a1 = A.a1;
      // An unclamped fan has nothing to catch an item that overshoots, so it
      // must respect every edge; a clamped one may lean on the clamp for an
      // item that only glances at one.
      var _slack = A.clamp ? 0.35 : 0.02;
      if (nItems > 1) {
          var _stepNow = Math.abs(a1 - a0) / (nItems - 1);
          var _needR = NEED / (2 * Math.sin(_stepNow * Math.PI / 360));
          // First the circle grows — it keeps the fan's shape and the
          // direction the thumb has learned — but never past the screen.
          if (_needR > R) {
              R = Math.min(_needR, Math.max(R, _llArcRoom(
                  cx, cy, a0, a1, nItems, _hdr2, _slack)));
          }
          // Then the sweep opens for whatever the circle could not buy,
          // symmetric about the midpoint so the arc's centre — where the thumb
          // lands — does not move. aMax caps it: a corner anchor cannot use a
          // whole half-circle without firing items into the ground.
          if (2 * R * Math.sin(_stepNow * Math.PI / 360) < NEED) {
              var _cap  = A.aMax == null ? 190 : A.aMax;
              var _want = 2 * Math.asin(Math.min(1, NEED / (2 * R))) * 180 / Math.PI;
              var _span = Math.min(_cap, _want * (nItems - 1));
              if (_span > Math.abs(a1 - a0)) {
                  var _dir = (a1 < a0) ? -1 : 1, _mid = (a0 + a1) / 2;
                  a0 = _mid - _dir * _span / 2;
                  a1 = _mid + _dir * _span / 2;
                  // A wider sweep points items at edges the narrow one missed.
                  R = Math.max(A.rMin, Math.min(R, _llArcRoom(
                      cx, cy, a0, a1, nItems, _hdr2, _slack)));
              }
          }
      }
      var step = nItems > 1 ? (a1 - a0) / (nItems - 1) : 0;
      // And if the screen simply cannot pay for both — eight items at 58px
      // need more arc than a 390px phone has — the items give up the width
      // instead of the air. A slightly smaller circle still holds its word;
      // two overlapping ones hold neither.
      var _chord = nItems > 1
          ? 2 * R * Math.sin(Math.abs(step) * Math.PI / 360) : 1e9;
      var _size = Math.max(46, Math.min(ITEM, Math.round(_chord - AIR)));
      // A clamped fan whose end runs into an edge gets those items pushed
      // onto each other by the clamp below — the composer's ＋ high on an
      // iPhone SE stacked File on Link under the header (11-04). When that
      // would happen, turn the whole sweep (same shape, same spacing) by
      // the smallest angle that frees them. A fan that does not jam today
      // is left exactly where it was.
      if (A.clamp && nItems > 1) {
          var _e = Math.max(37, _size / 2 + 8);
          var _jam = function (off) {      // closest neighbours, once clamped
              var px = null, py = null, m = 1e9;
              for (var i = 0; i < nItems; i++) {
                  var an = (a0 + off + i * step) * Math.PI / 180;
                  var x = Math.min(Math.max(cx + R * Math.cos(an), _e), window.innerWidth - _e);
                  var y = Math.min(Math.max(cy + R * Math.sin(an), _hdr2 + _e), window.innerHeight - _e);
                  if (px !== null) m = Math.min(m, Math.hypot(x - px, y - py));
                  px = x; py = y;
              }
              return m;
          };
          var _j0 = _jam(0);
          if (_j0 < _size) {
              var _best = 0, _bestJ = _j0;
              for (var d = 2; d <= 90 && _bestJ < _chord - 1; d += 2) {
                  for (var sg = -1; sg <= 1; sg += 2) {
                      var _j = _jam(sg * d);
                      if (_j > _bestJ + 0.5) { _best = sg * d; _bestJ = _j; }
                      if (_bestJ >= _chord - 1) break;
                  }
              }
              a0 += _best; a1 += _best;
              // No turn frees them all (＋ a thumb's width under the header):
              // as above, the items give up width rather than the air.
              if (_bestJ < _size + AIR) _size = Math.max(46, Math.min(_size, Math.round(_bestJ - AIR)));
          }
      }
      return { R: R, a0: a0, a1: a1, step: step, size: _size };
      }

      // The outer ring: the same circles, centred on the inner arc's middle
      // (straight up, where the thumb already is), only as wide as its items
      // need, narrowed until both ends stay on screen and below the header.
      // When that narrowing costs it width, it SLIDES instead (below).
      // null when even 46px items would sit on each other: no second ring.
      function _llArcLayUpper(nItems, R2, inner) {
          var dir = (inner.a1 < inner.a0) ? -1 : 1;
          var mid = (inner.a0 + inner.a1) / 2;
          var want = nItems > 1
              ? 2 * Math.asin(Math.min(1, NEED / (2 * R2))) * 180 / Math.PI * (nItems - 1) : 0;
          var span = Math.min(Math.abs(inner.a1 - inner.a0), want);
          var half = ITEM / 2 + 4;
          function fits(sp) {
              for (var k = 0; k < 2; k++) {
                  var ang = (mid + (k ? 1 : -1) * sp / 2) * Math.PI / 180;
                  var x = cx + R2 * Math.cos(ang), y = cy + R2 * Math.sin(ang);
                  if (x < half || x > window.innerWidth - half
                      || y < _hdr2 + half || y > window.innerHeight - half) return false;
              }
              return true;
          }
          while (span > 0 && !fits(span)) span = Math.max(0, span - 2);
          var sym = fits(span) ? _ring(mid, span) : null;
          if (sym && span >= want - 0.5) return sym;
          // Centred, the ring is cut from BOTH ends by whichever edge is
          // nearest — the composer's ＋ fans left from high on the screen,
          // so the header clipped its top end and the same cut came off the
          // empty bottom end too, until the ring was too narrow, folded
          // into the inner one, and eleven kinds crowded a single arc
          // (owner, 11-04). So slide it along the inner sweep, nearest the
          // middle first, and keep the widest placement where EVERY item
          // (not just the two ends — off-centre, the middle can poke out)
          // is on screen.
          var lo = Math.min(inner.a0, inner.a1), hi = Math.max(inner.a0, inner.a1);
          function allOn(c, sp) {
              for (var k = 0; k < nItems; k++) {
                  var ang = (c - sp / 2 + (nItems > 1 ? sp * k / (nItems - 1) : sp / 2)) * Math.PI / 180;
                  var x = cx + R2 * Math.cos(ang), y = cy + R2 * Math.sin(ang);
                  if (x < half || x > window.innerWidth - half
                      || y < _hdr2 + half || y > window.innerHeight - half) return false;
              }
              return true;
          }
          for (var sp = Math.min(hi - lo, want); sp > span; sp -= 2) {
              for (var d = 0; d <= (hi - lo - sp) / 2; d += 2) {
                  for (var sg = -1; sg <= 1; sg += 2) {
                      var c = mid + sg * d;
                      if (c - sp / 2 >= lo && c + sp / 2 <= hi && allOn(c, sp)) {
                          var slid = _ring(c, sp);
                          if (slid) return slid;
                      }
                  }
              }
          }
          return sym;
          function _ring(c, sp) {
              var st = nItems > 1 ? sp / (nItems - 1) : 0;
              var chord = nItems > 1 ? 2 * R2 * Math.sin(st * Math.PI / 360) : 1e9;
              if (chord < 46 + 4) return null;
              return { R: R2, a0: c - dir * sp / 2, step: dir * st,
                       size: Math.max(46, Math.min(ITEM, Math.round(chord - AIR))) };
          }
      }
      // A multi-select anchor's current() returns an ARRAY: every panel that is
      // on reads as current, because there is no single one.
      var curRaw = spec.current ? spec.current() : null;
      var curSet = Array.isArray(curRaw) ? curRaw : (curRaw == null ? [] : [curRaw]);
      var unseen = (spec.unseen && spec.unseen()) || {};
      var wrap = document.createElement('div');
      wrap.id = spec.wheel;
      wrap.setAttribute('role', 'menu');
      if (_size !== 58) wrap.style.setProperty('--llf-item', _size + 'px');
      if (spec.itemSize) wrap.classList.add('llf-big');
      var rings = [{ list: items, R: R, a0: a0, step: step, size: _size, cls: '' }];
      if (U) rings.push({ list: upper, R: U.R, a0: U.a0, step: U.step, size: U.size, cls: ' llf-tier2' });
      rings.forEach(function (ring) {
      var R = ring.R, a0 = ring.a0, step = ring.step;
      ring.list.forEach(function (v, i) {
          var a = (a0 + i * step) * Math.PI / 180;
          var b = document.createElement('button');
          b.type = 'button';
          // A mode that cannot start reads dimmed BEFORE you commit to it.
          // Availability is evaluated here, at arm time, not at registration:
          // a GPS fix arriving later un-dims AR on the very next hold.
          var ok = !v.available || !!v.available();
          b.className = 'llf-opt' + ring.cls + (curSet.indexOf(v.key) !== -1 ? ' llf-cur' : '')
                        + (ok ? '' : ' llf-off');
          if (ring.cls && ring.size !== _size) b.style.setProperty('--llf-item', ring.size + 'px');
          b.setAttribute('role', 'menuitem');
          b.setAttribute('data-llf-key', v.key);
          b.setAttribute('aria-label', v.label);
          if (!ok) {
              b.setAttribute('aria-disabled', 'true');
              if (v.why) b.title = v.why;
          }
          var x = cx + R * Math.cos(a);
          var y = cy + R * Math.sin(a);
          if (A.clamp) {
              // Only for anchors that sit near an edge. Off for the feature
              // button, so its behaviour in landscape is bit-identical to the
              // code this replaced.
              var hdr = parseFloat(getComputedStyle(document.documentElement)
                          .getPropertyValue('--ll-under-header')) || 56;
              var _edge = Math.max(37, ring.size / 2 + 8);
              x = Math.min(Math.max(x, _edge), window.innerWidth  - _edge);
              y = Math.min(Math.max(y, hdr + _edge), window.innerHeight - _edge);
          }
          b.style.left = x + 'px';
          b.style.top  = y + 'px';
          b.innerHTML = '<i class="ll-i ' + v.icon + '" aria-hidden="true"></i>' +
                        '<span class="llf-opt-lbl"></span>';
          b.querySelector('.llf-opt-lbl').textContent = v.label;
          // "Notifications" is 3px wider than the circle at the usual size.
          if (String(v.label || '').length > 11) b.classList.add('llf-opt-long');
          // An action item counts for itself (the People row reads its own
          // feeders); a spoke's count is the wheel's unseen map.
          var n = (typeof v.count === 'function' ? v.count() : unseen[v.key]) || 0;
          if (n) {
              var c = document.createElement('span');
              c.className = 'llf-opt-n';
              c.textContent = n > 9 ? '9+' : String(n);
              b.appendChild(c);
              b.classList.add('llf-has-n');
          }
          // Earlier items paint ABOVE later ones. The arc runs left to right
          // and the badge sits on an item's top-right corner — exactly where
          // its right-hand neighbour lands — so painting in DOM order hides
          // every badge but the last. Descending z beats that even on a
          // narrow screen, where the viewport caps R and the items still
          // touch whatever the sweep does.
          b.style.zIndex = String(ring.list.length - i);
          // Keyboard and plain mouse clicks land here; the hold-drag commits
          // through its own release path and never fires this.
          b.addEventListener('click', function (ev) {
              ev.preventDefault();
              ev.stopPropagation();
              if (spec.multi) {
                  // Stays up and redraws: choosing several is the point, and
                  // tearing the wheel down after each tick made it a gesture
                  // per panel.
                  _llArcCommit(spec, v);
                  _llArcUp(spec);
                  return;
              }
              _llArcDown(spec);
              _llArcCommit(spec, v);
          });
          wrap.appendChild(b);
      });
      });
      wrap.addEventListener('click', function (ev) {
          if (ev.target === wrap) _llArcDown(spec);
      });
      _llStamp(wrap, spec.surface);
      _llWheelHost().appendChild(wrap);
      _llReveal(wrap);
      return wrap;
  }
  // One place decides what a commit means, so the click path and the
  // drag-release path can never disagree about a disabled item.
  function _llArcCommit(spec, item) {
      if (!item) return;
      if (item.available && !item.available()) { spec.unavailable(item); return; }
      // An upper-tier (People) item is a view like a spoke: pick sets the
      // button's face to it and opens it (10-08).
      spec.pick(item);
  }
  // Everything a released finger can land on: the spokes and the upper tier.
  function _llArcAll(spec) {
      var all = (spec.items() || []).slice();
      if (spec.upper) (spec.upper() || []).forEach(function (u) { u._llUpper = true; all.push(u); });
      return all;
  }
  function _llArcHot(spec, x, y) {
      var w = document.getElementById(spec.wheel);
      if (!w) return null;
      var hit = null;
      var el = document.elementFromPoint(x, y);
      if (el && el.closest) hit = el.closest('.llf-opt');
      var all = w.querySelectorAll('.llf-opt');
      all.forEach(function (o, i) {
          var on = o === hit;
          o.classList.toggle('llf-hot', on);
          // The item under the finger scales up by 1.2 and has to clear its
          // neighbours to do it. Set inline, because the descending z-index
          // above is inline too and a stylesheet rule cannot outrank it.
          o.style.zIndex = on ? '999' : String(all.length - i);
      });
      return hit;
  }

  // ── The swipe-up options list ────────────────────────────────────────────
  // Optional per anchor: a spec with no `list` has no swipe layer, and a swipe
  // on it is a CANCEL rather than a tap — otherwise a mis-swipe opens the thing
  // the user was trying not to open.
  function _llListDown(spec) {
      if (!spec.list) return;
      var o = document.getElementById(spec.list);
      if (o) o.remove();
  }
  function _llListUp(spec) {
      if (!spec.list) return;
      _llListDown(spec);
      if (window.llHideTip) window.llHideTip();
      var btn = document.getElementById(spec.btn);
      if (!btn) return;
      var opts = (spec.listItems && spec.listItems()) || [];
      // A view with nothing to configure should not answer a deliberate gesture
      // with an empty box — open the view instead.
      if (!opts.length) { if (spec.listEmpty) spec.listEmpty(); return; }
      var r = btn.getBoundingClientRect();
      var wrap = document.createElement('div');
      wrap.id = spec.list;
      var col = document.createElement('div');
      col.className = 'llf-opts-col';
      col.setAttribute('role', 'menu');
      col.style.bottom = (window.innerHeight - r.top + 10) + 'px';
      wrap.appendChild(col);
      var head = document.createElement('div');
      head.className = 'llf-opts-head';
      head.textContent = (spec.listHead && spec.listHead()) || '';
      col.appendChild(head);
      opts.forEach(function (o) {
          var b = document.createElement('button');
          b.type = 'button';
          b.className = 'llf-row';
          b.setAttribute('role', 'menuitem');
          // A route step (map-card "show me where") finds a row by its key.
          if (o.key) b.setAttribute('data-llf-key', o.key);
          b.innerHTML = '<i class="ll-i ' + o.icon + '" aria-hidden="true"></i><span></span>';
          b.querySelector('span').textContent = o.label;
          b.addEventListener('click', function (ev) {
              ev.preventDefault();
              ev.stopPropagation();
              _llListDown(spec);
              try { o.run(); } catch (e) {}
          });
          col.appendChild(b);
      });
      // A tap on the ground, not on a row, means "never mind".
      wrap.addEventListener('click', function (ev) {
          if (ev.target === wrap) _llListDown(spec);
      });
      _llStamp(wrap, spec.surface);
      _llWheelHost().appendChild(wrap);
      _llReveal(wrap);
  }

  // ── The gesture ──────────────────────────────────────────────────────────
  // One pointerdown has to resolve into one of three intents. Thresholds are
  // the ones _tdnd already calibrated for this app (HOLD_MS 350, SLOP 8) so a
  // hold here feels like a hold everywhere else.
  //
  // The hold and the swipe cannot both be live: a swipe up starts as a press.
  // Movement past SLOP cancels the hold timer, so a stationary finger arms the
  // wheel and a moving one never does. Once the wheel IS up, vertical movement
  // means "choose", not "swipe" — which is why intent is decided before arming
  // and never revisited after.
  function _llArcBind(spec) {
      const HOLD_MS = 350, SLOP = 8, SWIPE_UP = 26, SWIPE_X = 26;
      const btn = document.getElementById(spec.btn);
      if (!btn) return;
      // Binding is idempotent: this file loads in <head>, so it runs before the
      // button exists and has to wait for DOMContentLoaded — and a page that
      // builds its button later calls llFeatureInit() itself. Neither may end
      // up with two pointerdown handlers on one button.
      if (btn._llBound) return;
      btn._llBound = true;

      let holdT = null, x0 = 0, y0 = 0, t0 = 0, armed = false, moved = false, swipe = false,
          swipeX = 0, live = false, rect = null;
      // An anchor with no list and no rotate gives movement no meaning of its
      // own, so a finger that drifts while it stays on the button is still
      // pressing it. Everywhere else a drift past SLOP was a cancel — and an
      // 8px drift is an ordinary thumb tap, so the ＋ "often did nothing".
      const loose = !spec.list && !spec.rotate;

      function clearHold() { if (holdT) { clearTimeout(holdT); holdT = null; } }

      function arm() {
          holdT = null;
          armed = true;
          // CSS stops a selection STARTING inside the wheel, but the 350ms hold
          // is long enough for one to have begun on whatever was under the
          // finger first. Drop it, or the fan comes up over highlighted text.
          try { var _sel = window.getSelection(); if (_sel) _sel.removeAllRanges(); } catch (e) {}
          btn.classList.add('llf-armed');
          _llListDown(spec);
          // An anchor whose TAP already fans it has nothing left for the hold
          // to do — so the hold becomes the door to the deeper thing instead.
          // The panels button is the first: tapping it picks which panels the
          // map shows, holding it configures them, and neither is a settings
          // drawer answering a press you meant for the panels.
          if (spec.hold) {
              btn.classList.remove('llf-armed');
              if (window.llHideTip) window.llHideTip();
              if (navigator.vibrate) { try { navigator.vibrate(12); } catch (e) {} }
              try { spec.hold(); } catch (e) {}
              return;
          }
          // The button carries a title, so the hover tip is up by the time the
          // hold lands — and it is placed beside the button, right where the
          // wheel's first two items go.
          if (window.llHideTip) window.llHideTip();
          // After the build, not before: _llArcUp starts by tearing down any
          // previous wheel, and that teardown clears aria-expanded — so setting
          // it first left the button announcing itself collapsed with the wheel
          // open in front of it.
          _llArcUp(spec);
          btn.setAttribute('aria-expanded', 'true');
          if (navigator.vibrate) { try { navigator.vibrate(12); } catch (e) {} }
      }

      // The release must not also fire the button's click. One capture-phase
      // swallow, armed for a single event — the same shape _llPeekBind uses so
      // a long-press peek does not also activate what it peeked at.
      //
      // This is also why an anchor bound here must carry NO inline onclick:
      // the swallow eats it on every commit path, tap included, leaving a
      // live-looking attribute that never runs. spec.tap() is the handler.
      function swallowNextClick() {
          // A multi anchor leaves its wheel up after a commit, so the very
          // next click is likely to be the second item the person wanted.
          // Eating that would make every pick after the first one dead for
          // 400ms — and dead in a way that looks exactly like a bad hit.
          _llEatNextClick(function (ev) {
              return spec.multi && ev.target && ev.target.closest &&
                  ev.target.closest('#' + spec.wheel);
          });
      }

      btn.addEventListener('pointerdown', function (e) {
          if (e.button != null && e.button !== 0) return;
          if (_llModalUp()) return;
          if (spec.blockWhenViewOpen &&
              document.body.classList.contains('ll-view-open')) return;
          // The document-level dismissers (scrim → llCloseTop, outside-click)
          // must not see the press that starts a gesture on this button.
          e.stopPropagation();
          live = true; armed = false; moved = false; swipe = false; swipeX = 0;
          x0 = e.clientX; y0 = e.clientY; t0 = e.timeStamp || 0;
          // Measured once here: the move listener must not read layout.
          rect = _llBtnRect(btn);
          try { btn.setPointerCapture(e.pointerId); } catch (err) {}
          clearHold();
          holdT = setTimeout(arm, HOLD_MS);
      });

      btn.addEventListener('pointermove', function (e) {
          if (!live) return;
          const dx = e.clientX - x0, dy = e.clientY - y0;
          if (armed) {
              // A move STAMPED before the hold was due happened before it:
              // the timer only won because the thread was busy. That press
              // was a swipe, not a hold — take the wheel back down and read
              // it as one. The same rule finish() applies to a short lift,
              // and it matters more since the bottom bar (10-31): a hold
              // there SWAPS the slot, so a quick swipe up on Post for its
              // kinds must never become a drag that replaces Post.
              if (!spec.hold && t0 && e.timeStamp && e.timeStamp - t0 < HOLD_MS &&
                  Math.sqrt(dx * dx + dy * dy) > SLOP) {
                  armed = false;
                  _llArcDown(spec);
              } else {
                  _llArcHot(spec, e.clientX, e.clientY);
                  return;
              }
          }
          if (Math.sqrt(dx * dx + dy * dy) > SLOP) {
              moved = true;
              if (!loose || !_llOnRect(rect, e.clientX, e.clientY, SLOP)) clearHold();
              // Recomputed every move, not latched: dragging back down should
              // take the swipe back. The two axes are exclusive by the same
              // comparison, so a diagonal is whichever it is more of.
              swipe = (dy < -SWIPE_UP) && (Math.abs(dy) > Math.abs(dx));
              swipeX = (Math.abs(dx) > SWIPE_X && Math.abs(dx) > Math.abs(dy))
                  ? (dx < 0 ? 1 : -1) : 0;
          }
      });

      function finish(e) {
          if (!live) return;
          live = false;
          clearHold();
          try { btn.releasePointerCapture(e.pointerId); } catch (err) {}
          if (armed) {
              const hit = _llArcHot(spec, e.clientX, e.clientY);
              armed = false;
              swallowNextClick();
              // Lifted where it went down: a long tap, not a drag that chose
              // nothing. The wheel stays up to be tapped. The hold arms at
              // 350ms, and a real tap runs past that more often than it
              // sounds — always when the main thread is busy (a flight is
              // rendering every frame), so the ＋ "did nothing on a tap": the
              // fan opened and the same release took it straight down again.
              // A drag off into empty space still cancels, as before.
              //
              // The events carry the time the finger actually moved, not when
              // this thread got round to them: a lift stamped under HOLD_MS
              // after its press WAS a tap, and the timer only won because the
              // thread was busy. Take the wheel back down and do the tap.
              // (Not for an anchor whose hold is its own action: that has run.)
              if (!hit && !spec.hold && t0 && e.timeStamp && e.timeStamp - t0 < HOLD_MS
                       && _llOnRect(rect, e.clientX, e.clientY, SLOP)) {
                  _llArcDown(spec);
                  spec.tap();
                  return;
              }
              if (!hit && Math.abs(e.clientX - x0) <= SLOP * 2
                       && Math.abs(e.clientY - y0) <= SLOP * 2) return;
              _llArcDown(spec);
              if (hit) {
                  const key = hit.getAttribute('data-llf-key');
                  const items = _llArcAll(spec);
                  for (let i = 0; i < items.length; i++) {
                      if (items[i].key === key) { _llArcCommit(spec, items[i]); break; }
                  }
                  // Toggling one of several is rarely the whole intent, so a
                  // multi anchor re-fans with the new state showing rather
                  // than making you hold again for the second one. Not
                  // re-armed: the finger is off the screen, and the re-fanned
                  // items are reached by tapping them.
                  if (spec.multi) _llArcUp(spec);
              }
              return;                      // released on nothing = cancelled
          }
          // A swipe on an anchor with no list is a cancel, not a tap.
          if (swipe) { swallowNextClick(); if (spec.list) _llListUp(spec); return; }
          // Sideways rotates through the anchor's items without opening
          // anything — flick to the view you want, then tap. Swipe left goes
          // forward, the way every carousel reads.
          if (swipeX && spec.rotate) { swallowNextClick(); spec.rotate(swipeX); return; }
          // A drift that is neither gesture, lifted on the button, is a tap —
          // the rule every native button follows. Only a release somewhere
          // else is the finger changing its mind.
          if (!moved || _llOnRect(rect, e.clientX, e.clientY, SLOP)) { swallowNextClick(); spec.tap(); }
      }
      btn.addEventListener('pointerup', finish);
      btn.addEventListener('pointercancel', function (e) {
          // Without this the timer survives a cancelled press and the wheel
          // appears over a finger that has already left the screen.
          if (!live) return;
          live = false; clearHold(); armed = false;
          _llArcDown(spec);
      });

      // preventDefault on touchmove — not pointermove — is what actually stops
      // the page scrolling under the drag.
      // Only while a gesture is actually live, and only when the event can still
      // be cancelled — a dock button that preventDefaults every touchmove it ever
      // sees taxes every unrelated gesture that happens to start on it.
      btn.addEventListener('touchmove', function (e) {
          if (live && e.cancelable) e.preventDefault();
      }, { passive: false });


      // Keyboard: the gesture cannot be the only way in. ArrowUp is the
      // accessible route to the wheel, which for the map button is the only
      // route to Orient and AR that does not involve a hold.
      btn.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              spec.tap();
          } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              const w = _llArcUp(spec);
              const first = w && w.querySelector('.llf-opt');
              if (first) first.focus();
          } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && spec.rotate) {
              e.preventDefault();
              spec.rotate(e.key === 'ArrowRight' ? 1 : -1);
          } else if (e.key === 'ArrowDown' && spec.list) {
              e.preventDefault();
              _llListUp(spec);
              const o = document.getElementById(spec.list);
              const first = o && o.querySelector('.llf-row');
              if (first) first.focus();
          }
      });
  }

  // ── The feature button's own spec ────────────────────────────────────────
  // Every value here was a literal inside the functions above. Changing one
  // changes the button's feel; the static test pins them for that reason.
  var FEATURE = _llArcDefaults({
      id: 'feature', btn: 'llFeatureBtn', wheel: 'llFeatureWheel', list: 'llFeatureOpts',
      items:   function () { return _llOrderedViews(); },
      current: function () { return _llCur(); },
      // Unseen counts on hidden spokes stay out of the badge: a dot that
      // points at something the wheel cannot show is a dot that cannot be
      // cleared.
      unseen:  function () {
          var u = window._llUnseen || {};
          var hidden = _llWheelLayout().hidden;
          if (!hidden.length) return u;
          var out = {};
          Object.keys(u).forEach(function (k) {
              if (hidden.indexOf(k) === -1) out[k] = u[k];
          });
          return out;
      },
      // People, one ring above the spokes (owner, 10-08): Invite, Friends,
      // Groups, Meet Locals, Notifications … each a view, as a spoke is.
      upper:   function () { return window._llPeopleTier ? window._llPeopleTier() : []; },
      pick:    function (item) { window.llOpenView(item.key); },
      tap:     function () { window.llToggleView(); },
      listItems: function () { var v = _llView(_llCur()); return v && v.options; },
      listHead:  function () { var v = _llView(_llCur()); return v && v.label; },
      listEmpty: function () { var v = _llView(_llCur()); if (v) window.llOpenView(v.key); },
      // A sideways flick steps the button's face through the visible spokes,
      // in the user's own order, then the People ring, wrapping at the ends.
      // It deliberately opens NOTHING: rapid flicking must not thrash panels —
      // the face changes, and the tap that follows is the commitment.
      rotate: function (dir) {
          var views = _llOrderedViews().concat(_llAllViews().filter(function (v) {
              return (window.LL_VIEWS || []).indexOf(v) === -1;
          }));
          if (views.length < 2) return;
          var cur = _llCur(), i = 0;
          for (var j = 0; j < views.length; j++) {
              if (views[j].key === cur) { i = j; break; }
          }
          var next = views[(i + dir + views.length) % views.length];
          _llSetCur(next.key);
          var btn = document.getElementById('llFeatureBtn');
          if (btn) {
              btn.classList.remove('llf-cycle-l', 'llf-cycle-r');
              void btn.offsetWidth;   // restart the animation on rapid flicks
              btn.classList.add(dir > 0 ? 'llf-cycle-l' : 'llf-cycle-r');
          }
          window.llSyncFeatureBtn();
          if (window._llFeatureBadgeSync) window._llFeatureBadgeSync();
          if (navigator.vibrate) { try { navigator.vibrate(8); } catch (e) {} }
      },
      arc: { ax: 0.5, ay: 0, a0: 198, a1: 342, rMin: 84, rMax: 118, rMaxWide: 150,
             rPad: 44, clamp: false },
      blockWhenViewOpen: true,
      surface: 'docks'
  });
  _llArcs.push(FEATURE);

  // The old names, kept as wrappers so llSyncFeatureBtn and every other
  // in-file caller is provably untouched by the generalisation.
  function _llWheelDown() { _llArcDown(FEATURE); }
  function _llWheelUp()   { return _llArcUp(FEATURE); }
  function _llWheelHot(x, y) { return _llArcHot(FEATURE, x, y); }
  function _llOptsDown()  { _llListDown(FEATURE); }
  function _llOptsUp()    { _llListUp(FEATURE); }
  function _llFeatureBind() { _llArcBind(FEATURE); }

  // ── The bottom bar (owner, 10-31) ────────────────────────────────────────
  // Five buttons in one row, where Messages | the centre button | Post used to
  // stand. Each slot wears ONE thing — a view, a People item, Messages or
  // Post. Holding a slot fans everything that is NOT already on the bar, and
  // the pick takes the held slot and opens. So the bar is the person's own
  // five, and the menu only ever offers what is not on screen.
  //
  // The slots are saved beside the wheel's order, in ll_hud_theme.layout.bar.
  // A saved key this page cannot offer right now (Admin is pushed late, Meet
  // Locals is staged) is filled for DISPLAY only and never written back, so a
  // slow boot cannot cost anyone a slot.
  var LL_BAR_N = 5;
  // Fly took Day plan's place on 11-22 (owner: "make Fly one of the default
  // bar buttons"), and AR took Lists' the same day. Only bars nobody has
  // arranged change; a saved bar is kept. Where AR isn't offered (no touch
  // screen, see LL_BAR_EXTRAS) _llBarKeys fills its slot from the pool.
  var LL_BAR_DEFAULT = ['messages', 'browse', 'ar', 'fly', 'post'];
  // The two corners (owner, 12-06): Messages and New note stand at the ends
  // whatever the middle three wear, so the two things everyone reaches for
  // never get swapped away — and a corner's HOLD is free to be its own menu
  // (the note fan, the chats + People fan) instead of the swap. They can
  // trade ends with each other (Customize → Bottom bar, layout.barSwap), for
  // the hand that holds the phone.
  var LL_BAR_CORNERS = ['messages', 'post'];
  var _llBarSpecs = null;
  function _llBarSwapped() {
      try {
          var t = JSON.parse(localStorage.getItem('ll_hud_theme') || '{}');
          return !!(t.layout && t.layout.barSwap);
      } catch (e) { return false; }
  }
  // Which corner key stands in slot i (0 or LL_BAR_N - 1), else null.
  function _llBarCornerAt(i) {
      var c = _llBarSwapped() ? LL_BAR_CORNERS.slice().reverse() : LL_BAR_CORNERS;
      if (i === 0) return c[0];
      if (i === LL_BAR_N - 1) return c[1];
      return null;
  }
  function _llIsCorner(key) { return LL_BAR_CORNERS.indexOf(key) !== -1; }

  // Everything a slot can hold: the extras first (Messages, Post — what the
  // two old corner buttons were), then the views in the person's wheel
  // order, then the People ring. Wheel-hidden views stay in the POOL — the
  // eye in Customize takes a thing out of the menu, and a person may still
  // put it on the bar from there.
  function _llBarPool() {
      var out = [], seen = {};
      function add(v) { if (v && v.key && !seen[v.key]) { seen[v.key] = 1; out.push(v); } }
      (window.LL_BAR_EXTRAS || []).forEach(add);
      var order = _llWheelLayout().order, views = (window.LL_VIEWS || []).slice();
      views.map(function (v, i) {
          var o = order.indexOf(v.key);
          return { v: v, o: o === -1 ? 1e6 + i : o };
      }).sort(function (a, b) { return a.o - b.o; })
        .forEach(function (e) { add(e.v); });
      (window._llPeopleTier ? (window._llPeopleTier() || []) : []).forEach(add);
      return out;
  }
  function _llBarItem(key, pool) {
      pool = pool || _llBarPool();
      for (var i = 0; i < pool.length; i++) if (pool[i].key === key) return pool[i];
      return null;
  }
  function _llBarSaved() {
      try {
          var t = JSON.parse(localStorage.getItem('ll_hud_theme') || '{}');
          var b = t.layout && t.layout.bar;
          return Array.isArray(b) ? b.slice(0, LL_BAR_N) : null;
      } catch (e) { return null; }
  }
  // Before anyone has arranged anything: the defaults, keeping whatever the
  // old centre button wore in the middle. (Messages used to be left off for
  // someone who had hidden it from the map; it is a fixed corner now.)
  function _llBarSeed() {
      var seed = LL_BAR_DEFAULT.slice();
      var cur = null;
      try { cur = localStorage.getItem(LL_FEATURE_KEY); } catch (e) {}
      if (cur && seed.indexOf(cur) === -1 && _llView(cur)) seed[2] = cur;
      return seed;
  }
  // The corners first, then the middle three from what was saved (minus the
  // corner keys, so a bar arranged before 12-06 with Messages in the middle
  // just loses that copy — nothing is rewritten), then the defaults, then
  // the pool.
  function _llBarKeys(pool) {
      pool = pool || _llBarPool();
      var have = {};
      pool.forEach(function (v) { have[v.key] = 1; });
      var src = _llBarSaved() || _llBarSeed();
      var out = [];
      for (var i = 0; i < LL_BAR_N; i++) {
          var cn = _llBarCornerAt(i);
          out.push(cn && have[cn] ? cn : null);
      }
      var mid = src.filter(function (k) { return k && have[k] && !_llIsCorner(k); });
      var fill = mid.concat(LL_BAR_DEFAULT, pool.map(function (v) { return v.key; }));
      for (var j = 0; j < LL_BAR_N; j++) {
          if (out[j]) continue;
          var corner = !!_llBarCornerAt(j);
          for (var f = 0; f < fill.length; f++) {
              var c = fill[f];
              // A corner whose key this page cannot offer is filled from the
              // pool for display; a middle slot never takes a corner key.
              if (!have[c] || out.indexOf(c) !== -1) continue;
              if (!corner && _llIsCorner(c)) continue;
              out[j] = c; break;
          }
      }
      return out;
  }
  function _llBarWrite(keys) {
      try {
          var t = JSON.parse(localStorage.getItem('ll_hud_theme') || '{}');
          t.layout = t.layout || {};
          t.layout.bar = keys;
          localStorage.setItem('ll_hud_theme', JSON.stringify(t));
      } catch (e) {}
  }
  // Put `key` in middle slot i. If it already stood in another slot
  // (Customize's pickers can ask for that; the menu cannot, it never offers a
  // bar key) the two trade places, so the bar never shows one thing twice.
  // The corners are not for setting: a corner slot or key is refused.
  function _llBarSet(i, key) {
      if (_llBarCornerAt(i) || _llIsCorner(key)) return false;
      var keys = _llBarKeys();
      var j = keys.indexOf(key);
      if (j !== -1 && j !== i) keys[j] = keys[i];
      keys[i] = key;
      _llBarWrite(keys);
      return true;
  }
  function _llBarAt(i) {
      var pool = _llBarPool();
      return _llBarItem(_llBarKeys(pool)[i], pool);
  }
  // The held slot's menu: not on the bar, not hidden from the menu. The
  // People items keep their own ring above the rest, as on the old wheel.
  function _llBarMenu(upperRing) {
      var pool = _llBarPool(), keys = _llBarKeys(pool);
      var hidden = _llWheelLayout().hidden;
      var people = {};
      (window._llPeopleTier ? (window._llPeopleTier() || []) : []).forEach(function (u) {
          if (u && u.key) people[u.key] = 1;
      });
      return pool.filter(function (v) {
          if (keys.indexOf(v.key) !== -1 || hidden.indexOf(v.key) !== -1) return false;
          if (_llIsCorner(v.key)) return false;
          return upperRing ? !!people[v.key] : !people[v.key];
      });
  }
  // A tap toggles a view; a pick (or a swipe-up with no options) opens it,
  // never shuts it. Post is an action and simply runs.
  function _llBarRun(item, open) {
      if (item.run) { try { item.run(); } catch (e) {} return; }
      if (open) window.llOpenView(item.key);
      else window.llToggleView(item.key);
  }
  // A corner's hold opens its own fan, hung off the bar's middle like the
  // swap fan, and followed until the release so sliding onto a spoke and
  // lifting picks it (llArcFollow, the map long-press's way). It reads the
  // slot's key now, not when bound, so it follows the corners when they
  // trade ends.
  function _llBarCornerHold(i) {
      var key = _llBarKeys()[i];
      var id = key === 'post' ? 'newnote' : (key === 'messages' ? 'msgfan' : null);
      var b = document.getElementById('llBar');
      if (!id || !b || !_llArcSpec(id)) return;
      var r = b.getBoundingClientRect();
      if (window.llArcOpenAt(id, r.left + r.width / 2, r.top)) window.llArcFollow(id);
  }
  function _llBarSpec(i) {
      var cornerSlot = (i === 0 || i === LL_BAR_N - 1);
      return _llArcDefaults({
          hold: cornerSlot ? function () { _llBarCornerHold(i); } : undefined,
          id: 'bar' + i, btn: 'llBarSlot' + i, wheel: 'llFeatureWheel', list: 'llFeatureOpts',
          // Every slot fans from the middle of the bar, on the arc the centre
          // button always used: two rings need the whole width, and a fan
          // hung off an end slot would get half a screen. The held slot stays
          // lit (aria-expanded) so it is clear which one the pick replaces.
          anchorRect: function () {
              var b = document.getElementById('llBar');
              return b ? b.getBoundingClientRect() : null;
          },
          items:   function () { return _llBarMenu(false); },
          upper:   function () { return _llBarMenu(true); },
          current: function () { return []; },
          unseen:  function () { return window._llUnseen || {}; },
          pick:    function (item) {
              _llBarSet(i, item.key);
              window.llSyncFeatureBtn();
              _llBarRun(item, true);
          },
          tap:       function () { var it = _llBarAt(i); if (it) _llBarRun(it, false); },
          listItems: function () { var it = _llBarAt(i); return it && it.options; },
          listHead:  function () { var it = _llBarAt(i); return it && it.label; },
          listEmpty: function () { var it = _llBarAt(i); if (it) _llBarRun(it, true); },
          arc: { ax: 0.5, ay: 0, a0: 198, a1: 342, rMin: 84, rMax: 118, rMaxWide: 150,
                 rPad: 44, clamp: false },
          blockWhenViewOpen: true,
          surface: 'docks'
      });
  }
  function _llBarBind() {
      if (!_llBarSpecs) {
          _llBarSpecs = [];
          for (var i = 0; i < LL_BAR_N; i++) {
              var s = _llBarSpec(i);
              _llBarSpecs.push(s);
              _llArcs.push(s);        // so Escape, outside-click and llArcFan('barN') know it
          }
      }
      _llBarSpecs.forEach(function (s) { _llArcBind(s); });
  }
  function _llBarCount(v, u) {
      if (!v) return 0;
      var c = typeof v.count === 'function' ? v.count() : u[v.key];
      return c || 0;
  }
  // Each slot wears its own count. Counts waiting behind the menu — on things
  // not on the bar — light one dot on the bar itself, because a number on a
  // button labelled something else is a claim about the wrong thing.
  function _llBarBadges() {
      var bar = document.getElementById('llBar');
      if (!bar) return false;
      var pool = _llBarPool(), keys = _llBarKeys(pool), u = window._llUnseen || {};
      var hidden = _llWheelLayout().hidden, more = 0;
      pool.forEach(function (v) {
          if (keys.indexOf(v.key) === -1 && hidden.indexOf(v.key) === -1) more += _llBarCount(v, u);
      });
      keys.forEach(function (k, i) {
          var b = document.getElementById('llBarSlot' + i);
          if (!b) return;
          var n = _llBarCount(_llBarItem(k, pool), u);
          var el = b.querySelector('.llb-n');
          if (!n) { if (el) el.remove(); return; }
          if (!el) {
              el = document.createElement('span');
              el.className = 'llb-n';
              b.appendChild(el);
          }
          el.textContent = n > 99 ? '99+' : String(n);
      });
      var dot = bar.querySelector('.llb-more');
      if (!more) { if (dot) dot.remove(); }
      else {
          if (!dot) {
              dot = document.createElement('span');
              dot.className = 'llb-more';
              bar.appendChild(dot);
          }
          dot.title = more + ' waiting in the menu · hold any button';
      }
      return true;
  }
  function _llSyncBar() {
      var bar = document.getElementById('llBar');
      if (!bar) return false;
      var anyOpen = _llAllViews().some(_llIsOpen);
      document.body.classList.toggle('ll-view-open', anyOpen);
      if (anyOpen) {
          _llWatchViews();
          (_llBarSpecs || []).forEach(function (s) { _llArcDown(s); _llListDown(s); });
      }
      var pool = _llBarPool(), keys = _llBarKeys(pool);
      keys.forEach(function (k, i) {
          var b = document.getElementById('llBarSlot' + i);
          var v = _llBarItem(k, pool);
          if (!b || !v) return;
          b.setAttribute('data-key', k);
          var ico = b.querySelector('.llb-ico'), lbl = b.querySelector('.llb-lbl');
          if (ico) ico.className = 'll-i llb-ico ' + v.icon;
          if (lbl) lbl.textContent = v.label;
          b.classList.toggle('llb-long', String(v.label || '').length > 9);
          var open = !v.run && _llIsOpen(v);
          b.classList.toggle('llf-open', open);
          b.setAttribute('aria-label', v.label);
          var hasOpts = false;
          try { hasOpts = !!(v.options && v.options.length); } catch (e) {}
          var tip = (v.run ? v.label : (open ? 'Close ' : 'Open ') + v.label) +
                    (_llIsCorner(k) ? ' · hold for more' : ' · hold to swap this button') +
                    (hasOpts ? ' · swipe up for options' : '');
          b.title = tip;
          if (b.hasAttribute('data-ll-tip')) b.setAttribute('data-ll-tip', tip);
          // The intro-request dot belongs to Messages, wherever Messages went.
          if (k !== 'messages') {
              b.querySelectorAll('.msg-intro-badge').forEach(function (d) { d.remove(); });
          }
      });
      _llBarBadges();
      return true;
  }
  // For the page: which slot holds a thing (null = it is in the menu), the
  // current five, putting a thing in a slot, and a slot's swipe-up list.
  window.llBarSlotFor = function (key) {
      if (!document.getElementById('llBar')) return null;
      var i = _llBarKeys().indexOf(key);
      return i === -1 ? null : document.getElementById('llBarSlot' + i);
  };
  window.llBarKeys = function () { return _llBarKeys(); };
  window.llBarPool = function () { return _llBarPool(); };
  window.llBarSet = function (i, key) {
      if (i < 0 || i >= LL_BAR_N || !_llBarItem(key)) return;
      if (_llBarSet(i, key)) window.llSyncFeatureBtn();
  };
  window.llBarIsCorner = function (key) { return _llIsCorner(key); };
  window.llBarCornersSwapped = function () { return _llBarSwapped(); };
  // Messages and New note trade ends (the hand that holds the phone).
  window.llBarSwapCorners = function (on) {
      try {
          var t = JSON.parse(localStorage.getItem('ll_hud_theme') || '{}');
          t.layout = t.layout || {};
          t.layout.barSwap = !!on;
          localStorage.setItem('ll_hud_theme', JSON.stringify(t));
      } catch (e) {}
      window.llSyncFeatureBtn();
  };
  window.llBarList = function (i) {
      if (_llBarSpecs && _llBarSpecs[i]) _llListUp(_llBarSpecs[i]);
  };

  // ── Registering a second anchor ──────────────────────────────────────────
  // Pages register their own; hud.js ships only the feature spec. Registration
  // is idempotent by id, and binds immediately if the DOM is already up.
  // ── Tap or hold, with no wheel in between ─────────────────────────────────
  // Some anchors have exactly two things to do, and a two-item fan is worse
  // than no fan: llArcRegister refuses an empty items() outright, so an anchor
  // gutted down to one state would end up bound to nothing at all. This is the
  // same gesture — HOLD_MS and SLOP from _llArcBind, the same one-shot
  // capture-phase click swallow so a hold never also fires the release — with
  // the fan replaced by a second callback.
  //
  // Like the arc anchors, a button bound here must carry NO inline onclick:
  // the swallow eats it on the hold path, leaving a live-looking attribute
  // that never runs. opts.tap is the handler.
  window.llTapHold = function (btnId, opts) {
      const HOLD_MS = 350, SLOP = 8;
      function setup() {
          const btn = document.getElementById(btnId);
          if (!btn) { setTimeout(setup, 200); return; }
          if (btn._llTapHold) return;          // idempotent, like llArcRegister
          btn._llTapHold = true;
          let holdT = null, x0 = 0, y0 = 0, fired = false, armed = false, live = false, rect = null;
          function clear() { if (holdT) { clearTimeout(holdT); holdT = null; } }
          // Still on the button? The same rule as the arc anchors: a drift
          // that stays on it is still a press, and only leaving it cancels.
          // Kept inline — this function is also evaluated on its own.
          function onBtn(e) {
              if (!rect) return true;
              return e.clientX >= rect.left - SLOP && e.clientX <= rect.right + SLOP &&
                     e.clientY >= rect.top - SLOP && e.clientY <= rect.bottom + SLOP;
          }
          // Self-contained on purpose: tests_ar_overlays_e2e evaluates
          // llTapHold on its own. The same shape as _llEatNextClick — the
          // click, 400ms, or a NEW press disarms it.
          function swallowNextClick() {
              var t = 0;
              function off() {
                  document.removeEventListener('click', eat, true);
                  document.removeEventListener('pointerdown', off, true);
                  if (t) { clearTimeout(t); t = 0; }
              }
              function eat(ev) { ev.stopPropagation(); ev.preventDefault(); off(); }
              document.addEventListener('click', eat, true);
              document.addEventListener('pointerdown', off, true);
              t = setTimeout(off, 400);
          }
          // The timer ARMS the hold; the lift RUNS it. A hold's action can need
          // a user activation — AR's does: iOS answers
          // DeviceOrientationEvent.requestPermission() only inside one — and a
          // timer started from a touch pointerdown carries none (touchstart
          // stopped counting as a gesture on iOS 9; touchend still does). Run
          // from the timer, the compass request was refused, AR took the
          // refusal for a yes, and opened a camera feed with no compass, no
          // notes and no rings on it (owner, 09-26). The buzz and the armed
          // look still land at HOLD_MS, so the finger knows it can let go.
          // The click the lift is about to produce is eaten from here rather
          // than at arming: a long hold outlived the swallow's own 400ms.
          function runHold() {
              armed = false;
              swallowNextClick();
              try { opts.hold && opts.hold(); } catch (err) {}
          }
          btn.addEventListener('pointerdown', function (e) {
              fired = false; armed = false; live = true; x0 = e.clientX; y0 = e.clientY;
              rect = null;
              try { rect = btn.getBoundingClientRect(); } catch (err) {}
              clear();
              holdT = setTimeout(function () {
                  holdT = null; fired = true; armed = true;
                  btn.classList.add('llf-armed');
                  if (window.llHideTip) window.llHideTip();
                  if (navigator.vibrate) { try { navigator.vibrate(12); } catch (err) {} }
              }, HOLD_MS);
          });
          btn.addEventListener('pointermove', function (e) {
              if (!holdT) return;
              if ((Math.abs(e.clientX - x0) > SLOP || Math.abs(e.clientY - y0) > SLOP) && !onBtn(e)) clear();
          });
          btn.addEventListener('pointerup', function (e) {
              btn.classList.remove('llf-armed');
              if (!live) return;               // a press that began somewhere else
              live = false;
              if (armed) { runHold(); return; }
              clear();
              if (!fired && onBtn(e)) { try { opts.tap && opts.tap(); } catch (err) {} }
          });
          // An armed hold the system takes away (a callout, an edge swipe) was
          // still a hold. It runs without an activation, so a hold that needs
          // one has to be able to ask for a tap — AR does, see _enter.
          btn.addEventListener('pointercancel', function () {
              live = false;
              clear(); btn.classList.remove('llf-armed');
              if (armed) runHold();
          });
      }
      if (document.readyState === 'loading') {
          document.addEventListener('DOMContentLoaded', setup);
      } else { setup(); }
      return true;
  };

  window.llArcRegister = function (spec) {
      if (!spec || !spec.id || _llArcSpec(spec.id)) return false;
      _llArcs.push(_llArcDefaults(spec));
      function go() {
          if (!document.getElementById(spec.btn)) return;
          if (!(spec.items() || []).length) return;
          _llArcBind(spec);
      }
      if (document.readyState === 'loading') {
          document.addEventListener('DOMContentLoaded', go);
      } else { go(); }
      return true;
  };

  // Fan a registered wheel off its own button — the same thing a hold does,
  // for an anchor whose TAP should open it too.
  window.llArcFan = function (id) {
      var s = _llArcSpec(id);
      return s ? _llArcUp(s) : null;
  };

  // Open a registered wheel at a screen point — for an anchor that is a PLACE
  // rather than a button: a hold on the map has coordinates, not a rect.
  // `onClose` fires when the wheel comes down, however it came down.
  window.llArcOpenAt = function (id, x, y, onClose) {
      var s = _llArcSpec(id);
      if (!s) return null;
      return _llArcUp(s, { x: x, y: y, onClose: onClose || null });
  };

  // A wheel opened by a press that is STILL DOWN — a hold on the map — has to
  // finish the way a hold on its own button does. Without this the finger
  // that opened it went on to do what fingers on a map do: sliding toward a
  // spoke panned the map under the wheel (reported as "dragging the map"),
  // releasing on the spoke picked nothing, and the release's own click landed
  // on the document dismisser and took the wheel down — so a hold opened a
  // fan that vanished the moment the thumb lifted, and a note tapped after
  // the pan went to the GPS fix. So, until the release:
  //   · moves are the wheel's — they light the item under the finger and are
  //     stopped at the window, before Mapbox's own capture listener on the
  //     document can start a pan;
  //   · releasing ON an item picks it, as the anchor's drag-release does;
  //   · releasing on nothing leaves the wheel up to be tapped;
  //   · the click the release produces is eaten either way.
  window.llArcFollow = function (id) {
      var s = _llArcSpec(id);
      if (!s || !document.getElementById(s.wheel)) return false;
      var done = false;
      function pt(e) {
          var t = (e.changedTouches && e.changedTouches[0]) ||
                  (e.touches && e.touches[0]) || e;
          return { x: t.clientX, y: t.clientY };
      }
      function move(e) {
          e.stopPropagation();
          if (e.type === 'touchmove' && e.cancelable) e.preventDefault();
          var p = pt(e);
          _llArcHot(s, p.x, p.y);
      }
      function eatClick() { _llEatNextClick(); }
      var MOVES = ['pointermove', 'touchmove', 'mousemove'];
      var ENDS  = ['pointerup', 'touchend', 'mouseup'];
      var CANCELS = ['pointercancel', 'touchcancel'];
      function off() {
          MOVES.forEach(function (t) { window.removeEventListener(t, move, true); });
          ENDS.forEach(function (t) { window.removeEventListener(t, up, true); });
          CANCELS.forEach(function (t) { window.removeEventListener(t, cancel, true); });
      }
      function up(e) {
          if (done) return;
          done = true; off();
          eatClick();
          var p = pt(e);
          var hit = _llArcHot(s, p.x, p.y);
          if (!hit) return;                  // released on nothing: tap to pick
          var key = hit.getAttribute('data-llf-key');
          var items = _llArcAll(s);
          _llArcDown(s);
          for (var i = 0; i < items.length; i++) {
              if (items[i].key === key) { _llArcCommit(s, items[i]); break; }
          }
      }
      function cancel() { if (!done) { done = true; off(); } }
      MOVES.forEach(function (t) { window.addEventListener(t, move, { capture: true, passive: false }); });
      ENDS.forEach(function (t) { window.addEventListener(t, up, true); });
      CANCELS.forEach(function (t) { window.addEventListener(t, cancel, true); });
      return true;
  };

  // One dismiss for every gesture layer, exported because each map's own
  // hardware-back ladder has to be able to take them down first: they sit at
  // 4510, above every panel those ladders know about.
  window.llFeatureDismiss = function () {
      _llArcs.forEach(function (s) { _llArcDown(s); _llListDown(s); });
  };

  function _llArcAnyOpen() {
      return _llArcs.some(function (s) {
          return document.getElementById(s.wheel) ||
                 (s.list && document.getElementById(s.list));
      });
  }

  // Anything open by gesture closes the same way everything else does.
  document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (_llArcAnyOpen()) {
          e.stopPropagation();
          window.llFeatureDismiss();
      }
  }, true);
  document.addEventListener('click', function (e) {
      if (!e.target.closest) { window.llFeatureDismiss(); return; }
      for (var i = 0; i < _llArcs.length; i++) {
          var s = _llArcs[i];
          if (e.target.closest('#' + s.btn) ||
              e.target.closest('#' + s.wheel) ||
              (s.list && e.target.closest('#' + s.list))) return;
      }
      window.llFeatureDismiss();
  });

  // ── The basemaps, shared ────────────────────────────────────────────────
  // Both maps offer the same five under the same localStorage key, so a
  // basemap chosen logged out is still in place after signing up.
  w.LL_MAP_STYLE_KEY = 'll_map_style';
  w.LL_MAP_STYLES = [
    { value: 'mapbox://styles/mapbox/streets-v12',           label: 'Street',    icon: 'basemap-street' },
    { value: 'mapbox://styles/mapbox/satellite-streets-v12', label: 'Satellite', icon: 'basemap-sat' },
    { value: 'mapbox://styles/mapbox/outdoors-v12',          label: 'Outdoors',  icon: 'basemap-outdoors' },
    { value: 'mapbox://styles/mapbox/light-v11',             label: 'Light',     icon: 'basemap-light' },
    { value: 'mapbox://styles/mapbox/dark-v11',              label: 'Dark',      icon: 'basemap-dark' }
  ];

  // ── The map view panel's shell ───────────────────────────────────────────
  // Both maps want the same drawer: the same geometry, the same head, the same
  // hardware-back rung, the same section and toggle-row vocabulary. They do NOT
  // want the same CONTENTS — offline maps, aquifer layers and distance units
  // have nothing behind them for a logged-out visitor, and a panel that renders
  // them anyway is a list of doors that open onto nothing.
  //
  // So the shell lives here and each page registers what it has. A page that
  // registers nothing gets no panel, which is the right answer for login.html
  // and admin.html — they load this file too.
  var _mvpParts = [];
  var _mvpCfg = { title: 'Map style & display', icon: 'll-i-style' };

  w.llMvpConfig = function (o) {
      if (o && o.title) _mvpCfg.title = o.title;
      if (o && o.icon)  _mvpCfg.icon  = o.icon;
  };
  // Idempotent by id, so a page that re-registers replaces rather than doubles.
  w.llMvpRegister = function (part) {
      if (!part || !part.id || typeof part.build !== 'function') return false;
      _mvpParts = _mvpParts.filter(function (p) { return p.id !== part.id; });
      if (part.order == null) part.order = (_mvpParts.length + 1) * 10;
      _mvpParts.push(part);
      return true;
  };
  w.llMvpSection = function (title) {
      var s = document.createElement('div');
      s.className = 'mvp-section';
      var t = document.createElement('div');
      t.className = 'mvp-title';
      t.textContent = title;
      s.appendChild(t);
      return s;
  };
  // defaultOn: what an unset key means for THIS row. The layer readers do not
  // agree — some treat unset as on (`!== '0'`), others as off (`=== '1'`) — and
  // this used to assume the first for everyone, which lit a switch over a layer
  // that was off. The row asks the caller what unset means instead of guessing.
  w.llMvpToggleRow = function (label, storageKey, onToggle, defaultOn) {
      var row = document.createElement('div');
      row.className = 'mvp-toggle-row';
      row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;padding:6px 0;cursor:pointer;user-select:none;';
      var span = document.createElement('span');
      span.style.cssText = 'font-size:13px;color:var(--ll-paper);flex:1;';
      span.textContent = label;
      row.setAttribute('data-ll-tip', label);
      var stored = null;
      try { stored = localStorage.getItem(storageKey); } catch (e) {}
      var isOn = (stored === null || stored === undefined)
          ? (defaultOn === undefined ? true : !!defaultOn)
          : stored !== '0';
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mvp-switch';
      btn.setAttribute('role', 'switch');
      btn.setAttribute('aria-checked', isOn ? 'true' : 'false');
      btn.setAttribute('aria-label', label);
      btn.style.cssText = 'flex-shrink:0;width:38px;height:22px;min-width:38px;min-height:22px;border-radius:11px;position:relative;transition:background 0.2s;border:none;padding:0;cursor:pointer;background:' + (isOn ? 'var(--ll-brass)' : '#374151') + ';';
      var thumb = document.createElement('div');
      thumb.style.cssText = 'position:absolute;top:3px;left:' + (isOn ? '19px' : '3px') + ';width:16px;height:16px;border-radius:50%;background:#fff;transition:left 0.2s;box-shadow:0 1px 3px rgba(0,0,0,0.3);pointer-events:none;';
      btn.appendChild(thumb);
      function apply(val) {
          try { localStorage.setItem(storageKey, val ? '1' : '0'); } catch (e) {}
          btn.setAttribute('aria-checked', val ? 'true' : 'false');
          btn.style.background = val ? 'var(--ll-brass)' : '#374151';
          thumb.style.left = val ? '19px' : '3px';
          if (typeof onToggle === 'function') onToggle(val);
      }
      btn.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopPropagation();
          var cur = null;
          try { cur = localStorage.getItem(storageKey); } catch (err) {}
          apply(cur === '0');
      });
      span.addEventListener('click', function () { btn.click(); });
      row.appendChild(span);
      row.appendChild(btn);
      return row;
  };

  w._renderMVP = function () {
      var panel = document.getElementById('mapViewPanel');
      if (!panel) return;
      panel.innerHTML = '';
      var head = document.createElement('div');
      head.className = 'll-sheet-head';
      var ttl = document.createElement('span');
      ttl.className = 'll-head';
      ttl.innerHTML = '<i class="ll-i ' + _mvpCfg.icon + '" aria-hidden="true"></i> ';
      ttl.appendChild(document.createTextNode(_mvpCfg.title));
      var x = document.createElement('button');
      x.type = 'button';
      x.className = 'll-x';
      x.setAttribute('aria-label', 'Close');
      x.innerHTML = '<i class="ll-i ll-i-close" aria-hidden="true"></i>';
      x.addEventListener('click', function () { w.toggleMapViewPanel(); });
      head.appendChild(ttl);
      // ── Which build is this? ────────────────────────────────────────────
      // Twice in one day a fix was reported as missing when it was simply not
      // on the reporter's screen yet: a tab left open across a deploy runs the
      // code it loaded with, and nothing on the page said so. In the HEADER,
      // not the foot — the drawer scrolls, and a stamp 1800px down answers
      // nobody. window.LL_BUILD is written by the page the server rendered, so
      // it dates THAT document rather than this script.
      if (w.LL_BUILD) {
          var b = document.createElement('span');
          b.className = 'mvp-build';
          b.textContent = w.LL_BUILD;
          b.title = 'This page was built ' + w.LL_BUILD
                  + ' — reload if that is older than a change you expect';
          head.appendChild(b);
      }
      head.appendChild(x);
      panel.appendChild(head);

      var parts = _mvpParts.slice().sort(function (a, b) { return a.order - b.order; });
      // Per section, because with two pages registering into one panel a single
      // thrown builder must not blank the whole drawer.
      parts.forEach(function (p) {
          try { p.build(panel); } catch (e) {}
      });
      // after() runs once everything is in the document — it is where anything
      // that has to FIND what was just built goes. _syncModeSwitch is the
      // reason it exists: innerHTML was cleared above, so the lit segment went
      // with it, and only that function knows which mode is actually running.
      parts.forEach(function (p) {
          if (p.after) { try { p.after(); } catch (e) {} }
      });
  };

  // Named exactly this, and driving #mapViewPanel.mvp-open exactly this way,
  // because both hardware-back ladders already name all three by string.
  w.toggleMapViewPanel = function () {
      var panel = document.getElementById('mapViewPanel');
      var ov = document.getElementById('mapViewOverlay');
      if (!panel) return;
      if (!panel.classList.contains('mvp-open') && w._ftMarkUsed) w._ftMarkUsed('layers');
      if (panel.classList.contains('mvp-open')) {
          panel.classList.remove('mvp-open');
          if (ov) { ov.style.display = 'none'; ov.classList.remove('ll-open'); }
      } else {
          w._renderMVP();
          panel.classList.add('mvp-open');
          if (ov) { ov.style.display = 'block'; ov.classList.add('ll-open'); }
      }
  };

  // ── Init ────────────────────────────────────────────────────────────────
  // A page has a feature button if it has the markup AND a registry. Neither is
  // true for login.html or admin.html, which load this file too, so both are
  // checked rather than assumed. Descriptors resolve their openers lazily
  // inside closures, so a view whose function is defined further down the
  // page's own script is not a problem.
  window.llFeatureInit = function () {
      if (!window.LL_VIEWS || !window.LL_VIEWS.length) return false;
      // The signed-in map has the five-slot bar; preview.html still has the
      // single centre button, and takes the path below unchanged.
      if (document.getElementById('llBar')) {
          _llBarBind();
          window.llSyncFeatureBtn();
          return true;
      }
      if (!document.getElementById('llFeatureBtn')) return false;
      _llFeatureBind();
      window.llSyncFeatureBtn();
      return true;
  };
  if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function () { window.llFeatureInit(); });

  // ── In the apps: a physical purchase continues on the website ────────────
  // Owner, 2026-09-25: payments are on for the web and OFF in the Android/iOS
  // apps; for PHYSICAL goods the app links to the same note on the website.
  // Every cash route answers the app with 403 {native_gate:true}, and adds a
  // web_url only for an item its seller DECLARED physical (_native_refusal in
  // leelamaps.py). Watching the responses in one place, instead of at each of
  // the dozen buy buttons, means a new cash route cannot forget to offer the
  // way out. Digital goods get no link: steering them is US-only on both
  // stores, so their refusal stays the neutral toast each call site shows.
  //
  // The link is www.leelamaps.com on purpose — the app's allowNavigation and
  // its verified App Link both name the bare domain, so www is the address
  // that leaves the WebView for the phone's own browser.
  //
  // A <dialog> opened modal, because the refusal usually lands while another
  // modal (checkout, a pledge) is open, and only a later showModal() stacks
  // above the top layer that one is in.
  function _llOfferWebCheckout(url) {
      if (!/^https:\/\/www\.leelamaps\.com\//.test(url || '')) return;
      var old = document.getElementById('llWebCheckout');
      if (old) { try { old.close(); } catch (e) {} old.remove(); }
      var d = document.createElement('dialog');
      d.id = 'llWebCheckout';
      d.setAttribute('aria-labelledby', 'llWebCheckoutT');
      d.style.cssText = 'max-width:340px;width:calc(100% - 32px);border:none;border-radius:16px;' +
          'padding:20px;background:var(--ll-slate,#1a1f2e);color:var(--ll-paper,#e5e7eb);' +
          'box-shadow:0 12px 40px rgba(0,0,0,0.45);font-family:inherit;';
      d.innerHTML =
          '<div id="llWebCheckoutT" style="font-weight:700;font-size:16px;margin-bottom:8px;">Continue on leelamaps.com</div>' +
          '<p style="margin:0 0 16px;font-size:14px;line-height:1.45;opacity:.85;">' +
          'Payments are not taken in the app. This is a physical item, so you can ' +
          'complete it on the website — it opens in your browser, on this same post.</p>' +
          '<div style="display:flex;gap:8px;justify-content:flex-end;">' +
          '<button type="button" data-a="no" style="padding:9px 14px;border-radius:10px;border:1px solid rgba(255,255,255,.25);background:transparent;color:inherit;font:inherit;">Not now</button>' +
          '<button type="button" data-a="go" style="padding:9px 14px;border-radius:10px;border:none;background:#fd9e02;color:#12151f;font:inherit;font-weight:700;">Open website</button>' +
          '</div>';
      d.addEventListener('click', function (e) {
          var a = e.target && e.target.getAttribute && e.target.getAttribute('data-a');
          if (a === 'go') window.open(url, '_blank');
          if (a || e.target === d) { try { d.close(); } catch (err) {} d.remove(); }
      });
      document.body.appendChild(d);
      try { d.showModal(); } catch (e) { d.setAttribute('open', ''); }
  }
  window._llOfferWebCheckout = _llOfferWebCheckout;

  // ── A photo shrinks before it uploads ────────────────────────────────────
  // Owner, 09-30: "my image upload is slow, causing problems with saving (a
  // big issue with the record GPS notes)". Every uploader sent the camera's
  // original — 3 to 12 MB — up a phone's uplink, often on a walk with one bar,
  // and the server shows the phone giving up mid-upload (499s). Nothing on the
  // map is shown larger than 2048px, so that is the long edge sent.
  //
  // It also strips the EXIF the original carried to Cloudinary, GPS included.
  // Every reader of a photo's location reads it off the ORIGINAL file, before
  // or beside the upload, so none of them loses it.
  //
  // Anything that cannot be decoded here (HEIC on Chrome, a 48MP frame the
  // phone will not hold in memory), or that takes too long, goes up as it was.
  var _SHRINK_EDGE = 2048, _SHRINK_Q = 0.85, _SHRINK_MIN = 900 * 1024, _SHRINK_MS = 8000;
  var _SHRINK_TYPES = /^image\/(jpeg|jpg|pjpeg|heic|heif|webp|avif)$/i;
  function _llShrinkable(f) {
      return !!(f && w.Blob && f instanceof Blob && _SHRINK_TYPES.test(f.type || '')
                && f.size >= _SHRINK_MIN);
  }
  function _llDecodeImg(file) {
      return new Promise(function (res, rej) {
          var url = URL.createObjectURL(file), img = new Image();
          img.onload = function () { URL.revokeObjectURL(url); res(img); };
          img.onerror = function () { URL.revokeObjectURL(url); rej(new Error('decode')); };
          img.src = url;
      });
  }
  function _llDecode(file) {
      // from-image: the camera's rotation flag is applied, since the new
      // file will not carry that flag to be read later.
      if (w.createImageBitmap) {
          return w.createImageBitmap(file, { imageOrientation: 'from-image' })
              .catch(function () { return _llDecodeImg(file); });
      }
      return _llDecodeImg(file);
  }
  w.llShrinkImage = function (file) {
      if (!_llShrinkable(file)) return Promise.resolve(file);
      var work = _llDecode(file).then(function (src) {
          var sw = src.width || src.naturalWidth, sh = src.height || src.naturalHeight;
          if (!sw || !sh) return file;
          var k = Math.min(1, _SHRINK_EDGE / Math.max(sw, sh));
          var cv = document.createElement('canvas');
          cv.width = Math.round(sw * k); cv.height = Math.round(sh * k);
          var cx = cv.getContext('2d');
          // WebP and AVIF can carry alpha; a JPEG cannot, and would turn it black.
          cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height);
          cx.drawImage(src, 0, 0, cv.width, cv.height);
          if (src.close) { try { src.close(); } catch (e) {} }
          return new Promise(function (res) {
              cv.toBlob(function (b) {
                  cv.width = cv.height = 0;       // iOS holds canvas memory until told
                  if (!b || b.size >= file.size) { res(file); return; }
                  var name = String(file.name || 'photo').replace(/\.[^.]+$/, '') + '.jpg';
                  try { res(new File([b], name, { type: 'image/jpeg', lastModified: file.lastModified })); }
                  catch (e) { res(file); }
              }, 'image/jpeg', _SHRINK_Q);
          });
      }).catch(function () { return file; });
      var late = new Promise(function (res) { setTimeout(function () { res(file); }, _SHRINK_MS); });
      return Promise.race([work, late]);
  };
  // At the endpoint, not at each caller: there are seven uploaders across two
  // pages (the composer, the camera, audio, the photo import, the lightbox,
  // status posts, the guest composer), and the next one written will not know
  // to call this. Only a photo bound for /api/media/upload is touched.
  if (typeof w.fetch === 'function' && w.FormData) {
      var _llUpFetch = w.fetch;
      w.fetch = function (input, init) {
          var url = typeof input === 'string' ? input : (input && input.url) || '';
          var body = init && init.body;
          var f = (body instanceof FormData && /\/api\/media\/upload(\?|$)/.test(url))
                  ? body.get('file') : null;
          if (!_llShrinkable(f)) return _llUpFetch.apply(this, arguments);
          var self = this;
          return w.llShrinkImage(f).then(function (s) {
              if (s !== f) body.set('file', s, s.name);
              return _llUpFetch.call(self, input, init);
          });
      };
  }

  if (/LeelaMapsApp/.test(navigator.userAgent || '') && typeof window.fetch === 'function') {
      var _llFetch = window.fetch;
      window.fetch = function () {
          return _llFetch.apply(this, arguments).then(function (r) {
              if (r && r.status === 403) {
                  try {
                      r.clone().json().then(function (b) {
                          if (b && b.native_gate === true && b.web_url) _llOfferWebCheckout(b.web_url);
                      }).catch(function () {});
                  } catch (e) {}
              }
              return r;
          });
      };
  }

  } else {
      window.llFeatureInit();
  }

})(window);
