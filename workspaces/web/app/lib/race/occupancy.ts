import { HALF_CAR, HALF_ROAD, HALF_CORRIDOR, NOSE, lateral, nearest, type Track } from './track';

// Who has which piece of the road, under caution: the one picture the drivers,
// the cars in the pits and the tow trucks all go by, so that none of them has
// to guess at another, and no two of them wait for each other.
//
// Everything that takes up road is a claim on it, a chain of boxes in the
// world: a wreck lying where it stopped; a truck at work, with the wreck it
// is lifting and the reach of its crane; a truck, where it is; and a truck's
// way ahead, as far as it means to go in the next few seconds, which it has
// the right to. Race control turns what is lying and what is being worked on
// into zones, each with the gap left beside it, if there is one a car can
// get through, and where to stop short of it if not.
//
// A truck's way ahead is given way to by every car that can stop short of it
// without a fright; one that cannot is let go by first, and the truck waits
// for it. That is decided once for each car and each way, in the order the
// cars come up to it, and not changed after: so a car that yields stays
// yielding, one that goes goes, and a car queued behind one that yields
// yields too, rather than be waited for by a truck it can never reach.

/** A rectangle in the world, by its middle, the way it faces and half its length and width; `at` is how far along its owner's way it is (m). */
export type Box = {
	x: number;
	y: number;
	angle: number;
	long: number;
	wide: number;
	at: number;
	/** The track sample it is near, if its owner knows: where to start looking for it from. */
	near?: number;
};

export type ClaimKind = 'wreck' | 'work' | 'body' | 'way';

/** A claim on the road: by a truck (its index) or a wreck (its car's index). */
export type Claim = {
	kind: ClaimKind;
	truck: number;
	car: number;
	/** The same for as long as it is the same claim: a truck's way is a new claim each time it takes a new one. */
	key: number;
	/** When it was first made: of two trucks' ways, the older is given way to. */
	since: number;
	boxes: Box[];
};

/** A box as the track counts: the sample nearest its middle, how many metres of the lap it covers behind and ahead of that, and across. */
type Span = { s: number; back: number; ahead: number; lo: number; hi: number; on: boolean };

/** Something that may have to give way to a truck's way: a car on the track, or one on its way through the pits. */
export type Party =
	| { car: number; speed: number; track: { sample: number; lo: number; hi: number } }
	| {
			car: number;
			speed: number;
			/** Its way through the pits, how far along it it is, and the point of it it is at, to look on from. */
			rail: { x: number[]; y: number[]; along: number[]; s: number; at: number };
	  };

/** A stretch of road with something lying or being worked on in it: where it starts and ends, the gap beside it, and whether a car gets through that. */
export type Zone = {
	s0: number;
	s1: number;
	lo: number;
	hi: number;
	open: boolean;
	gapLo: number;
	gapHi: number;
};

/** How hard a car brakes to give way to a truck (m/s²), and how much more than that it may need and still be counted on to. */
export const YIELD_BRAKE = 5;
export const YIELD_SLACK = 2;
/** How far short of a truck's way (m) a car that gives way stops, and how far short of a closed zone. */
export const SHORT = 2;
/** (well back, as marshals hold a field, leaving the truck room to pull up across the road to the wreck) */
export const HOLD = 35;
/** Room (m) a car going by keeps from anything in a zone, either side, and so the narrowest gap it goes through. */
export const BY = 0.45;
export const FIT = 2 * (HALF_CAR + BY);
/** Slower than this (m/s), a car is stopped: not coming, and not waited for. */
export const STOPPED = 0.3;
/** How far ahead (m) a car in the pits, going at the lane's speed, looks along its way. */
const RAIL_SIGHT = 60;
/** The furthest ahead (m) anyone looks at the road. */
export const SIGHT = 150;

export type Occupancy = ReturnType<typeof createOccupancy>;

