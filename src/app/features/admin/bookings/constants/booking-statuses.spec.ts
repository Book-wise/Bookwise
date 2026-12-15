import { BOOKING_STATUSES, SELECTABLE_BOOKING_STATUSES } from './booking-statuses';

describe('booking-statuses', () => {
  it('excluye el estado de cancelación de los seleccionables', () => {
    expect(BOOKING_STATUSES.some((s) => s.value === 7)).toBe(true);
    expect(SELECTABLE_BOOKING_STATUSES.some((s) => s.value === 7)).toBe(false);
    expect(SELECTABLE_BOOKING_STATUSES.map((s) => s.value)).toEqual([1, 2, 3, 4, 5, 6]);
  });
});
