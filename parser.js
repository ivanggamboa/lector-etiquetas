// Lee el PDF de etiquetas de fabricación de AceroMax: datos de cada etiqueta y dibujo de su tarjeta.
// Cada etiqueta se ubica por su número de 12 dígitos, que es lo mismo que trae el QR.
const TARJETA = { ancho: 297.64, alto: 184.25, altoPagina: 841.89 };

function abrirPDF(buffer) {
  const bytes = new Uint8Array(buffer);
  let raw = '';
  for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  if (!raw.startsWith('%PDF')) throw new Error('El archivo no es un PDF.');
  const inicio = n => raw.indexOf('\n' + n + ' 0 obj');
  const cabecera = n => {
    const a = inicio(n);
    if (a < 0) return '';
    const fin = raw.indexOf('endobj', a), st = raw.indexOf('stream\n', a);
    return raw.slice(a, st > 0 && st < fin ? st : fin);
  };
  const datos = async n => {
    const st = raw.indexOf('stream\n', inicio(n)) + 7;
    const largo = +(/\/Length (\d+)/.exec(cabecera(n)) || [])[1];
    const flujo = new Blob([bytes.slice(st, st + largo)]).stream().pipeThrough(new DecompressionStream('deflate'));
    return new Uint8Array(await new Response(flujo).arrayBuffer());
  };
  const paginas = [...raw.matchAll(/\/Type \/Page\s[\s\S]*?\/Contents (\d+) 0 R[\s\S]*?\/Resources (\d+) 0 R/g)]
    .map(m => ({ contenido: m[1], recursos: m[2] }));
  return { paginas, cabecera, datos, texto: async n => new TextDecoder('latin1').decode(await datos(n)) };
}

const hexTexto = s => [...s.matchAll(/<([0-9a-fA-F]*)>/g)].map(x => x[1]).join('');
const latin = new TextDecoder('windows-1252');
const hexLatin = h => latin.decode(Uint8Array.from(h.match(/../g) || [], x => parseInt(x, 16)));

async function leerEtiquetasPDF(buffer) {
  const pdf = abrirPDF(buffer);
  const etiquetas = [];
  let declaradas = 0;
  for (let pag = 0; pag < pdf.paginas.length; pag++) {
    const texto = await pdf.texto(pdf.paginas[pag].contenido);
    const items = [...texto.matchAll(/1 0 0 1 ([\d.-]+) ([\d.-]+) Tm\s+\/(F\d+) ([\d.]+) Tf\s+\[([^\]]*)\] TJ/g)]
      .map(t => ({ x: +t[1], y: +t[2], tam: +t[4], s: hexLatin(hexTexto(t[5])).trim() }));

    for (const id of items.filter(i => /^\d{12}$/.test(i.s))) {
      const x0 = id.x - 53;
      const caja = items.filter(i => i.x >= x0 && i.x < x0 + 297 && i.y > id.y - 10 && i.y < id.y + 150);
      const junto = re => {
        const r = caja.find(i => re.test(i.s));
        if (!r) return '';
        const v = caja.filter(i => i !== r && Math.abs(i.y - r.y) < 1.5 && i.x > r.x).sort((a, b) => a.x - b.x)[0];
        return v ? v.s : '';
      };
      const num = s => +String(s).replace(/\./g, '').replace(',', '.') || 0;
      const orden = (caja.find(i => /^\d+\/\d+$/.test(i.s)) || {}).s || '';
      if (orden) declaradas = Math.max(declaradas, +orden.split('/')[1]);
      etiquetas.push({
        id: id.s,
        sec: (caja.find(i => i.tam === 14) || {}).s || 'SIN SECUENCIA',
        obra: (caja.find(i => i.tam === 9 && Math.abs(i.x - x0 - 8.5) < 1) || {}).s || '',
        desc: (caja.find(i => i.tam === 7 && Math.abs(i.x - x0 - 8.5) < 1) || {}).s || '',
        marca: junto(/^MARCA/),
        cant: num(junto(/^Cant/)),
        diam: junto(/Ø/),
        largo: num(junto(/^Long/)),
        kg: num(junto(/^Kg/)),
        orden,
        pag, x: x0, y: TARJETA.altoPagina - id.y - 163.68
      });
    }
  }
  if (!etiquetas.length) throw new Error('No encontré etiquetas de AceroMax en este PDF.');
  return { etiquetas, declaradas };
}

