const priority = { layover: 1, trip: 2, residence: 3 };
const uk = new Set(['ENG', 'SCT', 'WLS', 'NIR']);
export const mapCode = code => uk.has(code) ? 'GBR' : code;

export function residenceCities(travels) {
    const cities = new Map();
    for (const city of travels) {
        if (city.type !== 'residence') continue;
        const key = city.country_code + '/' + city.city;
        for (const { date } of city.visits) {
            if (!cities.has(key) || date < cities.get(key).since) {
                cities.set(key, { ...city, key, since: date });
            }
        }
    }
    return [...cities.values()].sort((a, b) => a.since.localeCompare(b.since));
}

export function snapshot(data, month, companion) {
    const matches = value => companion === 'all' || value === companion;
    const throughMonth = v => v.date.slice(0, 7) <= month;
    const travels = [];
    const cities = new Map();
    const countries = new Map();
    for (const t of data.travels) {
        if (!matches(t.companion)) continue;
        const visits = t.visits.filter(throughMonth);
        if (!visits.length) continue;
        travels.push({ ...t, visits });

        const code = mapCode(t.country_code);
        if (priority[t.type] > (priority[countries.get(code)] || 0)) countries.set(code, t.type);
        const key = t.country_code + '/' + t.city;
        if (!cities.has(key)) cities.set(key, { ...t, key, visits: [] });
        const city = cities.get(key);
        if (priority[t.type] > priority[city.type]) city.type = t.type;
        for (const v of visits) {
            city.visits.push({ ...v, city: t.city, country: t.country_name, code: t.country_code,
                type: t.type, companion: t.companion, badge_label: t.badge_label,
                custom_date_label: t.custom_date_label });
        }
    }
    const flights = data.flightData.map(f => ({
        ...f, types: f.types.filter(v => throughMonth(v) && matches(v.companion ?? f.companion))
    })).filter(f => f.types.length);
    return { travels, cities: [...cities.values()], countries, flights };
}

// Group in screen pixels so panning alone never changes cluster membership.
export function cluster(points) {
    const groups = [];
    for (const p of points) {
        const group = groups.find(g => Math.hypot(p.x - g.x, p.y - g.y) < 30);
        if (!group) {
            groups.push({ ...p, members: [p] });
            continue;
        }
        group.members.push(p);
        group.x += (p.x - group.x) / group.members.length;
        group.y += (p.y - group.y) / group.members.length;
    }
    for (const g of groups) {
        if (g.members.length > 1) g.key = g.members.map(p => p.key).sort().join('|');
    }
    return groups;
}

// Visits on the same date follow their `order`. Without one, a confirmed
// arrival comes after its departure stop and a move to a new residence last.
const rank = v => v.order ?? (v.location.type === 'residence' ? 1e9 : v.flight_from ? 1 : 0);
const chronological = (a,b) => a.date.localeCompare(b.date) || rank(a) - rank(b);
const tied = (a,b) => !!a && !!b && a.date === b.date && (a.order == null || b.order == null);

// Record order is not a flight log. Do not infer legs across dates shared
// without an `order`, repeated cities or visits omitted by the companion filter.
export function journey(travels, companion = 'all') {
    const visits = travels.flatMap(t => t.visits.map(v => ({
        ...v, location: t, coordinates: t.coordinates, city: t.city
    }))).sort(chronological);
    const matches = v => companion === 'all' || v.location.companion === companion;
    const events = [];
    visits.forEach((v,i) => {
        if (!matches(v)) return;
        const prev = visits[i-1];
        if (prev && matches(prev) && !tied(visits[i-2], prev) &&
            !tied(prev, v) && !tied(v, visits[i+1]) &&
            String(prev.coordinates) !== String(v.coordinates)) {
            v.from = prev.coordinates;
            v.fromCity = prev.city;
        }
        events.push(v);
    });
    return events;
}

const cityKey = loc => loc.country_code + '/' + loc.city;

