import { toScaled } from '../../supabase/functions/_shared/gti/payload';
// All values in cents (quantities in thousandths). Matches PostgreSQL round(numeric, 2).
const halfUp=(n:number,d:number)=>Math.floor((n+d/2)/d);
export function posLineTotals(price:number|string,quantity:number|string,discountPct:number|string,taxPct:number|string){
 const p=toScaled(price,2,'Precio'),q=toScaled(quantity,3,'Cantidad'),d=toScaled(discountPct,2,'Descuento'),t=toScaled(taxPct,2,'IVA');
 const gross=halfUp(p*q,1000);const discount=halfUp(gross*d,10000);const tax=halfUp((gross-discount)*t,10000);
 return {gross:gross/100,discount:discount/100,tax:tax/100,total:(gross-discount+tax)/100};
}
