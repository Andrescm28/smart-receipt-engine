import {it,expect} from 'vitest';
import {posLineTotals} from './pos-totals';
it('matches PostgreSQL half-cent tax rounding on discounted lines',()=>{expect(posLineTotals(150,1,5,13)).toEqual({gross:150,discount:7.5,tax:18.53,total:161.03});});
it('keeps no-discount integer totals unchanged',()=>{expect(posLineTotals(1000,2,0,1)).toEqual({gross:2000,discount:0,tax:20,total:2020});});
it('matches a quarter-price discount at two percent',()=>{expect(posLineTotals(145,1,25,2)).toEqual({gross:145,discount:36.25,tax:2.18,total:110.93});});