// Route and story stops are separate from recorded visits. A residence remains the base
// until the next move, including when filtering by travel companion.
export function routeJourney(travels, companion = 'all', month = '9999-12') {
    const visits = journey(travels);
    const locations = new Map(travels.map(loc => [cityKey(loc), loc]));
    // Temporary residences can explicitly restore a previous base at the end
    // of the stay without adding another residence to the visit statistics.
    for (const stay of visits.filter(v => v.location.type === 'residence' && v.return_to)) {
        const location = locations.get(stay.return_to);
        if (!location || !stay.end_date || stay.end_date === 'Present') continue;
        visits.push({
            location, city: location.city, coordinates: location.coordinates,
            date: stay.end_date, returning: true, approximate: true, companion: stay.location.companion
        });
    }
    visits.sort(chronological);
    const scenes = [];
    const visible = v => companion === 'all' || (v.companion ?? v.location.companion) === companion;
    let base, trip;

    function depart(stop, origin) {
        const scene = { ...stop };
        delete scene.from;
        delete scene.fromCity;
        if (origin && String(origin.coordinates) !== String(stop.coordinates)) {
            scene.from = origin.coordinates;
            scene.fromCity = origin.city;
        }
        return scene;
    }

    // A route can pass through a city again without creating a second recorded visit.
    function connect(keys, origin, destination, date, companion) {
        let previous = origin;
        for (const [i, key] of keys.entries()) {
            const location = locations.get(key);
            if (!location || key === cityKey(previous.location)) continue;
            const next = locations.get(keys[i+1]) || destination.location;
            previous = depart({
                city: location.city, coordinates: location.coordinates, location, date,
                transit: true, companion, onward: next.city
            }, previous);
            scenes.push(previous);
        }
        return previous;
    }

    function finish(move) {
        if (!trip) return;
        const { stops, end } = trip;
        trip = null;
        const selected = stops.filter(visible);
        if (!selected.length) return;
        const first = selected[0];
        const outbound = first.depart_from;
        const origin = outbound && base
            ? connect(Array.isArray(outbound) ? outbound : [outbound], base, first, first.date, first.location.companion)
            : base;
        scenes.push(depart(first, origin));
        for (const stop of selected.slice(1)) {
            let previous = scenes.at(-1);
            const source = stop.flight_from || stop.route_from;
            // A leg can start somewhere other than the preceding stop, such as
            // the city a day trip set out from: pass through that place first.
            if (source && source !== cityKey(previous.location)) {
                previous = connect([source], previous, stop, stop.date, stop.location.companion);
            }
            const linked = source ? source === cityKey(previous.location) : stop.fromCity === previous.city;
            scenes.push(depart(stop, linked ? previous : null));
        }
        const last = selected.at(-1);
        if (move?.date === end) return last;
        if (!base || !selected.some(s => s.location.type === 'trip')) return;
        const via = selected.flatMap(s => s.return_via || []);
        const departure = connect(via, last, base, end, last.location.companion);
        const back = depart({
            city: base.city, coordinates: base.coordinates, location: base.location,
            date: end, returning: true, approximate: true, companion: last.location.companion
        }, departure);
        if (back.from) scenes.push(back);
    }

    for (const visit of visits) {
        if (visit.location.type === 'residence') {
            const arrival = finish(visit);
            if (visible(visit)) scenes.push(depart(visit, arrival || base));
            base = visit;
            continue;
        }
        // Merge overlapping stays and next-day transfers into a single outing.
        if (trip && visit.date > trip.end) {
            const transfer = visit.location.type === 'layover' || trip.stops.at(-1).location.type === 'layover';
            if (!transfer || Date.parse(visit.date) - Date.parse(trip.end) > 86400000) finish();
        }
        trip ??= { stops: [], end: visit.date };
        trip.stops.push(visit);
        const end = visit.end_date || visit.date;
        if (end > trip.end) trip.end = end;
    }
    finish();
    return scenes.filter(scene => scene.date.slice(0,7) <= month);
}
