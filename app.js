/*
 * app.js — Logika UI untuk PNG -> SVG -> XML Alight Motion.
 * Memakai mesin konversi dari converter.js (window.PNG2AM).
 */
(function () {
  'use strict';

  var fileInput = document.getElementById('file');
  var drop = document.getElementById('drop');
  var btnConvert = document.getElementById('convert');
  var btnSvg = document.getElementById('dlSvg');
  var btnXml = document.getElementById('dlXml');
  var statsEl = document.getElementById('stats');
  var errEl = document.getElementById('error');
  var xmlPre = document.getElementById('xmlPre');
  var viewImg = document.getElementById('viewImg');
  var viewSvg = document.getElementById('viewSvg');
  var viewXml = document.getElementById('viewXml');

  var ratioSel = document.getElementById('ratio');
  var outWEl = document.getElementById('outW');
  var outHEl = document.getElementById('outH');
  var ratioPreview = document.getElementById('ratioPreview');
  var ratioTag = document.getElementById('ratioTag');

  var imgEl = null;          // HTMLImageElement
  var origURL = null;
  var svgURL = null;
  var lastSVG = '';
  var lastXML = '';
  var lastModel = null;
  var lastOpts = null;
  var partNamesEl = document.getElementById('partNames');
  var partEditorEl = document.getElementById('partEditor');

  // Preset rasio -> resolusi umum
  var RATIOS = {
    '1:1':  [1080, 1080],
    '4:5':  [1080, 1350],
    '9:16': [1080, 1920],
    '16:9': [1920, 1080],
    '3:4':  [1080, 1440],
    '4:3':  [1440, 1080],
    '2:3':  [1080, 1620],
    '3:2':  [1620, 1080],
    '5:4':  [1350, 1080],
    '21:9': [2520, 1080]
  };

  function showError(msg) {
    if (!msg) { errEl.style.display = 'none'; errEl.textContent = ''; return; }
    errEl.style.display = 'block';
    errEl.textContent = msg;
  }

  // Dropdown custom milik studio (mengganti menu pilihan bawaan browser).
  document.querySelectorAll('select').forEach(function (select) {
    var wrap = document.createElement('div');
    wrap.className = 'custom-select';
    var trigger = document.createElement('button');
    trigger.type = 'button'; trigger.className = 'custom-select-trigger';
    trigger.setAttribute('aria-haspopup', 'listbox');
    var menu = document.createElement('div'); menu.className = 'custom-select-menu';
    menu.setAttribute('role', 'listbox');
    function sync() {
      var option = select.options[select.selectedIndex];
      trigger.textContent = option ? option.textContent : 'Pilih';
      trigger.disabled = select.disabled;
      Array.prototype.forEach.call(menu.children, function (item, index) {
        item.classList.toggle('selected', select.options[index].value === select.value);
        item.setAttribute('aria-selected', select.options[index].value === select.value ? 'true' : 'false');
      });
    }
    Array.prototype.forEach.call(select.options, function (option, index) {
      var item = document.createElement('button');
      item.type = 'button'; item.className = 'custom-select-option';
      item.setAttribute('role', 'option'); item.textContent = option.textContent;
      item.addEventListener('click', function () {
        select.selectedIndex = index;
        select.dispatchEvent(new Event('change', { bubbles: true }));
        sync(); wrap.classList.remove('open'); var card = wrap.closest('.card'); if (card) card.style.zIndex = ''; trigger.focus();
      });
      menu.appendChild(item);
    });
    trigger.addEventListener('click', function () {
      document.querySelectorAll('.custom-select.open').forEach(function (other) { if (other !== wrap) { other.classList.remove('open'); var oldCard = other.closest('.card'); if (oldCard) oldCard.style.zIndex = ''; } });
      wrap.classList.toggle('open');
      if (wrap.classList.contains('open')) {
        var card = wrap.closest('.card');
        if (card) card.style.zIndex = '3000';
        menu.scrollTop = 0;
      } else { var cardClosed = wrap.closest('.card'); if (cardClosed) cardClosed.style.zIndex = ''; }
    });
    select.addEventListener('change', sync);
    select.classList.add('native-select-hidden');
    select.parentNode.insertBefore(wrap, select);
    wrap.appendChild(trigger); wrap.appendChild(menu); wrap.appendChild(select);
    sync();
  });
  document.addEventListener('click', function (event) {
    if (!event.target.closest || !event.target.closest('.custom-select')) {
      document.querySelectorAll('.custom-select.open').forEach(function (wrap) { wrap.classList.remove('open'); var card = wrap.closest('.card'); if (card) card.style.zIndex = ''; });
    }
  });

  // --- tab ---
  var tabButtons = document.querySelectorAll('.tabs button');
  tabButtons.forEach(function (b) {
    b.addEventListener('click', function () {
      tabButtons.forEach(function (x) { x.classList.remove('active'); });
      b.classList.add('active');
      var t = b.getAttribute('data-tab');
      viewImg.style.display = t === 'img' ? 'block' : 'none';
      viewSvg.style.display = t === 'svg' ? 'block' : 'none';
      viewXml.style.display = t === 'xml' ? 'block' : 'none';
    });
  });

  // --- slider labels ---
  function bindRange(id, labelId, digits, suffix) {
    var el = document.getElementById(id), out = document.getElementById(labelId);
    if (!el || !out) return;
    var render = function () {
      var v = digits ? Number(el.value).toFixed(digits) : el.value;
      out.textContent = v + (suffix || '');
    };
    el.addEventListener('input', render);
    render();
  }
  bindRange('colors', 'colorsVal', 0);
  bindRange('detail', 'detailVal', 1);
  bindRange('parts', 'partsVal', 0);
  bindRange('bgTolerance', 'bgToleranceVal', 0);
  bindRange('mergeTolerance', 'mergeToleranceVal', 0);
  var partsControl = document.getElementById('parts');
  var partsWarning = document.createElement('div');
  partsWarning.id = 'partsWarning';
  partsWarning.textContent = 'Peringatan: 150 part/layer adalah batas maksimum. Proses bisa lebih berat dan XML menjadi besar.';
  partsControl.parentNode.parentNode.insertBefore(partsWarning, partsControl.parentNode.nextSibling);
  function updatePartsWarning() { partsWarning.style.display = Number(partsControl.value) >= 150 ? 'block' : 'none'; }
  partsControl.addEventListener('input', updatePartsWarning); updatePartsWarning();
  bindRange('corner', 'cornerVal', 0, '\u00B0');

  // Preset gaya mengatur titik awal; seluruh slider tetap bisa diubah manual.
  var styleSelect = document.getElementById('svgStyle');
  var styleHint = document.getElementById('styleHint');
  var stylePresets = {
    lite:   { colors: 6,  detail: 1.8, mergeTolerance: 48, minArea: 1, hint: 'Lite: bentuk utama dan warna solid, hasil paling ringan. Detail kecil boleh disederhanakan.' },
    medium: { colors: 12, detail: 0.9, mergeTolerance: 28, minArea: 0, hint: 'Sedang: gaya cartoon/anime, warna rata, kontur halus, detail karakter tetap dijaga.' },
    ultra:  { colors: 24, detail: 0.35, mergeTolerance: 12, minArea: 0, hint: 'Ultra: detail anime lebih rapat dan presisi, tetap ilustratif/cartoon, bukan fotorealistis.' }
  };
  function applyStylePreset() {
    var preset = stylePresets[styleSelect.value] || stylePresets.medium;
    ['colors','detail','mergeTolerance'].forEach(function (id) {
      var el = document.getElementById(id); el.value = preset[id]; el.dispatchEvent(new Event('input'));
    });
    document.getElementById('minArea').value = preset.minArea;
    styleHint.textContent = preset.hint;
  }
  styleSelect.addEventListener('change', applyStylePreset);
  applyStylePreset();

  // Slider ketajaman hanya relevan bila kurva melengkung aktif.
  var curvesEl = document.getElementById('curves');
  var cornerEl = document.getElementById('corner');
  function syncCurves() { if (cornerEl) cornerEl.disabled = !(curvesEl && curvesEl.checked); }
  if (curvesEl) { curvesEl.addEventListener('change', syncCurves); syncCurves(); }

  // --- rasio kanvas ---
  function updateRatioPreview() {
    var w = parseInt(outWEl.value, 10) || 1;
    var h = parseInt(outHEl.value, 10) || 1;
    var aspect = w / h;
    var maxW = 170, maxH = 96;
    var pw, ph;
    if (aspect >= maxW / maxH) { pw = maxW; ph = Math.round(maxW / aspect); }
    else { ph = maxH; pw = Math.round(maxH * aspect); }
    ratioPreview.style.width = Math.max(6, pw) + 'px';
    ratioPreview.style.height = Math.max(6, ph) + 'px';
    ratioTag.innerHTML = w + ' &times; ' + h;
  }

  function applyRatio() {
    var v = ratioSel.value;
    if (v !== 'custom' && RATIOS[v]) {
      outWEl.value = RATIOS[v][0];
      outHEl.value = RATIOS[v][1];
      outWEl.disabled = true;
      outHEl.disabled = true;
    } else {
      outWEl.disabled = false;
      outHEl.disabled = false;
    }
    updateRatioPreview();
  }
  ratioSel.addEventListener('change', applyRatio);
  outWEl.addEventListener('input', updateRatioPreview);
  outHEl.addEventListener('input', updateRatioPreview);
  applyRatio();

  // --- file handling ---
  drop.addEventListener('click', function () { fileInput.click(); });
  drop.addEventListener('dragover', function (e) { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', function () { drop.classList.remove('over'); });
  drop.addEventListener('drop', function (e) {
    e.preventDefault(); drop.classList.remove('over');
    if (e.dataTransfer.files && e.dataTransfer.files[0]) loadFile(e.dataTransfer.files[0]);
  });
  fileInput.addEventListener('change', function () {
    if (fileInput.files && fileInput.files[0]) loadFile(fileInput.files[0]);
  });

  // Auto Setting adaptif: pisahkan gambar flat/monokrom dari ilustrasi bergradasi.
  // Anti-alias di tepi hitam-putih tidak dihitung sebagai banyak warna inti.
  var autoBtn = document.getElementById('autoSettings');
  var autoInfo = document.getElementById('autoInfo');
  autoBtn.addEventListener('click', function () {
    if (!imgEl) { autoInfo.textContent = 'Impor gambar terlebih dahulu.'; return; }
    var sample = document.createElement('canvas');
    var sw = 160, sh = Math.max(32, Math.round(160 * imgEl.naturalHeight / imgEl.naturalWidth));
    if (sh > 160) { sh = 160; sw = Math.max(32, Math.round(160 * imgEl.naturalWidth / imgEl.naturalHeight)); }
    sample.width = sw; sample.height = sh;
    var ctx = sample.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, sw, sh); ctx.drawImage(imgEl, 0, 0, sw, sh);
    var px = ctx.getImageData(0, 0, sw, sh).data;
    var samples = [], chroma = 0, edgeEnergy = 0, grayBins = new Uint32Array(16), total = 0;
    for (var y = 0; y < sh; y++) for (var x = 0; x < sw; x++) {
      var i = (y * sw + x) * 4, r = px[i], g = px[i+1], b = px[i+2];
      samples.push([r,g,b]); total++;
      chroma += Math.max(r,g,b) - Math.min(r,g,b);
      var lum = Math.round((r * 0.2126 + g * 0.7152 + b * 0.0722) / 16);
      grayBins[Math.min(15, lum)]++;
      if (x) { var l=i-4; edgeEnergy += Math.abs(r-px[l])+Math.abs(g-px[l+1])+Math.abs(b-px[l+2]); }
      if (y) { var u=i-sw*4; edgeEnergy += Math.abs(r-px[u])+Math.abs(g-px[u+1])+Math.abs(b-px[u+2]); }
    }
    var avgChroma = chroma / Math.max(1,total);
    var mono = avgChroma < 11;
    var dark = 0, light = 0, mid = 0;
    for (var bi=0; bi<16; bi++) { if (bi <= 4) dark += grayBins[bi]; else if (bi >= 11) light += grayBins[bi]; else mid += grayBins[bi]; }
    var colors;
    if (mono && dark / total > 0.025 && light / total > 0.025 && mid / total < 0.42) colors = 2;
    else if (mono) colors = mid / total > 0.30 ? 4 : 3;
    else {
      var centers = window.PNG2AM.kmeans(samples, 12, 16);
      var distinct = [];
      centers.forEach(function (c) {
        var near = distinct.some(function (d) { var dr=c[0]-d[0],dg=c[1]-d[1],db=c[2]-d[2]; return dr*dr+dg*dg+db*db < 625; });
        if (!near) distinct.push(c);
      });
      colors = Math.max(3, Math.min(34, distinct.length + (edgeEnergy / Math.max(1,total*6) > 22 ? 2 : 0)));
    }
    var edgeRatio = edgeEnergy / Math.max(1, total * 6);
    var detail = edgeRatio > 35 ? 0.6 : (edgeRatio > 18 ? 0.8 : 1.1);
    var parts = Math.max(24, Math.min(150, Math.round(28 + Math.min(1, edgeRatio / 55) * 72)));
    var minArea = 0; // jangan buang komponen kecil yang mungkin merupakan detail karakter/tulisan.
    var work = (imgEl.naturalWidth > 2200 || imgEl.naturalHeight > 2200) ? '1024' : '768';
    document.getElementById('colors').value = colors;
    document.getElementById('detail').value = detail.toFixed(1);
    document.getElementById('parts').value = parts;
    document.getElementById('minArea').value = minArea;
    document.getElementById('bgTolerance').value = 24;
    document.getElementById('mergeTolerance').value = 36;
    document.getElementById('work').value = work;
    ['colors','detail','parts','bgTolerance','mergeTolerance'].forEach(function (id) { document.getElementById(id).dispatchEvent(new Event('input')); });
    document.getElementById('work').dispatchEvent(new Event('change'));
    updatePartsWarning();
    autoInfo.textContent = 'Auto: ' + colors + ' warna' + (mono ? ' (monokrom)' : '') + ', detail ' + detail.toFixed(1) + ', area kecil dipertahankan.';
  });

  function loadFile(file) {
    showError('');
    if (!/^image\//.test(file.type)) { showError('File harus berupa gambar (PNG/JPG).'); return; }
    if (origURL) URL.revokeObjectURL(origURL);
    origURL = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () {
      imgEl = img;
      viewImg.innerHTML = '';
      var el = new Image(); el.src = origURL; el.style.maxWidth = '100%';
      viewImg.appendChild(el);
      btnConvert.disabled = false;
      statsEl.textContent = 'Gambar dimuat: ' + img.naturalWidth + ' x ' + img.naturalHeight +
        ' px. Tekan "Konversi".';
      lastSVG = ''; lastXML = ''; lastModel = null; lastOpts = null;
      partEditorEl.hidden = true; partNamesEl.innerHTML = '';
      btnSvg.disabled = true; btnXml.disabled = true;
    };
    img.onerror = function () { showError('Gagal membaca gambar.'); };
    img.src = origURL;
  }

  // --- downscale ke ukuran kerja, mengikuti rasio kanvas (letterbox, tanpa distorsi) ---
  function makeWorkCanvas(img, maxSize, ratio) {
    var w = img.naturalWidth, h = img.naturalHeight;
    var targetAspect = (ratio && ratio.w > 0 && ratio.h > 0) ? (ratio.w / ratio.h) : (w / h);
    var cw, ch;
    if (targetAspect >= 1) { cw = maxSize; ch = Math.max(1, Math.round(maxSize / targetAspect)); }
    else { ch = maxSize; cw = Math.max(1, Math.round(maxSize * targetAspect)); }

    var c = document.createElement('canvas');
    c.width = cw; c.height = ch;
    var ctx = c.getContext('2d');
    var removeBg = document.getElementById('removeBg').checked;
    // OFF: bidang kerja dibuat opak dan seluruh foto dikompositkan ke dalamnya;
    // tidak ada pixel/alpha yang dihapus. ON: latar letterbox memakai warna tepi.
    if (removeBg) {
      var sample = document.createElement('canvas'); sample.width = 4; sample.height = 1;
      var sx = sample.getContext('2d'); sx.fillStyle = '#FFFFFF'; sx.fillRect(0,0,4,1);
      sx.drawImage(img, 0, 0, 1, 1, 0, 0, 1, 1);
      sx.drawImage(img, w-1, 0, 1, 1, 1, 0, 1, 1);
      sx.drawImage(img, 0, h-1, 1, 1, 2, 0, 1, 1);
      sx.drawImage(img, w-1, h-1, 1, 1, 3, 0, 1, 1);
      var corners = sx.getImageData(0,0,4,1).data, cr=0,cg=0,cb=0;
      for (var ci=0; ci<4; ci++) { cr+=corners[ci*4]; cg+=corners[ci*4+1]; cb+=corners[ci*4+2]; }
      ctx.fillStyle = 'rgb('+Math.round(cr/4)+','+Math.round(cg/4)+','+Math.round(cb/4)+')';
    } else ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, cw, ch);
    var scale = Math.min(cw / w, ch / h);
    var dw = Math.max(1, Math.round(w * scale));
    var dh = Math.max(1, Math.round(h * scale));
    var dx = Math.round((cw - dw) / 2);
    var dy = Math.round((ch - dh) / 2);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(img, dx, dy, dw, dh);
    return ctx.getImageData(0, 0, cw, ch);
  }

  // --- konversi ---
  btnConvert.addEventListener('click', function () {
    if (!imgEl) return;
    showError('');
    btnConvert.disabled = true;
    btnConvert.classList.add('busy');
    btnConvert.textContent = 'Memproses';
    setTimeout(function () {
      try {
        var maxSize = parseInt(document.getElementById('work').value, 10);
        var outWidth = parseInt(outWEl.value, 10) || imgEl.naturalWidth;
        var outHeight = parseInt(outHEl.value, 10) || imgEl.naturalHeight;
        var imageData = makeWorkCanvas(imgEl, maxSize, { w: outWidth, h: outHeight });
        var opts = {
          colorCount: parseInt(document.getElementById('colors').value, 10),
          simplify: parseFloat(document.getElementById('detail').value),
          minArea: parseFloat(document.getElementById('minArea').value) || 0,
          maxParts: parseInt(document.getElementById('parts').value, 10) || 12,
          removeBackground: document.getElementById('removeBg').checked,
          bgTolerance: parseInt(document.getElementById('bgTolerance').value, 10) || 30,
          mergeTolerance: parseInt(document.getElementById('mergeTolerance').value, 10),
          outWidth: outWidth,
          outHeight: outHeight,
          title: document.getElementById('title').value || 'PNG ke AM',
          duration: parseInt(document.getElementById('dur').value, 10) || 3000,
          fps: parseInt(document.getElementById('fps').value, 10) || 30,
          bgcolor: document.getElementById('bg').value,
          curves: document.getElementById('curves').checked,
          cornerAngle: parseInt(document.getElementById('corner').value, 10) || 55
        };
        var res = window.PNG2AM.convert(imageData, opts);
        lastSVG = res.svg;
        lastXML = res.xml;
        lastModel = res.model;
        lastOpts = opts;
        renderPartNames(res.model.layers);

        if (!res.model.layers.length) {
          showError('Tidak ada piksel yang bisa divektorkan. Coba matikan "Hapus latar otomatis".');
        } else {
          var st = res.stats;
          var partInfo = st.parts + (st.totalParts > st.parts ? ' (dari ' + st.totalParts + ')' : '');
          statsEl.textContent =
            'Part / layer: ' + partInfo +
            '  |  Warna: ' + st.colors +
            '  |  Kontur: ' + st.contours +
            '  |  Titik: ' + st.points +
            '  |  Kanvas: ' + opts.outWidth + ' x ' + opts.outHeight;
          btnSvg.disabled = false; btnXml.disabled = false;

          statsEl.classList.remove('flash');
          void statsEl.offsetWidth;
          statsEl.classList.add('flash');

          if (svgURL) URL.revokeObjectURL(svgURL);
          var blob = new Blob([res.svg], { type: 'image/svg+xml' });
          svgURL = URL.createObjectURL(blob);
          viewSvg.innerHTML = '';
          var im = new Image(); im.src = svgURL; im.style.maxWidth = '100%';
          viewSvg.appendChild(im);

          xmlPre.textContent = res.xml;

          if (res.stats.contours > 3000) {
            showError('Peringatan: jumlah kontur sangat banyak (' + res.stats.contours +
              '). Naikkan "Detail" atau "Abaikan area kecil" agar file lebih ringan saat diimpor.');
          }
        }
      } catch (err) {
        showError('Terjadi kesalahan saat konversi: ' + (err && err.message ? err.message : err));
      } finally {
        btnConvert.disabled = false;
        btnConvert.classList.remove('busy');
        btnConvert.textContent = 'Konversi';
      }
    }, 30);
  });

  function renderPartNames(layers) {
    partNamesEl.innerHTML = '';
    if (!layers || !layers.length) { partEditorEl.hidden = true; return; }
    partEditorEl.hidden = false;
    layers.forEach(function (layer, index) {
      var row = document.createElement('label');
      row.className = 'part-name-row';
      var swatch = document.createElement('span');
      swatch.className = 'swatch';
      swatch.style.background = '#' + layer.hex;
      var input = document.createElement('input');
      input.type = 'text';
      input.maxLength = 48;
      input.value = 'Part ' + String(index + 1).padStart(2, '0');
      input.setAttribute('aria-label', 'Nama part ' + (index + 1));
      input.addEventListener('input', function () {
        if (!lastOpts) return;
        lastOpts.partNames = Array.prototype.slice.call(partNamesEl.querySelectorAll('input')).map(function (el) { return el.value.trim(); });
        lastXML = window.PNG2AM.buildAMXML(lastModel, lastOpts);
        xmlPre.textContent = lastXML;
        statsEl.textContent = 'Nama layer diperbarui • ' + layers.length + ' part siap diekspor.';
      });
      var dot = document.createElement('span');
      dot.textContent = String(index + 1);
      dot.style.fontSize = '11px'; dot.style.fontWeight = '800';
      row.appendChild(swatch); row.appendChild(input); row.appendChild(dot);
      partNamesEl.appendChild(row);
    });
  }

  function download(text, mime, filename) {
    var blob = new Blob([text], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }
  function safeName(base, ext) {
    var n = (base || 'project').replace(/[^\w\-]+/g, '_').replace(/^_+|_+$/g, '') || 'project';
    return n + ext;
  }
  btnSvg.addEventListener('click', function () {
    if (lastSVG) download(lastSVG, 'image/svg+xml', safeName(document.getElementById('title').value, '.svg'));
  });
  btnXml.addEventListener('click', function () {
    if (lastXML) download(lastXML, 'application/xml', safeName(document.getElementById('title').value, '.xml'));
  });
})();
