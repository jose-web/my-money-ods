// src/lib/registro.ts
// Mapea el libro de cuentas (.ods) a objetos y de vuelta. **Cada deuda es una hoja** (el banco por la casa, mi
// prima por las vacaciones…), y aparte va la hoja Ajustes con pares AJUSTE / VALOR.
//
// Hoja de una deuda:      A          B
//                     1   QUIÉN      Banco
//                     2   MOTIVO     Hipoteca de la casa
//                     3   LADO       DEBO | ME DEBEN
//                     4   PENDIENTE  =fórmula (préstamos − pagos)
//                     6   FECHA  CONCEPTO  TIPO  IMPORTE  NOTAS  CUENTA     ← cabecera de los movimientos
//                     7…  un movimiento por fila (CUENTA: de qué cuenta salió o a cuál entró el dinero; puede ir vacía)
//
// Hoja de una cuenta (Santander, BBVA, la compartida con un amigo…):
//                         A          B
//                     1   CUENTA     Santander
//                     2   NOTAS      Compartida con Luis
//                     3   SALDO      =fórmula (entradas − salidas)
//                     4   PREVISTO   =fórmula (el saldo contando también lo pendiente)
//                     5   FECHA  CONCEPTO  TIPO  IMPORTE  NOTAS  DEUDA  CARGO  TRASPASO  ETIQUETA  COBRADO  COBRADO EN  ← TIPO: ENTRADA | SALIDA
//                     6…  un movimiento por fila                                         o ENTRADA/SALIDA PENDIENTE
// Pendiente es lo que todavía no ha tocado el saldo (lo comprado con la tarjeta de crédito, que se carga a fin de mes):
// va en la hoja con su TIPO acabado en «PENDIENTE», así la fórmula del SALDO no lo cuenta y la de PREVISTO sí.
// Lo pendiente va por cargos (una tarjeta, otra…: columna CARGO). Al pasar un cargo al saldo queda un solo movimiento
// con la suma (que se llama y queda marcado como el cargo) y, en las
// filas de justo debajo, lo que lo forma, con TIPO «DETALLE SALIDA» o «DETALLE ENTRADA» (que ninguna fórmula cuenta).
// En la hoja de una cuenta van sus movimientos propios (dinero que se añade o se quita sin más) y, copiados, los de
// las deudas que pasan por ella (con DEUDA rellena), para que el saldo de la hoja cuadre. Al leer, las filas con DEUDA
// se saltan: mandan los movimientos de la deuda, que dicen su cuenta en la columna CUENTA.
// Un traspaso entre cuentas es una SALIDA de la de origen con TRASPASO = la cuenta a la que va; en la de destino va
// copiado como ENTRADA con TRASPASO = la cuenta de la que viene, y al leer se salta (salvo que en la de origen no esté,
// porque se escribió a mano: entonces se pone allí). Un traspaso pendiente (SALIDA PENDIENTE con TRASPASO) va copiado
// como ENTRADA PENDIENTE: cuenta en el PREVISTO de las dos y no en su SALDO.
//
// Hoja Etiquetas: ETIQUETA  TIPO  DESCRIPCIÓN  CONTACTO en la fila 1 y una etiqueta por fila: TIPO PERSONA (alguien
// que te paga cosas) o CATEGORÍA (la casa, la luz…: para saber cuánto gastas en ello). Los movimientos de las cuentas
// las nombran en su columna ETIQUETA. Se crea con la primera. Antes era la hoja Personas (PERSONA  DESCRIPCIÓN
// CONTACTO, todas personas): se lee igual y al guardar pasa a llamarse Etiquetas, con la columna TIPO.
//
// Una hoja es de deuda si tiene QUIÉN en A1 y LADO en A3: la web la reconoce por lo que tiene dentro, no por el
// nombre de la pestaña, que se pone solo («Debo · Banco · Hipoteca de la casa») y se puede cambiar en Hojas de
// cálculo. Las demás hojas del libro no se tocan. Al crear una deuda se crea su hoja; al borrarla, se borra.
//
// Antes había dos hojas, Debo y Me deben, con una fila por movimiento y QUIÉN y MOTIVO en cada fila: se leen igual y
// al guardar se pasan a una hoja por deuda.
import { OdsDate, OdsDocument, type CellValue, type OdsSheet } from './ods.ts';
import { norm, parseNum } from './format.ts';
import { t } from './i18n.ts';

/** préstamo: la deuda crece; pago: se devuelve una parte */
export type Tipo = 'prestamo' | 'pago';
export type Lado = 'debo' | 'meDeben';

export interface Movimiento {
  fecha: string; // YYYY-MM-DD
  concepto: string;
  tipo: Tipo;
  importe: number;
  notas: string;
  /** id de la cuenta de la que salió o a la que entró el dinero; vacío si no pasa por ninguna */
  cuenta: string;
}

/** entrada: dinero que llega a la cuenta; salida: dinero que sale */
export type TipoCuenta = 'entrada' | 'salida';

/** Un movimiento propio de una cuenta (añadir o quitar dinero sin que tenga que ver con una deuda). */
export interface MovCuenta {
  fecha: string;
  concepto: string;
  tipo: TipoCuenta;
  importe: number;
  notas: string;
  /** todavía no ha tocado el saldo (una compra con tarjeta de crédito que se cargará a fin de mes) */
  pendiente: boolean;
  /** si es la suma de varios (lo pendiente que se pasó al saldo de una vez), los que lo forman; solo informativo */
  detalle?: MovDetalle[];
  /**
   * El cargo pendiente al que pertenece (p. ej. la tarjeta: «Visa», «Mastercard»); vacío = el cargo sin nombre. Los
   * pendientes del mismo cargo se pasan juntos al saldo, y la suma lo conserva (para poder devolverlos a pendientes).
   */
  grupo?: string;
  /** id de la cuenta a la que va el dinero (un traspaso); solo en salidas que no son sumas (pueden estar pendientes) */
  traspaso?: string;
  /**
   * Otra persona que paga este dinero: en una salida, quien te lo va a pagar (pagaste algo por él); en una entrada,
   * de parte de quién llega. Ver `porPersona` en src/lib/estadisticas.ts.
   */
  persona?: string;
  /** en una salida con `persona`: lo que esa persona te ha pagado por ella (puede ser más); sin él, aún no ha pagado */
  cobrado?: number;
  /**
   * con `cobrado`: id de la cuenta a la que te entró ese dinero (vacío = ninguna). Es el mismo movimiento: esa cuenta lo
   * ve como una entrada (`movimientosCuenta`, `MovEnCuenta.cobro`) que cuenta en su saldo y se cambia desde el gasto.
   */
  cobradoEn?: string;
}

