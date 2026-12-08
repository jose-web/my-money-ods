# Mi dinero (web)

Archivo de seguimiento para Claude. Léelo al empezar y **actualízalo al terminar** cualquier cambio que altere el
estado, las convenciones o la lista de pendientes.

## Qué es

Copia adaptada de `C:\Users\ADMINISTRATOR\Desktop\celestina-offline\celestina-facturas-web` (facturas de la tienda
Celestina) para que el usuario lleve **lo que debe y lo que le deben, con varias deudas en cada lado** (el banco por
la casa, su prima por las vacaciones, su hermana por un préstamo). Al principio también tenía gastos de la casa y una
sola persona por lado; el usuario pidió quitar los gastos y permitir varias deudas. Se quitó todo lo de facturas (ventas, clientes, productos, descuentos, PDF). Se conservó la
infraestructura: lectura/escritura de `.ods` (`src/lib/ods.ts`, sin cambios), abrir/guardar en disco, recordar el
último archivo, Google Drive como Hoja de cálculo de Google con guardado automático y copia diaria, copia por correo,
PWA. Sin servidor ni backend, como el original.

Pila: Astro 7 (una sola página) + Preact + Tailwind 4 + JSZip. Node 22.

## Comandos

Gestor de paquetes: **bun** (lo pidió el usuario; `bun.lock`, sin `package-lock.json`). `bun run dev` (4321), `bun run test`,
`bun run check`, `bun run build`, `bun run preview`, `bun scripts/plantilla.mjs`. Los scripts siguen llamando a `node`
(como en el original), así que hace falta Node 22 además de bun; el workflow instala los dos.
Antes de dar un cambio por bueno: `check`, `test` y `build`. El usuario suele tener `bun run dev` abierto: si el
4321 está ocupado, úsalo y no lo mates.

## Mapa del código

| Ruta | Qué hace |
|---|---|
| `src/components/App.tsx` | Estado global, barra, menú «⋯», abrir/guardar, Drive, copias |
| `src/components/Resumen.tsx` | Portada: debo, me deben, balance y las deudas pendientes de cada lado |
| `src/components/Estadisticas.tsx` | Gráficos en SVG a mano (anillos, barras por mes, líneas de lo pendiente, progreso por deuda, tabla) y los movimientos del mes elegido |
| `src/lib/estadisticas.ts` | Cifras de los gráficos: `rangoMeses`, `porMes`, `devuelto` |
| `src/components/Deudas.tsx` | Un lado (`debo` o `meDeben`): tarjetas de deudas, saldadas aparte y, al abrir una, sus movimientos; modales de deuda y de movimiento |
| `src/components/Personas.tsx` | Pestaña **Etiquetas** (antes Personas; el código sigue diciendo «persona»): fichas de personas que te pagan cosas y de categorías de gastos (nombre, tipo, descripción, contacto; renombrar cambia sus movimientos) y, al abrir una, lo que le has sacado o lo gastado, mes a mes y sus movimientos |
| `src/components/Cuentas.tsx` | Cuentas (Santander, BBVA…): tarjetas con su saldo y, al abrir una, sus movimientos propios (editables) y los de las deudas que pasan por ella (con «Ver deuda») |
| `src/components/AjustesForm.tsx` | Hoja Ajustes (solo el correo de las copias) |
| `src/components/{Selector,ModalFormulario,ModalCorreo,ElegirDrive,PaginaDrive}.tsx`, `ui.ts` | Del original |
| `src/lib/compartir.ts` | Una deuda en texto para mandarla (`textoCompartir`): cifras y desglose |
| `src/lib/estimacion.ts` | Cuándo quedará saldada una deuda (`estimar`), calculado con código |
| `src/lib/ia.ts` | Prompt API de Chrome (Gemini Nano): estado, sesión, respuesta por trozos; API actual y antigua |
| `src/lib/contexto.ts` | Los datos en texto para la IA (`textoDatos`, `versionesDatos`) y la frase de la estimación |
| `src/components/Chat.tsx` | Chat flotante; también `AvisoIA` (estado y descarga del modelo) y `TextoIA` (Markdown mínimo) |
| `src/components/usarIA.ts` | Estado de la IA compartido (`usarIA`, `activarIA`) |
| `src/lib/i18n.ts` | Textos en español e inglés (`t`, `setIdioma`, `IDIOMAS`) |
| `src/lib/registro.ts` | Hojas ↔ datos y cálculos (`cifras`, `pendiente`, `claveDeuda`, `nuevoId`; cuentas: `movimientosCuenta`, `saldo`, `tipoEnCuenta`) |
| `scripts/plantilla.mjs` | Genera `public/plantilla.ods` (no hay LibreOffice de por medio) |
| `tests/registro.test.ts` | Ida y vuelta, borrado, hojas que faltan y datos escritos a mano |

