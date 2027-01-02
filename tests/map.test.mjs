import { makeView } from "../src/projections.mjs";
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { snapshot, cluster, residenceCities, journey, routeJourney } from '../src/model.mjs';
import { decodeWorld } from '../src/geography.mjs';

const require = createRequire(import.meta.url);
const data = require('../data/data.json');
const d3 = require('../src/vendor/d3.min.js');
const topojson = require('../src/vendor/topojson-client.min.js');
const find = (state, name) => state.cities.find(c => c.city === name);

test('companion and calendar month apply to the same visit before grouping', () => {
    const couple = snapshot(data, '2018-04', 'partner');
    assert.deepEqual(find(couple, 'Paris').visits.map(v => v.date), ['2018-04-19']);
    assert.equal(find(snapshot(data, '2018-04', 'family'), 'Paris'), undefined);
    assert.ok(find(snapshot(data, '2018-03', 'partner'), 'Novosibirsk')
        .visits.some(v => v.date === '2018-03-31'));
});

test('priority only considers visible visits', () => {
    const before = snapshot(data, '2024-03', 'all');
    assert.equal(before.countries.get('QAT'), 'layover');
    assert.equal(find(before, 'Doha').type, 'layover');
    assert.equal(find(snapshot(data, '2025-12', 'all'), 'Doha').type, 'trip');
    assert.equal(find(snapshot(data, '2016-12', 'all'), 'Moscow').type, 'trip');
});

test('aviation filters individual events and respects missing companion data', () => {
    assert.equal(snapshot(data, '2018-11', 'all').flights.length, 0);
    assert.equal(snapshot(data, '2018-12', 'all').flights.length, 1);
    assert.equal(snapshot(data, '2018-12', 'solo').flights.length, 0);
});

test('clusters split as projected screen distance grows', () => {
    const groups = x => cluster([{key:'a', x:0, y:5}, {key:'b', x, y:5}]);
    assert.equal(groups(12)[0].members.length, 2);
    assert.equal(groups(60).length, 2);
});

for (const level of [110,50,10]) {
    test(`Natural Earth ${level}m has no inverted countries`, () => {
        const features = decodeWorld(require(`../data/maps/${level}m.json`), topojson, d3.geoArea);
        for (const f of features) assert.ok(d3.geoArea(f) < 2 * Math.PI, f.properties.name);
        assert.deepEqual(features.filter(f => d3.geoContains(f, [2.35,48.86])).map(f=>f.code), ['FRA']);
        if (level === 10) {
            const codes = new Set(features.map(f => f.code));
            for (const code of snapshot(data, '2026-12', 'all').countries.keys()) assert.ok(codes.has(code), code);
        }
    });
}

test('globe clips markers and geography together across rotations', () => {
    const view = makeView(d3, 'globe', 1200, 800, [0,0]);
    const point = {type:'Point', coordinates:[170,0]};
    assert.equal(view.point(point.coordinates), null);
    assert.equal(view.path(point), null);
    view.rotate([-170,0]);
    assert.ok(view.path(point));
    assert.ok(view.point(point.coordinates));
    assert.equal(view.point([0,0]), null);
});

test('dual hemispheres cover all cities, including after rotation and in portrait', () => {
    for (const [width,height] of [[1300,800],[390,844]]) {
        const view = makeView(d3, 'dual', width, height, [120,0]);
        for (const rotation of [[120,0],[38,43],[-170,-80]]) {
            view.rotate(rotation);
            for (const {coordinates} of data.travels) {
                const xy = view.point(coordinates);
                assert.ok(d3.geoDistance(view.invert(xy),coordinates) < 1e-6);
                assert.ok(xy[0] >= 0 && xy[0] <= width && xy[1] >= 0 && xy[1] <= height);
            }
        }
    }
});

test('home rings represent great-circle distances from the selected city', () => {
    const tomsk = data.travels.find(t => t.city === 'Tomsk').coordinates;
    const view = makeView(d3, 'home', 1300, 800, [0,0], tomsk);
    const { x, y, radius } = view.circles[0];
    assert.ok(Math.hypot(view.point(tomsk)[0] - x, view.point(tomsk)[1] - y) < 1e-6);
    for (const {coordinates} of data.travels) {
        const [px,py] = view.point(coordinates);
        const distance = Math.hypot(px-x,py-y) * Math.PI / radius;
        assert.ok(Math.abs(distance - d3.geoDistance(tomsk,coordinates)) < 1e-6);
    }
});