/** Uno de los movimientos que forman una suma (ver `MovCuenta.detalle`). */
export type MovDetalle = Pick<MovCuenta, 'fecha' | 'concepto' | 'tipo' | 'importe' | 'notas' | 'persona' | 'cobrado' | 'cobradoEn'>;

export interface Cuenta {
  /** como el de las deudas: `hoja:<nombre>` al abrir, `nuevoId()` si es nueva */
  id: string;
  /** «Santander», «BBVA», «Compartida con Luis» */
  nombre: string;
  notas: string;
  movimientos: MovCuenta[];
}

export interface Deuda {
  /** identifica la deuda mientras el archivo está abierto (y con él, su hoja); ver `nuevoId` */
  id: string;
  lado: Lado;
  /** con quién es: «Banco», «Mi prima» */
  quien: string;
  /** por qué: «Hipoteca de la casa», «Vacaciones en Lisboa» */
  motivo: string;
  movimientos: Movimiento[];
}

/** Persona: alguien que te paga cosas («Me lo ha pagado»). Categoría: algo en lo que gastas (la casa, la luz). */
export type TipoFicha = 'persona' | 'categoria';

/**
 * Una etiqueta (en pantalla, «Etiquetas»): una persona que te paga cosas o una categoría de gastos (ver
 * `MovCuenta.persona`, que es donde un movimiento la nombra). Los movimientos la nombran por su nombre (sin
 * mayúsculas ni tildes): al cambiarle el nombre, se cambia también en ellos.
 */
export interface FichaPersona {
  nombre: string;
  tipo: TipoFicha;
  /** quién es: «Compañero de piso», «Mi hermano» */
  notas: string;
  /** teléfono, correo, Bizum… */
  contacto: string;
}

export interface Ajustes {
  /** a quién se manda la copia de seguridad por correo */
  copiaEmail: string;
  /** cuándo se hizo la última copia de seguridad (ISO, hora local); vacío = nunca */
  copia: string;
  /** idioma de la interfaz guardado en el archivo («es», «en»); vacío = el del navegador */
  idioma: string;
}

export interface Datos {
  deudas: Deuda[];
  cuentas: Cuenta[];
  /** las fichas de las personas: las de la hoja Personas y, sin ficha aún, las que salen en algún movimiento */
  personas: FichaPersona[];
  ajustes: Ajustes;
}

export const HOJA_AJUSTES = 'Ajustes';
export const HOJA_ETIQUETAS = 'Etiquetas';
const CABECERA_ETIQUETAS = ['ETIQUETA', 'TIPO', 'DESCRIPCIÓN', 'CONTACTO'];
// la hoja de antes (solo personas): PERSONA  DESCRIPCIÓN  CONTACTO
const HOJA_PERSONAS = 'Personas';
const TIPO_FICHA_HOJA: Record<TipoFicha, string> = { persona: 'PERSONA', categoria: 'CATEGORÍA' };
// a mano: lo que empiece por «cat» o «gast» es una categoría; lo demás, una persona
const tipoFichaDe = (v: CellValue): TipoFicha => (/^(cat|gast)/.test(norm(str(v))) ? 'categoria' : 'persona');
const CABECERA = ['FECHA', 'CONCEPTO', 'TIPO', 'IMPORTE', 'NOTAS', 'CUENTA'];
const FICHA = ['QUIÉN', 'MOTIVO', 'LADO', 'PENDIENTE'];
const CABECERA_CUENTA = ['FECHA', 'CONCEPTO', 'TIPO', 'IMPORTE', 'NOTAS', 'DEUDA', 'CARGO', 'TRASPASO', 'ETIQUETA', 'COBRADO', 'COBRADO EN'];
const FICHA_CUENTA = ['CUENTA', 'NOTAS', 'SALDO'];
const TIPO_CUENTA_HOJA: Record<TipoCuenta, string> = { entrada: 'ENTRADA', salida: 'SALIDA' };
const PENDIENTE_HOJA = 'PENDIENTE';
const tipoCuentaHoja = (m: { tipo: TipoCuenta; pendiente: boolean }) => TIPO_CUENTA_HOJA[m.tipo] + (m.pendiente ? ` ${PENDIENTE_HOJA}` : '');
// en la hoja el tipo y el lado van en texto; los mismos que busca la fórmula (SUMIF … "PRÉSTAMO")
const TIPO_HOJA: Record<Tipo, string> = { prestamo: 'PRÉSTAMO', pago: 'PAGO' };
const LADO_HOJA: Record<Lado, string> = { debo: 'DEBO', meDeben: 'ME DEBEN' };
// el principio del nombre de la pestaña
const LADO_PESTANA: Record<Lado, string> = { debo: 'Debo', meDeben: 'Me deben' };
const CUENTA_PESTANA = 'Cuenta';
const AJUSTES_LABELS: [keyof Ajustes, string][] = [
  ['idioma', 'IDIOMA'],
  ['copiaEmail', 'EMAIL PARA COPIAS DE SEGURIDAD'],
  ['copia', 'ÚLTIMA COPIA DE SEGURIDAD'],
];
// formato antiguo: hojas Debo y Me deben con QUIÉN y MOTIVO en cada fila
const HOJAS_ANTIGUAS: Record<Lado, string> = { debo: 'Debo', meDeben: 'Me deben' };

// fila de la cabecera de movimientos y primera de datos
const FILA_CABECERA = 6;
const TOP = 7;
const COLS = CABECERA.length;
// hasta cuántos movimientos se leen por hoja
const CAP = 5000;
// la celda del pendiente (B4) y su fórmula
const PENDIENTE: [number, number] = [4, 2];
const rango = (c: string, top = TOP) => `[.${c}${top}:.${c}${top + CAP - 1}]`;
const FORMULA = `of:=SUMIF(${rango('C')};"PRÉSTAMO";${rango('D')})-SUMIF(${rango('C')};"PAGO";${rango('D')})`;
// hoja de una cuenta: cabecera en la fila 5, datos desde la 6 y el saldo en B3
const FILA_CABECERA_CUENTA = 5;
const TOP_CUENTA = 6;
const SALDO: [number, number] = [3, 2];
const r6 = (c: string) => rango(c, TOP_CUENTA);
const FORMULA_SALDO = `of:=SUMIF(${r6('C')};"ENTRADA";${r6('D')})-SUMIF(${r6('C')};"SALIDA";${r6('D')})`;
// lo previsto: el saldo y además lo pendiente (B4; las hojas de antes no tienen esta fila y se escribe al guardar)
const PREVISTO: [number, number] = [4, 2];
// (sin comodines en SUMIF: LibreOffice puede tenerlos desactivados)
const sumif = (tipo: string) => `SUMIF(${r6('C')};"${tipo}";${r6('D')})`;
const FORMULA_PREVISTO = `of:=${sumif('ENTRADA')}+${sumif('ENTRADA PENDIENTE')}-${sumif('SALIDA')}-${sumif('SALIDA PENDIENTE')}`;
// nombre de pestaña: Google admite 100 caracteres; se deja en 60 para que se lea
const LARGO_PESTANA = 60;

