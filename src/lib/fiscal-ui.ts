export const money = (v: number | string) => `₡${Number(v).toLocaleString('es-CR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const STATUS_LABEL: Record<string, string> = {
  PENDING: 'Pendiente', PROCESSING: 'Procesando', ISSUED: 'Emitido por GTI', UNKNOWN: 'Resultado indeterminado',
  ACCEPTED: 'Aceptado por Hacienda', REJECTED: 'Rechazado por Hacienda', ERROR: 'Error',
};
export const TAX_OPTIONS = [
  { code: 2, rate: 1, label: 'IVA 1 %' }, { code: 3, rate: 2, label: 'IVA 2 %' },
  { code: 4, rate: 4, label: 'IVA 4 %' }, { code: 8, rate: 13, label: 'IVA 13 %' },
  { code: 9, rate: 0.5, label: 'IVA 0,5 %' }, { code: 10, rate: 0, label: 'Exento' },
];
/** Display only: the rate and its GTI code always come from the server, derived from the CABYS catalog. */
export const taxLabel = (rate: number | string | null, rateCode: number | null) =>
  rateCode == null ? (rate == null ? 'Sin tarifa en el catálogo' : `${Number(rate)} % sin identificar`) : rateCode === 10 ? 'Exento (0 %)' : `${String(Number(rate)).replace('.', ',')} %`;
export const PAYMENT_NAMES: Record<string, string> = { cash: 'Efectivo', card: 'Tarjeta', check: 'Cheque', transfer: 'Transferencia', third_party: 'Terceros', sinpe: 'SINPE móvil', digital_platform: 'Plataforma digital' };
export function downloadText(text: string, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