test('home choices are unique and ordered by first residence, ignoring earlier trips', () => {
    const moscow = data.travels.find(t => t.city === 'Moscow' && t.type === 'residence');
    const later = { ...moscow, visits: [{ date: '2025-01-01' }] };
    const cities = residenceCities([...data.travels, later]);
    assert.deepEqual(cities.map(c => c.city),
        ['Tomsk', 'Daejeon', 'Kiev', 'Malaga', 'Limassol', 'Moscow', 'London']);
});

test('raw visits skip same-day ambiguity, repeated locations and filtered gaps', () => {
    const events = journey(data.travels);
    const at = (date, list = events) => list.find(e => e.date === date);
    assert.equal(at('2012-12-15').from, undefined);
    const place = (city, x, visit) => ({ country_code: 'AAA', city, coordinates: [x,0], type: 'trip', visits: [visit] });
    const sameDay = order => journey([
        place('A', 0, { date: '2000-01-01' }),
        place('B', 1, { date: '2000-02-01', ...order && { order: 1 } }),
        place('C', 2, { date: '2000-02-01', ...order && { order: 2 } }),
        place('D', 3, { date: '2000-02-02' })
    ]).map(e => e.fromCity);
    assert.deepEqual(sameDay(false), [undefined, undefined, undefined, undefined]);
    assert.deepEqual(sameDay(true), [undefined, 'A', 'B', 'C']);
    assert.equal(at('2024-03-20').fromCity, 'Doha');
    assert.equal(at('2024-03-27').fromCity, 'Victoria');
    const family = journey(data.travels, 'family');
    assert.equal(at('2025-12-16', family).from, undefined);
    assert.equal(at('2026-10-05', family).fromCity, 'Antalya');
});

test('geodesic routes can be projected across the date line and both hemispheres', () => {
    const route = { type:'LineString', coordinates:[[165,40],[-160,40]] };
    for (const type of ['mercator','natural','globe','dual','home','flat']) {
        const view = makeView(d3,type,1000,720,[180,0],[84.9562,56.501]);
        const path = view.path(route);
        assert.ok(path && !path.includes('NaN'), type);
        if (type === 'mercator') assert.equal(path.match(/M/g).length,2);
    }
});

test('story returns to the most recent residence across gaps and companion filters', () => {
    const story = routeJourney(data.travels, 'all', '2026-12');
    const after = date => story[story.findIndex(e => e.date === date && !e.returning)+1];
    const home = date => story.find(e => e.returning && e.date >= date);
    assert.equal(home('2011-12-15').city,'Tomsk');
    assert.equal(home('2017-09-06').city,'Tomsk');
    assert.equal(after('2019-07-06').city,'Moscow');
    const family = routeJourney(data.travels, 'family', '2026-12');
    assert.equal(family[0].fromCity, 'London');
    assert.equal(family.at(-1).city,'London');
    assert.equal(family.at(-1).fromCity,'Paris');
    assert.ok(family.at(-1).returning);
    assert.equal(family.at(-1).date,'2026-10-11');
    assert.equal(story.filter(e => !e.returning && !e.transit).length,
        journey(data.travels).length);
});

test('Malaga returns to Tomsk on the last day of the stay until the move to Limassol', () => {
    for (const filter of ['all', 'solo']) {
        const through = month => routeJourney(data.travels, filter, month);
        assert.equal(through('2014-05').at(-1).city, 'Malaga');
        const june = through('2014-06');
        const back = june.at(-1);
        assert.equal(back.date, '2014-06-13');
        assert.ok(back.returning);
        assert.equal(back.fromCity, 'Moscow');
        assert.equal(back.city, 'Tomsk');
        assert.deepEqual(june.slice(-3).map(e => e.city), ['Malaga','Moscow','Tomsk']);
    }
    for (const filter of ['all', 'solo', 'partner']) {
        const trips = routeJourney(data.travels, filter).filter(e =>
            e.date > '2014-06-13' && e.date < '2018-04-26');
        assert.equal(trips[0].fromCity, 'Tomsk');
        assert.ok(trips.every(e => !e.returning || e.city === 'Tomsk'));
        assert.ok(!trips.some(e => e.city === 'Malaga' || e.fromCity === 'Malaga'));
    }
});

