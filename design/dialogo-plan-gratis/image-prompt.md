# Escena héroe-villano — imagen de marca del diálogo de plan Gratis

## Estado final

Generada con **Gemini web** (cuenta gratuita, desde `ego-browser`): primero la
banda héroe-villano del prompt de abajo y después una edición en el mismo chat
para reemplazar la silueta humana por el **búho mascota del logo de Bookwise**
(`src/assets/images/logo_side_transparente.png`), que resultó más amigable.

- Imagen final: `hero.webp` (1360×400, ~38 KB), en este directorio y en
  `src/assets/images/free-plan/hero.webp`, que es la que usa el componente
  `free-plan-dialog`.
- Los tres artboards referencian `hero.webp` con `object-fit: cover`
  (`01` 680×200, `02` panel 340×132, `03` mobile 390×120).
- La imagen es decorativa (`alt="" aria-hidden="true"`): todo el mensaje vive
  en el copy i18n del diálogo.

## Prompt 1 — banda héroe-villano (3.4:1, 1408×414)

> Genera una ilustración editorial plana y limpia, sin texto ni letras, para una
> banda horizontal apaisada de proporción 3.4:1 (por ejemplo 1408x414 píxeles).
> Mitad izquierda, en penumbra azul marino (#012663 a #0b3d95) y baja saturación:
> un teléfono celular con tres llamadas perdidas (insignia circular rojo coral
> #FD8991 con el número 3) y ondas de timbrado sin respuesta, una tarjeta de cita
> tachada con una raya coral, y dos notas sueltas caídas: el caos de las citas que
> nadie contesta. Mitad derecha, iluminada por un halo blanco azulado suave: una
> profesional de kinesiología estilizada (silueta geométrica simple, cabeza
> redonda y hombros, tono azul hielo #dbeafe, sin rasgos faciales) junto a una
> tarjeta de agenda blanca, ordenada, con tres filas limpias y tres marcas de
> verificación verdes (#1FB27C): su agenda y su tiempo bajo control. Una luz
> diagonal suave separa el caos a la izquierda del orden a la derecha. Paleta
> estricta: #012663, #0b3d95, #046af4, #60a7f0, #dbeafe, #ffffff, #1FB27C,
> #FD8991. Sin degradados metálicos, sin fotorrealismo, sin marcas ni logos, sin
> texto. Composición apaisada, figuras centradas verticalmente, sin recortes en
> los bordes.

## Prompt 2 — edición: el héroe es el búho del logo

Se adjuntó `logo_side_transparente.png` en el mismo chat y se pidió:

> Me gusta la ilustración. Ahora reemplaza la silueta humana blanca de la derecha
> por este búho: la mascota azul del logo de Bookwise (búho con lentes redondos y
> check), dibujado en el mismo estilo plano y geométrico de la ilustración, en
> tonos azul hielo y azul medio (#60a7f0 y #dbeafe) con acentos azul Bookwise
> (#0b3d95 y #046af4), sin texto ni la palabra Bookwise. Mantén todo lo demás
> igual: la mitad izquierda en penumbra con el teléfono de llamadas perdidas, la
> tarjeta de cita tachada y las notas sueltas; la agenda blanca ordenada con tres
> filas y tres checks verdes (#1FB27C); el halo y la luz diagonal; la paleta
> estricta; formato apaisado 3.4:1 de 1408x414; sin fotorrealismo, sin degradados
> metálicos, sin marcas ni logos con texto, sin texto.

## Prompt 3 — más vida: el búho usa la app y celebra el orden

Sobre la versión anterior, en el mismo chat:

> Toma esta ilustración como base exacta y genera una nueva versión con el búho
> con más vida: que esté usando la app en un teléfono celular (sostiene el
> celular entre sus alas y en la pantalla se ve una agenda ordenada con tres
> checks verdes), con expresión alegre y satisfecha de ver todo en orden: ojos y
> cejas contentos, una sonrisa leve y luminosa, postura erguida y animada, como
> celebrando que su agenda está bajo control. Mantén todo lo demás igual.

Y sobre esa versión, para acentuar la alegría:

> Me gusta mucho. Ahora solo cambia la expresión del búho para que se le note
> claramente la alegría y la satisfacción de ver todo en orden: sonrisa amplia y
> cálida en el pico, ojos brillantes y contentos, cejas levantadas de gusto y
> mejillas sonrosadas, con una pequeña luz o destello de felicidad junto a su
> cabeza. Mantén todo lo demás idéntico.

Resultado: el búho sostiene el celular con la agenda y sus checks verdes, con
sonrisa, mejillas rosadas y un destello de alegría junto a la cabeza.

## Reglas de marca que la imagen respeta

- Héroe = el búho de Bookwise junto a la agenda ordenada con checks; villano = lo
  que se pierde sin contestar (llamadas perdidas, citas tachadas, notas caídas).
- Nada de personas reales ni fotos: la app es plana, geométrica, azul.
- Sin texto en la imagen: todo el copy vive en el HTML (i18n del front).
