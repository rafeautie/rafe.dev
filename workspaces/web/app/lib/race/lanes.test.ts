import { describe, expect, it } from 'vitest';
import { LANE_GAP, serviceFor } from './service';
import { HALF_CAR, MAX_OFFSET, TRACK_IDS, getTrack } from './track';

// Under caution the road is shared out: the tow trucks have the infield side
// of it and the field goes round single file on the rest (service.ts).
describe.each(TRACK_IDS)('the lanes under caution on the %s', (id) => {
	const track = getTrack(id);
	const { lanes } = serviceFor(track);

	it('keep a car in the running lane clear of a truck in the service lane, wherever both fit', () => {
		for (let i = 0; i < track.n; i++) {
			if (lanes.tight[i]) continue;
			expect(lanes.running[i] - HALF_CAR - lanes.serviceEdge[i]).toBeGreaterThanOrEqual(
				LANE_GAP - 0.01
			);
		}
	});

	it('keep the running lane on the road, and leave a truck room to be passed most of the way round', () => {
		for (let i = 0; i < track.n; i++) expect(lanes.running[i]).toBeLessThanOrEqual(MAX_OFFSET);
		const tight = lanes.tight.reduce((a, b) => a + b, 0);
		expect(tight / track.n).toBeLessThan(0.1);
	});

	it('give the running lane a pace no car has to brake hard for', () => {
		for (let i = 0; i < track.n; i++) {
			const next = (i + 1) % track.n;
			expect(lanes.pace[i]).toBeGreaterThan(5);
			// slowing from one sample to the next no harder than a car brakes in a queue
			expect(lanes.pace[i] ** 2 - lanes.pace[next] ** 2).toBeLessThanOrEqual(
				2 * 7 * track.step + 1e-3
			);
		}
	});
});