## Decisiones

- **Una hoja por deuda** (lo pidió el usuario; antes eran dos hojas, Debo y Me deben, con QUIÉN y MOTIVO en cada
  fila). Ficha arriba (A1:B4: QUIÉN, MOTIVO, LADO «DEBO»/«ME DEBEN», PENDIENTE con fórmula SUMIF en B4), cabecera de
  movimientos en la fila 6 (FECHA, CONCEPTO, TIPO, IMPORTE, NOTAS) y datos desde la 7. Una hoja es de deuda si A1 es
  QUIÉN y A3 es LADO: **se reconoce por el contenido, no por el nombre de la pestaña**. Las demás hojas no se tocan.
  Nombre automático `Debo · Quién · Motivo` (sin `[]*?:/\\`, 60 caracteres, «(2)» si se repite).
  - `Deuda.id` identifica la deuda en la sesión (`hoja:<nombre>` al abrir, `nuevoId()` si es nueva). El `Registro`
    guarda por id su hoja, la «firma» (lado + quién + motivo con que se guardó) y cuántas filas ocupa. Al guardar:
    deuda sin hoja → hoja nueva; firma distinta → se renombra la pestaña (si no, se respeta el nombre puesto a mano);
    id que ya no está → se borra su hoja. Por eso guardar dos veces seguidas (guardado automático) no duplica.
  - Las hojas nuevas llevan estilos propios `md-*` que `OdsDocument.addStyles` añade a content.xml si faltan (el
    libro puede venir de Google o LibreOffice con otros nombres). `addSheet` admite estilo de columna y de celda.
  - Formato antiguo (Debo/Me deben con QUIÉN, MOTIVO, FECHA en la fila 1): se lee agrupando por `claveDeuda` y al
    guardar sus hojas se borran y cada deuda pasa a la suya.
  - La plantilla solo trae Ajustes. Ajustes se crea antes de borrar nada, para que el libro nunca se quede sin hojas.
  - Una deuda nace con su primer préstamo; dos del mismo lado no pueden tener el mismo QUIÉN + MOTIVO
    (`claveDeuda`, sin mayúsculas ni tildes). Saldada = pendiente 0 (no hay columna de estado).
  - Comprobado con LibreOffice que la fórmula del pendiente calcula sola (borrando el resultado guardado).
  **Sin probar con Google de verdad**: que la conversión a Hoja de Google conserve la fórmula y los formatos.
