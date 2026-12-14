/**
 * kmzExporter.ts
 * Gera o arquivo KMZ de uma obra (Google Earth, Google Maps, QGIS, AutoCAD):
 * - um traçado por furo, ligando os registros na ordem em que foram feitos;
 * - um marcador por registro, com foto, metragem, diâmetro, data e autor.
 * Nunca inclui valores (R$).
 */
import type { Barra, Furo, Servico } from '../types';

function esc(v?: string | number | null): string {
  if (v === undefined || v === null) return '';
  return String(v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function coordenadaValida(lat?: number | null, lon?: number | null): boolean {
  if (lat === undefined || lat === null || lon === undefined || lon === null) return false;
  const la = Number(lat);
  const lo = Number(lon);
  if (!Number.isFinite(la) || !Number.isFinite(lo)) return false;
  if (Math.abs(la) < 0.0001 && Math.abs(lo) < 0.0001) return false;
  return Math.abs(la) <= 90 && Math.abs(lo) <= 180;
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function distanciaMetros(a: Barra, b: Barra): number {
  const R = 6371000;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(Number(b.latitude) - Number(a.latitude));
  const dLon = toRad(Number(b.longitude) - Number(a.longitude));
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(Number(a.latitude))) * Math.cos(toRad(Number(b.latitude))) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function formatarData(b: Barra): string {
  const bruto = b.data_registro || b.horario_registro || b.created_at;
  if (!bruto) return '';
  const d = new Date(bruto);
  if (isNaN(d.getTime())) return String(bruto);
  return d.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}

function ehCaixa(b: Barra): boolean {
  return b.tipo_registro === 'CAIXA' || Boolean(b.tem_caixa);
}

/* ─────────── ZIP mínimo (sem compressão), suficiente para o KMZ ─────────── */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zipUmArquivo(nome: string, conteudo: Uint8Array): Blob {
  const nomeBytes = new TextEncoder().encode(nome);
  const crc = crc32(conteudo);
  const agora = new Date();
  const dosTime = ((agora.getHours() << 11) | (agora.getMinutes() << 5) | Math.floor(agora.getSeconds() / 2)) & 0xffff;
  const dosDate = (((agora.getFullYear() - 1980) << 9) | ((agora.getMonth() + 1) << 5) | agora.getDate()) & 0xffff;

  const local = new DataView(new ArrayBuffer(30));
  local.setUint32(0, 0x04034b50, true);
  local.setUint16(4, 20, true);
  local.setUint16(6, 0x0800, true); // nomes em UTF-8
  local.setUint16(8, 0, true); // sem compressão
  local.setUint16(10, dosTime, true);
  local.setUint16(12, dosDate, true);
  local.setUint32(14, crc, true);
  local.setUint32(18, conteudo.length, true);
  local.setUint32(22, conteudo.length, true);
  local.setUint16(26, nomeBytes.length, true);
  local.setUint16(28, 0, true);

  const central = new DataView(new ArrayBuffer(46));
  central.setUint32(0, 0x02014b50, true);
  central.setUint16(4, 20, true);
  central.setUint16(6, 20, true);
  central.setUint16(8, 0x0800, true);
  central.setUint16(10, 0, true);
  central.setUint16(12, dosTime, true);
  central.setUint16(14, dosDate, true);
  central.setUint32(16, crc, true);
  central.setUint32(20, conteudo.length, true);
  central.setUint32(24, conteudo.length, true);
  central.setUint16(28, nomeBytes.length, true);
  central.setUint32(42, 0, true); // offset do cabeçalho local

  const tamanhoLocal = 30 + nomeBytes.length + conteudo.length;
  const tamanhoCentral = 46 + nomeBytes.length;
  const fim = new DataView(new ArrayBuffer(22));
  fim.setUint32(0, 0x06054b50, true);
  fim.setUint16(8, 1, true);
  fim.setUint16(10, 1, true);
  fim.setUint32(12, tamanhoCentral, true);
  fim.setUint32(16, tamanhoLocal, true);

  return new Blob([local.buffer, nomeBytes as BlobPart, conteudo as BlobPart, central.buffer, nomeBytes as BlobPart, fim.buffer], {
    type: 'application/vnd.google-earth.kmz'
  });
}

/* ─────────── KML ─────────── */
function tipoRegistro(b: Barra): string {
  if (b.tipo_registro === 'VISTORIA') return 'Vistoria';
  if (ehCaixa(b)) return 'Caixa';
  if (b.tipo_registro === 'LANCAMENTO_CABO') return 'Lançamento de cabo';
  if (b.tipo_registro === 'VALA_ABERTA') return 'Vala aberta';
  return 'Canalização';
}

function observacaoLimpa(b: Barra): string {
  return String(b.observacao || '').replace(/<!--[\s\S]*?-->/g, '').replace(/\s+/g, ' ').trim();
}

function dataCurta(b: Barra): string {
  const bruto = b.data_registro || b.horario_registro || b.created_at;
  if (!bruto) return '';
  const d = new Date(bruto);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}

export function gerarKml(servico: Servico, furos: Furo[], barras: Barra[]): { kml: string; pontos: number } {
  const nomeObra = servico.nome || servico.id;
  const local = [servico.cliente, servico.local].filter(Boolean).join(' • ');
  const variosFuros = furos.length > 1;
  let pontos = 0;

  const pastasFuros = furos.map((f, idxFuro) => {
    const doFuro = barras
      .filter(b => b.furo_id === f.id && coordenadaValida(b.latitude, b.longitude))
      .sort((a, b) => (a.numero_barra || 0) - (b.numero_barra || 0));
    if (doFuro.length === 0) return '';
    pontos += doFuro.length;

    const metrosFuro = doFuro.reduce((acc, b) => acc + (b.tipo_registro === 'VISTORIA' || ehCaixa(b) ? 0 : Number(b.metros) || 0), 0);
    const resumoTipos = Array.from(new Set(doFuro.map(tipoRegistro))).join(', ');

    const linha = doFuro.length > 1 ? `
      <Placemark>
        <name>Traçado</name>
        <Snippet maxLines="1">${esc(`${doFuro.length} pontos${metrosFuro > 0 ? ` • ${metrosFuro.toLocaleString('pt-BR')} m executados` : ''}`)}</Snippet>
        <styleUrl>#tracado</styleUrl>
        <LineString>
          <tessellate>1</tessellate>
          <altitudeMode>clampToGround</altitudeMode>
          <coordinates>${doFuro.map(b => `${b.longitude},${b.latitude},0`).join(' ')}</coordinates>
        </LineString>
      </Placemark>` : '';

    const marcadores = doFuro.map((b) => {
      const tipo = tipoRegistro(b);
      const obs = observacaoLimpa(b);
      const data = dataCurta(b);
      const medicao = b.tipo_registro === 'VISTORIA' || ehCaixa(b) ? false : (b.metros !== undefined && b.metros !== null && Number(b.metros) > 0);

      // Nome curto (aparece no mapa e na lista): número + o que é
      const nome = `${b.numero_barra} • ${tipo}${medicao ? ` ${Number(b.metros).toLocaleString('pt-BR')} m` : ''}`;
      // Linha de resumo na lista lateral: observação, ou diâmetro e data
      const resumo = obs || [b.diametro ? `Ø ${b.diametro}` : '', data].filter(Boolean).join(' • ');

      const linhas: Array<[string, string]> = [['Tipo', tipo]];
      if (obs) linhas.push(['Observação', obs]);
      if (medicao) linhas.push(['Metros', `${Number(b.metros).toLocaleString('pt-BR')} m`]);
      if (medicao && b.metros_acumulados) linhas.push(['Acumulado', `${Number(b.metros_acumulados).toLocaleString('pt-BR')} m`]);
      if (b.diametro) linhas.push(['Diâmetro', String(b.diametro)]);
      if (b.profundidade_cm) linhas.push(['Profundidade', `${b.profundidade_cm} cm`]);
      if (b.numero_os) linhas.push(['OS', String(b.numero_os)]);
      const dataHora = formatarData(b);
      if (dataHora) linhas.push(['Data', dataHora]);
      if (b.registrado_por_nome) linhas.push(['Registrado por', b.registrado_por_nome]);
      if (b.endereco) linhas.push(['Endereço', b.endereco]);
      linhas.push(['GPS', `${Number(b.latitude).toFixed(6)}, ${Number(b.longitude).toFixed(6)}`]);

      const fotos = [b.foto_url, ...(b.fotos || [])].filter((u, i, arr): u is string => Boolean(u) && !String(u).startsWith('data:') && arr.indexOf(u) === i);
      const fotosHtml = fotos.slice(0, 4).map((u, i) => `
          <a href="${esc(u)}" target="_blank"><img src="${esc(u)}" style="width:100%;max-height:180px;object-fit:cover;border-radius:6px;border:1px solid #cbd5e1;margin-top:6px;" alt="Foto ${i + 1}"/></a>`).join('');

      const html = `<![CDATA[
        <div style="font-family:Arial,sans-serif;font-size:12px;color:#1e293b;max-width:320px;">
          <div style="font-size:15px;font-weight:700;color:#0B1E26;margin-bottom:2px;">${esc(tipo)} • nº ${b.numero_barra}</div>
          ${obs ? `<div style="font-size:13px;color:#F05A22;font-weight:700;margin-bottom:6px;">${esc(obs)}</div>` : ''}
          <table style="width:100%;border-collapse:collapse;">
            ${linhas.map(([k, v]) => `<tr><td style="color:#64748b;padding:2px 6px 2px 0;white-space:nowrap;vertical-align:top;"><b>${esc(k)}</b></td><td style="padding:2px 0;">${esc(v)}</td></tr>`).join('')}
          </table>
          ${fotosHtml}
        </div>
      ]]>`;

      return `
      <Placemark>
        <name>${esc(nome)}</name>
        <Snippet maxLines="1">${esc(resumo)}</Snippet>
        <description>${html}</description>
        <styleUrl>#${b.tipo_registro === 'VISTORIA' ? 'pinVistoria' : ehCaixa(b) ? 'pinCaixa' : 'pinRegistro'}</styleUrl>
        <Point><coordinates>${b.longitude},${b.latitude},0</coordinates></Point>
      </Placemark>`;
    }).join('');

    const nomePasta = variosFuros ? `Furo ${idxFuro + 1}` : nomeObra;
    return `
    <Folder>
      <name>${esc(nomePasta)}</name>
      <Snippet maxLines="1">${esc(`${doFuro.length} pontos • ${resumoTipos}`)}</Snippet>
      <open>1</open>
      ${linha}
      ${marcadores}
    </Folder>`;
  }).join('');

  const kml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${esc(nomeObra)}</name>
    <Snippet maxLines="1">${esc(local)}</Snippet>
    <description><![CDATA[<b>${esc(nomeObra)}</b><br/>${esc(local)}<br/>${pontos} pontos com GPS<br/>Gerado em ${esc(new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }))}]]></description>
    <Style id="tracado"><LineStyle><color>ff225af0</color><width>4</width></LineStyle></Style>
    <Style id="pinRegistro"><IconStyle><color>ff225af0</color><scale>0.9</scale><Icon><href>http://maps.google.com/mapfiles/kml/shapes/placemark_circle.png</href></Icon></IconStyle><LabelStyle><scale>0.75</scale></LabelStyle></Style>
    <Style id="pinVistoria"><IconStyle><color>ff00c8ff</color><scale>0.9</scale><Icon><href>http://maps.google.com/mapfiles/kml/shapes/placemark_circle.png</href></Icon></IconStyle><LabelStyle><scale>0.75</scale></LabelStyle></Style>
    <Style id="pinCaixa"><IconStyle><color>ff71cc2e</color><scale>1.1</scale><Icon><href>http://maps.google.com/mapfiles/kml/shapes/square.png</href></Icon></IconStyle><LabelStyle><scale>0.75</scale></LabelStyle></Style>
    ${pastasFuros}
  </Document>
</kml>
`;
  return { kml, pontos };
}

/** Gera e baixa o KMZ da obra. Retorna quantos pontos foram exportados. */
export function baixarKmzObra(servico: Servico, furos: Furo[], barras: Barra[]): { arquivo: string; pontos: number } {
  const { kml, pontos } = gerarKml(servico, furos, barras);
  if (pontos === 0) throw new Error('Nenhum registro com GPS para exportar.');
  const blob = zipUmArquivo('doc.kml', new TextEncoder().encode(kml));
  const nomeLimpo = `${servico.id}_${servico.nome}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');
  const arquivo = `${nomeLimpo || 'obra'}.kmz`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = arquivo;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return { arquivo, pontos };
}
