import { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { money, PAYMENT_NAMES } from '@/lib/fiscal-ui';
import { calculatePayment } from '@/lib/pos-payment';

export interface PaymentResult { paymentType: string; cashReceived: number; cardReceived: number; totalPaid: number; changeAmount: number; payments: {method:string;amount:number;received?:number;reference?:string}[]; }
export default function PaymentSection({total,disabled,onConfirmPayment}:{total:number;disabled:boolean;onConfirmPayment:(r:PaymentResult)=>void}){
  const [method,setMethod]=useState('cash');const [cash,setCash]=useState('');const [nonCash,setNonCash]=useState('');const [other,setOther]=useState('card');
  const result=calculatePayment(total,method,Number(cash),Number(nonCash),other);
  const confirm=()=>{if(!result.valid||disabled)return;onConfirmPayment({paymentType:method,cashReceived:method==='cash'||method==='split'?Number(cash):0,cardReceived:method==='card'?Number(nonCash):method==='split'&&other==='card'?Number(nonCash):0,totalPaid:result.totalPaid,changeAmount:result.change,payments:result.payments});};
  return <Card><CardHeader><CardTitle>Método de Pago</CardTitle></CardHeader><CardContent className="space-y-4">
    <div className="flex justify-between font-semibold"><span>Total a pagar</span><span>{money(total)}</span></div>
    <Select value={method} onValueChange={v=>{setMethod(v);setCash('');setNonCash('');}}><SelectTrigger aria-label="Método de pago"><SelectValue/></SelectTrigger><SelectContent>{Object.entries(PAYMENT_NAMES).map(([key,label])=><SelectItem value={key} key={key}>{label}</SelectItem>)}<SelectItem value="split">Pago dividido</SelectItem></SelectContent></Select>
    {(method==='cash'||method==='split')&&<div><Label htmlFor="payment-cash">{method==='cash'?'Paga con':'Efectivo recibido'}</Label><Input id="payment-cash" type="number" min="0" step="0.01" value={cash} onChange={e=>setCash(e.target.value)}/>{method==='cash'&&<Button variant="outline" className="mt-2" onClick={()=>setCash(String(Math.ceil(total/1000)*1000))}>Paga con {money(Math.ceil(total/1000)*1000)}</Button>}</div>}
    {method==='split'&&<Select value={other} onValueChange={setOther}><SelectTrigger aria-label="Segundo medio de pago"><SelectValue/></SelectTrigger><SelectContent>{Object.entries(PAYMENT_NAMES).filter(([key])=>key!=='cash').map(([key,label])=><SelectItem value={key} key={key}>{label}</SelectItem>)}</SelectContent></Select>}
    {method!=='cash'&&<div><Label htmlFor="payment-other">{method==='split'?`Monto ${PAYMENT_NAMES[other]}`:`Monto ${PAYMENT_NAMES[method]}`}</Label><Input id="payment-other" type="number" min="0" step="0.01" value={nonCash} onChange={e=>setNonCash(e.target.value)}/><Button variant="outline" className="mt-2" onClick={()=>setNonCash(String(total))}>Pagar total: {money(total)}</Button></div>}
    <div className="rounded border p-3 text-center"><p>Cambio</p><p className="text-2xl font-bold">{money(result.change)}</p><p className="text-sm">{result.valid?'Pago completo':result.reason}</p></div>
    <Button className="w-full" onClick={confirm} disabled={disabled||!result.valid}>Confirmar Pago</Button>
  </CardContent></Card>;
}