- **Cuentas** (lo pidió el usuario: Santander, BBVA, una compartida con un amigo). Pestaña propia entre Me deben y
  Ajustes (en móvil, 6 pestañas abajo). **Una hoja por cuenta**, reconocida por A1 = CUENTA y A3 = SALDO: ficha A1:B3
  (CUENTA, NOTAS, SALDO con fórmula SUMIF ENTRADA − SALIDA), cabecera en la fila 5 (FECHA, CONCEPTO, TIPO, IMPORTE,
  NOTAS, DEUDA) y datos desde la 6. Pestaña `Cuenta · Nombre`; mismo mecanismo de id/firma/filas que las deudas.
  - El enlace va en el **movimiento de la deuda**: `Movimiento.cuenta` = id de la cuenta (vacío = ninguna); en la hoja,
    columna F (CUENTA) con el nombre. Al abrir, el nombre se cambia por el id; un nombre sin cuenta crea la cuenta (para
    no perder el dato). Las hojas de deuda de antes reciben la cabecera CUENTA al guardar.
  - El sentido no se elige: `tipoEnCuenta` → entra lo que me prestan o me devuelven; sale lo que pago o presto.
  - La hoja de la cuenta lleva sus movimientos propios y **copias** de los de las deudas (con DEUDA rellena) para que el
    saldo de la hoja cuadre; al leer, las filas con DEUDA se saltan. Las copias no se editan en la cuenta: «Ver deuda».
  - Saldo = entradas − salidas de todo eso (`movimientosCuenta` + `saldo`), puede ser negativo. Al crear una cuenta, lo
    que tiene ahora entra como «Saldo inicial». Nombres únicos (`claveCuenta`). Borrar una cuenta deja sus pagos y
    préstamos de deudas sin cuenta. Un pago nuevo propone la cuenta del último del mismo tipo de esa deuda.
  - Lectura a mano: TIPO que empiece por «sal», «gast», «out» o «with» = salida; importe negativo = salida.
  - Las cuentas salen en el Resumen y en los datos de la IA. Estadísticas y el filtro por mes no las tienen en cuenta.
  - **Pendientes** (lo pidió el usuario: compras con la tarjeta de crédito que se cargan a fin de mes): `MovCuenta.pendiente`.
    No cuentan en `saldo`; `pendienteCuenta` y `previsto` (saldo + pendiente). En la hoja, TIPO «SALIDA PENDIENTE» /
    «ENTRADA PENDIENTE» (así la fórmula del SALDO no los cuenta) y fila 4 PREVISTO con fórmula de cuatro SUMIF (sin
    comodines: LibreOffice puede tenerlos desactivados); se escribe en cada guardado, también en hojas de antes.
    Comprobado con LibreOffice que SALDO y PREVISTO calculan solos. A mano, «pendiente» a secas = salida pendiente.
    En la web: sección propia en la cuenta, «Pasar al saldo» (uno o todos) con la fecha del cargo, que pasa a ser su fecha.
    Solo los movimientos propios pueden estar pendientes, no los de las deudas.
  - **Varios cargos pendientes por cuenta** (lo pidió el usuario: varias tarjetas, cada una con su total):
    `MovCuenta.grupo` (columna G, CARGO; vacío = «Cargo pendiente», que es lo que sale en pantalla). La sección de
    pendientes va por cargos (juntados sin mayúsculas ni tildes), cada uno con su total, «Apuntar aquí» y «Pasar el
    cargo al saldo». Al apuntar, el campo Cargo propone los de la cuenta.
  - **«Pasar el cargo al saldo» junta** (lo pidió el usuario): un solo movimiento con la suma neta (`juntar`; concepto
    editable, por defecto el nombre del cargo) que guarda su `grupo`, y `MovCuenta.detalle` con lo que lo forma, que se
    despliega en la lista; «Volver a pendientes» lo deshace y los devuelve a su cargo. Pasar uno solo no junta.
  - **Casillas por pendiente** (lo pidió el usuario: a fin de mes no siempre se carga todo): en un cargo con más de
    uno, cada pendiente lleva su casilla (todas marcadas al principio), con «n de m seleccionados · importe · el saldo
    quedará en…» y «Marcar/Desmarcar todos». El botón pasa solo lo marcado («Pasar lo seleccionado al saldo (n)»);
    lo demás sigue pendiente. Lo desmarcado se guarda por objeto (`desmarcados`), solo en la sesión, no en el archivo. En la hoja, el detalle va en las filas de justo
    debajo con TIPO «DETALLE SALIDA/ENTRADA» (ninguna fórmula lo cuenta; comprobado con LibreOffice); al leer, cada
    DETALLE va con el movimiento de encima (si no hay, es un movimiento normal).
  - **Traspasos entre cuentas** (lo pidió el usuario): `MovCuenta.traspaso` = id de la cuenta de destino, solo en
    salidas que no son sumas. **También pendientes** (lo pidió el usuario): llegan pendientes a la de destino (cuentan
    en el previsto de las dos), allí van en su sección aparte («Traspasos desde X», solo «Ver traspaso») y se pasan al
    saldo desde la de origen; en la hoja, SALIDA PENDIENTE con TRASPASO y la copia ENTRADA PENDIENTE (sin CARGO). Al
    «Pasar el cargo al saldo», los traspasos pasan cada uno por su lado (si se juntaran, la otra cuenta los perdería) y
    el resto se junta si son más de uno.
  - **También desde la de destino** (lo pidió el usuario): «Añadir dinero» (o editar una entrada) tiene «Desde la
    cuenta»; al aceptar se guarda como salida de esa cuenta hacia esta (sin cargo; si es pendiente, el campo Cargo no
    sale). Los traspasos que llegan tienen «Editar» (`abrirLlegada`: cambia la salida de la de origen, que conserva su
    cargo) además de «Ver traspaso»; quitar la cuenta de origen lo deja como entrada propia de esta. Vive en la cuenta de origen (se edita allí; botón «Traspasar», o el
    campo «A la cuenta» al editar una salida); `movimientosCuenta(c, deudas, cuentas)` le pone a la de destino una
    entrada con `desde` (pastilla «← Origen», «Ver traspaso»). En la hoja, columna H (TRASPASO): en la salida, el
    destino; en la de destino va copiada como ENTRADA con el origen, para que el SALDO cuadre, y al leer se salta. Si
    una entrada con TRASPASO no tiene su salida en la otra cuenta (fecha + importe), se le crea allí (escrito a mano).
    Borrar una cuenta deja sus traspasos en la otra como entrada o salida normal (su saldo no cambia).
