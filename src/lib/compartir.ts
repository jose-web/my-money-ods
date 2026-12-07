// src/lib/compartir.ts
// Una deuda en texto para mandársela a alguien (por WhatsApp, correo…): cuánto se prestó, cuánto se ha devuelto, lo
// que queda y el desglose de cada préstamo y pago, con su fecha, concepto, notas y lo que quedaba después.
// Va en texto plano; los *asteriscos* ponen negrita en WhatsApp y Telegram, y en otros sitios no molestan.
import { cifras, porFecha, round2, type Deuda } from './registro.ts';
import { eur, fecha, porcentaje } from './format.ts';
import { t } from './i18n.ts';

export interface OpcionesCompartir {
  /** las notas de cada movimiento (pueden ser privadas: se pueden quitar) */
  notas: boolean;
}

/** El título del mensaje: el motivo y con quién («Vacaciones en Lisboa · Mi prima»). */
export const tituloCompartir = (x: Deuda): string => [x.motivo, x.quien].filter(Boolean).join(' · ') || t.deudas.sinNombre;

export function textoCompartir(x: Deuda, hoy: string, op: OpcionesCompartir): string {
  const c = cifras(x);
  const tc = t.compartir;
  const lineas = [`*${tituloCompartir(x)}*`, tc.aFecha(fecha(hoy)), ''];

  lineas.push(`${tc.prestado}: ${eur(c.prestado)}`);
  lineas.push(`${tc.devuelto}: ${eur(c.pagado)}${c.prestado > 0 ? ` (${porcentaje(c.pagado / c.prestado)})` : ''}`);
  lineas.push(c.pendiente > 0 ? `*${tc.queda}: ${eur(c.pendiente)}*` : c.pendiente === 0 ? `*${t.deudas.saldada}*` : `*${t.deudas.deMas(eur(-c.pendiente))}*`);

  // en orden de fecha, con lo que quedaba tras cada uno
  let queda = 0;
  const movs = porFecha(x.movimientos);
  if (movs.length) lineas.push('', `*${tc.desglose}*`);
  for (const m of movs) {
    queda = round2(queda + (m.tipo === 'pago' ? -m.importe : m.importe));
    const que = m.concepto ? `${tc.tipo[m.tipo]} · ${m.concepto}` : tc.tipo[m.tipo];
    lineas.push(`• ${fecha(m.fecha) || tc.sinFecha} — ${que}: ${m.tipo === 'pago' ? '−' : '+'}${eur(m.importe)} (${tc.quedaTras(eur(queda))})`);
    if (op.notas && m.notas) lineas.push(`   ${tc.etiquetaNota}: ${m.notas}`);
  }
  return lineas.join('\n');
}
