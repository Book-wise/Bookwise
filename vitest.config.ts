import { defineConfig } from 'vitest/config';

/**
 * Runner configuration for `ng test` (`@angular/build:unit-test` + Vitest).
 *
 * Why the timeout override: the suite runs the spec files in parallel, and the
 * heavy component specs (`booking-detail-dialog`, `full-calendar`,
 * `packs-list`, dialogs de locations/providers/packs) routinely exceed
 * Vitest's 5 s default while the machine is also serving or building. Those
 * failures were pure timeouts, not assertions — the same files pass in
 * isolation and the whole suite went green once the budget was raised, so a
 * 5 s budget reports load as if it were a regression. 15 s keeps a real hang
 * failing fast while removing that noise.
 */
export default defineConfig({
  test: {
    testTimeout: 15000,
    // Misma razón que `testTimeout`, aplicada a los `beforeEach` que montan los
    // componentes pesados: con la suite en paralelo y un build al mismo tiempo,
    // un hook pasaba los 10 s por defecto y reportaba carga como regresión
    // (`Hook timed out in 10000ms`, nunca una aserción).
    hookTimeout: 30000,
    setupFiles: ['./src/test-setup.ts'],
  },
});
