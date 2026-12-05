import {
  AGENT_MARK_SVG,
  CONVERSATIONAL_AGENT_FEATURE,
  agentMarkHtml,
  shouldShowAgentMark,
} from './agent-origin.util';

describe('AgentOrigin', () => {
  it('envuelve el glifo en un span con la clase recibida', () => {
    const html = agentMarkHtml('ev__agent', 'Reserva creada por el asistente');
    expect(html).toContain('class="ev__agent"');
    expect(html).toContain(AGENT_MARK_SVG);
  });

  it('expone role=img con la etiqueta traducida', () => {
    const html = agentMarkHtml('ev__agent', 'Booking created by the assistant');
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Booking created by the assistant"');
  });

  it('escapa la etiqueta para que no rompa el atributo', () => {
    const html = agentMarkHtml('ev__agent', 'a"b<c>&');
    expect(html).toContain('aria-label="a&quot;b&lt;c&gt;&amp;"');
    expect(html).not.toContain('a"b<c>');
  });

  it('sin etiqueta queda oculto para lectores de pantalla', () => {
    const html = agentMarkHtml('ev__agent', '');
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain('role="img"');
  });

  it('el glifo es decorativo dentro de la marca', () => {
    expect(AGENT_MARK_SVG).toContain('aria-hidden="true"');
  });
});

describe('shouldShowAgentMark', () => {
  const on = { [CONVERSATIONAL_AGENT_FEATURE]: true };
  const off = { [CONVERSATIONAL_AGENT_FEATURE]: false };

  it('la clave de la feature es la del contrato del backend', () => {
    expect(CONVERSATIONAL_AGENT_FEATURE).toBe('conversational_agent');
  });

  it('created_via=agent con la feature activa → se muestra', () => {
    expect(shouldShowAgentMark('agent', on)).toBe(true);
  });

  it('created_via=agent con la feature apagada → no se muestra', () => {
    expect(shouldShowAgentMark('agent', off)).toBe(false);
  });

  it('created_via=agent sin la clave en el mapa → no se muestra', () => {
    expect(shouldShowAgentMark('agent', {})).toBe(false);
  });

  it('suscripción sin cargar (features null) → manda el dato de la reserva', () => {
    expect(shouldShowAgentMark('agent', null)).toBe(true);
  });

  it('cualquier otro origen no lleva sello', () => {
    expect(shouldShowAgentMark('admin_calendar', on)).toBe(false);
    expect(shouldShowAgentMark('online_webhook', on)).toBe(false);
    expect(shouldShowAgentMark(null, on)).toBe(false);
    expect(shouldShowAgentMark(undefined, null)).toBe(false);
  });
});
