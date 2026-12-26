/** tax_raw keeps the catalog's original tax cell ("0.13", "1%", "Exento") so that an exempt code is never confused with an unexplained 0. */
export interface CabysRow { code: string; description: string; tax_rate: number | null; tax_raw: string | null; categories: string[]; rule: string; }
const norm = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
// Reviewable rules: each one lists the official CABYS groups (code prefixes) it accepts, taken from the BCCR hierarchy.
// Anything outside these prefixes is left out; the admin can still add single verified codes.
export const CABYS_RULES: { name: string; prefixes: string[]; detail: string }[] = [
  { name: 'Alimentos frescos', detail: 'Cereales, vegetales, frutas, semillas comestibles, raíces, especias y café en grano, legumbres, huevos, miel, pescados y mariscos frescos, sal y hielo',
    prefixes: ['011','012','013','014','015','016','017','023','0291','0292','0293','0323','042','043','044','045','162','174'] },
  { name: 'Alimentos procesados', detail: 'Carnes y embutidos, conservas, aceites y margarina, lácteos, molinería, azúcar, panadería, confitería, pastas y otros alimentos',
    prefixes: ['211','212','213','214','215','216','217','221','222','223','231','232','234','235','236','237','239'] },
  { name: 'Bebidas', detail: 'Bebidas alcohólicas y no alcohólicas, aguas embotelladas', prefixes: ['241','242','243','244'] },
  { name: 'Higiene, limpieza y cuidado personal', detail: 'Jabón, detergentes, perfumes y tocador, desodorantes de ambiente, ceras y betunes, papel higiénico y servilletas, toallas sanitarias y pañales, insecticidas y desinfectantes, afeitado y manicura',
    prefixes: ['3532','3533','32193','32196','34661','34664','42914','42915'] },
  { name: 'Mascotas', detail: 'Comida para perros y gatos al por menor', prefixes: ['23311'] },
  { name: 'Hogar', detail: 'Vajilla y utensilios de cocina, cubiertos, cuchillos y tijeras, esponjas, escobas y cepillos, fósforos, velas, encendedores y peines, bolsas, paños, pilas, bombillos y artículos para fiestas',
    prefixes: ['31912','36940','37193','37221','42912','42913','42916','38993','38994','38998','38999','38991','36410','32152','27120','27190','46410','46510'] },
  { name: 'Papel, útiles y libros', detail: 'Libros, periódicos y revistas, cuadernos y agendas, bolígrafos y lápices, sobres y papel para escribir',
    prefixes: ['322','323','324','327','38911','32192','32129'] },
];
// Seeds for sowing sit inside the food groups but are farm supplies ("excepto para siembra" is the edible one).
const EXCLUDE_DESC = /(?<!excepto )para siembra/;
export const CABYS_EXCLUDED_PREFIXES = ['0126', '0143']; // vegetable seeds, cotton seed
export function cabysRule(code: string, description: string): string | null {
  if (EXCLUDE_DESC.test(norm(description)) || CABYS_EXCLUDED_PREFIXES.some(p => code.startsWith(p))) return null;
  return CABYS_RULES.find(r => r.prefixes.some(p => code.startsWith(p)))?.name ?? null;
}
/** Reads the catalog's tax cell: "13%", "Exento", a plain number, or an Excel percent cell (0.13). Unknown text gives no rate; an impossible number is undefined. */
export function parseCabysRate(raw: unknown): number | null | undefined {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0 || raw > 100) return undefined;
    // Excel stores percent cells as fractions; no CABYS rate is below 0.5 %, so a smaller positive number is a fraction.
    return raw > 0 && raw < 0.5 ? Math.round(raw * 1e6) / 1e4 : raw;
  }
  const t = norm(raw).replace('%','').replace(',','.').trim();
  if (/^exent[oa]$/.test(t)) return 0;
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t); return n > 100 ? undefined : n;
}
/** Parses a header-based CSV/XLSX sheet. It never guesses fiscal codes or rates. */
export function previewCabys(matrix: unknown[][]) {
  const errors: string[] = []; const rows: CabysRow[] = []; const seen = new Set<string>(); let excluded = 0, duplicates = 0;
  // The official BCCR sheet names the code "Categoría 9" and its text "Descripción (categoría 9)", with the header on the second row.
  const CODE_H = /codigo.*(bien|servicio|cabys)|^codigo$|^categoria 9$/; const DESC_H = /descripcion.*(bien|servicio|cabys)|^descripcion$|^descripcion \(categoria 9\)$/;
  const headerIndex = matrix.findIndex(row => row.some(v => CODE_H.test(norm(v))) && row.some(v => DESC_H.test(norm(v))));
  if (headerIndex < 0) throw new Error('No se encontró una columna Código CABYS. Revise la hoja del catálogo.');
  const h = matrix[headerIndex].map(norm);
  const codeIx = h.findIndex(v => CODE_H.test(v));
  const descIx = h.findIndex(v => DESC_H.test(v));
  const rateIx = h.findIndex(v => /impuesto|tarifa|iva/.test(v));
  const official = h.some(v => /^descripcion \(categoria 1\)$/.test(v));
  const catIxs = h.map((v,i) => i !== codeIx && i !== descIx && (official ? /^descripcion \(categoria [1-8]\)$/ : /categoria|nivel/).test(v) ? i : -1).filter(i => i >= 0);
  if (descIx < 0) throw new Error('No se encontró la descripción oficial del código.');
  for (let i=headerIndex+1;i<matrix.length;i++) {
    const r = matrix[i]; if (!r.some(v => v != null && v !== '')) continue;
    // Official XLSX may store the code as a number; pad to 13, never use scientific notation as a code.
    const raw = r[codeIx]; const code = typeof raw === 'number' && Number.isSafeInteger(raw) ? String(raw).padStart(13,'0') : String(raw ?? '').trim();
    const description = String(r[descIx] ?? '').trim();
    if (!/^\d{13}$/.test(code) || !description) { errors.push(`Fila ${i+1}: código de 13 dígitos o descripción inválidos`); continue; }
    const categories = catIxs.map(ix => String(r[ix] ?? '').trim()).filter(Boolean);
    const rule = cabysRule(code, description);
    if (!rule) { excluded++; continue; }
    if (seen.has(code)) { duplicates++; continue; } seen.add(code);
    const rawRate = rateIx < 0 ? null : r[rateIx];
    let rate: number | null | undefined = null;
    if (rawRate != null && rawRate !== '') {
      rate = parseCabysRate(rawRate);
      if (rate === undefined) { errors.push(`Fila ${i+1}: tarifa inválida`); continue; }
    }
    const tax_raw = rawRate == null || rawRate === '' ? null : String(rawRate).trim().slice(0, 40);
    rows.push({ code, description, tax_rate: rate, tax_raw, categories, rule });
  }
  return { rows, errors, excluded, duplicates, total: matrix.length-headerIndex-1 };
}
/** RFC4180-style parser handles quoted cells, delimiters and embedded newlines. */
export function parseCsv(text: string): string[][] {
  const sep = text.split(/\r?\n/,1)[0].includes(';') ? ';' : ',';
  const rows: string[][] = []; let row: string[]=[]; let cell=''; let quoted=false;
  for (let i=0;i<text.length;i++) {
    const ch=text[i];
    if(ch==='"') { if(quoted && text[i+1]==='"') {cell+='"';i++;} else quoted=!quoted; }
    else if(!quoted && ch===sep) {row.push(cell);cell='';}
    else if(!quoted && (ch==='\n'||ch==='\r')) { if(ch==='\r'&&text[i+1]==='\n')i++;row.push(cell);rows.push(row);row=[];cell=''; }
    else cell+=ch;
  }
  if(cell || row.length){row.push(cell);rows.push(row);} return rows;
}
