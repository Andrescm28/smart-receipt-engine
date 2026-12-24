export function calculatePayment(total:number,method:string,cashReceived:number,nonCash:number,other='card'){
 const cents=(n:number)=>Math.round(n*100);const t=cents(total),c=cents(cashReceived),n=cents(nonCash);
 const payments:{method:string;amount:number;received?:number}[]=[];let valid=false,change=0,reason='Monto insuficiente',totalPaid=0;
 if(![total,cashReceived,nonCash].every(Number.isFinite)||t<=0||c<0||n<0)return {valid:false,change:0,reason:'Monto inválido',payments,totalPaid:0};
 if(method==='cash'){valid=c>=t;change=Math.max(0,c-t);totalPaid=c;if(valid)payments.push({method:'cash',amount:t/100,received:c/100});}
 else if(method==='split'){
  totalPaid=c+n;valid=n<=t&&c>=t-n&&c+n>=t;change=valid?c-(t-n):0;
  if(n>t)reason='El pago no efectivo excede el total';
  if(valid){if(n>0)payments.push({method:other,amount:n/100});if(t-n>0)payments.push({method:'cash',amount:(t-n)/100,received:c/100});else if(c>0){valid=false;reason='No reciba efectivo si el otro medio cubre todo';}}
 }else{totalPaid=n;valid=n===t;reason=n>t?'El monto debe ser igual al total':'Monto insuficiente';if(valid)payments.push({method,amount:t/100});}
 return {valid,change:change/100,reason,payments,totalPaid:totalPaid/100};
}