test('story keeps transfers and nested day trips together and respects the cutoff', () => {
    const story = routeJourney(data.travels, 'partner', '2024-03');
    assert.deepEqual(story.slice(-4).map(e=>e.city),['Doha','Victoria','Doha','London']);
    const nice = story.findIndex(e=>e.city==='Nice');
    const riviera = story.slice(nice, nice+7);
    assert.deepEqual(riviera.map(e=>e.city),['Nice','Sanremo','Nice','Monaco','Nice','Cannes','London']);
    assert.deepEqual(riviera.map(e=>e.location.type),['trip','trip','layover','trip','layover','trip','residence']);
    assert.equal(riviera.at(-1).date,'2020-08-08');
    assert.deepEqual(find(snapshot(data,'2020-08','partner'),'Nice').visits.map(v=>v.type).sort(),['layover','layover','trip']);
    const partial = routeJourney(data.travels, 'family', '2025-05');
    assert.equal(partial.at(-1).city,'Kemer');
});

test('Mercator shows all Russian geometry on the same side of the Bering Strait', () => {
    const view = makeView(d3,'mercator',1340,800);
    for (const level of [110,50,10]) {
        const features = decodeWorld(require(`../data/maps/${level}m.json`),topojson,d3.geoArea);
        const russia = features.find(f=>f.code==='RUS');
        const xs = russia.geometry.coordinates.flat(2).map(c=>view.point(c)[0]);
        assert.ok(Math.min(...xs)>670 && Math.max(...xs)<1340);
    }
    assert.ok(view.point([-168.1,65.6])[0]<100);
});

test('routes and story share the early Tomsk returns without extra recorded visits', () => {
    for (const companion of ['all','solo']) {
        const stops = routeJourney(data.travels, companion, '2010-08');
        const cities = ['Tomsk','Novosibirsk','Seoul','Daejeon','Seoul','Novosibirsk','Tomsk','Moscow','Kiev','Moscow','Tomsk'];
        assert.deepEqual(stops.map(v => v.city), cities);
        assert.deepEqual(stops.slice(1).map(v => v.fromCity), cities.slice(0,-1));
        assert.deepEqual(stops.filter(v => v.returning).map(v => v.date), ['1999-12-31','2010-08-07']);
        assert.equal(routeJourney(data.travels, companion, '1999-11').at(-1).city, 'Daejeon');
        assert.equal(routeJourney(data.travels, companion, '2010-07').at(-1).city, 'Kiev');
    }
    const current = snapshot(data, '2010-08', 'all');
    assert.equal(find(current, 'Tomsk').visits.length, 1);
    const paris = routeJourney(data.travels, 'family').at(-2);
    assert.equal(paris.city, 'Paris');
    assert.equal(paris.fromCity, 'London');
});

test('every leg starts at the preceding stop or a hidden move', () => {
    const residences = data.travels.filter(t => t.type === 'residence');
    const moves = journey(residences).flatMap(stay => {
        if (!stay.return_to) return [stay];
        const home = residences.find(t => t.country_code + '/' + t.city === stay.return_to);
        assert.ok(home, stay.return_to);
        return [stay, { date: stay.end_date, location: home, city: home.city, coordinates: home.coordinates }];
    }).sort((a,b) => a.date.localeCompare(b.date));
    for (const companion of new Set(['all', ...data.travels.map(t => t.companion)])) {
        const events = routeJourney(data.travels, companion);
        {
            for (const [i, event] of events.entries()) {
                const previous = events[i-1];
                const hiddenMove = companion !== 'all' && moves.findLast(move =>
                    move.location.companion !== companion && move.date <= event.date &&
                    (!previous || move.date > previous.date));
                const origin = hiddenMove || previous;
                const label = companion + ' ' + event.date + ' → ' + event.city;
                if (!origin || String(origin.coordinates) === String(event.coordinates)) {
                    assert.equal(event.from, undefined, label);
                    continue;
                }
                assert.equal(event.fromCity, origin.city, label);
                assert.deepEqual(event.from, origin.coordinates, label);
            }
        }
    }
});

