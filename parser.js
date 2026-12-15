// Lee el PDF de etiquetas de fabricación de AceroMax y devuelve una ficha por etiqueta.
// Cada etiqueta se ubica por su número de 12 dígitos, que es lo mismo que trae el QR.
async function leerEtiquetasPDF(buffer) {
  const bytes = new Uint8Array(buffer);
  let raw = '';
  for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  if (!raw.startsWith('%PDF')) throw new Error('El archivo no es un PDF.');

  const etiquetas = [];
  let declaradas = 0;
  const rePagina = /\/Type \/Page\s[\s\S]*?\/Contents (\d+) 0 R/g;
  let m;
  while ((m = rePagina.exec(raw))) {
    const ini = raw.indexOf('\n' + m[1] + ' 0 obj');
    const st = raw.indexOf('stream\n', ini);
    if (ini < 0 || st < 0) continue;
    const largo = +(/\/Length (\d+)/.exec(raw.slice(ini, st)) || [])[1];
    const datos = bytes.slice(st + 7, st + 7 + largo);
    const flujo = new Blob([datos]).stream().pipeThrough(new DecompressionStream('deflate'));
    const texto = new TextDecoder('latin1').decode(await new Response(flujo).arrayBuffer());

    const items = [];
    const reTexto = /1 0 0 1 ([\d.-]+) ([\d.-]+) Tm\s+\/(F\d+) ([\d.]+) Tf\s+\[([^\]]*)\] TJ/g;
    let t;
    while ((t = reTexto.exec(texto))) {
      const s = [...t[5].matchAll(/<([0-9a-fA-F]*)>/g)]
        .map(x => x[1].replace(/../g, h => String.fromCharCode(parseInt(h, 16)))).join('').trim();
      items.push({ x: +t[1], y: +t[2], tam: +t[4], s });
    }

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
        orden
      });
    }
  }
  if (!etiquetas.length) throw new Error('No encontré etiquetas de AceroMax en este PDF.');
  return { etiquetas, declaradas };
}
