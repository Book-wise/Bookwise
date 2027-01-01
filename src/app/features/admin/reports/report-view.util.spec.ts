import { deltaView, pointsView } from './report-view.util';

describe('report-view.util', () => {
  it('colors a change by what is good for the business, not by its sign', () => {
    expect(deltaView(12, 10, 'new')).toEqual({ label: '+20%', tone: 'good' });
    expect(deltaView(8, 10, 'new')).toEqual({ label: '−20%', tone: 'bad' });
    expect(deltaView(12, 10, 'new', 'lower')).toEqual({ label: '+20%', tone: 'bad' });
    expect(deltaView(12, 10, 'new', 'none')).toEqual({ label: '+20%', tone: 'neutral' });
    expect(deltaView(10, 10, 'new')).toEqual({ label: '0%', tone: 'neutral' });
    expect(deltaView(3, 0, 'new')).toEqual({ label: 'new', tone: 'good' });
    expect(deltaView(3, null, 'new')).toBeNull();
  });

  it('compares percentages in points and needs both of them', () => {
    expect(pointsView(61.5, 61.6, 'pts')).toEqual({ label: '−0,1 pts', tone: 'bad' });
    expect(pointsView(1.8, 1.2, 'pp', 'lower')).toEqual({ label: '+0,6 pp', tone: 'bad' });
    expect(pointsView(5, 5, 'pts')).toEqual({ label: '0 pts', tone: 'neutral' });
    expect(pointsView(null, 5, 'pts')).toBeNull();
    expect(pointsView(5, null, 'pts')).toBeNull();
    expect(pointsView(5, undefined, 'pts')).toBeNull();
  });
});
