/* Pure peek placement. Desktop clears the pin; mobile docks away from finger. */
(function (w) {
  w._llPeekGap = 14;

  w._llPeekUseDock = function (ev) {
    if (ev && (ev.touches || ev.changedTouches || ev.pointerType === 'touch')) return true;
    try {
      if (w.matchMedia && w.matchMedia('(hover: none)').matches) return true;
      if (w._llIsPhone ? w._llIsPhone()
          : (w.matchMedia && w.matchMedia('(max-width: 768px)').matches)) return true;
    } catch (e) {}
    return false;
  };

  w._llPeekRectsOverlap = function (a, b, pad) {
    pad = pad || 0;
    if (!a || !b) return false;
    return !(a.left + a.width + pad <= b.left
      || b.left + b.width + pad <= a.left
      || a.top + a.height + pad <= b.top
      || b.top + b.height + pad <= a.top);
  };

  w._llPeekAnchorRect = function (evOrXY, el) {
    if (el && el.getBoundingClientRect) {
      try {
        var r = el.getBoundingClientRect();
        if (r.width || r.height) {
          return { left: r.left, top: r.top, width: Math.max(r.width, 24), height: Math.max(r.height, 24) };
        }
      } catch (e1) {}
    }
    var t = evOrXY && (evOrXY.currentTarget || evOrXY.target);
    if (t && t.getBoundingClientRect && t !== w.document && t !== w.document.body) {
      try {
        var r2 = t.getBoundingClientRect();
        if (r2.width || r2.height) {
          return { left: r2.left, top: r2.top, width: Math.max(r2.width, 24), height: Math.max(r2.height, 24) };
        }
      } catch (e2) {}
    }
    var x = 16, y = 80;
    var pt = evOrXY;
    if (pt && pt.originalEvent) pt = pt.originalEvent;
    if (pt && pt.touches && pt.touches[0]) { x = pt.touches[0].clientX; y = pt.touches[0].clientY; }
    else if (pt && pt.changedTouches && pt.changedTouches[0]) { x = pt.changedTouches[0].clientX; y = pt.changedTouches[0].clientY; }
    else if (pt && pt.clientX != null) { x = pt.clientX; y = pt.clientY; }
    else if (pt && pt.x != null && pt.y != null && pt.clientX == null) {
      x = pt.x; y = pt.y;
    }
    return { left: x - 12, top: y - 12, width: 24, height: 24 };
  };

  w._llPeekPlace = function (anchor, peekW, peekH, view, opts) {
    opts = opts || {};
    var gap = (opts.gap != null) ? opts.gap : (w._llPeekGap || 14);
    var vw = view.width || 1280;
    var vh = view.height || 800;
    var pad = 8;
    var saT = view.saTop || 0;
    var saB = view.saBottom || 0;
    peekW = Math.max(40, peekW || 200);
    peekH = Math.max(28, peekH || 40);
    anchor = anchor || { left: vw / 2, top: vh / 2, width: 24, height: 24 };
    var ax = anchor.left, ay = anchor.top, aw = anchor.width, ah = anchor.height;
    var infl = { left: ax - 2, top: ay - 2, width: aw + 4, height: ah + 4 };

    if (opts.dock) {
      var fabZone = 96;
      var bottomTop = vh - saB - peekH - 12;
      var pinLow = (ay + ah) > (vh - fabZone - peekH - 24);
      if (pinLow || bottomTop < saT + 72) {
        return { left: 12, top: saT + 72, dock: true, side: 'top-dock' };
      }
      return { left: 12, top: bottomTop, dock: true, side: 'bottom-dock' };
    }

    var candidates;
    if (opts.beside) {
      candidates = [
        { left: ax + aw + gap, top: ay + (ah - peekH) / 2, side: 'right' },
        { left: ax - peekW - gap, top: ay + (ah - peekH) / 2, side: 'left' },
        { left: ax + aw - peekW, top: ay - peekH - gap, side: 'above' },
        { left: ax, top: ay + ah + gap, side: 'below' }
      ];
    } else {
      // Above/below, shifted so the glyph stays readable to the left of the body.
      var shift = 16;
      candidates = [
        { left: ax + aw * 0.5 + shift - peekW * 0.35, top: ay - peekH - gap, side: 'above' },
        { left: ax + aw * 0.5 + shift - peekW * 0.35, top: ay + ah + gap, side: 'below' },
        { left: ax + aw + gap, top: ay + ah * 0.5 - peekH * 0.5, side: 'right' },
        { left: ax - peekW - gap, top: ay + ah * 0.5 - peekH * 0.5, side: 'left' }
      ];
    }

    function clamp(c) {
      return {
        left: Math.min(vw - peekW - pad, Math.max(pad, c.left)),
        top: Math.min(vh - peekH - pad, Math.max(pad, c.top)),
        side: c.side,
        dock: false
      };
    }
    function peekRect(c) {
      return { left: c.left, top: c.top, width: peekW, height: peekH };
    }
    function fits(c) {
      if (c.left < pad - 0.5 || c.top < pad - 0.5) return false;
      if (c.left + peekW > vw - pad + 0.5) return false;
      if (c.top + peekH > vh - pad + 0.5) return false;
      return !w._llPeekRectsOverlap(peekRect(c), infl, 0);
    }
    var i, cl;
    for (i = 0; i < candidates.length; i++) {
      cl = clamp(candidates[i]);
      if (fits(cl)) return cl;
    }
    return clamp(candidates[0]);
  };
})(typeof window !== 'undefined' ? window : this);