// Estilos de las hojas que crea la web. Llevan nombre propio (md-…) para no chocar con los del libro, que puede venir
// de Hojas de cálculo o de LibreOffice con otros; `addStyles` solo añade los que falten.
const ESTILOS = `
<style:style style:name="md-co-fecha" style:family="table-column"><style:table-column-properties style:column-width="2.6cm"/></style:style>
<style:style style:name="md-co-media" style:family="table-column"><style:table-column-properties style:column-width="3.6cm"/></style:style>
<style:style style:name="md-co-ancha" style:family="table-column"><style:table-column-properties style:column-width="6.5cm"/></style:style>
<number:date-style style:name="md-N-fecha"><number:day number:style="long"/><number:text>/</number:text><number:month number:style="long"/><number:text>/</number:text><number:year number:style="long"/></number:date-style>
<number:number-style style:name="md-N-eur"><number:number number:decimal-places="2" number:min-decimal-places="2" number:min-integer-digits="1" number:grouping="true"/><number:text> €</number:text></number:number-style>
<style:style style:name="md-cab" style:family="table-cell"><style:table-cell-properties fo:background-color="#c4e6d0"/><style:text-properties fo:font-weight="bold"/></style:style>
<style:style style:name="md-fecha" style:family="table-cell" style:data-style-name="md-N-fecha"/>
<style:style style:name="md-eur" style:family="table-cell" style:data-style-name="md-N-eur"/>
<style:style style:name="md-eur-negrita" style:family="table-cell" style:data-style-name="md-N-eur"><style:text-properties fo:font-weight="bold"/></style:style>
`;

const str = (v: CellValue | undefined): string => (v === null || v === undefined ? '' : v instanceof OdsDate ? v.iso : String(v)).trim();
const num = (v: CellValue): number => (typeof v === 'number' ? v : parseNum(str(v)) ?? 0);
const d = (iso: string): CellValue => (iso ? new OdsDate(iso) : null);

