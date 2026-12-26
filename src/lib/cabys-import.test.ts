import {it,expect} from 'vitest';
import {previewCabys,parseCsv,parseCabysRate,CABYS_RULES} from './cabys-import';
it('keeps only justified retail categories and deduplicates',()=>{const r=previewCabys([['Código','Descripción','IVA'],['2316100000100','Arroz blanco, producto alimenticio',1],['2316100000100','Arroz blanco',1],['1234567890123','Maquinaria industrial',13],['bad','Leche',1]]);expect(r.rows.map(r=>r.code)).toEqual(['2316100000100']);expect(r.excluded).toBe(1);expect(r.duplicates).toBe(1);expect(r.errors).toHaveLength(1);});
it('preserves zero-leading 13-digit codes',()=>{const r=previewCabys([['Código','Descripción'],['0123456789012','Frutas frescas']]);expect(r.rows[0].code).toBe('0123456789012');});
it('never invents a missing tax rate',()=>{const r=previewCabys([['Código','Descripción'],['0123456789012','Frutas frescas']]);expect(r.rows[0].tax_rate).toBeNull();});
it('parses quoted descriptions and embedded CSV newlines',()=>{expect(parseCsv('Código;Descripción\n123;"Texto; y\notro"')).toEqual([['Código','Descripción'],['123','Texto; y\notro']]);});
it('reads the official BCCR layout: header on the second row, code in Categoría 9',()=>{
  const cats=(n:number)=>Array.from({length:n},(_,i)=>[`Categoría ${i+1}`,`Descripción (categoría ${i+1})`]).flat();
  const header=[...cats(9),'Impuesto'];
  const row=(code:unknown,desc:string,c2:string,tax:unknown)=>['2','Productos alimenticios, bebidas y tabaco','23',c2,...Array(12).fill(''),code,desc,tax];
  const r=previewCabys([['Catálogo de bienes y servicios'],header,row('2316100000100','Arroz blanco','Productos de molinería',0.01),row(2211001030000,'Leche entera','Productos lácteos','1%'),row('4911300000000','Vehículos automotores','Vehículos',0.13),row('0123456789012','Frutas frescas','Frutas','Exento')]);
  expect(r.rows.map(x=>[x.code,x.tax_rate])).toEqual([['2316100000100',1],['2211001030000',1],['0123456789012',0]]);
  expect(r.rows[0].categories).toEqual(['Productos alimenticios, bebidas y tabaco','Productos de molinería']);
  expect(r.excluded).toBe(1);expect(r.errors).toEqual([]);
});
it('reads tax cells without inventing rates',()=>{
  expect([parseCabysRate('13%'),parseCabysRate(0.13),parseCabysRate(0.005),parseCabysRate(0.5),parseCabysRate(1),parseCabysRate('Exento'),parseCabysRate('n.a.'),parseCabysRate(250)]).toEqual([13,13,0.5,0.5,1,0,null,undefined]);
});
it('filters by official CABYS group, not by words in the description',()=>{
  const r=previewCabys([['Código','Descripción'],['3532201060000','Detergente en polvo'],['3229200000000','Libro infantil impreso'],['2331100000100','Comida para perros'],['3562000000100','Medicamento con arroz y leche'],['4121000000100','Bandeja de acero para alimentos y bebidas'],['0111100000100','Trigo duro, para siembra (semillas)'],['0111200000100','Trigo duro, excepto para siembra']]);
  expect(r.rows.map(x=>[x.code,x.rule])).toEqual([['3532201060000','Higiene, limpieza y cuidado personal'],['3229200000000','Papel, útiles y libros'],['2331100000100','Mascotas'],['0111200000100','Alimentos frescos']]);
  expect(r.excluded).toBe(3);
});
it('no group prefix belongs to two rules',()=>{
  const all=CABYS_RULES.flatMap(r=>r.prefixes);
  expect(all.filter(p=>all.some(q=>q!==p&&p.startsWith(q)))).toEqual([]);expect(new Set(all).size).toBe(all.length);
});
it('keeps the original tax cell so Exento is told apart from a bare zero',()=>{
  const r=previewCabys([['Código','Descripción','Impuesto'],['3221000000000','Libros o textos escolares, impresos','Exento'],['2316100000100','Arroz blanco',0.01],['2349002010700','Pan cuadrado','1%'],['0123456789012','Frutas frescas',0],['0111200000100','Trigo duro','']]);
  expect(r.rows.map(x=>[x.tax_rate,x.tax_raw])).toEqual([[0,'Exento'],[1,'0.01'],[1,'1%'],[0,'0'],[null,null]]);
});