- **Lo que te pagan otros** (lo pidió el usuario: paga cosas con la tarjeta por otra persona, que luego le paga, a
  veces más, a otra cuenta, y quiere verlo mes a mes y la diferencia). No es una deuda: `MovCuenta.persona` (en una
  salida, «Lo paga»; en una entrada, «De parte de») y `MovCuenta.cobrado` (en la salida, lo que la persona pagó por
  ella; sin él, aún no). Columnas I (PERSONA) y J (COBRADO) de la hoja de cuenta, también en las filas DETALLE (el
  detalle de una suma las conserva, y «Me lo ha pagado» funciona dentro de una suma). «Me lo ha pagado» en el gasto:
  solo el importe (puede ser más) → pone `cobrado` en el mismo gasto. **No apunta ninguna entrada** (lo pidió el
  usuario: «déjalo en la misma transacción»; antes pedía cuenta y fecha y añadía una entrada en otra cuenta). Se
  cambia en «Ya te ha pagado» al editar el gasto.
  - **A qué cuenta entró** (lo pidió el usuario después): `MovCuenta.cobradoEn` (id; también en el detalle de una suma),
    elegido en «Me lo ha pagado» y en «Te entró en la cuenta» al editar (propone la del último gasto de esa persona; «Ninguna»
    vale). Como un traspaso: `movimientosCuenta` le pone a esa cuenta una entrada derivada (`MovEnCuenta.cobro`: cuenta,
    posición y `j` en la suma) que cuenta en su saldo aunque el gasto siga pendiente, con «Por un gasto en X» y «Ver
    gasto»; no se edita allí. Fecha = la del gasto. En la hoja, columna K (COBRADO EN): en el gasto, la cuenta a la que
    entró; en esa cuenta, copiada como ENTRADA con PERSONA y K = la cuenta del gasto (el SALDO cuadra); al leer se salta,
    salvo que no tenga gasto que la explique (escrita a mano) → entrada normal. Borrar la cuenta del gasto deja en la otra
    una entrada con la persona; borrar la de destino quita `cobradoEn`. `porPersona` no ve estas copias (lee
    `c.movimientos`), así que no cuenta doble. Cifras: `porPersona` (nombres sin mayúsculas ni tildes,
  `clavePersona`): pagado, cobrado, diferencia (cobrado − gastado, por fecha de cada movimiento), lo que falta por
  pagar y mes a mes. **Lo pagado** (`pagosDe`, lo pidió el usuario: había puesto 25 en «Ya te ha pagado» y salía
  «te pagó 0») = sus entradas + el `cobrado` de cada gasto (con la fecha del gasto) salvo que haya una entrada suya
  del mismo importe (la más cercana desde la fecha del gasto), que se toma como ese pago: así «Me lo ha pagado» no
  cuenta doble (lo apuntado antes, cuando «Me lo ha pagado» creaba la entrada).
  Estadísticas tiene la sección «Lo que te pagan otros» (por persona: resumen y tabla mes a mes, el mes elegido
  resaltado; el nombre lleva a Personas; sale aunque no haya deudas). No está en los datos de la IA.
  - **Etiquetas** (2026-12-08, lo pidió el usuario: «en vez de persona cámbiale el nombre» para poder poner también la casa
    y saber cuánto gasta de comunidad, luz y agua, «todo en lo mismo»). La pestaña Personas pasó a ser **Etiquetas**; en el
    código sigue siendo `persona`/`FichaPersona`/`Personas.tsx`. `FichaPersona.tipo` (`TipoFicha`): `persona` (lo de
    siempre: «Me lo ha pagado», «Ya te ha pagado», contacto) o `categoria` (solo lo gastado: total, media al mes de los
    meses con movimientos, mes a mes; columna de entradas solo si hay alguna, p. ej. una devolución). Sin ficha = persona
    (`tipoFicha`, `conTodas`). En el movimiento, un solo campo «Etiqueta» (desplegable: personas y luego categorías;
    «+ Nueva etiqueta…» pregunta «Es» persona/categoría y al aceptar le crea la ficha); «Ya te ha pagado» y «Me lo ha
    pagado» solo con una persona (con una categoría se quita `cobrado` al guardar). La pastilla de una categoría es solo
    su nombre. Estadísticas: «Lo que te pagan otros» solo personas y «Gastos por categoría» aparte. Hoja **Etiquetas**
    (ETIQUETA, TIPO «PERSONA»/«CATEGORÍA» — a mano, «cat…»/«gast…» = categoría —, DESCRIPCIÓN, CONTACTO); la hoja
    Personas de antes (A1 = PERSONA, sin TIPO) se lee como personas y al guardar se renombra a Etiquetas y se reescribe.
    Columna I de las cuentas: ETIQUETA (antes PERSONA; se reescribe al guardar). Lo de abajo sobre la pestaña Personas
    vale para Etiquetas.
  - **Pestaña Personas** (lo pidió el usuario: «un apartado aparte», con las personas registradas, renombrarlas y una
    descripción). Entre Cuentas y Ajustes (en móvil, 7 pestañas abajo); Estadísticas conserva un resumen (el usuario lo pidió
    también allí). Fichas `Datos.personas` (`FichaPersona`: nombre, notas = descripción, contacto) en la **hoja Personas**
    (A1 = PERSONA; PERSONA, DESCRIPCIÓN, CONTACTO; una por fila desde la 2; se crea con la primera; si A1 trae otra
    cosa no se toca). `conTodas`: las fichas y, detrás, una vacía por cada nombre que sale en un movimiento sin ficha
    (al abrir y al guardar, así toda persona acaba en la hoja). Los movimientos la nombran por el nombre: al renombrar,
    `renombrarPersona` lo cambia en todos (también dentro de sumas; lo que no cambia sigue siendo el mismo objeto).
    Nombre repetido (sin mayúsculas ni tildes) no vale. Eliminar solo si no tiene movimientos. Al abrir una: lo que le
    has sacado, tabla mes a mes y sus movimientos de todas las cuentas («Ver cuenta»). La pastilla de la persona en
    una cuenta lleva a su página. «Lo paga» / «De parte de» es un desplegable (lo pidió el usuario) con «Nadie», las fichas y «+ Otra persona…», que lo cambia por un campo de texto (con «Elegir de la lista» para volver); el nombre nuevo tiene ficha sola (`conTodas`). La abierta la guarda `App` (`personaAbierta`).
