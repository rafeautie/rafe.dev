import { describe, expect, it } from 'vitest';
import { FIT } from './occupancy';
import { beside } from './recovery';
import { NEARSIDE, TRUCK_HALF } from './service';
import type { Car } from './sim';
import { HALF_ROAD, NOSE, getTrack } from './track';

// Where a tow truck pulls up to lift a wreck: in reach of it, clear of it,
// and leaving the field a gap to get by in wherever there is one to leave.
const track = getTrack('circuit');
const S = 100;
const lying = (across: number, skew: number) =>
	({
		sample: S,
		across,
		body: { getAngle: () => Math.atan2(track.ty[S], track.tx[S]) + skew }
	}) as unknown as Car;
const spread = (skew: number) => Math.abs(Math.sin(skew)) * NOSE + Math.abs(Math.cos(skew)) * 0.95;
const gapLeft = (a: number, across: number, skew: number) => {
	const lo = Math.min(a - TRUCK_HALF, across - spread(skew));
	const hi = Math.max(a + TRUCK_HALF, across + spread(skew));
	return Math.max(lo + HALF_ROAD, HALF_ROAD - hi);
};

describe('where a tow truck pulls up to a wreck', () => {
	for (const skew of [0, 0.5, Math.PI / 2]) {
		it(`is in reach of it and clear of it, wherever it lies across the road (lying ${skew.toFixed(1)} rad askew)`, () => {
			for (let across = -7; across <= 7; across += 0.5) {
				const a = beside(track, lying(across, skew));
				const off = Math.abs(a - across);
				expect(off, `wreck at ${across}`).toBeLessThanOrEqual(6.5 + 1e-6);
				expect(off, `wreck at ${across}`).toBeGreaterThanOrEqual(
					Math.min(4, spread(skew) + TRUCK_HALF + 0.5) - 0.06
				);
			}
		});
	}

	it('stays in its own lane, on the infield side, where that leaves the field a gap', () => {
		for (const across of [-6.5, -5, 2.5, 3.5, 4.5]) {
			const a = beside(track, lying(across, 0));
			if (gapLeft(NEARSIDE, across, 0) >= FIT && Math.abs(NEARSIDE - across) >= 2.9)
				expect(a).toBe(NEARSIDE);
		}
	});

	it('leaves the field a gap wherever any place it could stop would', () => {
		for (const skew of [0, 0.5]) {
			for (let across = -4.5; across <= 4.5; across += 0.5) {
				const a = beside(track, lying(across, skew));
				// a gap is to be had: the wreck itself leaves one either side
				const could =
					Math.max(across - spread(skew) + HALF_ROAD, HALF_ROAD - across - spread(skew)) >=
					FIT + 2 * TRUCK_HALF + 0.5;
				if (could)
					expect(gapLeft(a, across, skew), `wreck at ${across}`).toBeGreaterThanOrEqual(FIT);
			}
		}
	});
});
