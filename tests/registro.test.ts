// tests/registro.test.ts — node --experimental-strip-types tests/registro.test.ts
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
Object.assign(globalThis, { DOMParser, XMLSerializer });
const { abrir, guardar, cifras, nuevoId, pendiente, mesesCon, totalesDe, mesDe, movimientosCuenta, saldo, tipoEnCuenta, pendienteCuenta, previsto, juntar, conTodas, renombrarPersona, tipoFicha } = await import('../src/lib/registro.ts');
const { OdsDocument } = await import('../src/lib/ods.ts');
const i18n = await import('../src/lib/i18n.ts');
const { setIdioma } = i18n;
const { parseNum, numeroEditable } = await import('../src/lib/format.ts');
const { estimar, sumarMeses } = await import('../src/lib/estimacion.ts');
const { textoDatos, versionesDatos, fraseEstimacion } = await import('../src/lib/contexto.ts');
const { rangoMeses, porMes, devuelto, porPersona } = await import('../src/lib/estadisticas.ts');
const { textoCompartir } = await import('../src/lib/compartir.ts');
import type { Cuenta, Deuda, Lado, Movimiento } from '../src/lib/registro.ts';
// el test va en español (en Node el idioma del sistema podría ser otro)
setIdioma('es');

const out = process.argv[2] ?? 'tests/salida.ods';
const t0 = performance.now();
const mov = (fecha: string, tipo: 'prestamo' | 'pago', importe: number, concepto = '', cuenta = ''): Movimiento => ({ fecha, concepto, tipo, importe, notas: '', cuenta });
const deuda = (lado: Lado, quien: string, motivo: string, movimientos: Movimiento[]): Deuda => ({ id: nuevoId(), lado, quien, motivo, movimientos });
const reabrir = async (bytes: Uint8Array) => { writeFileSync(out, bytes); return abrir(readFileSync(out)); };

// la plantilla solo trae Ajustes
const { registro, datos } = await abrir(readFileSync('public/plantilla.ods'));
assert.equal(datos.deudas.length, 0);
assert.equal(datos.ajustes.copiaEmail, '');
assert.equal(datos.ajustes.idioma, '');

// varias deudas en cada lado: cada una, su hoja
datos.ajustes.copiaEmail = 'yo@correo.es';
datos.ajustes.idioma = 'en';
datos.deudas.push(
  deuda('debo', 'Banco', 'Hipoteca de la casa', [mov('2026-01-01', 'prestamo', 120000), mov('2026-02-01', 'pago', 650.5, 'Cuota de febrero'), mov('2026-03-01', 'pago', 650.5)]),
  deuda('debo', 'Mi hermana', 'Préstamo del coche', [mov('2026-05-10', 'prestamo', 3000), mov('2026-06-10', 'pago', 500)]),
  deuda('meDeben', 'Mi prima', 'Vacaciones en Lisboa', [mov('2026-08-01', 'prestamo', 420), mov('2026-09-01', 'pago', 420)]),
  // con caracteres que no valen en el nombre de una pestaña
  deuda('meDeben', 'Luis', 'Cena 10/10: [cumple]', [mov('2026-10-10', 'prestamo', 35.5)]),
);
const again = await reabrir(await guardar(registro, datos));
const doc = await OdsDocument.open(readFileSync(out));
assert.deepEqual(doc.sheetNames(), ['Ajustes', 'Debo · Banco · Hipoteca de la casa', 'Debo · Mi hermana · Préstamo del coche',
  'Me deben · Mi prima · Vacaciones en Lisboa', 'Me deben · Luis · Cena 10 10 cumple']);
