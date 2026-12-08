/**
 * Marca de origen para las reservas que tomó un agente conversacional.
 *
 * Las dos agendas que dibujan sus cards como string HTML (admin vía
 * `eventCardHtml` y el calendario del profesional) comparten este glifo y su
 * escapado para no duplicar markup ni accesibilidad.
 */

/**
 * Glifo del asistente (robot con antena). Es decorativo: la etiqueta legible va
 * en el `aria-label` del span que lo envuelve.
 */
export const AGENT_MARK_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<rect x="4" y="7" width="16" height="12" rx="4"/><path d="M12 3v4"/>' +
  '<circle cx="9" cy="13" r="1.1" fill="currentColor" stroke="none"/>' +
  '<circle cx="15" cy="13" r="1.1" fill="currentColor" stroke="none"/></svg>';

/** Clave de la capacidad en `GET /v1/subscription → features` (contrato v1 de BE). */
export const CONVERSATIONAL_AGENT_FEATURE = 'conversational_agent';

/**
 * ¿La reserva lleva el sello de origen?
 *
 * `features` en `null` = la suscripción todavía no cargó: manda el dato de la
 * reserva (si el backend ya la marcó `agent`, la capacidad estaba activa).
 * Con el mapa cargado gana la capacidad: apagada, el sello no se pinta.
 */
export function shouldShowAgentMark(
  createdVia: string | null | undefined,
  features: Record<string, boolean> | null | undefined,
): boolean {
  if (createdVia !== 'agent') return false;
  if (!features) return true;
  return features[CONVERSATIONAL_AGENT_FEATURE] === true;
}

/** Escapa los caracteres que romperían un atributo HTML. */
function escapeAttr(v: string): string {
  return v.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c,
  );
}

/**
 * Sello de origen: `<span class="{className}">` con el glifo adentro.
 *
 * Sin etiqueta queda `aria-hidden`: preferimos un glifo mudo antes que un
 * `role="img"` sin nombre accesible. `className` y `label` vienen del caller
 * (la etiqueta, ya traducida, porque esto es un string HTML sin `t()`).
 */
export function agentMarkHtml(className: string, label: string): string {
  const attrs = label ? ` role="img" aria-label="${escapeAttr(label)}"` : ' aria-hidden="true"';
  return `<span class="${escapeAttr(className)}"${attrs}>${AGENT_MARK_SVG}</span>`;
}