test('Tomsk legs are recorded via Moscow or Novosibirsk', () => {
    // Story Mode plays the recorded route: the data holds no playback-only stops.
    assert.equal(data.transit_rules, undefined);
    assert.equal(data.transit_hubs, undefined);
    assert.ok(!data.travels.some(t => t.visits.some(v => 'via' in v || 'depart_from' in v || 'return_via' in v)));
    assert.ok(!routeJourney(data.travels).some(e => e.transit));
    for (const companion of ['all','solo','partner','family']) {
        const routes = routeJourney(data.travels, companion);
        for (const e of routes) {
            if (!e.fromCity || ![e.city, e.fromCity].includes('Tomsk')) continue;
            const other = e.city === 'Tomsk' ? e.fromCity : e.city;
            assert.ok(['Moscow','Novosibirsk'].includes(other), companion + ' ' + e.date + ' ' + other);
        }
        for (const e of routes) {
            if (e.city !== 'Novosibirsk' && e.fromCity !== 'Novosibirsk') continue;
            const other = e.city === 'Novosibirsk' ? e.fromCity : e.city;
            assert.ok(['Tomsk','Seoul','Moscow'].includes(other), e.date + ' ' + other);
        }
    }
    const routes = routeJourney(data.travels);
    assert.deepEqual(routes.slice(0,11).map(e => e.city),
        ['Tomsk','Novosibirsk','Seoul','Daejeon','Seoul','Novosibirsk','Tomsk','Moscow','Kiev','Moscow','Tomsk']);
    // Weekend trips to Novosibirsk go straight there and back.
    const direct = routes.filter(e => e.city === 'Novosibirsk' && e.fromCity === 'Tomsk').map(e => e.date);
    assert.deepEqual(direct, ['1994-01-01','2015-10-24','2017-03-04','2017-03-26','2017-08-11','2018-03-31']);
    for (const date of direct.slice(1)) {
        const i = routes.findIndex(e => e.date === date && e.city === 'Novosibirsk');
        assert.equal(routes[i+1].city, 'Tomsk');
        assert.equal(routes[i+1].fromCity, 'Novosibirsk');
    }
    const spring = routes.filter(e => e.date >= '2016-03-19' && e.date <= '2016-03-27').map(e => e.city);
    assert.deepEqual(spring, ['Moscow','Saint Petersburg','Moscow','Novosibirsk','Tomsk']);
});

test('recorded layovers on a shared or approximate date follow their order', () => {
    for (const [own, start, end, hub, city] of [
        ['partner', '2022-12-15', '2022-12-22', 'Dubai', 'Mauritius'],
        ['solo', '2025-11-02', '2025-11-07', 'Frankfurt', 'Buenos Aires']
    ]) {
        for (const companion of ['all', own]) {
            const stops = routeJourney(data.travels, companion).filter(e => e.date >= start && e.date <= end);
            assert.deepEqual(stops.map(e => e.city), [hub, city, hub, 'London']);
            assert.deepEqual(stops.map(e => e.fromCity), ['London', hub, city, hub]);
            assert.ok(stops.every(e => !e.transit));
        }
    }
    assert.equal(find(snapshot(data, '2025-11', 'solo'), 'Frankfurt').visits.length, 2);
    const dubai = find(snapshot(data, '2022-12', 'partner'), 'Dubai');
    assert.equal(dubai.type, 'trip');
    assert.deepEqual(dubai.visits.filter(v => v.type === 'layover').map(v => v.date).sort(), ['2018-12-08','2022-12-15','2022-12-22']);
    // Every date shared by several visits is ordered, so no leg is ambiguous.
    const visits = data.travels.flatMap(t => t.visits);
    for (const v of visits) {
        const sameDay = visits.filter(o => o.date === v.date);
        if (sameDay.length === 1) continue;
        assert.deepEqual(sameDay.map(o => o.order).sort(), sameDay.map((o,i) => i+1), v.date);
    }
});

