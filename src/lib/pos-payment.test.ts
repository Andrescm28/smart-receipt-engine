import { expect,it } from 'vitest';
import { calculatePayment } from './pos-payment';
it('cash gives change only for the excess cash',()=>{const r=calculatePayment(7901,'cash',8000,0);expect(r.valid).toBe(true);expect(r.change).toBe(99);expect(r.payments).toEqual([{method:'cash',amount:7901,received:8000}]);});
it('split payment amounts sum to the total and excess cash is change',()=>{const r=calculatePayment(7901,'split',4000,4901);expect(r.valid).toBe(true);expect(r.change).toBe(1000);expect(r.payments).toEqual([{method:'card',amount:4901},{method:'cash',amount:3000,received:4000}]);});
it('card cannot exceed the total',()=>{expect(calculatePayment(100,'split',50,101).valid).toBe(false);});
it('non-cash payment must exactly match total',()=>{expect(calculatePayment(100,'sinpe',0,100).valid).toBe(true);expect(calculatePayment(100,'sinpe',0,99).valid).toBe(false);});
it('rejects negative or non-finite amounts',()=>{expect(calculatePayment(100,'cash',-1,0).valid).toBe(false);expect(calculatePayment(100,'cash',Infinity,0).valid).toBe(false);});