- **Compartir una deuda** (lo pidió el usuario: «cómo va» con el desglose): botón «Compartir» en la deuda abierta. Texto
  plano (`textoCompartir`; *asteriscos* = negrita en WhatsApp): título motivo · quién, prestado, devuelto (%), lo que
  queda y cada movimiento en orden de fecha con tipo neutro (Préstamo/Devolución, se lee bien desde los dos lados),
  concepto, importe, lo que quedaba y sus notas. **Sin la estimación** (el usuario pidió quitarla). Casilla para quitar
  las notas (pueden ser privadas); el texto se puede retocar (cambiar la casilla lo vuelve a escribir). No lleva cuentas ni hace caso del
  filtro por mes. `navigator.share` y, si no hay (Firefox de escritorio), el botón principal copia; «Copiar» siempre.
- Lectura tolerante a lo editado a mano en Hojas de cálculo: fechas como texto (`7/10/26`), importes como texto
  (`12,50 €`), TIPO que empiece por «pag» = pago, lo demás préstamo.
- **Acceso a Drive igual que Celestina** (elegido por el usuario frente al Google Picker): permiso `drive.file`, la
  web solo ve lo que sube. Su hoja antigua se pasa copiando los datos a una hoja creada/subida desde la web.
- **«Ha cambiado en Google Drive»** (el usuario lo veía después de cada guardado): Google vuelve a tocar la Hoja
  después de convertir lo subido, y su `modifiedTime` cambia sin que nadie la edite. Por eso, si la fecha no cuadra,
  se baja y se comparan los datos (`abrir`, en JSON) con lo último que se bajó o se subió (`Sesion.enDrive`); solo
  si son distintos se avisa. **Sin probar con Google de verdad.**