/** Fecha de una celda: de fecha, o escrita a mano en la hoja (01/10/2026, 1-10-26, 2026-10-01). */
function fechaDe(v: CellValue): string {
  if (v instanceof OdsDate) return v.iso;
  const s = str(v);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (!m) return s;
  const y = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

// lo que no empiece por «pag» (pago, pagado, pagué) o «pay»/«repa» (en inglés) es un préstamo
const tipoDe = (v: CellValue): Tipo => (/^(pag|pay|repa)/.test(norm(str(v))) ? 'pago' : 'prestamo');
// «SALIDA» (o «gasto», «out…», «withdraw…» a mano); lo demás, entrada
const tipoCuentaDe = (v: CellValue): TipoCuenta => (/^(sal|gast|out|with)/.test(norm(str(v))) ? 'salida' : 'entrada');
// «… PENDIENTE» (o «pending»); a mano, «pendiente» a secas es una salida (lo normal: una compra con la tarjeta)
const pendienteDe = (v: CellValue): boolean => /pend/.test(norm(str(v)));
// «DETALLE SALIDA» / «DETALLE ENTRADA»: parte de la suma de la fila de encima
const DETALLE_HOJA = 'DETALLE';
const esDetalle = (v: CellValue): boolean => /^det/.test(norm(str(v)));
function detalleDe(r: CellValue[]): MovDetalle {
  const importe = num(r[3]);
  const tipo: TipoCuenta = importe >= 0 && /(entr|\bin)/.test(norm(str(r[2]))) ? 'entrada' : 'salida';
  return { fecha: fechaDe(r[0]), concepto: str(r[1]), tipo, importe: Math.abs(importe), notas: str(r[4]), ...personaDe(r, tipo) };
}
// PERSONA (columna I) y, en una salida, COBRADO (J: lo que esa persona pagó por ella; vacío = aún no) y COBRADO EN (K:
// la cuenta a la que entró, con su nombre: `abrir` lo cambia por el id)
function personaDe(r: CellValue[], tipo: TipoCuenta): Pick<MovCuenta, 'persona' | 'cobrado' | 'cobradoEn'> {
  const persona = str(r[8]);
  if (!persona) return {};
  if (tipo !== 'salida' || !str(r[9])) return { persona };
  return { persona, cobrado: Math.abs(num(r[9])), ...(str(r[10]) ? { cobradoEn: str(r[10]) } : {}) };
}
// «ME DEBEN» (o «owed…» a mano); lo demás, «DEBO»
const ladoDe = (v: CellValue): Lado => (/^(me|owed)/.test(norm(str(v))) ? 'meDeben' : 'debo');

// el idioma se escribe con su código; a mano también vale el nombre («Español», «English», «Inglés»)
function idiomaDe(s: string): string {
  const n = norm(s);
  return /^(en|ing)/.test(n) ? 'en' : /^es/.test(n) ? 'es' : '';
}

const filled = (r: CellValue[]): boolean => r.some(v => str(v) !== '');

function buscarHoja(ods: OdsDocument, nombre: string): OdsSheet | null {
  const n = ods.sheetNames().find(x => norm(x) === norm(nombre));
  return n === undefined ? null : ods.sheet(n);
}

/** Filas con datos desde `top` y hasta qué fila (relativa) llega la zona ocupada, por si hay huecos. */
function rowsOf(sh: OdsSheet, top: number, nCols: number): { rows: CellValue[][]; span: number } {
  const all = sh.readRows(top, 1, nCols, CAP);
  let span = 0;
  all.forEach((r, i) => { if (filled(r)) span = i + 1; });
  return { rows: all.filter(filled), span };
}

// `cuenta` sale con el nombre escrito en la hoja; `abrir` lo cambia luego por el id de la cuenta
const movimientoDe = (r: CellValue[]): Movimiento => ({ fecha: fechaDe(r[0]), concepto: str(r[1]), tipo: tipoDe(r[2]), importe: num(r[3]), notas: str(r[4]), cuenta: str(r[5]) });
// un importe negativo escrito a mano en una cuenta es una salida
function movCuentaDe(r: CellValue[]): MovCuenta {
  const importe = num(r[3]);
  const pendiente = pendienteDe(r[2]);
  const tipo = importe < 0 ? 'salida' : pendiente && !/^(ent|in)/.test(norm(str(r[2]))) ? 'salida' : tipoCuentaDe(r[2]);
  return { fecha: fechaDe(r[0]), concepto: str(r[1]), tipo, importe: Math.abs(importe), notas: str(r[4]), pendiente, grupo: str(r[6]), ...personaDe(r, tipo) };
}

let contador = 0;
/** Identificador para una deuda nueva (las que vienen del archivo usan el nombre de su hoja). */
export const nuevoId = (): string => `nueva:${Date.now().toString(36)}:${++contador}`;

/** Lo que identifica el nombre de la pestaña: si cambia, se renombra. */
const firmaDe = (x: Deuda): string => `${x.lado}\u0000${x.quien}\u0000${x.motivo}`;
const firmaCuenta = (c: Cuenta): string => `cuenta\u0000${c.nombre}`;

export interface Registro {
  ods: OdsDocument;
  /** por id de deuda o de cuenta: su hoja, con qué nombre se guardó (para renombrarla) y cuántas filas de movimientos ocupa */
  hojas: Map<string, { hoja: string; firma: string; filas: number }>;
  /** hojas del formato antiguo que se quitan al guardar (sus deudas pasan a tener hoja propia) */
  antiguas: string[];
}

export async function abrir(bytes: ArrayBuffer | Uint8Array): Promise<{ registro: Registro; datos: Datos }> {
  const ods = await OdsDocument.open(bytes);
  const deudas: Deuda[] = [];
  const cuentas: Cuenta[] = [];
  const hojas: Registro['hojas'] = new Map();
  const antiguas: string[] = [];
  // las entradas de traspaso leídas en la cuenta de destino (`desde`: el nombre de la de origen)
  const copias: { a: Cuenta; desde: string; m: MovCuenta }[] = [];
  // las entradas que son lo que te pagó alguien por un gasto de otra cuenta (`de`: el nombre de esa cuenta)
  const cobros: { a: Cuenta; de: string; m: MovCuenta }[] = [];

  for (const nombre of ods.sheetNames()) {
    const sh = ods.sheet(nombre);
    const ficha = sh.readRows(1, 1, 3, 4);
    const [a1, b1, c1] = ficha[0].map(v => norm(str(v)));
    if (a1 === 'quien' && norm(str(ficha[2][0])) === 'lado') {
      const { rows, span } = rowsOf(sh, TOP, COLS);
      const x: Deuda = { id: `hoja:${nombre}`, lado: ladoDe(ficha[2][1]), quien: str(ficha[0][1]), motivo: str(ficha[1][1]), movimientos: rows.map(movimientoDe) };
      deudas.push(x);
      hojas.set(x.id, { hoja: nombre, firma: firmaDe(x), filas: span });
    } else if (a1 === 'cuenta' && norm(str(ficha[2][0])) === 'saldo') {
      const { rows, span } = rowsOf(sh, TOP_CUENTA, CABECERA_CUENTA.length);
      // las filas con DEUDA son copia de los movimientos de una deuda: se leen de la deuda
      const c: Cuenta = { id: `hoja:${nombre}`, nombre: str(ficha[0][1]), notas: str(ficha[1][1]), movimientos: [] };
      for (const r of rows.filter(r => !str(r[5]))) {
        // una entrada con COBRADO EN es lo cobrado por un gasto (de esa cuenta): se mira al final
        if (str(r[10]) && !esDetalle(r[2])) {
          const m = movCuentaDe(r);
          if (m.tipo === 'entrada') { cobros.push({ a: c, de: str(r[10]), m: { ...m, persona: str(r[8]) || undefined } }); continue; }
        }
        // una entrada con TRASPASO es la copia de una salida de otra cuenta: se mira al final
        if (str(r[7]) && !esDetalle(r[2])) {
          const m = movCuentaDe(r);
          if (m.tipo === 'entrada') { copias.push({ a: c, desde: str(r[7]), m }); continue; }
        }
        // un DETALLE va con el movimiento de encima; si no hay (escrito a mano), es un movimiento más
        const ultimo = c.movimientos[c.movimientos.length - 1];
        if (esDetalle(r[2]) && ultimo && !ultimo.pendiente) (ultimo.detalle ??= []).push(detalleDe(r));
        else c.movimientos.push(esDetalle(r[2]) ? { ...detalleDe(r), pendiente: false } : { ...movCuentaDe(r), ...(str(r[7]) ? { traspaso: str(r[7]) } : {}) });
      }
      cuentas.push(c);
      hojas.set(c.id, { hoja: nombre, firma: firmaCuenta(c), filas: span });
    } else if (a1 === 'quien' && b1 === 'motivo' && c1 === 'fecha') {
      // formato antiguo: una fila por movimiento, con QUIÉN y MOTIVO; cada pareja es una deuda
      const lado: Lado = norm(nombre) === norm(HOJAS_ANTIGUAS.meDeben) ? 'meDeben' : 'debo';
      const grupos = new Map<string, Deuda>();
      for (const r of rowsOf(sh, 2, 7).rows) {
        const clave = claveDeuda(str(r[0]), str(r[1]));
        if (!grupos.has(clave)) grupos.set(clave, { id: nuevoId(), lado, quien: str(r[0]), motivo: str(r[1]), movimientos: [] });
        grupos.get(clave)!.movimientos.push(movimientoDe(r.slice(2)));
      }
      deudas.push(...grupos.values());
      antiguas.push(nombre);
    }
  }

  // la columna CUENTA de las deudas trae el nombre: se cambia por el id; si no hay cuenta con ese nombre (escrito a mano
  // o de una hoja borrada), se crea, para no perder el dato al guardar
  const porNombre = new Map(cuentas.map(c => [claveCuenta(c.nombre), c]));
  const cuentaLlamada = (nombre: string): Cuenta => {
    let c = porNombre.get(claveCuenta(nombre));
    if (!c) {
      c = { id: nuevoId(), nombre, notas: '', movimientos: [] };
      cuentas.push(c);
      porNombre.set(claveCuenta(c.nombre), c);
    }
    return c;
  };
  for (const m of deudas.flatMap(x => x.movimientos)) if (m.cuenta) m.cuenta = cuentaLlamada(m.cuenta).id;
  // lo mismo con los traspasos; una entrada o una suma no pueden serlo (escrito a mano): se quedan sin traspaso
  for (const c of [...cuentas]) {
    for (const m of c.movimientos) {
      if (!m.traspaso) continue;
      const a = m.tipo === 'salida' && !m.detalle?.length ? cuentaLlamada(m.traspaso) : null;
      if (a && a !== c) m.traspaso = a.id;
      else delete m.traspaso;
    }
  }
  // la cuenta de lo cobrado: el nombre se cambia por el id
  for (const m of cuentas.flatMap(c => c.movimientos.flatMap((m): MovDetalle[] => [m, ...(m.detalle ?? [])]))) {
    if (m.cobradoEn) m.cobradoEn = cuentaLlamada(m.cobradoEn).id;
  }
  // cada cobro copiado tiene que tener su gasto en la otra cuenta; si no (escrito a mano), es una entrada más
  const usadosCobro = new Set<MovDetalle>();
  for (const { a, de, m } of cobros) {
    const o = cuentaLlamada(de);
    const g = o.movimientos.flatMap((x): MovDetalle[] => [x, ...(x.detalle ?? [])])
      .find(x => !usadosCobro.has(x) && x.cobradoEn === a.id && x.cobrado === m.importe);
    if (g) usadosCobro.add(g);
    else a.movimientos = porFecha([...a.movimientos, m]);
  }
  // cada copia tiene que tener su salida en la cuenta de origen; si no la tiene (escrita a mano), se le pone allí
  const usadas = new Set<MovCuenta>();
  for (const { a, desde, m } of copias) {
    const de = cuentaLlamada(desde);
    if (de === a) { a.movimientos.push(m); continue; }
    const o = de.movimientos.find(x => !usadas.has(x) && x.traspaso === a.id && x.fecha === m.fecha && x.importe === m.importe && x.pendiente === m.pendiente);
    if (o) { usadas.add(o); continue; }
    const salida: MovCuenta = { ...m, tipo: 'salida', traspaso: a.id, grupo: '' };
    usadas.add(salida);
    de.movimientos = porFecha([...de.movimientos, salida]);
  }

  const ajustes: Ajustes = { copiaEmail: '', copia: '', idioma: '' };
  for (const [label, valor] of buscarHoja(ods, HOJA_AJUSTES)?.readRows(1, 1, 2, 60) ?? []) {
    const key = AJUSTES_LABELS.find(([, l]) => norm(l) === norm(str(label)))?.[0];
    if (key === 'idioma') ajustes.idioma = idiomaDe(str(valor));
    else if (key) ajustes[key] = str(valor);
  }

  // las etiquetas: una por fila desde la 2; las que solo salen en movimientos, también
  const fichas: FichaPersona[] = [];
  const se = hojaEtiquetas(ods);
  if (se?.antigua) {
    for (const r of rowsOf(se.sh, 2, 3).rows) {
      if (str(r[0])) fichas.push({ nombre: str(r[0]), tipo: 'persona', notas: str(r[1]), contacto: str(r[2]) });
    }
  } else if (se) {
    for (const r of rowsOf(se.sh, 2, CABECERA_ETIQUETAS.length).rows) {
      if (str(r[0])) fichas.push({ nombre: str(r[0]), tipo: tipoFichaDe(r[1]), notas: str(r[2]), contacto: str(r[3]) });
    }
  }

  return { registro: { ods, hojas, antiguas }, datos: { deudas, cuentas, personas: conTodas(fichas, cuentas), ajustes } };
}

export async function guardar(registro: Registro, datos: Datos): Promise<Uint8Array> {
  const { ods } = registro;
  ods.addStyles(ESTILOS);

  // Ajustes lo primero: así el libro nunca se queda sin hojas al quitar las de deudas
  const sa = buscarHoja(ods, HOJA_AJUSTES) ?? crearAjustes(ods);
  const labels = sa.readRows(1, 1, 1, 60).map(([l]) => norm(str(l)));
  let libre = labels.findLastIndex(l => l !== '') + 2;
  for (const [key, label] of AJUSTES_LABELS) {
    const v = datos.ajustes[key];
    let fila = labels.indexOf(norm(label)) + 1;
    if (!fila) {
      if (!v) continue;
      fila = libre++;
      sa.write(fila, 1, label);
    }
    sa.write(fila, 2, v || null);
  }

  // las etiquetas, en su hoja (se crea con la primera; la hoja Personas de antes pasa a ser esta)
  const personas = conTodas(datos.personas, datos.cuentas);
  let se = hojaEtiquetas(ods);
  if (se?.antigua && !buscarHoja(ods, HOJA_ETIQUETAS)) {
    ods.renameSheet(se.sh.name, HOJA_ETIQUETAS);
    se = { sh: buscarHoja(ods, HOJA_ETIQUETAS)!, antigua: true };
  }
  // (una hoja Etiquetas que no es la nuestra, con otra cosa en A1, no se toca)
  if (!se && personas.length && !buscarHoja(ods, HOJA_ETIQUETAS)) se = { sh: crearEtiquetas(ods), antigua: false };
  if (se) {
    const antes = rowsOf(se.sh, 2, CABECERA_ETIQUETAS.length).span;
    se.sh.writeRows(1, 1, [CABECERA_ETIQUETAS]);
    const filas: CellValue[][] = personas.map(p => [p.nombre, TIPO_FICHA_HOJA[p.tipo], p.notas || null, p.contacto || null]);
    se.sh.writeRows(2, 1, rellenar(filas, antes, CABECERA_ETIQUETAS.length));
  }

  // las deudas y cuentas borradas se llevan su hoja; las del formato antiguo, también (ya van en hojas propias)
  const vivas = new Set([...datos.deudas.map(x => x.id), ...datos.cuentas.map(c => c.id)]);
  for (const [id, h] of registro.hojas) {
    if (vivas.has(id)) continue;
    if (ods.sheetNames().includes(h.hoja)) ods.removeSheet(h.hoja);
    registro.hojas.delete(id);
  }
  for (const n of registro.antiguas) if (ods.sheetNames().includes(n)) ods.removeSheet(n);
  registro.antiguas = [];

  /** La hoja de una deuda o cuenta: la crea si no la tiene, o la renombra si cambió su nombre. */
  const hojaDe = (id: string, firma: string, pestana: string, crear: (nombre: string) => void) => {
    let h = registro.hojas.get(id);
    if (!h || !ods.sheetNames().includes(h.hoja)) {
      const nombre = nombreLibre(ods, pestana);
      crear(nombre);
      h = { hoja: nombre, firma, filas: 0 };
    } else if (h.firma !== firma) {
      // cambió el nombre (o el motivo o el lado): la pestaña se llama como ahora; si no, se respeta la puesta a mano
      const nombre = nombreLibre(ods, pestana, h.hoja);
      if (nombre !== h.hoja) ods.renameSheet(h.hoja, nombre);
      h = { ...h, hoja: nombre };
    }
    return h;
  };
  const nombreCuenta = new Map(datos.cuentas.map(c => [c.id, c.nombre]));

  for (const x of datos.deudas) {
    if (x.movimientos.length > CAP) throw new Error(t.errores.maxFilas(x.quien, CAP));
    const firma = firmaDe(x);
    const h = hojaDe(x.id, firma, nombrePestana(x), n => crearHojaDeuda(ods, n));
    const sh = ods.sheet(h.hoja);
    sh.writeRows(1, 2, [[x.quien], [x.motivo || null], [LADO_HOJA[x.lado]]]);
    sh.setFormula(...PENDIENTE, FORMULA, pendiente(x.movimientos));
    // las hojas de antes de las cuentas no tienen la columna CUENTA en la cabecera
    sh.write(FILA_CABECERA, COLS, CABECERA[COLS - 1]);
    sh.setStyle(FILA_CABECERA, COLS, 'md-cab');
    const filas: CellValue[][] = porFecha(x.movimientos)
      .map(m => [d(m.fecha), m.concepto || null, TIPO_HOJA[m.tipo], m.importe, m.notas || null, nombreCuenta.get(m.cuenta) || null]);
    sh.writeRows(TOP, 1, rellenar(filas, h.filas, COLS));
    registro.hojas.set(x.id, { hoja: h.hoja, firma, filas: x.movimientos.length });
  }

  for (const c of datos.cuentas) {
    const movs = movimientosCuenta(c, datos.deudas, datos.cuentas);
    const firma = firmaCuenta(c);
    const h = hojaDe(c.id, firma, limpiarPestana(`${CUENTA_PESTANA} · ${c.nombre}`), n => crearHojaCuenta(ods, n));
    const sh = ods.sheet(h.hoja);
    sh.writeRows(1, 2, [[c.nombre], [c.notas || null]]);
    sh.setFormula(...SALDO, FORMULA_SALDO, saldo(movs));
    sh.write(PREVISTO[0], 1, 'PREVISTO');
    sh.setStyle(PREVISTO[0], 1, 'md-cab');
    sh.setStyle(...PREVISTO, 'md-eur');
    sh.setFormula(...PREVISTO, FORMULA_PREVISTO, previsto(movs));
    // las hojas de antes no tienen las columnas CARGO, TRASPASO, PERSONA, COBRADO y COBRADO EN en la cabecera
    for (const col of [7, 8, 9, 10, 11]) {
      sh.write(FILA_CABECERA_CUENTA, col, CABECERA_CUENTA[col - 1]);
      sh.setStyle(FILA_CABECERA_CUENTA, col, 'md-cab');
    }
    // los de una deuda llevan en DEUDA cuál es; si no tienen concepto, el tipo (PAGO, PRÉSTAMO); una suma, debajo, lo
    // que la forma; lo pendiente y las sumas, su cargo
    // PERSONA, COBRADO y COBRADO EN; en lo cobrado que llega de un gasto de otra cuenta, COBRADO EN es esa cuenta
    const celdasPersona = (m: MovDetalle & { cobro?: MovEnCuenta['cobro'] }): CellValue[] => (m.cobro
      ? [m.persona || null, null, m.cobro.c.nombre]
      : [m.persona || null, m.persona && m.cobrado !== undefined ? m.cobrado : null,
        (m.persona && m.cobrado !== undefined && m.cobradoEn && nombreCuenta.get(m.cobradoEn)) || null]);
    const filas: CellValue[][] = movs.flatMap(m => {
      const o = m.deuda && m.deuda.x.movimientos[m.deuda.i];
      return [[
        d(m.fecha), m.concepto || (o ? TIPO_HOJA[o.tipo] : null), tipoCuentaHoja(m), m.importe, m.notas || null,
        m.deuda ? [LADO_PESTANA[m.deuda.x.lado], m.deuda.x.quien, m.deuda.x.motivo].filter(Boolean).join(' · ') : null,
        // (la copia de un traspaso no: el cargo es cosa de la cuenta de origen)
        (m.pendiente || m.detalle?.length) && m.grupo && !m.desde ? m.grupo : null,
        // un traspaso: la cuenta a la que va (en la de origen) o de la que viene (la copia, en la de destino)
        (m.desde ? m.desde.c.nombre : m.traspaso && nombreCuenta.get(m.traspaso)) || null,
        ...celdasPersona(m),
      ], ...(m.detalle ?? []).map(x => [d(x.fecha), x.concepto || null, `${DETALLE_HOJA} ${TIPO_CUENTA_HOJA[x.tipo]}`, x.importe, x.notas || null, null, null, null, ...celdasPersona(x)])];
    });
    if (filas.length > CAP) throw new Error(t.errores.maxFilas(c.nombre, CAP));
    const ocupadas = filas.length;
    sh.writeRows(TOP_CUENTA, 1, rellenar(filas, h.filas, CABECERA_CUENTA.length));
    registro.hojas.set(c.id, { hoja: h.hoja, firma, filas: ocupadas });
  }

  return ods.toBytes();
}

/** «Debo · Banco · Hipoteca de la casa», sin los caracteres que no admiten las pestañas. */
const nombrePestana = (x: Deuda): string => limpiarPestana([LADO_PESTANA[x.lado], x.quien, x.motivo].filter(Boolean).join(' · '));

function limpiarPestana(crudo: string): string {
  const limpio = crudo.replace(/[[\]*?:/\\]/g, ' ').replace(/\s+/g, ' ').replace(/^'+|'+$/g, '').trim();
  return limpio.slice(0, LARGO_PESTANA).trim();
}

/** `nombre`, o «nombre (2)», «nombre (3)»… si ya hay otra hoja que se llame así (`propia` no cuenta). */
function nombreLibre(ods: OdsDocument, nombre: string, propia?: string): string {
  const otras = new Set(ods.sheetNames().filter(n => n !== propia).map(n => n.toLowerCase()));
  if (!otras.has(nombre.toLowerCase())) return nombre;
  for (let i = 2; ; i++) {
    const sufijo = ` (${i})`;
    const otro = nombre.slice(0, LARGO_PESTANA - sufijo.length).trim() + sufijo;
    if (!otras.has(otro.toLowerCase())) return otro;
  }
}

function crearHojaDeuda(ods: OdsDocument, nombre: string): OdsSheet {
  const sh = ods.addSheet(nombre, [
    { columna: 'md-co-fecha', celda: 'md-fecha' }, { columna: 'md-co-ancha' }, { columna: 'md-co-media' },
    { columna: 'md-co-media', celda: 'md-eur' }, { columna: 'md-co-ancha' }, { columna: 'md-co-media' },
  ]);
  sh.writeRows(1, 1, FICHA.map(f => [f]));
  sh.writeRows(FILA_CABECERA, 1, [CABECERA]);
  FICHA.forEach((_, i) => sh.setStyle(i + 1, 1, 'md-cab'));
  CABECERA.forEach((_, i) => sh.setStyle(FILA_CABECERA, i + 1, 'md-cab'));
  // B1 (quién) en negrita no hace falta; el pendiente, sí, y con formato de euros
  sh.setStyle(PENDIENTE[0], PENDIENTE[1], 'md-eur-negrita');
  return sh;
}

function crearHojaCuenta(ods: OdsDocument, nombre: string): OdsSheet {
  const sh = ods.addSheet(nombre, [
    { columna: 'md-co-fecha', celda: 'md-fecha' }, { columna: 'md-co-ancha' }, { columna: 'md-co-media' },
    { columna: 'md-co-media', celda: 'md-eur' }, { columna: 'md-co-ancha' }, { columna: 'md-co-ancha' }, { columna: 'md-co-media' },
    { columna: 'md-co-media' }, { columna: 'md-co-media' }, { columna: 'md-co-media', celda: 'md-eur' }, { columna: 'md-co-media' },
  ]);
  sh.writeRows(1, 1, FICHA_CUENTA.map(f => [f]));
  sh.writeRows(FILA_CABECERA_CUENTA, 1, [CABECERA_CUENTA]);
  FICHA_CUENTA.forEach((_, i) => sh.setStyle(i + 1, 1, 'md-cab'));
  CABECERA_CUENTA.forEach((_, i) => sh.setStyle(FILA_CABECERA_CUENTA, i + 1, 'md-cab'));
  sh.setStyle(SALDO[0], SALDO[1], 'md-eur-negrita');
  return sh;
}

/** Las filas, con filas vacías hasta `hasta` para borrar lo que quedara de antes. */
function rellenar(filas: CellValue[][], hasta: number, cols: number): CellValue[][] {
  const vacia: CellValue[] = Array(cols).fill(null);
  while (filas.length < hasta) filas.push(vacia);
  return filas;
}

/**
 * La hoja de las etiquetas: Etiquetas con A1 = ETIQUETA (o vacía), o con el formato de antes (A1 = PERSONA, sin
 * TIPO: `antigua`), que se llamaba Personas. Si no hay ninguna así, null (una hoja con ese nombre y otra cosa dentro
 * no es nuestra).
 */
function hojaEtiquetas(ods: OdsDocument): { sh: OdsSheet; antigua: boolean } | null {
  const a1 = (sh: OdsSheet) => norm(str(sh.readRows(1, 1, 1, 1)[0][0]));
  const e = buscarHoja(ods, HOJA_ETIQUETAS);
  if (e && ['', 'etiqueta', 'persona'].includes(a1(e))) return { sh: e, antigua: a1(e) === 'persona' };
  const p = buscarHoja(ods, HOJA_PERSONAS);
  if (p && a1(p) === 'persona') return { sh: p, antigua: true };
  return null;
}

function crearEtiquetas(ods: OdsDocument): OdsSheet {
  const sh = ods.addSheet(HOJA_ETIQUETAS, [{ columna: 'md-co-media' }, { columna: 'md-co-media' }, { columna: 'md-co-ancha' }, { columna: 'md-co-ancha' }]);
  sh.writeRows(1, 1, [CABECERA_ETIQUETAS]);
  CABECERA_ETIQUETAS.forEach((_, i) => sh.setStyle(1, i + 1, 'md-cab'));
  return sh;
}

function crearAjustes(ods: OdsDocument): OdsSheet {
  const sh = ods.addSheet(HOJA_AJUSTES, [{ columna: 'md-co-ancha' }, { columna: 'md-co-ancha' }]);
  sh.writeRows(1, 1, [['AJUSTE', 'VALOR']]);
  sh.setStyle(1, 1, 'md-cab');
  sh.setStyle(1, 2, 'md-cab');
  return sh;
}

// ------------------------------------------------------------ cálculos

export const round2 = (n: number): number => Math.round(n * 100) / 100;

/** Lo que queda por devolver: préstamos menos pagos. */
export const pendiente = (movs: Movimiento[]): number =>
  round2(movs.reduce((s, m) => s + (m.tipo === 'pago' ? -m.importe : m.importe), 0));

export const suma = (xs: { importe: number }[]): number => round2(xs.reduce((s, x) => s + x.importe, 0));

/** Cifras de una deuda: lo prestado, lo devuelto, lo que queda y las fechas del primer y del último movimiento. */
export function cifras(x: Deuda): { prestado: number; pagado: number; pendiente: number; desde: string; ultimo: string } {
  const fechas = x.movimientos.map(m => m.fecha).filter(Boolean).sort();
  return {
    prestado: suma(x.movimientos.filter(m => m.tipo === 'prestamo')),
    pagado: suma(x.movimientos.filter(m => m.tipo === 'pago')),
    pendiente: pendiente(x.movimientos),
    desde: fechas[0] ?? '',
    ultimo: fechas[fechas.length - 1] ?? '',
  };
}

/** QUIÉN y MOTIVO sin mayúsculas ni tildes: dos deudas del mismo lado no pueden coincidir (se confundirían). */
export const claveDeuda = (quien: string, motivo: string): string => `${norm(quien)}\u0000${norm(motivo)}`;

/** «2026-10» de una fecha; vacío si no la tiene. */
export const mesDe = (iso: string): string => (/^\d{4}-\d{2}/.test(iso) ? iso.slice(0, 7) : '');

/** Los meses con algún movimiento, del más reciente al más antiguo. */
export const mesesCon = (deudas: Deuda[]): string[] =>
  [...new Set(deudas.flatMap(x => x.movimientos.map(m => mesDe(m.fecha))).filter(Boolean))].sort().reverse();

/** Lo prestado y lo pagado de unos movimientos (p. ej. los de un mes). */
export const totalesDe = (movs: Movimiento[]): { prestado: number; pagado: number } => ({
  prestado: suma(movs.filter(m => m.tipo === 'prestamo')),
  pagado: suma(movs.filter(m => m.tipo === 'pago')),
});

/** Ordena por fecha (las que no tienen, al final) sin desordenar las del mismo día. */
export const porFecha = <T extends { fecha: string }>(xs: T[]): T[] =>
  xs.map((x, i) => ({ x, i })).sort((a, b) => (a.x.fecha || '9999').localeCompare(b.x.fecha || '9999') || a.i - b.i).map(({ x }) => x);

export function hoy(): string {
  const n = new Date();
  return new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate())).toISOString().slice(0, 10);
}

