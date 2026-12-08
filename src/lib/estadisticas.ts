// src/lib/estadisticas.ts
// Las cifras de la página Estadísticas. Lo de cada mes solo cuenta los movimientos con fecha.
import { mesDe, pendiente, round2, totalesDe, type Cuenta, type Deuda, type Lado, type MovDetalle } from './registro.ts';
import { norm } from './format.ts';
import { sumarMeses } from './estimacion.ts';

export interface Mes {
  mes: string;
  /** lo prestado y lo pagado ese mes, por lado */
  debo: { prestado: number; pagado: number };
  meDeben: { prestado: number; pagado: number };
  /** lo pendiente al acabar el mes, por lado */
  pendiente: Record<Lado, number>;
}

/**
 * Meses seguidos (también los que no tienen movimientos) desde el primer movimiento hasta el último o hasta
 * `hasta` (el mes actual), si es más tarde; como mucho los `max` últimos.
 */
export function rangoMeses(deudas: Deuda[], hasta: string, max = 12): string[] {
  const meses = deudas.flatMap(d => d.movimientos.map(m => mesDe(m.fecha))).filter(Boolean).sort();
  if (!meses.length) return [];
  const fin = meses[meses.length - 1] > hasta ? meses[meses.length - 1] : hasta;
  const r: string[] = [];
  for (let m = fin; r.length < max && m >= meses[0]; m = sumarMeses(m, -1)) r.unshift(m);
  return r;
}

export function porMes(deudas: Deuda[], meses: string[]): Mes[] {
  const movs = (lado: Lado) => deudas.filter(d => d.lado === lado).flatMap(d => d.movimientos).filter(m => mesDe(m.fecha));
  const debo = movs('debo');
  const meDeben = movs('meDeben');
  return meses.map(mes => ({
    mes,
    debo: totalesDe(debo.filter(m => mesDe(m.fecha) === mes)),
    meDeben: totalesDe(meDeben.filter(m => mesDe(m.fecha) === mes)),
    pendiente: {
      debo: pendiente(debo.filter(m => mesDe(m.fecha) <= mes)),
      meDeben: pendiente(meDeben.filter(m => mesDe(m.fecha) <= mes)),
    },
  }));
}

/** Lo pagado por otra persona y lo que ella te ha pagado, en un mes o en total. */
export interface CifrasPersona {
  /** lo que pagaste por ella (salidas con `persona`, también pendientes y las que están dentro de una suma) */
  gastado: number;
  /** lo que te ha pagado (entradas con `persona` y lo apuntado en los gastos como ya pagado, ver `pagosDe`) */
  cobrado: number;
  /** cobrado − gastado: lo que le has sacado (negativo si aún te debe) */
  diferencia: number;
}

export interface Persona extends CifrasPersona {
  nombre: string;
  /** lo gastado por ella que aún no te ha pagado (salidas sin `cobrado`) */
  porCobrar: number;
  /** los meses con movimientos, del más reciente al más antiguo */
  meses: ({ mes: string } & CifrasPersona)[];
}

const cifrasPersona = (gastado: number, cobrado: number): CifrasPersona =>
  ({ gastado: round2(gastado), cobrado: round2(cobrado), diferencia: round2(cobrado - gastado) });

/**
 * Lo que te ha pagado una persona, con su fecha: sus entradas («De parte de») y, de cada gasto que dice lo que te pagó
 * (`cobrado`), ese importe con la fecha del gasto, salvo que ya esté en una entrada. «Me lo ha pagado» apunta las dos
 * cosas (`cobrado` en el gasto y la entrada), sin enlace entre ellas: una entrada de la persona por ese mismo importe
 * (la más cercana desde la fecha del gasto, y si no hay, antes) se toma como su pago y no se cuenta dos veces.
 */
function pagosDe(movs: MovDetalle[]): { fecha: string; importe: number }[] {
  const entradas = movs.filter(m => m.tipo === 'entrada');
  const usadas = new Set<MovDetalle>();
  const sueltos: { fecha: string; importe: number }[] = [];
  const dias = (a: string, b: string) => (Date.parse(a) - Date.parse(b)) / 86400000;
  for (const g of [...movs].filter(m => m.tipo === 'salida' && m.cobrado !== undefined).sort((a, b) => a.fecha.localeCompare(b.fecha))) {
    const e = entradas.filter(x => !usadas.has(x) && round2(x.importe) === round2(g.cobrado!))
      .map(x => ({ x, d: dias(x.fecha, g.fecha) || 0 }))
      .sort((a, b) => (a.d < 0 ? 1e9 - a.d : a.d) - (b.d < 0 ? 1e9 - b.d : b.d))[0];
    if (e) usadas.add(e.x);
    else sueltos.push({ fecha: g.fecha, importe: g.cobrado! });
  }
  return [...entradas, ...sueltos];
}

/**
 * Por cada persona que te paga cosas: lo que pagaste por ella y lo que te ha pagado, en total y mes a mes (por la
 * fecha de cada movimiento). Las personas se juntan sin mayúsculas ni tildes; se ve el nombre del primero.
 */
export function porPersona(cuentas: Cuenta[]): Persona[] {
  const todos = cuentas.flatMap(c => c.movimientos.flatMap((m): MovDetalle[] => m.detalle ?? [m])).filter(m => m.persona?.trim());
  const grupos = new Map<string, { nombre: string; movs: MovDetalle[] }>();
  for (const m of todos) {
    const clave = norm(m.persona!.trim());
    if (!grupos.has(clave)) grupos.set(clave, { nombre: m.persona!.trim(), movs: [] });
    grupos.get(clave)!.movs.push(m);
  }
  const total = (xs: { importe: number }[]) => xs.reduce((s, m) => s + m.importe, 0);
  return [...grupos.values()].map(({ nombre, movs }) => {
    const gastos = movs.filter(m => m.tipo === 'salida');
    const pagos = pagosDe(movs);
    const meses = [...new Set([...gastos, ...pagos].map(m => mesDe(m.fecha)).filter(Boolean))].sort().reverse();
    const delMes = <T extends { fecha: string }>(xs: T[], mes: string) => xs.filter(m => mesDe(m.fecha) === mes);
    return {
      nombre,
      ...cifrasPersona(total(gastos), total(pagos)),
      porCobrar: round2(total(gastos.filter(m => m.cobrado === undefined))),
      meses: meses.map(mes => ({ mes, ...cifrasPersona(total(delMes(gastos, mes)), total(delMes(pagos, mes))) })),
    };
  }).sort((a, b) => b.cobrado - a.cobrado);
}

/** De todo lo prestado en un lado, cuánto se ha devuelto ya (0–1). */
export function devuelto(deudas: Deuda[], lado: Lado): { prestado: number; pagado: number; parte: number } {
  const { prestado, pagado } = totalesDe(deudas.filter(d => d.lado === lado).flatMap(d => d.movimientos));
  return { prestado, pagado, parte: prestado > 0 ? Math.min(1, pagado / prestado) : 0 };
}