export function createOccupancy(track: Track) {
	const { n, step } = track;
	/** Metres from one sample on to another, the short way round: negative if it is behind. */
	const along = (from: number, to: number) => (((to - from + n * 1.5) % n) - n / 2) * step;

	let claims: Claim[] = [];
	let spans: Span[][] = [];
	let zones: Zone[] = [];
	/** Each car's decision for each truck's way: given way to, or gone by first; and the box of the way it meets. */
	const decided = new Map<string, { yields: boolean; box: number }>();
	/** The parties as of the last build, by car. */
	let parties = new Map<number, Party>();
	/** How far each party is from the first box of each way it meets, this step (m): `${key}:${car}`. */
	const reach = new Map<string, { d: number; box: number }>();

	function project(box: Box, hint: number): Span {
		// by the middle of each end of it and of it, each with its width either
		// side: a box the length of a truck laid along a bend follows it, as the
		// truck does, and one laid across the road reaches across it
		const [cos, sin] = [Math.cos(box.angle), Math.sin(box.angle)];
		const s = nearest(track, box.x, box.y, hint);
		let [back, ahead, lo, hi, on] = [0, 0, Infinity, -Infinity, false];
		for (const f of [-1, 0, 1]) {
			const px = box.x + cos * f * box.long;
			const py = box.y + sin * f * box.long;
			const k = f === 0 ? s : nearest(track, px, py, s);
			const d = along(s, k);
			back = Math.max(back, -d);
			ahead = Math.max(ahead, d);
			const across = lateral(track, px, py, k);
			// (and its width, as it lies against the road there)
			const skew = box.angle - Math.atan2(track.ty[k], track.tx[k]);
			const half = box.wide * Math.abs(Math.cos(skew));
			lo = Math.min(lo, across - half);
			hi = Math.max(hi, across + half);
			if (Math.abs(across) - half < HALF_CORRIDOR) on = true;
		}
		return { s, back: back + box.wide + step, ahead: ahead + box.wide + step, lo, hi, on };
	}

	/** Whether a point is in a box, made bigger by `margin` all round. */
	function inside(box: Box, px: number, py: number, margin: number) {
		const [dx, dy] = [px - box.x, py - box.y];
		const [cos, sin] = [Math.cos(box.angle), Math.sin(box.angle)];
		return (
			Math.abs(dx * cos + dy * sin) < box.long + margin &&
			Math.abs(dy * cos - dx * sin) < box.wide + margin
		);
	}

	/** How far a party is from a box (m, to the front of it): null if the box is not in its way. */
	function distance(party: Party, box: Box, span: Span): number | null {
		if ('track' in party) {
			const { sample, lo, hi } = party.track;
			if (!span.on || span.hi < lo || span.lo > hi) return null;
			const rel = along(sample, span.s);
			// (one wholly behind it is nothing to it; one it is alongside already it is in)
			if (rel + span.ahead < -NOSE) return null;
			return Math.max(-1, rel - span.back - NOSE);
		}
		const { x, y, along: at, s, at: from } = party.rail;
		// (a box nowhere near where it is going is not in its way)
		const k0 = Math.min(Math.max(0, from), x.length - 1);
		if (Math.hypot(box.x - x[k0], box.y - y[k0]) > SIGHT + box.long + NOSE) return null;
		if (Math.hypot(box.x - x[k0], box.y - y[k0]) > RAIL_SIGHT + box.long + NOSE) return null;
		// (along it a metre at a time: its points are closer than that)
		const stride = Math.max(
			1,
			Math.round(1 / Math.max(0.05, at[Math.min(k0 + 1, at.length - 1)] - at[k0]))
		);
		for (let k = Math.max(0, from - stride); k < x.length; k += stride) {
			if (at[k] - s > RAIL_SIGHT) break;
			if (at[k] < s - NOSE) continue;
			if (inside(box, x[k], y[k], HALF_CAR + 0.3 + 0.5)) return Math.max(-1, at[k] - s - NOSE);
		}
		return null;
	}

	/** Who meets a way first, by party, and how far each is from it. */
	function meets(claim: Claim, index: number) {
		const out: { party: Party; d: number; box: number }[] = [];
		for (const party of parties.values()) {
			let best: { d: number; box: number } | null = null;
			for (let b = 0; b < claim.boxes.length; b++) {
				const d = distance(party, claim.boxes[b], spans[index][b]);
				if (d !== null && (!best || d < best.d)) best = { d, box: b };
			}
			if (best && best.d < SIGHT) out.push({ party, ...best });
		}
		return out.sort((a, b) => a.d - b.d || a.party.car - b.party.car);
	}

	function overlapping(a: Party, b: Party) {
		if ('track' in a && 'track' in b) return a.track.hi > b.track.lo && a.track.lo < b.track.hi;
		return 'rail' in a && 'rail' in b;
	}

	/**
	 * Decides, for each truck's way and each party it meets, who gives way: in
	 * the order they come up to it, one that can stop short of it at YIELD_BRAKE
	 * (give or take YIELD_SLACK) does, and so does one queued behind another
	 * that does; one that cannot goes first. A decision once made stands.
	 */
	function classify() {
		reach.clear();
		const live = new Set<string>();
		claims.forEach((claim, index) => {
			if (claim.kind !== 'way') return;
			const met = meets(claim, index);
			const yielding: Party[] = [];
			for (const { party, d, box } of met) {
				const id = `${claim.key}:${party.car}`;
				live.add(id);
				reach.set(id, { d, box });
				let decision = decided.get(id);
				const stops = party.speed ** 2 / (2 * YIELD_BRAKE) - YIELD_SLACK <= d - SHORT;
				const queued = yielding.some((other) => overlapping(other, party));
				// One already level with the truck's way (just ahead of the truck, or
				// beside where it is going) cannot give way to it by stopping there:
				// it goes on, and the truck follows it, or goes by it as close as it
				// can, which it makes sure of itself.
				const ahead = d <= 0;
				if (ahead) {
					decision = { yields: false, box };
					decided.set(id, decision);
				} else if (!decision) {
					decision = { yields: stops || queued, box };
					decided.set(id, decision);
				} else if (!decision.yields && (queued || (stops && d > SHORT))) {
					// One that was to go first but has since come to be able to
					// stop short of it (held up itself, say) gives way after all:
					// a decision only ever changes towards giving way, so the truck
					// is never left waiting for a car that has stopped.
					decision.yields = true;
				}
				if (decision.yields) yielding.push(party);
			}
		});
		for (const id of decided.keys()) if (!live.has(id)) decided.delete(id);
	}

	/** Merges what is lying or being worked on into zones along the road, and finds the gap beside each. */
	function zone() {
		const parts = claims
			.map((claim, index) => ({ claim, index }))
			.filter(({ claim }) => claim.kind === 'wreck' || claim.kind === 'work')
			.flatMap(({ index }) => spans[index].filter((span) => span.on))
			.map((span) => ({
				s0: span.s - span.back / step,
				s1: span.s + span.ahead / step,
				lo: span.lo,
				hi: span.hi
			}));
		parts.sort((a, b) => a.s0 - b.s0);
		zones = [];
		for (const part of parts) {
			const last = zones[zones.length - 1];
			if (last && along(last.s1, part.s0) < 4) {
				last.s1 = along(last.s1, part.s1) > 0 ? part.s1 : last.s1;
				last.lo = Math.min(last.lo, part.lo);
				last.hi = Math.max(last.hi, part.hi);
				(last as Zone & { spans: [number, number][] }).spans.push([part.lo, part.hi]);
			} else {
				zones.push({
					...part,
					open: false,
					gapLo: 0,
					gapHi: 0,
					spans: [[part.lo, part.hi]]
				} as Zone);
			}
		}
		for (const z of zones as (Zone & { spans: [number, number][] })[]) {
			z.spans.sort((a, b) => a[0] - b[0]);
			let edge = -HALF_ROAD;
			let best: [number, number] = [0, 0];
			for (const [lo, hi] of z.spans) {
				if (lo - edge > best[1] - best[0]) best = [edge, lo];
				edge = Math.max(edge, hi);
			}
			if (HALF_ROAD - edge > best[1] - best[0]) best = [edge, HALF_ROAD];
			[z.gapLo, z.gapHi] = best;
			z.open = best[1] - best[0] >= FIT;
			z.s0 = ((Math.floor(z.s0) % n) + n) % n;
			z.s1 = ((Math.ceil(z.s1) % n) + n) % n;
		}
	}

	return {
		/** Takes in this step's claims and parties, and works out the zones and who gives way to whom. Call each step before anyone moves. */
		build(next: Claim[], who: Party[]) {
			if (!next.length && !claims.length) return;
			claims = next;
			const hint = (box: Box) => box.near ?? nearest(track, box.x, box.y);
			spans = claims.map((claim) => {
				let last = -1;
				return claim.boxes.map((box) => {
					const span = project(box, last < 0 ? hint(box) : last);
					last = span.s;
					return span;
				});
			});
			parties = new Map(who.map((party) => [party.car, party]));
			zone();
			classify();
		},

		get claims() {
			return claims;
		},
		get zones() {
			return zones;
		},

		/** The zones ahead of a car on the track within `sight` metres, nearest first, each with how far it is to the start and to the end of it. */
		zonesAhead(sample: number, sight = SIGHT) {
			return zones
				.map((z) => ({ ...z, d0: along(sample, z.s0), d1: along(sample, z.s1) }))
				.filter((z) => z.d1 > -NOSE && z.d0 < sight)
				.sort((a, b) => a.d0 - b.d0);
		},

		/**
		 * How fast a party may go: no faster than stops it short of a truck's way
		 * it gives way to, and short of any truck where it is, in its way. (What
		 * is lying or being worked on is a zone, gone by or stopped short of as
		 * race control has it.)
		 */
		limit(party: Party) {
			let most = Infinity;
			claims.forEach((claim, index) => {
				if (claim.truck < 0) return;
				if (claim.kind === 'way') {
					const id = `${claim.key}:${party.car}`;
					const decision = decided.get(id);
					if (!decision?.yields) return;
					const d = reach.get(id)?.d ?? Infinity;
					most = Math.min(most, Math.sqrt(2 * YIELD_BRAKE * Math.max(0, d - SHORT)));
				} else if (claim.kind === 'body') {
					claim.boxes.forEach((box, b) => {
						// (a truck it is level with or past it drives on away from)
						if ('track' in party && along(party.track.sample, spans[index][b].s) <= 0) return;
						const d = distance(party, box, spans[index][b]);
						if ('rail' in party && d !== null && d <= -1) return;
						if (d !== null)
							most = Math.min(most, Math.sqrt(2 * YIELD_BRAKE * 2 * Math.max(0, d - 1)));
					});
				}
			});
			return most;
		},

		/**
		 * How far along its way (m) a truck may go: up to short of the first
		 * box of it that a party going first has yet to go by, and short of
		 * where its way meets an older truck's.
		 */
		allowance(truck: number) {
			let most = Infinity;
			claims.forEach((claim) => {
				if (claim.truck !== truck || claim.kind !== 'way') return;
				for (const [id, decision] of decided) {
					if (decision.yields || !id.startsWith(`${claim.key}:`)) continue;
					// (one that no longer meets it has gone by; one that has stopped is
					// not coming, and is gone by as close as the truck can get by it,
					// which it makes sure of itself, wheel by wheel: recovery.ts)
					const met = reach.get(id);
					if (!met) continue;
					const party = parties.get(+id.slice(id.indexOf(':') + 1));
					if (party && Math.abs(party.speed) < STOPPED) continue;
					const box = claim.boxes[met.box];
					most = Math.min(most, box.at - box.long);
				}
				// and an older truck's claims, where they cross its way
				for (const other of claims) {
					if (other.truck < 0 || other.truck === truck) continue;
					const older =
						other.since < claim.since || (other.since === claim.since && other.truck < truck);
					if (!older && other.kind === 'way') continue;
					for (const box of claim.boxes) {
						if (box.at >= most) break;
						if (other.boxes.some((o) => overlap(o, box))) {
							most = Math.min(most, box.at - box.long);
							break;
						}
					}
				}
			});
			return Math.max(0, most);
		},

		/** For tests and the harness: the decision a car has for a truck's way, if any. */
		decision(key: number, car: number) {
			return decided.get(`${key}:${car}`);
		},
		along
	};
}

/** Whether two boxes overlap (by their corners in each other, near enough for boxes the size of trucks and cars). */
export function overlap(a: Box, b: Box) {
	return (
		corners(a).some(([x, y]) => within(b, x, y)) || corners(b).some(([x, y]) => within(a, x, y))
	);
}

function corners(box: Box): [number, number][] {
	const [cos, sin] = [Math.cos(box.angle), Math.sin(box.angle)];
	const out: [number, number][] = [[box.x, box.y]];
	for (const [f, w] of [
		[1, 1],
		[1, -1],
		[-1, 1],
		[-1, -1],
		[0, 1],
		[0, -1],
		[1, 0],
		[-1, 0]
	])
		out.push([
			box.x + cos * f * box.long - sin * w * box.wide,
			box.y + sin * f * box.long + cos * w * box.wide
		]);
	return out;
}

function within(box: Box, px: number, py: number) {
	const [dx, dy] = [px - box.x, py - box.y];
	const [cos, sin] = [Math.cos(box.angle), Math.sin(box.angle)];
	return Math.abs(dx * cos + dy * sin) <= box.long && Math.abs(dy * cos - dx * sin) <= box.wide;
}