- Al apuntar o editar, los movimientos de una deuda se ordenan por fecha (`porFecha`), y así quedan en su hoja.
- La deuda abierta de cada lado la guarda `App` (`abierta`), para que el Resumen pueda abrir una; pulsar otra vez
  la pestaña activa vuelve a la lista.
- **Pestañas a la izquierda en ordenador y tablet** (lo pidió el usuario, 2026-12-08): por encima de 600 px van en una
  columna fija (`LATERAL`, verde como la barra, con la marca arriba; en tablet, más estrecha) y la barra de arriba solo
  lleva el nombre del archivo, «Guardar» y «⋯». En móvil siguen abajo. `pestanas(lateral)` pinta las dos (la que no toca
  va oculta con CSS).
- Nombres propios para no chocar con Celestina en el mismo origen: IndexedDB `mi-dinero-ods`, cachés
  `mi-dinero-ods-*`, token `mi-dinero-ods-drive-token`, carpeta de Drive «Mi dinero».
- Color `primary` = `rgb(196 230 208)` (verde); texto encima en `ink`. Icono «€» (PNG generados con System.Drawing).
- Sin impresión ni fuente caligráfica (eran de las facturas).
- **Idiomas español e inglés** (lo pidió el usuario), sin librerías: `src/lib/i18n.ts`. **Ningún texto visible va
  escrito en un componente ni en `src/lib`**: todo sale de `t` (también errores de Drive y del .ods). El inglés tiene el
  tipo del español (TypeScript avisa si falta una clave); los textos con datos son funciones. `t` es un `export let`:
  con import estático se ve el idioma actual (enlace vivo); desestructurado de un `import()` no (ver el test).
  Al cambiarlo, `App` cambia su estado `lengua` y se vuelve a pintar todo. **Se guarda también en el archivo** (lo pidió el
  usuario): fila IDIOMA de Ajustes (`es`/`en`; a mano vale «Español», «English», «Inglés»). Al abrir un archivo con
  idioma, manda sobre el del navegador; cambiarlo con un archivo abierto lo apunta ahí (deja cambios: en Drive se
  guarda solo). Además se recuerda en localStorage (`mi-dinero-ods-idioma`), para la bienvenida; si no hay nada, el
  del navegador (no «es…» → inglés). Inglés británico (`en-GB`: fechas dd/mm/aaaa).
  Selector en la bienvenida, en el menú «⋯» y en Ajustes.