// Prepara un PDF para dibujar sus tarjetas en un canvas.
async function crearDibujante(buffer) {
  const pdf = abrirPDF(buffer), memoria = new Map(), fuentes = new Map(), imagenes = new Map();

  async function fuente(n) {
    const c = pdf.cabecera(n), f = { negrita: /Bold/.test(c), mapa: null };
    const tu = /\/ToUnicode (\d+) 0 R/.exec(c);
    if (tu) {
      f.mapa = {};
      for (const r of (await pdf.texto(tu[1])).matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>\s*\[([^\]]*)\]/gi)) {
        let k = parseInt(r[1], 16);
        for (const v of r[3].matchAll(/<([0-9a-f]*)>/gi)) f.mapa[k++] = v[1].replace(/.{4}/g, h => String.fromCharCode(parseInt(h, 16)));
      }
    }
    return f;
  }
  async function imagen(n) {
    const c = pdf.cabecera(n), w = +/\/Width (\d+)/.exec(c)[1], h = +/\/Height (\d+)/.exec(c)[1];
    const rgb = await pdf.datos(n), sm = /\/SMask (\d+) 0 R/.exec(c), alfa = sm && await pdf.datos(sm[1]);
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const im = new ImageData(w, h);
    for (let i = 0; i < w * h; i++) {
      im.data[i * 4] = rgb[i * 3]; im.data[i * 4 + 1] = rgb[i * 3 + 1]; im.data[i * 4 + 2] = rgb[i * 3 + 2];
      im.data[i * 4 + 3] = alfa ? alfa[i] : 255;
    }
    cv.getContext('2d').putImageData(im, 0, 0);
    return cv;
  }
  const unaVez = (mapa, n, crear) => { if (!mapa.has(n)) mapa.set(n, crear(n)); return mapa.get(n); };

  async function cargarPagina(i) {
    const p = pdf.paginas[i], r = pdf.cabecera(p.recursos), rec = { F: {}, I: {} };
    for (const m of r.matchAll(/\/(F\d+) (\d+) 0 R/g)) rec.F[m[1]] = await unaVez(fuentes, m[2], fuente);
    for (const m of r.matchAll(/\/(I\d+) (\d+) 0 R/g)) rec.I[m[1]] = await unaVez(imagenes, m[2], imagen);
    return { lineas: (await pdf.texto(p.contenido)).split('\n'), rec };
  }

  return async function dibujar(cv, e, anchoPx) {
    const { lineas, rec } = await unaVez(memoria, e.pag, cargarPagina);
    const k = anchoPx / TARJETA.ancho, c = cv.getContext('2d');
    cv.width = Math.round(anchoPx); cv.height = Math.round(TARJETA.alto * k);
    c.fillStyle = '#fff'; c.fillRect(0, 0, cv.width, cv.height);
    c.setTransform(k, 0, 0, -k, -e.x * k, (TARJETA.altoPagina - e.y) * k);
    c.fillStyle = c.strokeStyle = '#000';
    let f = null, tam = 10, tm = [1, 0, 0, 1, 0, 0];
    const color = a => `rgb(${a.slice(0, 3).map(v => Math.round(v * 255)).join(',')})`;
    c.beginPath();
    for (const linea of lineas) {
      const p = linea.trim().split(' '), op = p[p.length - 1];
      const a = op === 'TJ' || op === 'Do' ? null : p.slice(0, -1).map(Number);
      switch (op) {
        case 'q': c.save(); break;
        case 'Q': c.restore(); break;
        case 'cm': c.transform(...a); break;
        case 're': c.rect(...a); break;
        case 'm': c.moveTo(...a); break;
        case 'l': c.lineTo(...a); break;
        case 'c': c.bezierCurveTo(...a); break;
        case 'h': c.closePath(); break;
        case 'f': c.fill(); c.beginPath(); break;
        case 'S': c.stroke(); c.beginPath(); break;
        case 'n': if (p[0] === 'W') c.clip(); c.beginPath(); break;
        case 'w': c.lineWidth = a[0]; break;
        case 'J': c.lineCap = ['butt', 'round', 'square'][a[0]]; break;
        case 'j': c.lineJoin = ['miter', 'round', 'bevel'][a[0]]; break;
        case 'd': c.setLineDash((/\[([^\]]*)\]/.exec(linea)[1].match(/[\d.]+/g) || []).map(Number)); break;
        case 'scn': c.fillStyle = color(a); break;
        case 'SCN': c.strokeStyle = color(a); break;
        case 'Tm': tm = a; break;
        case 'Tf': f = rec.F[p[0].slice(1)]; tam = +p[1]; break;
        case 'TJ': {
          const h = hexTexto(linea);
          const s = f && f.mapa ? h.replace(/.{4}/g, x => f.mapa[parseInt(x, 16)] || '') : hexLatin(h);
          c.save(); c.transform(...tm); c.scale(1, -1);
          c.font = `${f && f.negrita ? 'bold ' : ''}${tam}px Arial, Helvetica, sans-serif`;
          c.fillText(s, 0, 0); c.restore(); break;
        }
        case 'Do': {
          const im = rec.I[p[0].slice(1)];
          if (im) { c.save(); c.transform(1, 0, 0, -1, 0, 1); c.drawImage(im, 0, 0, 1, 1); c.restore(); }
          break;
        }
      }
    }
  };
}