// la ficha de arriba y los movimientos debajo, con la fórmula del pendiente y su resultado
const banco = doc.sheet('Debo · Banco · Hipoteca de la casa');
assert.deepEqual(banco.readRows(1, 1, 2, 4), [['QUIÉN', 'Banco'], ['MOTIVO', 'Hipoteca de la casa'], ['LADO', 'DEBO'], ['PENDIENTE', 118699]]);
assert.deepEqual(banco.readRows(6, 1, 6, 1)[0], ['FECHA', 'CONCEPTO', 'TIPO', 'IMPORTE', 'NOTAS', 'CUENTA']);
assert.equal(banco.read(8, 3), 'PAGO');
assert.equal(banco.read(8, 2), 'Cuota de febrero');
const xml = await (await JSZip.loadAsync(readFileSync(out))).file('content.xml')!.async('string');
assert.equal((xml.match(/table:formula="of:=SUMIF/g) ?? []).length, 4);
assert.ok(xml.includes('style:name="md-N-eur"'), 'las hojas nuevas llevan su formato');

// se lee igual que se escribió
assert.deepEqual(again.datos.deudas.map(d => [d.lado, d.quien, d.motivo, cifras(d).pendiente]), [
  ['debo', 'Banco', 'Hipoteca de la casa', 118699], ['debo', 'Mi hermana', 'Préstamo del coche', 2500],
  ['meDeben', 'Mi prima', 'Vacaciones en Lisboa', 0], ['meDeben', 'Luis', 'Cena 10/10: [cumple]', 35.5]]);
assert.deepEqual(again.datos.deudas[0].movimientos[1], mov('2026-02-01', 'pago', 650.5, 'Cuota de febrero'));
const c = cifras(again.datos.deudas[0]);
assert.deepEqual([c.prestado, c.pagado, c.desde, c.ultimo], [120000, 1301, '2026-01-01', '2026-03-01']);
assert.equal(again.datos.ajustes.copiaEmail, 'yo@correo.es');
assert.equal(again.datos.ajustes.idioma, 'en');

// renombrar una deuda renombra su pestaña; borrar otras borra sus hojas; quitar movimientos no deja restos;
// una hoja que no es de deudas no se toca
const ajena = await OdsDocument.open(readFileSync(out));
ajena.addSheet('Mis notas', 2).write(1, 1, 'no tocar');
const conAjena = await abrir(await ajena.toBytes());
const [b, , , l] = conAjena.datos.deudas;
b.motivo = 'Hipoteca del piso';
b.movimientos = b.movimientos.slice(0, 1);
conAjena.datos.deudas = [b, l];
const third = await reabrir(await guardar(conAjena.registro, conAjena.datos));
const doc3 = await OdsDocument.open(readFileSync(out));
assert.deepEqual(doc3.sheetNames(), ['Ajustes', 'Debo · Banco · Hipoteca del piso', 'Me deben · Luis · Cena 10 10 cumple', 'Mis notas']);
assert.equal(doc3.sheet('Mis notas').read(1, 1), 'no tocar');
assert.equal(third.datos.deudas[0].movimientos.length, 1);
assert.equal(doc3.sheet('Debo · Banco · Hipoteca del piso').read(8, 1), null);

// guardar dos veces seguidas con el mismo registro (el guardado automático) no duplica hojas; y si el nombre
// de la pestaña ya está cogido, lleva «(2)»
third.datos.deudas.push(deuda('debo', 'Banco', 'Hipoteca del piso', [mov('2026-10-01', 'prestamo', 1)]));
await guardar(third.registro, third.datos);
const doble = await OdsDocument.open(await guardar(third.registro, third.datos));
assert.deepEqual(doble.sheetNames(), ['Ajustes', 'Debo · Banco · Hipoteca del piso', 'Me deben · Luis · Cena 10 10 cumple', 'Mis notas', 'Debo · Banco · Hipoteca del piso (2)']);

// lo escrito a mano en Hojas de cálculo: fechas como texto, importes con coma, tipos en minúscula, pestaña renombrada
const mano = await OdsDocument.open(readFileSync(out));
mano.renameSheet('Debo · Banco · Hipoteca del piso', 'Hipoteca');
mano.sheet('Hipoteca').writeRows(8, 1, [['7/10/26', 'A mano', 'pagado', '12,50 €', null]]);
mano.sheet('Ajustes').writeRows(2, 1, [['Idioma', 'Inglés']]);
const leido = await abrir(await mano.toBytes());
assert.equal(leido.datos.deudas[0].quien, 'Banco');
assert.deepEqual(leido.datos.deudas[0].movimientos[1], mov('2026-10-07', 'pago', 12.5, 'A mano'));
assert.equal(pendiente(leido.datos.deudas[0].movimientos), 120000 - 12.5);
assert.equal(leido.datos.ajustes.idioma, 'en');
// y al guardar sin cambiar la deuda, la pestaña renombrada a mano se queda como está
const sinCambios = await OdsDocument.open(await guardar(leido.registro, leido.datos));
assert.ok(sinCambios.sheetNames().includes('Hipoteca'));

// formato antiguo (hojas Debo y Me deben con QUIÉN y MOTIVO en cada fila): se lee y al guardar pasa a una hoja por deuda
const viejo = await OdsDocument.open(readFileSync('public/plantilla.ods'));
viejo.addSheet('Debo', 7).writeRows(1, 1, [
  ['QUIÉN', 'MOTIVO', 'FECHA', 'CONCEPTO', 'TIPO', 'IMPORTE', 'NOTAS'],
  ['Banco', 'Casa', '2026-01-01', null, 'PRÉSTAMO', 1000, null],
  ['Hermana', 'Coche', '2026-02-01', null, 'PRÉSTAMO', 300, null],
  ['banco', 'CASA', '2026-03-01', 'Cuota', 'PAGO', 100, null],
]);
viejo.addSheet('Me deben', 7).writeRows(1, 1, [['QUIÉN', 'MOTIVO', 'FECHA', 'CONCEPTO', 'TIPO', 'IMPORTE', 'NOTAS'], ['Prima', 'Viaje', '2026-04-01', null, 'PRÉSTAMO', 50, null]]);
const migrado = await abrir(await viejo.toBytes());
assert.deepEqual(migrado.datos.deudas.map(d => [d.lado, d.quien, d.movimientos.length, cifras(d).pendiente]),
  [['debo', 'Banco', 2, 900], ['debo', 'Hermana', 1, 300], ['meDeben', 'Prima', 1, 50]]);
const nuevo = await OdsDocument.open(await guardar(migrado.registro, migrado.datos));
assert.deepEqual(nuevo.sheetNames(), ['Ajustes', 'Debo · Banco · Casa', 'Debo · Hermana · Coche', 'Me deben · Prima · Viaje']);

// cuentas: cada una, su hoja; los pagos y préstamos de las deudas pueden pasar por una (entra lo que me prestan o me
// devuelven; sale lo que pago o presto) y se copian en su hoja para que el saldo cuadre; al leer, esas copias se saltan
assert.deepEqual([tipoEnCuenta('debo', 'prestamo'), tipoEnCuenta('debo', 'pago'), tipoEnCuenta('meDeben', 'prestamo'), tipoEnCuenta('meDeben', 'pago')],
  ['entrada', 'salida', 'salida', 'entrada']);
{
  const { registro: r, datos: dd } = await abrir(readFileSync('public/plantilla.ods'));
  const santander: Cuenta = { id: nuevoId(), nombre: 'Santander', notas: '', movimientos: [{ fecha: '2026-01-01', concepto: 'Saldo inicial', tipo: 'entrada', importe: 1000, notas: '', pendiente: false }] };
  const bbva: Cuenta = { id: nuevoId(), nombre: 'BBVA', notas: 'Compartida con Luis', movimientos: [{ fecha: '2026-03-05', concepto: 'Súper', tipo: 'salida', importe: 50, notas: '', pendiente: false }] };
  dd.cuentas.push(santander, bbva);
  dd.deudas.push(
    deuda('debo', 'Banco', 'Casa', [mov('2026-01-01', 'prestamo', 5000, '', bbva.id), mov('2026-02-01', 'pago', 200, 'Cuota', bbva.id), mov('2026-03-01', 'pago', 200)]),
    deuda('meDeben', 'Prima', 'Viaje', [mov('2026-01-10', 'prestamo', 400, '', santander.id), mov('2026-02-10', 'pago', 300, '', santander.id)]),
  );
  assert.equal(saldo(movimientosCuenta(santander, dd.deudas)), 1000 - 400 + 300);
  assert.equal(saldo(movimientosCuenta(bbva, dd.deudas)), 5000 - 200 - 50);
  const cu = await reabrir(await guardar(r, dd));
  const dc = await OdsDocument.open(readFileSync(out));
  assert.deepEqual(dc.sheetNames(), ['Ajustes', 'Debo · Banco · Casa', 'Me deben · Prima · Viaje', 'Cuenta · Santander', 'Cuenta · BBVA']);
  const hb = dc.sheet('Cuenta · BBVA');
  assert.deepEqual(hb.readRows(1, 1, 2, 3), [['CUENTA', 'BBVA'], ['NOTAS', 'Compartida con Luis'], ['SALDO', 4750]]);
  assert.deepEqual(hb.readRows(5, 1, 6, 4).map(f => f.slice(1)), [
    ['CONCEPTO', 'TIPO', 'IMPORTE', 'NOTAS', 'DEUDA'],
    ['PRÉSTAMO', 'ENTRADA', 5000, null, 'Debo · Banco · Casa'],
    ['Cuota', 'SALIDA', 200, null, 'Debo · Banco · Casa'],
    ['Súper', 'SALIDA', 50, null, null],
  ]);
  assert.equal(dc.sheet('Debo · Banco · Casa').read(8, 6), 'BBVA');
  const xc = await (await JSZip.loadAsync(readFileSync(out))).file('content.xml')!.async('string');
  assert.equal(xc.split('table:formula="of:=SUMIF([.C6:').length - 1, 4, 'el saldo y lo previsto de cada cuenta son fórmulas');
  // se lee igual: las copias de las deudas no se duplican en la cuenta, y cada pago sabe su cuenta
  assert.deepEqual(cu.datos.cuentas.map(c => [c.nombre, c.notas, c.movimientos.length, saldo(movimientosCuenta(c, cu.datos.deudas))]),
    [['Santander', '', 1, 900], ['BBVA', 'Compartida con Luis', 1, 4750]]);
  const bbva2 = cu.datos.cuentas[1];
  assert.deepEqual(cu.datos.deudas[0].movimientos.map(m => m.cuenta), [bbva2.id, bbva2.id, '']);
  // guardar otra vez no duplica; renombrar la cuenta renombra su pestaña y lo escrito en las deudas
  bbva2.nombre = 'BBVA común';
  cu.datos.deudas[0].movimientos.pop();
  cu.datos.deudas[0].movimientos.pop();
  await guardar(cu.registro, cu.datos);
  const dc2 = await OdsDocument.open(await guardar(cu.registro, cu.datos));
  assert.deepEqual(dc2.sheetNames(), ['Ajustes', 'Debo · Banco · Casa', 'Me deben · Prima · Viaje', 'Cuenta · Santander', 'Cuenta · BBVA común']);
  assert.equal(dc2.sheet('Debo · Banco · Casa').read(7, 6), 'BBVA común');
  assert.equal(dc2.sheet('Cuenta · BBVA común').read(7, 2), 'Súper');
  assert.equal(dc2.sheet('Cuenta · BBVA común').read(8, 1), null, 'no quedan filas de más');
  // a mano: un nombre de cuenta que no existe crea la cuenta; «gasto» y un importe negativo son salidas
  dc2.sheet('Debo · Banco · Casa').write(7, 6, 'Caja');
  dc2.sheet('Cuenta · Santander').writeRows(10, 1, [['2026-04-01', 'Cajero', 'gasto', 20, null, null], ['2026-04-02', 'Comisión', null, -5, null, null]]);
  const am = await abrir(await dc2.toBytes());
  assert.deepEqual(am.datos.cuentas.map(c => c.nombre), ['Santander', 'BBVA común', 'Caja']);
  assert.equal(am.datos.deudas[0].movimientos[0].cuenta, am.datos.cuentas[2].id);
  assert.deepEqual(am.datos.cuentas[0].movimientos.slice(1).map(m => [m.tipo, m.importe]), [['salida', 20], ['salida', 5]]);
  // borrar una cuenta borra su hoja
  am.datos.cuentas = am.datos.cuentas.filter(c => c.nombre !== 'BBVA común');
  const dc3 = await OdsDocument.open(await guardar(am.registro, am.datos));
  assert.deepEqual(dc3.sheetNames(), ['Ajustes', 'Debo · Banco · Casa', 'Me deben · Prima · Viaje', 'Cuenta · Santander', 'Cuenta · Caja']);
  // pendientes (la tarjeta de crédito): no cuentan en el saldo, sí en lo previsto; en la hoja, TIPO «… PENDIENTE»
  const tarjeta: Cuenta = { id: nuevoId(), nombre: 'Tarjeta', notas: '', movimientos: [
    { fecha: '2026-05-01', concepto: 'Saldo inicial', tipo: 'entrada', importe: 100, notas: '', pendiente: false },
    { fecha: '2026-05-03', concepto: 'Coca-Cola', tipo: 'salida', importe: 2.5, notas: '', pendiente: true },
    { fecha: '2026-05-04', concepto: 'Cine', tipo: 'salida', importe: 9, notas: '', pendiente: true },
  ] };
  am.datos.cuentas.push(tarjeta);
  const mt = movimientosCuenta(tarjeta, am.datos.deudas);
  assert.deepEqual([saldo(mt), pendienteCuenta(mt), previsto(mt)], [100, -11.5, 88.5]);
  const dt = await OdsDocument.open(await guardar(am.registro, am.datos));
  const ht = dt.sheet('Cuenta · Tarjeta');
  assert.deepEqual(ht.readRows(3, 1, 2, 2), [['SALDO', 100], ['PREVISTO', 88.5]]);
  assert.equal(ht.read(7, 3), 'SALIDA PENDIENTE');
  // a mano: «pendiente» a secas es una salida pendiente; «entrada pendiente», una entrada
  ht.writeRows(9, 1, [['2026-05-05', 'Bizum', 'entrada pendiente', 20, null, null], ['2026-05-06', 'Bar', 'Pendiente', 4, null, null]]);
  const lt = (await abrir(await dt.toBytes())).datos.cuentas.find(c => c.nombre === 'Tarjeta')!;
  assert.deepEqual(lt.movimientos.map(m => [m.concepto, m.tipo, m.pendiente]), [
    ['Saldo inicial', 'entrada', false], ['Coca-Cola', 'salida', true], ['Cine', 'salida', true], ['Bizum', 'entrada', true], ['Bar', 'salida', true]]);
  assert.equal(previsto(lt.movimientos), 100 - 2.5 - 9 + 20 - 4);
  assert.ok(textoDatos(am.datos, '2026-05-01').replace(/\s/g, ' ').includes('- Tarjeta: saldo 100,00 €; pendiente -11,50 € (todavía no está en el saldo; cuando se cobre, quedará 88,50 €)'));
  // pasar todo lo pendiente de una vez: un solo movimiento con la suma y, dentro, lo que la forma; en la hoja, el
  // detalle va debajo con TIPO «DETALLE …», que no cuenta en el saldo
  const lo = (await abrir(await dt.toBytes()));
  const tj = lo.datos.cuentas.find(c => c.nombre === 'Tarjeta')!;
  const [inicial, ...pend] = tj.movimientos;
  const suma = juntar(pend, '2026-05-31', 'Cargo de la tarjeta');
  assert.deepEqual([suma.tipo, suma.importe, suma.pendiente, suma.detalle!.length], ['entrada', 4.5, false, 4]);
  assert.equal(juntar(pend.slice(0, 2), '2026-05-31', 'X').tipo, 'salida');
  tj.movimientos = [inicial, suma, { fecha: '2026-06-01', concepto: 'Pan', tipo: 'salida', importe: 1, notas: '', pendiente: false }];
  const dj = await OdsDocument.open(await guardar(lo.registro, lo.datos));
  const hj = dj.sheet('Cuenta · Tarjeta');
  assert.deepEqual(hj.readRows(3, 1, 2, 2), [['SALDO', 103.5], ['PREVISTO', 103.5]]);
  assert.deepEqual(hj.readRows(7, 2, 3, 6).map(f => f.slice(0, 2)), [
    ['Cargo de la tarjeta', 'ENTRADA'], ['Coca-Cola', 'DETALLE SALIDA'], ['Cine', 'DETALLE SALIDA'], ['Bizum', 'DETALLE ENTRADA'],
    ['Bar', 'DETALLE SALIDA'], ['Pan', 'SALIDA']]);
  assert.equal(hj.read(13, 1), null, 'no quedan filas de antes');
  const lj = (await abrir(await dj.toBytes())).datos.cuentas.find(c => c.nombre === 'Tarjeta')!;
  assert.deepEqual(lj.movimientos.map(m => [m.concepto, m.detalle?.length ?? 0]), [['Saldo inicial', 0], ['Cargo de la tarjeta', 4], ['Pan', 0]]);
  assert.deepEqual(lj.movimientos[1].detalle![3], { fecha: '2026-05-06', concepto: 'Bar', tipo: 'salida', importe: 4, notas: '' });
  assert.equal(saldo(lj.movimientos), 103.5);
  // varios cargos pendientes (una tarjeta, otra): cada pendiente dice el suyo en la columna CARGO, y la suma lo conserva
  lj.movimientos.push(
    { fecha: '2026-06-02', concepto: 'Gasolina', tipo: 'salida', importe: 40, notas: '', pendiente: true, grupo: 'Visa' },
    { fecha: '2026-06-03', concepto: 'Libro', tipo: 'salida', importe: 15, notas: '', pendiente: true, grupo: 'Mastercard' },
    { fecha: '2026-06-04', concepto: 'Cena', tipo: 'salida', importe: 25, notas: '', pendiente: true, grupo: 'Visa' },
  );
  const visa = juntar(lj.movimientos.filter(m => m.grupo === 'Visa'), '2026-06-30', 'Visa', 'Visa');
  assert.deepEqual([visa.importe, visa.tipo, visa.grupo], [65, 'salida', 'Visa']);
  const lr = await abrir(await dj.toBytes());
  const tr = lr.datos.cuentas.find(c => c.nombre === 'Tarjeta')!;
  tr.movimientos = [...lj.movimientos.filter(m => m.grupo !== 'Visa'), visa];
  const dg = await OdsDocument.open(await guardar(lr.registro, lr.datos));
  const hg = dg.sheet('Cuenta · Tarjeta');
  assert.equal(hg.read(5, 7), 'CARGO');
  const lg = (await abrir(await dg.toBytes())).datos.cuentas.find(c => c.nombre === 'Tarjeta')!;
  assert.deepEqual(lg.movimientos.map(m => [m.concepto, m.pendiente, m.grupo, m.detalle?.length ?? 0]), [
    ['Saldo inicial', false, '', 0], ['Cargo de la tarjeta', false, '', 4], ['Pan', false, '', 0], ['Libro', true, 'Mastercard', 0], ['Visa', false, 'Visa', 2]]);
  assert.deepEqual([saldo(lg.movimientos), pendienteCuenta(lg.movimientos)], [103.5 - 65, -15]);
  // la IA ve las cuentas
  assert.ok(textoDatos(am.datos, '2026-05-01').includes('- Santander: saldo'), textoDatos(am.datos, '2026-05-01'));
}

// traspasos entre cuentas: una salida de la de origen que dice a cuál va (TRASPASO); en la de destino sale como
// entrada, copiada en su hoja (para que su saldo cuadre) y saltada al leer
{
  const { registro: r, datos: dd } = await abrir(readFileSync('public/plantilla.ods'));
  const a: Cuenta = { id: nuevoId(), nombre: 'Santander', notas: '', movimientos: [{ fecha: '2026-01-01', concepto: 'Nómina', tipo: 'entrada', importe: 1000, notas: '', pendiente: false }] };
  const b: Cuenta = { id: nuevoId(), nombre: 'BBVA', notas: '', movimientos: [] };
  a.movimientos.push({ fecha: '2026-01-05', concepto: 'Para el alquiler', tipo: 'salida', importe: 300, notas: '', pendiente: false, traspaso: b.id });
  dd.cuentas.push(a, b);
  const mb = movimientosCuenta(b, dd.deudas, dd.cuentas);
  assert.deepEqual(mb.map(m => [m.tipo, m.importe, m.desde?.c.nombre]), [['entrada', 300, 'Santander']]);
  assert.deepEqual([saldo(movimientosCuenta(a, dd.deudas, dd.cuentas)), saldo(mb)], [700, 300]);
  const dt = await OdsDocument.open(await guardar(r, dd));
  assert.deepEqual(dt.sheet('Cuenta · Santander').readRows(5, 1, 8, 3).map(f => [f[2], f[7]]), [['TIPO', 'TRASPASO'], ['ENTRADA', null], ['SALIDA', 'BBVA']]);
  assert.deepEqual(dt.sheet('Cuenta · BBVA').readRows(6, 1, 8, 1)[0].slice(1), ['Para el alquiler', 'ENTRADA', 300, null, null, null, 'Santander']);
  assert.equal(dt.sheet('Cuenta · BBVA').read(3, 2), 300, 'la copia cuenta en la fórmula del saldo');
  // al leer: el traspaso vuelve a la de origen y la copia no se duplica; guardar otra vez deja lo mismo
  const lt = await abrir(await dt.toBytes());
  const [la, lb] = lt.datos.cuentas;
  assert.equal(la.movimientos[1].traspaso, lb.id);
  assert.equal(lb.movimientos.length, 0);
  assert.equal(saldo(movimientosCuenta(lb, lt.datos.deudas, lt.datos.cuentas)), 300);
  const dt2 = await OdsDocument.open(await guardar(lt.registro, lt.datos));
  assert.equal(dt2.sheet('Cuenta · BBVA').read(7, 1), null, 'no se duplica');
  // a mano: una entrada con TRASPASO sin su salida en la otra cuenta se le pone allí (y si esa cuenta no existe, se crea)
  dt2.sheet('Cuenta · BBVA').writeRows(7, 1, [['2026-02-01', 'Devolución', 'ENTRADA', 50, null, null, null, 'Santander'], ['2026-02-02', 'Hucha', 'ENTRADA', 20, null, null, null, 'Caja']]);
  const lm = await abrir(await dt2.toBytes());
  assert.deepEqual(lm.datos.cuentas.map(c => [c.nombre, saldo(movimientosCuenta(c, lm.datos.deudas, lm.datos.cuentas))]), [['Santander', 650], ['BBVA', 370], ['Caja', -20]]);
  assert.deepEqual(lm.datos.cuentas[0].movimientos.map(m => [m.concepto, m.tipo, m.traspaso ? 1 : 0]), [['Nómina', 'entrada', 0], ['Para el alquiler', 'salida', 1], ['Devolución', 'salida', 1]]);
}

// un traspaso pendiente: llega pendiente a la otra cuenta (cuenta en lo previsto de las dos, no en el saldo)
{
  const { registro: r, datos: dd } = await abrir(readFileSync('public/plantilla.ods'));
  const a: Cuenta = { id: nuevoId(), nombre: 'Santander', notas: '', movimientos: [{ fecha: '2026-01-01', concepto: 'Nómina', tipo: 'entrada', importe: 1000, notas: '', pendiente: false }] };
  const b: Cuenta = { id: nuevoId(), nombre: 'BBVA', notas: '', movimientos: [] };
  a.movimientos.push({ fecha: '2026-01-30', concepto: 'Ahorro', tipo: 'salida', importe: 200, notas: '', pendiente: true, grupo: 'Fin de mes', traspaso: b.id });
  dd.cuentas.push(a, b);
  const cifrasDe = (d: typeof dd) => d.cuentas.map(c => {
    const ms = movimientosCuenta(c, d.deudas, d.cuentas);
    return [saldo(ms), pendienteCuenta(ms), previsto(ms)];
  });
  assert.deepEqual(cifrasDe(dd), [[1000, -200, 800], [0, 200, 200]]);
  const dt = await OdsDocument.open(await guardar(r, dd));
  assert.deepEqual(dt.sheet('Cuenta · Santander').readRows(7, 1, 8, 1)[0].slice(2), ['SALIDA PENDIENTE', 200, null, null, 'Fin de mes', 'BBVA']);
  assert.deepEqual(dt.sheet('Cuenta · BBVA').readRows(6, 1, 8, 1)[0].slice(2), ['ENTRADA PENDIENTE', 200, null, null, null, 'Santander']);
  assert.deepEqual([dt.sheet('Cuenta · BBVA').read(3, 2), dt.sheet('Cuenta · BBVA').read(4, 2)], [0, 200]);
  // ida y vuelta sin duplicar, y la copia escrita a mano sin su salida se pone en la de origen, pendiente
  const lt = await abrir(await dt.toBytes());
  assert.deepEqual(cifrasDe(lt.datos), [[1000, -200, 800], [0, 200, 200]]);
  assert.equal(lt.datos.cuentas[1].movimientos.length, 0);
  assert.equal(lt.datos.cuentas[0].movimientos[1].traspaso, lt.datos.cuentas[1].id);
  const dt2 = await OdsDocument.open(await guardar(lt.registro, lt.datos));
  dt2.sheet('Cuenta · BBVA').writeRows(7, 1, [['2026-02-01', 'Más ahorro', 'ENTRADA PENDIENTE', 50, null, null, null, 'Santander']]);
  const lm = await abrir(await dt2.toBytes());
  assert.deepEqual(cifrasDe(lm.datos), [[1000, -250, 750], [0, 250, 250]]);
  assert.deepEqual(lm.datos.cuentas[0].movimientos.map(m => [m.concepto, m.pendiente, m.traspaso ? 1 : 0]), [['Nómina', false, 0], ['Ahorro', true, 1], ['Más ahorro', true, 1]]);
}

// lo que paga otra persona: un gasto con PERSONA (y COBRADO cuando te lo paga) y la entrada «de parte de» en otra cuenta
{
  const { registro: r, datos: dd } = await abrir(readFileSync('public/plantilla.ods'));
  const visa: Cuenta = { id: nuevoId(), nombre: 'Santander', notas: '', movimientos: [
    { fecha: '2026-03-02', concepto: 'Cena', tipo: 'salida', importe: 15.3, notas: '', pendiente: true, grupo: 'Visa', persona: 'Chico', cobrado: 20 },
    { fecha: '2026-03-10', concepto: 'Regalo', tipo: 'salida', importe: 30, notas: '', pendiente: true, grupo: 'Visa', persona: 'chico' },
    { fecha: '2026-03-12', concepto: 'Mío', tipo: 'salida', importe: 5, notas: '', pendiente: true, grupo: 'Visa' },
  ] };
  const revolut: Cuenta = { id: nuevoId(), nombre: 'Revolut', notas: '', movimientos: [
    { fecha: '2026-03-05', concepto: 'Cena', tipo: 'entrada', importe: 20, notas: '', pendiente: false, persona: 'Chico' },
    { fecha: '2026-04-01', concepto: 'Extra', tipo: 'entrada', importe: 50, notas: '', pendiente: false, persona: 'Chico' },
  ] };
  dd.cuentas.push(visa, revolut);
  const esperado = [{ nombre: 'Chico', gastado: 45.3, cobrado: 70, diferencia: 24.7, porCobrar: 30, meses: [
    { mes: '2026-04', gastado: 0, cobrado: 50, diferencia: 50 }, { mes: '2026-03', gastado: 45.3, cobrado: 20, diferencia: -25.3 },
  ] }];
  assert.deepEqual(porPersona(dd.cuentas), esperado);
  // al juntar el cargo, el detalle conserva quién paga y lo cobrado
  visa.movimientos = [juntar(visa.movimientos, '2026-03-31', 'Visa', 'Visa')];
  assert.deepEqual(porPersona(dd.cuentas), esperado);
  const dt = await OdsDocument.open(await guardar(r, dd));
  assert.deepEqual(dt.sheet('Cuenta · Santander').readRows(5, 9, 2, 3), [['ETIQUETA', 'COBRADO'], [null, null], ['Chico', 20]]);
  const lt = await abrir(await dt.toBytes());
  assert.deepEqual(porPersona(lt.datos.cuentas), esperado);
  assert.deepEqual(lt.datos.cuentas[0].movimientos[0].detalle!.map(x => [x.concepto, x.persona, x.cobrado]), [['Cena', 'Chico', 20], ['Regalo', 'chico', undefined], ['Mío', undefined, undefined]]);
}

// lo apuntado como ya pagado en el gasto («Ya te ha pagado», sin entrada en ninguna cuenta) también cuenta, en el mes
// del gasto; con entrada del mismo importe («Me lo ha pagado»), solo la entrada, en su mes
{
  const c: Cuenta = { id: nuevoId(), nombre: 'Visa', notas: '', movimientos: [
    { fecha: '2026-05-03', concepto: 'Súper', tipo: 'salida', importe: 20.5, notas: '', pendiente: false, persona: 'Jairo', cobrado: 25 },
    { fecha: '2026-05-20', concepto: 'Luz', tipo: 'salida', importe: 30, notas: '', pendiente: false, persona: 'Jairo', cobrado: 30 },
    { fecha: '2026-06-02', concepto: 'Luz', tipo: 'entrada', importe: 30, notas: '', pendiente: false, persona: 'jairo' },
    { fecha: '2026-06-03', concepto: 'Otro', tipo: 'entrada', importe: 30, notas: '', pendiente: false, persona: 'Jairo' },
  ] };
  assert.deepEqual(porPersona([c]), [{ nombre: 'Jairo', gastado: 50.5, cobrado: 85, diferencia: 34.5, porCobrar: 0, meses: [
    { mes: '2026-06', gastado: 0, cobrado: 60, diferencia: 60 }, { mes: '2026-05', gastado: 50.5, cobrado: 25, diferencia: -25.5 },
  ] }]);
}

// lo cobrado por un gasto, con la cuenta a la que entró: es el mismo movimiento; esa cuenta lo ve como entrada (saldo)
{
  const { registro: r, datos: dd } = await abrir(readFileSync('public/plantilla.ods'));
  const revolut: Cuenta = { id: nuevoId(), nombre: 'Revolut', notas: '', movimientos: [] };
  const visa: Cuenta = { id: nuevoId(), nombre: 'Visa', notas: '', movimientos: [
    { fecha: '2026-05-03', concepto: 'Súper', tipo: 'salida', importe: 20.5, notas: '', pendiente: true, grupo: 'Visa', persona: 'Jairo', cobrado: 25, cobradoEn: revolut.id },
    juntar([{ fecha: '2026-05-04', concepto: 'Cine', tipo: 'salida', importe: 8, notas: '', pendiente: true, persona: 'Jairo', cobrado: 10, cobradoEn: revolut.id }], '2026-05-31', 'Cargo'),
  ] };
  dd.cuentas.push(revolut, visa);
  const enRevolut = movimientosCuenta(revolut, [], dd.cuentas);
  assert.deepEqual(enRevolut.map(m => [m.concepto, m.tipo, m.importe, m.persona, m.cobro?.c.nombre, m.cobro?.j]), [['Súper', 'entrada', 25, 'Jairo', 'Visa', null], ['Cine', 'entrada', 10, 'Jairo', 'Visa', 0]]);
  assert.equal(saldo(enRevolut), 35);
  // en Visa el gasto sigue pendiente y su saldo no cambia
  assert.equal(saldo(movimientosCuenta(visa, [], dd.cuentas)), -8);
  // y en Personas no cuenta doble
  assert.equal(porPersona(dd.cuentas)[0].cobrado, 35);
  const dt = await OdsDocument.open(await guardar(r, dd));
  assert.deepEqual(dt.sheet('Cuenta · Revolut').readRows(6, 1, 11, 2).map(x => [x[2], x[3], x[8], x[9], x[10]]), [['ENTRADA', 25, 'Jairo', null, 'Visa'], ['ENTRADA', 10, 'Jairo', null, 'Visa']]);
  assert.deepEqual(dt.sheet('Cuenta · Visa').readRows(6, 9, 3, 3), [['Jairo', 25, 'Revolut'], [null, null, null], ['Jairo', 10, 'Revolut']]);
  const lt = await abrir(await dt.toBytes());
  const [lr, lv] = lt.datos.cuentas;
  assert.equal(lr.movimientos.length, 0);
  assert.equal(lv.movimientos[0].cobradoEn, lr.id);
  assert.equal(lv.movimientos[1].detalle![0].cobradoEn, lr.id);
  assert.equal(saldo(movimientosCuenta(lr, [], lt.datos.cuentas)), 35);
  // una entrada con COBRADO EN sin su gasto (escrita a mano) se queda como entrada normal
  const sh = dt.sheet('Cuenta · Revolut');
  sh.writeRows(8, 1, [[null, 'Bizum', 'ENTRADA', 7, null, null, null, null, 'Ana', null, 'Visa']]);
  const lm = await abrir(await dt.toBytes());
  assert.deepEqual(lm.datos.cuentas[0].movimientos.map(m => [m.concepto, m.importe, m.persona]), [['Bizum', 7, 'Ana']]);
}

// las etiquetas: hoja Etiquetas; las que solo salen en movimientos también tienen ficha (persona); cambiar el nombre
{
  const { registro: r, datos: dd } = await abrir(readFileSync('public/plantilla.ods'));
  assert.deepEqual(dd.personas, []);
  dd.cuentas.push({ id: nuevoId(), nombre: 'Visa', notas: '', movimientos: [
    { fecha: '2026-03-02', concepto: 'Cena', tipo: 'salida', importe: 15.3, notas: '', pendiente: false, persona: 'jairo' },
    juntar([{ fecha: '2026-03-03', concepto: 'Cine', tipo: 'salida', importe: 8, notas: '', pendiente: true, persona: 'Jairo' }], '2026-03-31', 'Visa'),
    { fecha: '2026-03-04', concepto: 'Pan', tipo: 'salida', importe: 2, notas: '', pendiente: false, persona: 'Ana' },
  ] });
  dd.cuentas[0].movimientos.push({ fecha: '2026-03-05', concepto: 'Luz', tipo: 'salida', importe: 40, notas: '', pendiente: false, persona: 'Casa' });
  dd.personas = [{ nombre: 'Jairo', tipo: 'persona', notas: 'Compañero de piso', contacto: '600 000 000' }, { nombre: 'Casa', tipo: 'categoria', notas: 'Luz y agua', contacto: '' }];
  assert.deepEqual(conTodas(dd.personas, dd.cuentas).map(p => [p.nombre, p.tipo]), [['Jairo', 'persona'], ['Casa', 'categoria'], ['Ana', 'persona']]);
  assert.equal(tipoFicha(dd.personas, 'casa'), 'categoria');
  assert.equal(tipoFicha(dd.personas, 'Nadie'), 'persona');
  const dt = await OdsDocument.open(await guardar(r, dd));
  assert.deepEqual(dt.sheet('Etiquetas').readRows(1, 1, 4, 4), [['ETIQUETA', 'TIPO', 'DESCRIPCIÓN', 'CONTACTO'], ['Jairo', 'PERSONA', 'Compañero de piso', '600 000 000'], ['Casa', 'CATEGORÍA', 'Luz y agua', null], ['Ana', 'PERSONA', null, null]]);
  const lt = await abrir(await dt.toBytes());
  assert.deepEqual(lt.datos.personas, [{ nombre: 'Jairo', tipo: 'persona', notas: 'Compañero de piso', contacto: '600 000 000' }, { nombre: 'Casa', tipo: 'categoria', notas: 'Luz y agua', contacto: '' }, { nombre: 'Ana', tipo: 'persona', notas: '', contacto: '' }]);
  lt.datos.cuentas[0].movimientos = lt.datos.cuentas[0].movimientos.filter(m => m.persona !== 'Casa');
  // renombrar: también dentro de las sumas, sin tocar a los demás
  const ren = renombrarPersona(lt.datos.cuentas, 'JAIRO', 'Jairo García');
  assert.deepEqual(ren[0].movimientos.map(m => [m.persona, m.detalle?.[0].persona]), [['Jairo García', undefined], ['Ana', undefined], [undefined, 'Jairo García']]);
  assert.equal(ren[0].movimientos[1], lt.datos.cuentas[0].movimientos[1]);
  // al quitar una ficha y guardar, la hoja no se queda con filas de antes
  lt.datos.personas = [{ nombre: 'Ana', tipo: 'persona', notas: '', contacto: '' }];
  lt.datos.cuentas = [];
  const dt2 = await OdsDocument.open(await guardar(lt.registro, lt.datos));
  assert.deepEqual(dt2.sheet('Etiquetas').readRows(2, 1, 1, 3), [['Ana'], [null], [null]]);
}

// la hoja Personas de antes (PERSONA  DESCRIPCIÓN  CONTACTO): se lee como personas y al guardar pasa a ser Etiquetas
{
  const doc = await OdsDocument.open(readFileSync('public/plantilla.ods'));
  const sp = doc.addSheet('Personas', 3);
  sp.writeRows(1, 1, [['PERSONA', 'DESCRIPCIÓN', 'CONTACTO'], ['Jairo', 'Compañero de piso', '600'], ['Ana', null, null]]);
  const { registro: r, datos: dd } = await abrir(await doc.toBytes());
  assert.deepEqual(dd.personas, [{ nombre: 'Jairo', tipo: 'persona', notas: 'Compañero de piso', contacto: '600' }, { nombre: 'Ana', tipo: 'persona', notas: '', contacto: '' }]);
  dd.personas[1] = { ...dd.personas[1], tipo: 'categoria' };
  const dt = await OdsDocument.open(await guardar(r, dd));
  assert.ok(!dt.sheetNames().includes('Personas'));
  assert.deepEqual(dt.sheet('Etiquetas').readRows(1, 1, 4, 3), [['ETIQUETA', 'TIPO', 'DESCRIPCIÓN', 'CONTACTO'], ['Jairo', 'PERSONA', 'Compañero de piso', '600'], ['Ana', 'CATEGORÍA', null, null]]);
  // escrita a mano: «gastos» también es una categoría
  dt.sheet('Etiquetas').write(3, 2, 'gastos');
  assert.deepEqual((await abrir(await dt.toBytes())).datos.personas.map(p => p.tipo), ['persona', 'categoria']);
}

// estimación de cuándo queda saldada: al ritmo medio de los pagos desde el primero hasta hoy
assert.equal(sumarMeses('2026-11', 3), '2027-02');
const hipoteca = deuda('debo', 'Banco', 'Casa', [mov('2026-01-01', 'prestamo', 12000), mov('2026-02-01', 'pago', 500), mov('2026-03-01', 'pago', 500)]);
const e = estimar(hipoteca, '2026-04-01');
assert.equal(e.tipo, 'estimada');
if (e.tipo === 'estimada') {
  // 1000 € en 59 días (1,94 meses) → 515,89 €/mes; quedan 11000 € → 22 meses → febrero de 2028
  assert.deepEqual([e.ritmo, e.meses, e.mes, e.pagos, e.desde], [515.89, 22, '2028-02', 2, '2026-02-01']);
  assert.deepEqual(e.masRapido, { ritmo: 644.86, meses: 18, mes: '2027-10' });
}
assert.equal(fraseEstimacion(e).replace(/\s/g, ' '), 'Al ritmo de 515,89 € al mes, quedaría saldada hacia febrero de 2028 (dentro de 1 año y 10 meses).');
// un solo pago de hoy: cuenta como un mes
const e1 = estimar(deuda('meDeben', 'Ana', '', [mov('2026-04-01', 'prestamo', 300), mov('2026-04-01', 'pago', 100)]), '2026-04-01');
assert.ok(e1.tipo === 'estimada' && e1.ritmo === 100 && e1.meses === 2 && e1.mes === '2026-06');
assert.equal(estimar(deuda('debo', 'X', '', [mov('2026-01-01', 'prestamo', 50)]), '2026-04-01').tipo, 'sin-pagos');
assert.equal(estimar(deuda('debo', 'X', '', [mov('2026-01-01', 'prestamo', 50), mov('2026-02-01', 'pago', 50)]), '2026-04-01').tipo, 'saldada');
assert.equal(estimar(deuda('debo', 'X', '', [mov('2026-01-01', 'prestamo', 50), mov('2026-02-01', 'pago', 60)]), '2026-04-01').tipo, 'de-mas');
// pagos minúsculos: no da una fecha absurda
const lenta = estimar(deuda('debo', 'X', '', [mov('2020-01-01', 'prestamo', 1e6), mov('2020-01-02', 'pago', 1)]), '2026-04-01');
assert.ok(lenta.tipo === 'estimada' && lenta.meses === 1200);

// los datos para la IA: cifras, estimación, movimientos y totales; recortados si son muchos
const paraIA = textoDatos({ deudas: [hipoteca], cuentas: [], personas: [], ajustes: datos.ajustes }, '2026-04-01').replace(/\s+/g, ' ');
assert.ok(paraIA.includes('Banco · Casa: prestado 12.000,00 €, devuelto 1000,00 €, pendiente 11.000,00 €.'), paraIA);
assert.ok(paraIA.includes('Estimación: Al ritmo de 515,89 €'));
assert.ok(paraIA.includes('01/02/2026 pago 500,00 €'));
assert.ok(paraIA.includes('TOTALES: debo 11.000,00 €; me deben 0,00 €'));
const muchas = { deudas: Array.from({ length: 40 }, (_, i) => deuda('debo', `Persona ${i}`, 'Algo', Array.from({ length: 30 }, (_, j) => mov(`2026-01-${String(j % 28 + 1).padStart(2, '0')}`, j ? 'pago' : 'prestamo', 100)))), cuentas: [], personas: [], ajustes: datos.ajustes };
const versiones = versionesDatos(muchas, '2026-04-01');
assert.ok(versiones.every(v => v.length <= 9000) || versiones.length === 1);
assert.ok(versiones[versiones.length - 1].includes('Persona 39'), 'aunque se recorte, salen todas las deudas');

// filtro por mes: meses con movimientos (de más reciente a más antiguo) y lo de cada uno
assert.equal(mesDe('2026-10-23'), '2026-10');
assert.equal(mesDe(''), '');
assert.deepEqual(mesesCon(again.datos.deudas), ['2026-10', '2026-09', '2026-08', '2026-06', '2026-05', '2026-03', '2026-02', '2026-01']);
assert.deepEqual(totalesDe(again.datos.deudas[0].movimientos.filter(m => mesDe(m.fecha) === '2026-02')), { prestado: 0, pagado: 650.5 });

// estadísticas: meses seguidos (también los vacíos), lo de cada mes y lo pendiente al acabarlo
const est = [hipoteca, deuda('meDeben', 'Ana', 'Viaje', [mov('2026-02-10', 'prestamo', 300), mov('2026-04-05', 'pago', 100), mov('', 'pago', 50)])];
assert.deepEqual(rangoMeses(est, '2026-05'), ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05']);
assert.deepEqual(rangoMeses(est, '2026-05', 2), ['2026-04', '2026-05']);
assert.deepEqual(rangoMeses([], '2026-05'), []);
const pm = porMes(est, rangoMeses(est, '2026-05'));
assert.deepEqual(pm.map(m => m.debo.pagado), [0, 500, 500, 0, 0]);
assert.deepEqual(pm.map(m => m.pendiente.debo), [12000, 11500, 11000, 11000, 11000]);
assert.deepEqual(pm.map(m => m.pendiente.meDeben), [0, 300, 300, 200, 200], 'el pago sin fecha no cuenta en la evolución');
assert.deepEqual(devuelto(est, 'debo'), { prestado: 12000, pagado: 1000, parte: 1000 / 12000 });
assert.equal(devuelto(est, 'meDeben').pagado, 150);
assert.equal(devuelto([], 'debo').parte, 0);

// importes escritos en cada idioma
assert.deepEqual(['12,5', '1.000', '1.234,56', '1234.56', '650,50 €', 'x'].map(parseNum), [12.5, 1000, 1234.56, 1234.56, 650.5, null]);
assert.equal(numeroEditable(650.5), '650,5');
setIdioma('en');
assert.equal(i18n.t.tabs.debo[0], 'I owe'); // `i18n.t`: desestructurado no vería el cambio
assert.deepEqual(['12.5', '1,000', '1,234.56', '1.234,56', '12,5'].map(parseNum), [12.5, 1000, 1234.56, 1234.56, 12.5]);
assert.equal(numeroEditable(650.5), '650.5');
assert.equal(numeroEditable(0, true), '0.00');
setIdioma('es');

// compartir cómo va una deuda: cifras y desglose en orden de fecha, con lo que quedaba; las notas, si se piden
{
  const x = deuda('meDeben', 'Mi prima', 'Vacaciones', [
    { ...mov('2026-06-10', 'pago', 150, 'Bizum'), notas: 'Me lo dio en mano' },
    mov('2026-05-01', 'prestamo', 500, 'Vuelos'),
    mov('2026-07-10', 'pago', 150),
  ]);
  // los importes llevan espacios duros
  const duros = (s: string) => s.replace(/[  ]/g, ' ');
  const texto = duros(textoCompartir(x, '2026-08-01', { notas: true }));
  assert.ok(texto.startsWith('*Vacaciones · Mi prima*\nCómo va a 01/08/2026\n\nPrestado: 500,00 €\nDevuelto: 300,00 € (60 %)\n*Queda por devolver: 200,00 €*\n\n*Desglose*\n'), texto);
  assert.ok(!texto.includes('Al ritmo'), 'sin la estimación');
  assert.deepEqual(texto.split('*Desglose*\n')[1].split('\n'), [
    '• 01/05/2026 — Préstamo · Vuelos: +500,00 € (quedaban 500,00 €)',
    '• 10/06/2026 — Devolución · Bizum: −150,00 € (quedaban 350,00 €)',
    '   Nota: Me lo dio en mano',
    '• 10/07/2026 — Devolución: −150,00 € (quedaban 200,00 €)',
  ]);
  const corto = textoCompartir(x, '2026-08-01', { notas: false });
  assert.ok(!corto.includes('Nota:'), corto);
  setIdioma('en');
  assert.ok(duros(textoCompartir(x, '2026-08-01', { notas: false })).includes('Repayment · Bizum: −€150.00 (€350.00 left)'));
  setIdioma('es');
}

console.log(`ok · ${Math.round(performance.now() - t0)} ms · ${out}`);