// ------------------------------------------------------------ cuentas

/**
 * Si el dinero de un movimiento de deuda entra en su cuenta o sale de ella: entra lo que me prestan y lo que me
 * devuelven; sale lo que pago y lo que presto.
 */
export const tipoEnCuenta = (lado: Lado, tipo: Tipo): TipoCuenta => ((lado === 'debo') === (tipo === 'prestamo') ? 'entrada' : 'salida');

/**
 * Un movimiento tal como se ve en una cuenta: propio (`propio`, su posición en la cuenta), de una deuda (`deuda`) o
 * un traspaso que llega de otra cuenta (`desde`: esa cuenta y la posición allí de la salida).
 */
export interface MovEnCuenta extends MovCuenta {
  propio: number | null;
  deuda: { x: Deuda; i: number } | null;
  desde: { c: Cuenta; i: number } | null;
  /** lo que alguien te pagó por un gasto (`MovCuenta.cobradoEn`): su cuenta, su posición y, si va en una suma, dentro de ella */
  cobro?: { c: Cuenta; i: number; j: number | null } | null;
}

/**
 * Todos los movimientos de una cuenta, por fecha: los propios (también los traspasos que salen de ella), los de las
 * deudas que pasan por ella y los traspasos que le llegan de las otras `cuentas`.
 */
