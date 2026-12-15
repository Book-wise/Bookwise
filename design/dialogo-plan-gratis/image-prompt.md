# Escena héroe-villano — prompt para Gemini (imagen de marca)

## Estado

El artboard trae una escena vectorial inline (SVG) con la paleta del design
system como respaldo fiel. La generación con Gemini no se pudo ejecutar en esta
sesión: el catálogo de modelos de imagen existe (`openrouter` →
`google/gemini-2.5-flash-image`), pero `models.getAvailableOfType("image")`
devolvió vacío (no hay credencial de proveedor de imágenes configurada).

Cuando haya credencial, generar la imagen, guardarla como PNG optimizado
(~1× el ancho de la banda, 2× para retina) y reemplazar en los tres artboards el
`<svg>` de la `<figure class="hero">` (o `.panel__art` en el dividido) por:

```html
<img class="hero__img" src="data:image/png;base64,…" alt="" />
```

con `class="hero__img"` en `display:block;width:100%;height:100%;object-fit:cover`.
El PNG va embebido como data URI, igual que en `design/pago-resultado-inscripcion/`.

## Prompt (banda horizontal 680×200, relación ~3.4:1)

> Ilustración editorial plana y limpia, sin texto ni letras, para una banda de
> 680×200 px (relación 3.4:1). Mitad izquierda, en penumbra azul marino
> (#012663 → #0b3d95) y baja saturación: un teléfono celular con tres llamadas
> perdidas (insignia circular rojo coral #FD8991 con el número 3) y ondas de
> timbrado sin respuesta, una tarjeta de cita tachada con una raya coral, y dos
> notas sueltas caídas: el caos de las citas que nadie contesta.
> Mitad derecha, iluminada por un halo blanco azulado suave: una profesional de
> kinesiología estilizada (silueta geométrica simple, cabeza redonda y hombros,
> tono azul hielo #dbeafe, sin rasgos faciales) junto a una tarjeta de agenda
> blanca, ordenada, con tres filas limpias y tres marcas de verificación verdes
> (#1FB27C): su agenda y su tiempo bajo control. Una luz diagonal suave separa
> el caos (izquierda) del orden (derecha). Paleta estricta: #012663, #0b3d95,
> #046af4, #60a7f0, #dbeafe, #ffffff, #1FB27C, #FD8991. Sin degradados
> metálicos, sin fotorrealismo, sin marcas ni logos, sin texto. Composición
> apaisada, figuras centradas verticalmente, sin recortes en los bordes.

## Variantes

- **Dividido (340×340, casi cuadrado):** misma escena, el caos arriba a la
  izquierda como eco pequeño y opacado, la profesional y su agenda ocupando el
  centro-derecha. Fondo en gradiente institucional
  `linear-gradient(160deg,#012663 0%,#0b3d95 55%,#046af4 100%)`.
- **Mobile (390×120, ~3.25:1):** misma banda horizontal con las figuras más
  juntas: teléfono y cita tachada a la izquierda (≤ 35 % del ancho), agenda y
  profesional a la derecha.

## Reglas de marca que la imagen debe respetar

- Héroe = la profesional y su agenda ordenada. Villano = lo que se pierde sin
  contestar (llamadas perdidas, citas tachadas, ausencias sin recordatorio).
- Nada de personas reales ni fotos: la app es plana, geométrica, azul.
- Sin texto en la imagen: todo el copy vive en el HTML (i18n del front).