- **No se traduce lo que es formato de datos**: hojas, columnas, PRÉSTAMO/PAGO, filas de Ajustes, carpetas de Drive
  («Mi dinero», «Copias de seguridad») y el «(copia AAAA-MM-DD)» de las copias (lo reconoce `drive.ts`). Al leer, TIPO
  también acepta «pay…»/«repa…» como pago.
- Importes (`parseNum`): con punto y coma, el decimal es el último; con uno solo, es decimal salvo que separe miles
  en el idioma actual («1.000» en español, «1,000» en inglés). En los campos se muestran con `numeroEditable`.

- **IA con la Prompt API de Chrome** (lo pidió el usuario, con un ejemplo de `window.ai.languageModel`, que es la API
  antigua): se usa el global `LanguageModel` (availability → unavailable/downloadable/downloading/available;
  `initialPrompts` con rol system; `expectedInputs/Outputs` con el idioma, y si falla, sin ellos) y, si no está, la
  antigua. Trozos del stream: los actuales son solo lo nuevo y los antiguos lo acumulado; `responder` admite los dos.
  - **Las cuentas no las hace la IA**: `estimar` calcula ritmo (lo devuelto desde el primer pago / meses hasta hoy,
    mínimo 1), meses que faltan, mes final y la variante +25 %; tope de 1200 meses. La IA recibe el texto con esas cifras
    y se le pide copiarlas. La estimación se ve siempre, haya IA o no.
  - Chat: los datos van en el system prompt (`t.ia.sistemaChat`), recortados por caracteres (`versionesDatos`, 9000) y,
    si el modelo dice que no cabe (`noCabe`), con menos movimientos. Si cambian los datos o el idioma, la siguiente
    pregunta abre otra sesión con los últimos 8 turnos. «Parar» aborta y deja lo escrito; esa sesión no se reutiliza.
  - El botón del chat solo sale si la IA está lista o se puede descargar; si no (sin API, o `unavailable`), Ajustes lo
    explica. La descarga del modelo empieza con un clic (`activarIA`), como exige el navegador.
  - Probado con un `LanguageModel` simulado en Playwright (descarga con progreso, respuesta por trozos, datos en las
    instrucciones, idioma, parar, sesión nueva con historial, explicar la estimación). El Chrome 155 de esta máquina trae
    la API pero en headless dice `unavailable`: **sin probar con Gemini Nano de verdad** (calidad de las respuestas,
    tamaño real de la ventana).

- **Filtro por mes** (lo pidió el usuario): un solo estado `mes` en App («2026-10» o vacío), compartido por Estadísticas,
  Debo y Me deben, y que se borra al abrir otro archivo. Las opciones salen de los meses con movimientos de **todas**
  las deudas (`mesesCon`), para que el mes elegido exista en las dos pestañas. Filtra qué se enseña, nunca las cifras
  de fondo: el pendiente, el «quedaba» de cada movimiento y la estimación siguen calculándose con todo. La sección
  «Movimientos de <mes>» (totales por lado y lista; cada fila abre su deuda) estaba en el Resumen y el usuario pidió
  pasarla a una página **Estadísticas** (pestaña entre Resumen y Debo; en móvil «Gráficas», 5 pestañas abajo).
