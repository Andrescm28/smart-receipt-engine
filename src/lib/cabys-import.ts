export interface CabysRow { code: string; description: string; tax_rate: number | null; categories: string[]; rule: string; }
const norm = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
// Reviewable rules: narrow groups instead of accepting an entire CABYS section (which includes industry).
export const CABYS_RULES = [
  { name: 'Alimentos frescos', pattern: /frutas|hortalizas|legumbres|tuberculos|carnes|pescados|crustaceos|moluscos|huevos/ },
  { name: 'Alimentos procesados', pattern: /arroz|leche|producto[s]? alimenticio[s]?|productos de molineria|productos lacteos|productos de panaderia|bebidas|azucar|cacao|chocolate|cafe|te |aceites y grasas/ },
  { name: 'Higiene y limpieza', pattern: /jabones|detergentes|productos de limpieza|preparados de limpieza|desinfectantes|perfumes|cosmeticos|preparaciones de belleza|higiene personal|papel higienico|toallas de papel|panales/ },
  { name: 'Mascotas', pattern: /alimentos.*(perros|gatos|mascotas)|alimentos preparados para animales|accesorios.*mascotas/ },
  { name: 'Hogar', pattern: /articulos de mesa|articulos de cocina|utensilios de cocina|articulos domesticos|recipientes.*(alimentos|uso domestico)|escobas|cepillos|esponjas/ },
  { name: 'Papel, útiles y libros', pattern: /libros.*impresos|cuadernos|lapices|boligrafos|material.*escritura|articulos de papeleria|utiles escolares|papel.*(escritura|impresion)/ },
];
const EXCLUDE = /construccion|maquinaria|vehiculos|servicios profesionales|servicios de |industrial|tabaco|medicamentos|farmaceutic/;
export function cabysRule(description: string, categories: string[]): string | null {
  const text = norm([description, ...categories.slice(1)].join(' '));
  if (EXCLUDE.test(text)) return null;
  return CABYS_RULES.find(r => r.pattern.test(text))?.name ?? null;
}
/** Parses a header-based CSV/XLSX sheet. It never guesses fiscal codes or rates. */
export function previewCabys(matrix: unknown[][]) {
  const errors: string[] = []; const rows: CabysRow[] = []; const seen = new Set<string>(); let excluded = 0, duplicates = 0;
  const headerIndex = matrix.findIndex(row => row.some(v => /codigo.*(bien|servicio|cabys)|^codigo$/.test(norm(v))));
  if (headerIndex < 0) throw new Error('No se encontró una columna Código CABYS. Revise la hoja del catálogo.');
  const h = matrix[headerIndex].map(norm);
  const codeIx = h.findIndex(v => /codigo.*(bien|servicio|cabys)|^codigo$/.test(v));
  const descIx = h.findIndex(v => /descripcion.*(bien|servicio|cabys)|^descripcion$/.test(v));
  const rateIx = h.findIndex(v => /impuesto|tarifa|iva/.test(v));
  const catIxs = h.map((v,i) => /categoria|nivel/.test(v) ? i : -1).filter(i => i >= 0);
  if (descIx < 0) throw new Error('No se encontró la descripción oficial del código.');
  for (let i=headerIndex+1;i<matrix.length;i++) {
    const r = matrix[i]; if (!r.some(v => v != null && v !== '')) continue;
    // Official XLSX may store the code as a number; pad to 13, never use scientific notation as a code.
    const raw = r[codeIx]; const code = typeof raw === 'number' && Number.isSafeInteger(raw) ? String(raw).padStart(13,'0') : String(raw ?? '').trim();
    const description = String(r[descIx] ?? '').trim();
    if (!/^\d{13}$/.test(code) || !description) { errors.push(`Fila ${i+1}: código de 13 dígitos o descripción inválidos`); continue; }
    const categories = catIxs.map(ix => String(r[ix] ?? '').trim()).filter(Boolean);
    const rule = cabysRule(description, categories);
    if (!rule) { excluded++; continue; }
    if (seen.has(code)) { duplicates++; continue; } seen.add(code);
    const rawRate = rateIx < 0 ? null : r[rateIx];
    let rate: number | null = null;
    if (rawRate != null && rawRate !== '') {
      const t = String(rawRate).replace('%','').replace(',','.').trim();
      rate = Number(t);
      if (!Number.isFinite(rate) || rate < 0 || rate > 100) { errors.push(`Fila ${i+1}: tarifa inválida`); continue; }
    }
    rows.push({ code, description, tax_rate: rate, categories, rule });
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
