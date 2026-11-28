import { describe, expect, it } from 'vitest';
import { createOccupancy, FIT, type Box, type Claim, type Party } from './occupancy';
import { getTrack, HALF_CAR, HALF_ROAD } from './track';

const track = getTrack('oval');
const { n } = track;

/** A box at a sample and across, facing down the track. */
function at(sample: number, across: number, long = 1, wide = 1, along = 0): Box {
	const i = ((sample % n) + n) % n;
	return {
		x: track.x[i] + track.nx[i] * across,
		y: track.y[i] + track.ny[i] * across,
		angle: Math.atan2(track.ty[i], track.tx[i]),
		long,
		wide,
		at: along
	};
}

/** A truck's way, crossing the road at a sample: boxes from one side to the other. */
function crossing(key: number, sample: number, since = 0, truck = 0): Claim {
	const boxes = [-3, -1.5, 0, 1.5, 3].map((across, k) => at(sample, across, 1.5, 1.5, 10 + k * 2));
	return { kind: 'way', truck, car: -1, key, since, boxes };
}

const car = (index: number, sample: number, speed: number, across = 1.8): Party => ({
	car: index,
	speed,
	track: { sample, lo: across - HALF_CAR, hi: across + HALF_CAR }
});

// A straight on the oval: the far side of it from the pits, well clear of the bends.
const S = 60;

describe('who gives way to a truck crossing the road', () => {
	it('is a car that can stop short of it without a fright; one that cannot goes first, and the truck waits for it', () => {
		const road = createOccupancy(track);
		road.build([crossing(1, S)], [car(0, S - 60, 15), car(1, S - 8, 15)]);
		expect(road.decision(1, 0)?.yields).toBe(true);
		expect(road.decision(1, 1)?.yields).toBe(false);
		// the one that yields is held short of it; the truck may not go past where the one going first meets it
		expect(road.limit(car(0, S - 60, 15))).toBeLessThan(40);
		// (held short of the box of its way that the car's lane runs through: 14 m along it, less half the box)
		expect(road.allowance(0)).toBeCloseTo(12.5, 5);
	});

	it('stands once made, however fast the car is going after', () => {
		const road = createOccupancy(track);
		road.build([crossing(1, S)], [car(0, S - 60, 15)]);
		road.build([crossing(1, S)], [car(0, S - 20, 30)]);
		expect(road.decision(1, 0)?.yields).toBe(true);
	});

	it('is also a car queued behind one that gives way, so the truck never waits for one that cannot reach it', () => {
		const road = createOccupancy(track);
		// the second is fast enough that, on its own, it would not stop in time
		road.build([crossing(1, S)], [car(0, S - 40, 8), car(1, S - 48, 30)]);
		expect(road.decision(1, 0)?.yields).toBe(true);
		expect(road.decision(1, 1)?.yields).toBe(true);
		expect(road.allowance(0)).toBe(Infinity);
	});

	it('lets the truck on once the car that went first has gone by', () => {
		const road = createOccupancy(track);
		road.build([crossing(1, S)], [car(0, S - 8, 15)]);
		expect(road.allowance(0)).toBeCloseTo(12.5, 5);
		road.build([crossing(1, S)], [car(0, S + 12, 15)]);
		expect(road.allowance(0)).toBe(Infinity);
	});

	it('is a car in the pits on its way out too', () => {
		const road = createOccupancy(track);
		const rail = (sample: number) => {
			const xs: number[] = [];
			const ys: number[] = [];
			const along: number[] = [];
			for (let k = 0; k < 80; k++) {
				const b = at(sample + k, 0);
				xs.push(b.x);
				ys.push(b.y);
				along.push(k * track.step);
			}
			return { x: xs, y: ys, along, s: 0, at: 0 };
		};
		road.build([crossing(1, S)], [{ car: 3, speed: 6, rail: rail(S - 40) }]);
		expect(road.decision(1, 3)?.yields).toBe(true);
		expect(road.limit({ car: 3, speed: 6, rail: rail(S - 40) })).toBeLessThan(25);
	});

	it('is the younger of two trucks whose ways cross', () => {
		const road = createOccupancy(track);
		const old = crossing(1, S, 0, 0);
		const young = crossing(2, S, 5, 1);
		road.build([old, young], []);
		expect(road.allowance(0)).toBe(Infinity);
		expect(road.allowance(1)).toBeLessThan(12);
	});
});

describe('race control, with something lying or being worked on', () => {
	const wreck = (sample: number, across: number): Claim => ({
		kind: 'wreck',
		truck: -1,
		car: 0,
		key: 0,
		since: 0,
		boxes: [at(sample, across, 2.1, 0.95)]
	});

	it('leaves the gap beside it open where a car fits through, and finds where', () => {
		const road = createOccupancy(track);
		road.build([wreck(S, -3)], []);
		const [z] = road.zones;
		expect(z.open).toBe(true);
		expect(z.gapHi - z.gapLo).toBeGreaterThanOrEqual(FIT);
		expect(z.gapHi).toBeCloseTo(HALF_ROAD, 1);
	});

	it('closes the road where nothing fits by, for the field to stop short of', () => {
		const road = createOccupancy(track);
		road.build(
			[
				wreck(S, -1.5),
				{ kind: 'work', truck: 0, car: -1, key: 0, since: 0, boxes: [at(S + 1, 2, 5.6, 1.47)] }
			],
			[]
		);
		expect(road.zones).toHaveLength(1);
		expect(road.zones[0].open).toBe(false);
		const [ahead] = road.zonesAhead(S - 50);
		expect(ahead.d0).toBeGreaterThan(40);
		expect(ahead.d0).toBeLessThan(50);
	});
});
