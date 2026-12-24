import {it,expect} from 'vitest';
import {previewCabys,parseCsv} from './cabys-import';
it('keeps only justified retail categories and deduplicates',()=>{const r=previewCabys([['Código','Descripción','IVA'],['2316100000100','Arroz blanco, producto alimenticio',1],['2316100000100','Arroz blanco',1],['1234567890123','Maquinaria industrial',13],['bad','Leche',1]]);expect(r.rows.map(r=>r.code)).toEqual(['2316100000100']);expect(r.excluded).toBe(1);expect(r.duplicates).toBe(1);expect(r.errors).toHaveLength(1);});
it('preserves zero-leading 13-digit codes',()=>{const r=previewCabys([['Código','Descripción'],['0123456789012','Frutas frescas']]);expect(r.rows[0].code).toBe('0123456789012');});
it('never invents a missing tax rate',()=>{const r=previewCabys([['Código','Descripción'],['0123456789012','Frutas frescas']]);expect(r.rows[0].tax_rate).toBeNull();});
it('parses quoted descriptions and embedded CSV newlines',()=>{expect(parseCsv('Código;Descripción\n123;"Texto; y\notro"')).toEqual([['Código','Descripción'],['123','Texto; y\notro']]);});