export function movimientosCuenta(c: Cuenta, deudas: Deuda[], cuentas: Cuenta[] = []): MovEnCuenta[] {
  const propios = c.movimientos.map((m, i): MovEnCuenta => ({ ...m, propio: i, deuda: null, desde: null }));
  const deDeudas = deudas.flatMap(x => x.movimientos.flatMap((m, i): MovEnCuenta[] => (m.cuenta === c.id
    ? [{ fecha: m.fecha, concepto: m.concepto, tipo: tipoEnCuenta(x.lado, m.tipo), importe: m.importe, notas: m.notas, pendiente: false, propio: null, deuda: { x, i }, desde: null }]
    : [])));
  const traspasos = cuentas.flatMap(o => (o.id === c.id ? [] : o.movimientos.flatMap((m, i): MovEnCuenta[] => (m.traspaso === c.id
    ? [{ fecha: m.fecha, concepto: m.concepto, tipo: 'entrada', importe: m.importe, notas: m.notas, pendiente: m.pendiente, propio: null, deuda: null, desde: { c: o, i } }]
    : []))));
  // lo cobrado por gastos (de esta o de otra cuenta) que entró en esta: cuenta en el saldo aunque el gasto esté pendiente
  const cobros = cuentas.flatMap(o => o.movimientos.flatMap((m, i) => [{ x: m as MovDetalle, j: null as number | null }, ...(m.detalle ?? []).map((x, j) => ({ x, j }))]
    .filter(({ x }) => x.tipo === 'salida' && x.persona && x.cobrado !== undefined && x.cobradoEn === c.id)
    .map(({ x, j }): MovEnCuenta => ({ fecha: x.fecha, concepto: x.concepto, tipo: 'entrada', importe: x.cobrado!, notas: '', pendiente: false, persona: x.persona, propio: null, deuda: null, desde: null, cobro: { c: o, i, j } }))));
  return porFecha([...propios, ...deDeudas, ...traspasos, ...cobros]);
}

