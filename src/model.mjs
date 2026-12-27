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
