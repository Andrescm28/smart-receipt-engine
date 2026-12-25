import React, { useEffect, useState, useRef } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { useToast } from '@/hooks/use-toast';
import { Search, Plus, Minus, Trash2, Printer } from 'lucide-react';
import PaymentSection, { type PaymentResult } from '@/components/PaymentSection';
import { supabase } from '@/integrations/supabase/client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { posLineTotals } from '@/lib/pos-totals';
import { money } from '@/lib/fiscal-ui';
import { useAuth } from '@/hooks/useAuth';

interface ProductRow {
  id: string;
  code: string;
  name: string;
  price: number;
  unit: string;
  stock: number;
  tax_rate: number;
  fiscal_ready: boolean;
}

interface CartItem extends ProductRow {
  quantity: number;
  discount_pct: number;
}

const Billing = () => {
  const { toast } = useToast();
  const { user, role } = useAuth();
  const [productLoading,setProductLoading]=useState(true);
  const [productError,setProductError]=useState('');
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [discount, setDiscount] = useState(0);
  const [docType, setDocType] = useState('TE');
  const [identType, setIdentType] = useState('1');
  const [ident, setIdent] = useState('');
  const inflight = useRef(false);
  const requestId = useRef<string | null>(null);
  const submitted = useRef<any>(null);
  const qc = useQueryClient();
  const context = useQuery({ queryKey: ['pos-context'], queryFn: async () => {const { data, error } = await supabase.rpc('pos_context'); if(error) throw error; return data as any;} });
  const receipts = useQuery({ queryKey: ['my-receipts'], queryFn: async () => {const {data,error} = await supabase.rpc('pos_my_receipts', {p_limit:20});if(error)throw error;return data??[];} });
  const [lastReceipt,setLastReceipt]=useState<any>(null);
  const [lastPayment, setLastPayment] = useState<PaymentResult | null>(null);
  const [lastInvoice, setLastInvoice] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);

  const loadProducts = async () => {
    setProductLoading(true);
    const { data, error } = await supabase.rpc('pos_products');
    setProductLoading(false);
    if (error) {
      setProductError(error.message);
      toast({ title: 'Error cargando productos', description: error.message, variant: 'destructive' });
      return;
    }
    setProductError('');setProducts((data as any) ?? []);
  };

  useEffect(() => { loadProducts(); }, []);

  const filtered = products.filter(
    (p) => p.name.toLowerCase().includes(searchTerm.toLowerCase()) || p.code.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const addToCart = (p: ProductRow) => {
    const existing = cart.find((i) => i.id === p.id);
    if (existing) {
      if (existing.quantity >= p.stock) return toast({ title: 'Stock insuficiente', variant: 'destructive' });
      setCart(cart.map((i) => i.id === p.id ? { ...i, quantity: i.quantity + 1 } : i));
    } else {
      setCart([...cart, { ...p, quantity: 1, discount_pct: discount }]);
    }
  };

  const updateQty = (id: string, qty: number) => {
    if (qty <= 0) return setCart(cart.filter((i) => i.id !== id));
    const p = products.find((x) => x.id === id);
    if (p && qty > p.stock) return toast({ title: 'Stock insuficiente', variant: 'destructive' });
    setCart(cart.map((i) => i.id === id ? { ...i, quantity: qty } : i));
  };

  const lineAmounts = cart.map(i=>posLineTotals(i.price,i.quantity,i.discount_pct,i.tax_rate));
  const sumCents = (key:'gross'|'discount'|'tax'|'total')=>lineAmounts.reduce((sum,line)=>sum+Math.round(line[key]*100),0)/100;
  const subtotal = sumCents('gross');
  const discountAmount = sumCents('discount');
  const tax = sumCents('tax');
  const total = sumCents('total');

  const handlePayment = async (result: PaymentResult) => {
    if (!cart.length || !user || inflight.current) return;
    inflight.current = true; setProcessing(true);
    if (!requestId.current) {
      requestId.current = crypto.randomUUID();
      submitted.current = { p_request_id: requestId.current,
        p_items: cart.map(i=>({product_id:i.id,quantity:i.quantity,discount_pct:i.discount_pct})),
        p_payments: result.payments, p_document_type: docType,
        p_receptor: docType==='FE'?{tipo_ident:Number(identType),identificacion:ident,nombre:customerName,correo:customerEmail||null}:null,
        p_cash_register_id: null };
    }
    try {
      const { data, error } = await supabase.rpc('pos_create_sale', submitted.current);
      if (error) { if(['P0001','42501','22P02','23514'].includes(error.code??'')){requestId.current=null;submitted.current=null;} throw error; }
      const invoice = data as any;
      setLastReceipt({ ...invoice, lines: cart.map(i=>({...i})), payments:result.payments });
      setLastPayment({...result,changeAmount:Number(invoice.change)}); setLastInvoice(invoice.invoice_number);
      toast({title:'Venta guardada',description:`${invoice.invoice_number} — ${money(invoice.total)}${invoice.comprobante_id?' · Comprobante TEST pendiente':' · Solo venta local (sin clasificación/configuración fiscal)'}`});
      setCart([]); setCustomerName(''); setCustomerEmail(''); setIdent(''); setDiscount(0); requestId.current=null;submitted.current=null;
      qc.invalidateQueries({queryKey:['my-receipts']});qc.invalidateQueries({queryKey:['electronic-documents']});
      await loadProducts();
      if(invoice.comprobante_id && invoice.emission_enabled) {
        const {error: emitErr}=await supabase.functions.invoke('gti-emit',{body:{comprobante_id:invoice.comprobante_id}});
        if(emitErr)toast({title:'Venta guardada; emisión pendiente',description:'Revise el comprobante. No se volverá a cobrar.',variant:'destructive'});
        qc.invalidateQueries({queryKey:['my-receipts']});
      }
    } catch(e:any) {toast({title:'No se pudo completar el cobro',description:e.message,variant:'destructive'});}
    finally {inflight.current=false;setProcessing(false);}
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 pos-screen">
      <div className="lg:col-span-2 space-y-6">
        <div>
          <h1 className="text-3xl font-bold text-foreground">Sistema de Facturación</h1>
          <p className="text-muted-foreground">Selecciona productos del supermercado · Precios netos antes de IVA</p>
          <Badge variant="outline">TEST · {context.data?.emission_enabled ? 'Emisión GTI habilitada' : 'Emisión GTI apagada'}</Badge>
          <p className="text-sm mt-2">{context.data?.supermarket_name ?? 'Sin sucursal'} · {context.data?.cash_register_name ?? 'Sin caja asignada'}</p>
          {!context.data?.emission_enabled && <p className="text-sm">El cobro guarda una venta local. Solo se prepara un comprobante si la caja y los productos están clasificados.</p>}
          {role==='cashier' && context.data && (!context.data.cash_register_id || !context.data.cash_register_active) && <p role="alert" className="text-sm font-medium text-destructive">No tiene una caja activa asignada. Pida al administrador que le asigne una para poder cobrar.</p>}
          {context.isError && <p role="alert">No se pudo cargar la caja. <Button onClick={()=>context.refetch()}>Reintentar</Button></p>}
        </div>

        <Card>
          <CardContent className="p-4">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground h-4 w-4" />
              <Input placeholder="Buscar productos..." value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} className="pl-10" />
            </div>
          </CardContent>
        </Card>

        {productLoading && <p>Cargando productos…</p>}
        {productError && <div role="alert">No se pudieron cargar los productos. <Button onClick={loadProducts}>Reintentar productos</Button></div>}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((p) => (
            <Card key={p.id} className="hover:shadow-md transition-shadow">
              <CardContent className="p-4">
                <div className="flex justify-between items-start mb-3">
                  <div>
                    <h3 className="font-semibold">{p.name}</h3>
                    <p className="text-sm text-muted-foreground">Código: {p.code}</p>
                  </div>
                  <Badge variant="secondary">{Number(p.stock)} disp.</Badge>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-lg font-bold text-green-600">₡{Number(p.price).toFixed(2)}</span>
                  <Button size="sm" onClick={() => addToCart(p)} disabled={p.stock <= 0}>
                    <Plus className="h-4 w-4" /> Agregar
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
        <Card><CardHeader><CardTitle>Mis recibos recientes</CardTitle></CardHeader><CardContent>{receipts.isError?<p role="alert">No se pudieron cargar los recibos.</p>:receipts.data?.length?receipts.data.map(r=><div key={r.invoice_id} className="border-b py-2"><span>{r.invoice_number} · {money(r.total)}</span><p className="text-sm">Venta: {r.invoice_status} · GTI: {r.fiscal_state} {r.consecutivo}</p></div>):<p>Aún no hay recibos.</p>}</CardContent></Card>
      </div>

      <div className="space-y-6">
        <Card>
          <CardHeader><CardTitle>Documento y receptor</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <Select value={docType} onValueChange={setDocType}><SelectTrigger aria-label="Tipo de documento"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="TE">Tiquete electrónico (sin receptor)</SelectItem><SelectItem value="FE">Factura electrónica</SelectItem></SelectContent></Select>
            {docType==='FE'&&<><Select value={identType} onValueChange={setIdentType}><SelectTrigger aria-label="Tipo de identificación"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="1">Física (9 dígitos)</SelectItem><SelectItem value="2">Jurídica (10 dígitos)</SelectItem></SelectContent></Select><div><Label htmlFor="buyer-id">Identificación del receptor</Label><Input id="buyer-id" value={ident} onChange={e=>setIdent(e.target.value.replace(/\D/g,''))}/></div></>}
            {docType==='FE'&&<><div><Label htmlFor="buyer-name">Nombre del receptor</Label><Input id="buyer-name" value={customerName} onChange={(e) => setCustomerName(e.target.value)} /></div>
            <div><Label htmlFor="buyer-email">Correo autorizado (opcional)</Label><Input id="buyer-email" type="email" value={customerEmail} onChange={(e) => setCustomerEmail(e.target.value)} /></div></>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Carrito</CardTitle></CardHeader>
          <CardContent>
            {cart.length === 0 ? (
              <p className="text-muted-foreground text-center py-4">El carrito está vacío</p>
            ) : (
              <div className="space-y-4">
                {cart.map((i) => (
                  <div key={i.id} className="flex items-center justify-between p-3 bg-muted/50 rounded-lg">
                    <div className="flex-1">
                      <h4 className="font-medium text-sm">{i.name}</h4>
                       <Label htmlFor={`line-disc-${i.id}`} className="text-xs">Descuento (%)</Label><Input id={`line-disc-${i.id}`} className="w-24" type="number" min="0" max="100" value={i.discount_pct} onChange={e=>setCart(cart.map(x=>x.id===i.id?{...x,discount_pct:Math.round(Math.max(0,Math.min(100,Number(e.target.value)||0))*100)/100}:x))}/>
                       {!i.fiscal_ready&&<p className="text-xs">Sin clasificación fiscal</p>}
                      <p className="text-xs text-muted-foreground">₡{Number(i.price).toFixed(2)} c/u</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button variant="outline" size="sm" aria-label={`Quitar una unidad de ${i.name}`} onClick={() => updateQty(i.id, i.quantity - 1)}><Minus className="h-3 w-3" /></Button>
                      <span className="w-8 text-center text-sm">{i.quantity}</span>
                      <Button variant="outline" size="sm" aria-label={`Agregar una unidad de ${i.name}`} onClick={() => updateQty(i.id, i.quantity + 1)}><Plus className="h-3 w-3" /></Button>
                      <Button variant="ghost" size="sm" aria-label={`Quitar ${i.name} del carrito`} onClick={() => updateQty(i.id, 0)} className="text-destructive"><Trash2 className="h-3 w-3" /></Button>
                    </div>
                    <div className="w-20 text-right font-semibold">₡{(Number(i.price) * i.quantity).toFixed(2)}</div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Resumen</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div><Label htmlFor="cart-discount">Aplicar descuento a todas las líneas (%)</Label><Input id="cart-discount" type="number" min="0" max="100" value={discount} onChange={(e) => {const d=Math.round(Math.max(0,Math.min(100,parseFloat(e.target.value)||0))*100)/100;setDiscount(d);setCart(cart.map(i=>({...i,discount_pct:d})));}} /></div>
            <Separator />
            <div className="space-y-2">
              <div className="flex justify-between"><span>Subtotal:</span><span>₡{subtotal.toFixed(2)}</span></div>
              {discountAmount > 0 && <div className="flex justify-between text-green-600"><span>Descuento:</span><span>-₡{discountAmount.toFixed(2)}</span></div>}
              <div className="flex justify-between"><span>Impuestos:</span><span>₡{tax.toFixed(2)}</span></div>
              <Separator />
              <div className="flex justify-between text-lg font-bold"><span>Total:</span><span>₡{total.toFixed(2)}</span></div>
            </div>
          </CardContent>
        </Card>

        <PaymentSection total={total} disabled={cart.length === 0 || processing || context.isLoading || context.isError || (role==='cashier' && (!context.data?.cash_register_id || !context.data?.cash_register_active))} onConfirmPayment={handlePayment} />

        {lastPayment && lastInvoice && (
          <Card className="border-green-200 bg-green-50">
            <CardHeader className="pb-2"><CardTitle className="text-sm text-green-800">Último Pago</CardTitle></CardHeader>
            <CardContent className="space-y-1 text-sm text-green-700">
              <div className="flex justify-between"><span>Factura:</span><span className="font-mono">{lastInvoice}</span></div>
              <div className="flex justify-between"><span>Tipo:</span><Badge variant="outline">{lastPayment.paymentType}</Badge></div>
              {lastPayment.cashReceived > 0 && <div className="flex justify-between"><span>Efectivo:</span><span>₡{lastPayment.cashReceived.toFixed(2)}</span></div>}
              {lastPayment.cardReceived > 0 && <div className="flex justify-between"><span>Tarjeta:</span><span>₡{lastPayment.cardReceived.toFixed(2)}</span></div>}
              {lastPayment.changeAmount > 0 && <div className="flex justify-between"><span>Cambio:</span><span>₡{lastPayment.changeAmount.toFixed(2)}</span></div>}
            </CardContent>
          </Card>
        )}

        {lastReceipt&&<div id="pos-print-receipt" className="hidden"><h1>Grupo Minorica · Recibo de venta local</h1><p>TEST · No es una aceptación de Hacienda</p><p>{lastReceipt.invoice_number}</p>{lastReceipt.lines.map((i:any)=><p key={i.id}>{i.name} · {i.quantity} × {money(i.price)}</p>)}<p>Subtotal: {money(lastReceipt.subtotal)} · Descuento: {money(lastReceipt.discount_total)}</p><p>IVA: {money(lastReceipt.tax_total)} · Total: {money(lastReceipt.total)}</p><p>Cambio: {money(lastReceipt.change)}</p></div>}
        <Button variant="outline" className="w-full" disabled={!lastInvoice} onClick={() => window.print()}>
          <Printer className="h-4 w-4 mr-2" /> Imprimir
        </Button>
      </div>
    </div>
  );
};

export default Billing;