- **Gráficos sin librería**: SVG dibujado al ancho real del contenedor (`ResizeObserver`), para que el texto no se
  deforme. Barras de pagos de cada mes (12 meses seguidos, también los vacíos; pulsar una elige el mes), líneas de lo
  pendiente al acabar cada mes (24), anillos de lo devuelto, barras de progreso por deuda y una tabla con los datos.
  Recuadro al pasar el ratón, leyenda y valor final escrito en las líneas. La evolución solo cuenta movimientos con
  fecha. Colores propios `serie-debo` (#b00020) y `serie-medeben` (#2a9d68): el `ok` de siempre se confundía con el
  rojo en deuteranopia (ΔE 5,3); con este verde, 13,7 (validador de la skill dataviz).

## Estado (2026-10-23)

Funciona: `check`, `test` y `build` pasan. Recorrido en Chrome headless (Playwright) a 1280 y 390 px: dos deudas
en Debo con pagos, deuda repetida rechazada, una saldada y otra pendiente en Me deben, resumen (y abrir una deuda
desde él) y descarga del `.ods`; sin errores de consola ni scroll horizontal. Idiomas: cambio en la bienvenida y en el
menú sin perder datos, importes en inglés («120,000», «650.50»), recordado al recargar, navegador en inglés → inglés.
Una hoja por deuda: el test cubre crear, renombrar, borrar, hojas ajenas, doble guardado, pestaña renombrada a mano,
datos escritos a mano y el paso desde el formato antiguo; el recorrido en navegador descarga un .ods con una pestaña
por deuda.
**Sin probar con Google de verdad** (como en el original) ni en un teléfono real.
Cuentas (2026-11-26): el test cubre hojas, fórmula del saldo, copias de las deudas, ida y vuelta, renombrar, borrar,
doble guardado y lo escrito a mano; recorrido en Chrome headless a 1280 y 390 px (crear cuentas, deuda que entra en el
BBVA, pago desde él, préstamo y devolución por el Santander, quitar dinero, «Ver deuda», resumen, descarga, borrar una
cuenta) sin errores de consola ni scroll horizontal. Pendientes: test (saldo, previsto, hoja, lectura a mano, IA) y
recorrido (apuntar dos, ver saldo y previsto, resumen, pasar todo al saldo con fecha) a 1280 y 390 px.
Traspasos (2026-12-07): test (saldos, hoja con la copia, ida y vuelta sin duplicar, escrito a mano) y recorrido en
Chrome headless a 1280 y 390 px (traspasar, ver en origen y destino, «Ver traspaso») sin errores ni scroll horizontal.
Traspasos pendientes (2026-12-08): test (saldo/pendiente/previsto de las dos, hoja, ida y vuelta, copia escrita a mano)
y recorrido a 1280 y 390 px (traspaso pendiente en un cargo, verlo en destino, pasar el cargo al saldo). «Desde la
cuenta»: recorrido a 1280 y 390 px (añadir desde otra, editarlo desde la de destino, pendiente) sin errores.
Etiquetas (2026-12-08): test (hoja Etiquetas con persona y categoría, paso desde la hoja Personas, TIPO a mano) y
recorrido a 1280 y 390 px (persona y categoría desde la pestaña, gastos con Casa sin «Ya te ha pagado», nueva etiqueta
como categoría desde el gasto, lista separada, página de Casa, Estadísticas) sin errores ni scroll horizontal.
Personas (2026-12-08): test (hoja Personas, fichas de nombres sin ficha, ida y vuelta, renombrar dentro de sumas,
filas de antes borradas) y recorrido a 1280 y 390 px (gasto con «Lo paga», «Me lo ha pagado», pastilla → su página,
renombrar con descripción y contacto, nombre repetido, persona sin movimientos) sin errores ni scroll horizontal.
Compartir (2026-12-07): test del texto (orden, quedaba, notas, sin estimación, inglés) y recorrido a 1280 y 390 px (abrir,
quitar notas, copiar al portapapeles). **Sin probar el menú de compartir de un móvil real.** Con `bun run dev`, la
barra de Astro tapa las pestañas de abajo en móvil (en Playwright, `dispatchEvent('click')`).

## Pendiente / ideas

- El cliente OAuth de `.env.local` es el de Celestina (copiado): vale para `localhost:4321`; para publicar hay que
  añadir el nuevo origen en Google Cloud o crear otro cliente.
- Ideas: cuotas fijas (p. ej. la hipoteca cada mes) apuntadas con un clic, fecha límite o intereses, exportar a CSV,
  cuentas en Estadísticas.
- **Caché global de bun dañada** (2026-10-23): con `~/.bun/install/cache` bun deja paquetes vacíos en `node_modules`
  (p. ej. `yargs-parser`) y `bun pm cache rm` da «Acceso denegado». Se instaló con `--cache-dir` en otra carpeta.
  Si vuelve a pasar, borrar esa caché a mano (cerrando antes lo que la use) o usar `--cache-dir`.