test('Vilnius flights follow confirmed directions even when dates coincide', () => {
    const flights = [
        ['2014-02-25', 'Vilnius', 'Oslo', 'Malaga'],
        // No direct flights between Vilnius and Malaga: Helsinki both ways.
        ['2014-04-14', 'Helsinki', 'Vilnius', 'Helsinki'],
        ['2014-05-14', 'Belek', 'Vilnius', 'Malaga']
    ];
    for (const companion of ['all', 'solo']) {
        const events = routeJourney(data.travels, companion, '2014-05');
        {
            for (const [date, origin, destination, next] of flights) {
                const i = events.findIndex(e => e.date === date && e.city === destination);
                assert.ok(i > 0, destination);
                assert.equal(events[i-1].city, origin);
                assert.equal(events[i].fromCity, origin);
                assert.deepEqual(events[i].from, events[i-1].coordinates);
                assert.equal(events[i+1].city, next);
                assert.equal(events[i+1].fromCity, destination);
                const home = events.slice(i+1).find(e => e.location.type === 'residence');
                assert.equal(home.city, 'Malaga');
                assert.equal(home.fromCity, next === 'Malaga' ? destination : next);
            }
        }
    }
});

test('confirmed itineraries remain continuous', () => {
    const trips = [
        ['solo', '2016-06-21', '2016-07-19', ['Moscow','Los Angeles','Seattle','New York','Moscow','Tomsk']],
        ['solo', '2017-05-13', '2017-06-14', ['Moscow','Los Angeles','Seattle','New York','Moscow','Tomsk']],
        ['solo', '2017-07-13', '2017-07-17', ['Moscow','Helsinki','Moscow','Tomsk']],
        ['partner', '2017-09-06', '2017-09-14', ['Moscow','Prague','Moscow','Tomsk']],
        ['partner', '2018-04-18', '2018-04-26', ['Moscow','Limassol','Paris','Limassol']],
        ['partner', '2018-12-03', '2018-12-12', ['Manama','Dubai','Abu Dhabi','Dubai','Manama','Limassol']],
        ['partner', '2019-04-01', '2019-04-15', ['Athens','Munich','Aachen','Brussels','Amsterdam','Limassol']]
    ];
    for (const [companion,start,end,expected] of trips) {
        for (const filter of ['all',companion]) {
            const events = routeJourney(data.travels, filter);
            {
                const stops = events.filter(e => e.date >= start && e.date <= end);
                assert.deepEqual(stops.map(e => e.city), expected, filter + ' ' + start);
                assert.equal(stops[0].fromCity,start >= '2018-12' ? 'Limassol' : 'Tomsk');
                for (const [i,stop] of stops.entries()) {
                    if (i) assert.deepEqual(stop.from, stops[i-1].coordinates,stop.city);
                }
            }
        }
    }
    const visited = snapshot(data,'2019-04','all');
    assert.deepEqual(find(visited,'Manama').visits.map(v=>v.date).sort(),['2018-12-03','2018-12-12']);
    assert.equal(find(visited,'Athens').visits.length,1);
    const states = find(snapshot(data,'2016-07','solo'),'Los Angeles').visits.length +
        find(snapshot(data,'2016-07','solo'),'New York').visits.length;
    assert.equal(states,2);
});

test('Home Centered grid radiates from the local center for every residence', () => {
    const grid = d3.geoGraticule().step([30,30])();
    for (const city of residenceCities(data.travels)) {
        const view = makeView(d3,'home',1200,800,[0,0],city.coordinates);
        const {x,y,radius} = view.circles[0];
        const rays = view.gridPath(grid).split('M').slice(1);
        assert.equal(rays.length,12);
        for (const ray of rays) {
            const [start,finish] = ray.split('L');
            assert.equal(start, [x,y].join(','));
            const [a,b] = finish.split(',').map(Number);
            assert.ok(Math.abs(Math.hypot(a-x,b-y)-radius)<1e-6);
        }
    }
});