type ConTipo = { tipo: TipoCuenta; importe: number; pendiente?: boolean };
const sumaCuenta = (movs: ConTipo[]): number => round2(movs.reduce((s, m) => s + (m.tipo === 'salida' ? -m.importe : m.importe), 0));

/** Entradas menos salidas, sin lo pendiente. */
export const saldo = (movs: ConTipo[]): number => sumaCuenta(movs.filter(m => !m.pendiente));

/**
 * Junta movimientos pendientes en uno solo, ya en el saldo, con la suma (salida si sale más de lo que entra) y, dentro,
 * los que lo forman.
 */
export function juntar(movs: MovCuenta[], fecha: string, concepto: string, grupo = ''): MovCuenta {
  const total = sumaCuenta(movs);
  return {
    fecha, concepto, tipo: total < 0 ? 'salida' : 'entrada', importe: Math.abs(total), notas: '', pendiente: false, grupo,
    detalle: porFecha(movs.flatMap(m => m.detalle ?? [{ fecha: m.fecha, concepto: m.concepto, tipo: m.tipo, importe: m.importe, notas: m.notas, ...(m.persona ? { persona: m.persona } : {}), ...(m.persona && m.cobrado !== undefined ? { cobrado: m.cobrado } : {}), ...(m.persona && m.cobrado !== undefined && m.cobradoEn ? { cobradoEn: m.cobradoEn } : {}) }])),
  };
}

