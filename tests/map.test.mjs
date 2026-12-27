import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { snapshot, cluster } from '../src/model.mjs';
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