/** Solo lo pendiente (negativo si lo que va a salir es más que lo que va a entrar). */
export const pendienteCuenta = (movs: ConTipo[]): number => sumaCuenta(movs.filter(m => m.pendiente));

/** El saldo que quedará cuando se cobre (o pague) lo pendiente. */
export const previsto = (movs: ConTipo[]): number => sumaCuenta(movs);

/** El nombre de una cuenta sin mayúsculas ni tildes: dos cuentas no pueden llamarse igual (no se sabría cuál es cuál). */
export const claveCuenta = (nombre: string): string => norm(nombre.trim());

/** Para comparar nombres de personas: sin mayúsculas, tildes ni espacios de más. */
export const clavePersona = (nombre: string): string => norm(nombre.trim());

/** Los movimientos propios de todas las cuentas y lo que forma cada suma (donde puede ir una persona). */
export const movsConPersona = (cuentas: Cuenta[]): MovDetalle[] =>
  cuentas.flatMap(c => c.movimientos.flatMap((m): MovDetalle[] => [m, ...(m.detalle ?? [])])).filter(m => m.persona?.trim());

/** Las fichas y, detrás, una vacía por cada persona que sale en un movimiento y no tiene ficha. */
export function conTodas(fichas: FichaPersona[], cuentas: Cuenta[]): FichaPersona[] {
  const r = [...fichas];
  const vistas = new Set(fichas.map(p => clavePersona(p.nombre)));
  for (const m of movsConPersona(cuentas)) {
    const nombre = m.persona!.trim();
    if (vistas.has(clavePersona(nombre))) continue;
    vistas.add(clavePersona(nombre));
    r.push({ nombre, tipo: 'persona', notas: '', contacto: '' });
  }
  return r;
}

/** El tipo de la etiqueta que lleva ese nombre (sin ficha, persona: es lo que era todo antes de haber categorías). */
export const tipoFicha = (fichas: FichaPersona[], nombre: string): TipoFicha =>
  fichas.find(f => clavePersona(f.nombre) === clavePersona(nombre))?.tipo ?? 'persona';

/** Cambia el nombre de una persona en todos los movimientos que la nombran (también dentro de las sumas). */
export function renombrarPersona(cuentas: Cuenta[], antes: string, despues: string): Cuenta[] {
  const k = clavePersona(antes);
  const cambia = <T extends MovDetalle>(m: T): T => (m.persona && clavePersona(m.persona) === k ? { ...m, persona: despues } : m);
  // (lo que no cambia sigue siendo el mismo objeto)
  const cambiaMov = (m: MovCuenta): MovCuenta => {
    const n = cambia(m);
    return m.detalle?.some(x => cambia(x) !== x) ? { ...n, detalle: m.detalle.map(cambia) } : n;
  };
  return cuentas.map(c => {
    const movs = c.movimientos.map(cambiaMov);
    return movs.some((m, i) => m !== c.movimientos[i]) ? { ...c, movimientos: movs } : c;
  });
}
