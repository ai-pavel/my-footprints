import { islandLayer } from './islands.js';
import { cluster } from './model.mjs';
import { decodeWorld } from './geography.mjs';

const levels = new Map();
function geography(level) {
    if (!levels.has(level)) {
        levels.set(level, d3.json(`data/maps/${level}m.json`).then(world => {
            return decodeWorld(world, topojson, d3.geoArea);
        }).catch(error => { levels.delete(level); throw error; }));
    }
    return levels.get(level);
}

export function createMap({ showTooltip, hideTooltip, countryClick, cityClick }) {
    const container = document.querySelector('#map-container');
    const svg = d3.select(container).append('svg').attr('width', '100%').attr('height', '100%');
    const land = svg.append('g').attr('id', 'country-layer');
    const drawIslands = islandLayer(svg, countryClick, showTooltip, hideTooltip);
    const dots = svg.append('g').attr('id', 'dot-layer');
    const aviation = svg.append('g').attr('id', 'aviation-layer');
    const radius = d3.scaleSqrt().domain([1, 10]).range([4, 9]).clamp(true);
    let width, height, projection, state, transform = d3.zoomIdentity;
    let requested, frame, projected, paths = new Map();
    const zoom = d3.zoom().scaleExtent([1, 15])
        .on('zoom', event => {
            transform = event.transform;
            hideTooltip();
            if (!frame) frame = requestAnimationFrame(renderView);
        }).on('end', detail);
    svg.call(zoom);

    function paint() {
        land.selectAll('path').attr('class', f => {
            const type = state.countries.get(f.code);
            return 'country ' + (type === 'trip' ? 'visited' : type || '');
        });
    }

    async function detail() {
        const level = transform.k >= 6 ? 10 : transform.k >= 2 ? 50 : 110;
        if (requested === level) return;
        requested = level;
        try {
            const features = await geography(level);
            if (requested !== level) return;
            if (!paths.has(level)) {
                const path = d3.geoPath(projection);
                paths.set(level, features.map(f => ({ ...f, path: path(f) })));
            }
            land.attr('data-detail', level).selectAll('path').data(paths.get(level)).join('path')
                .attr('d', d => d.path)
                .on('mouseover', (e, d) => showTooltip(e, d.properties.name))
                .on('mouseout', hideTooltip)
                .on('click', (e, d) => countryClick(e, d.code));
            paint();
            document.querySelector('#map-error').hidden = true;
        } catch (error) {
            if (requested !== level) return;
            requested = null;
            console.error(error);
            document.querySelector('#map-error').hidden = false;
        }
    }

    function focus(e, group) {
        e.stopPropagation();
        hideTooltip();
        if (group.members.length === 1 || transform.k >= 15) return cityClick(group.members);
        const [x,y] = transform.invert([group.x, group.y]);
        const next = d3.zoomIdentity.translate(width / 2, height / 2)
            .scale(Math.min(15, transform.k * 2.5)).translate(-x, -y);
        svg.transition().duration(420).call(zoom.transform, next);
    }

    const labelWidths = new Map();
    function renderView() {
        frame = null;
        land.attr('transform', transform);
        const groups = cluster(projected.map(p => {
            const [x,y] = transform.apply(p.xy);
            return { ...p, x, y };
        }));
        const markers = dots.selectAll('g').data(groups, d => d.key).join(enter => {
            const marker = enter.append('g').on('click', focus)
                .on('mouseover', (e, d) => showTooltip(e, d.members.map(m =>
                    `${m.city.city}, ${m.city.country_name} · ${m.city.visits.length}`).join(' • ')))
                .on('mouseout', hideTooltip);
            marker.append('circle').attr('class', 'location-dot');
            marker.append('text').attr('dy', '0.34em');
            return marker;
        });
        markers.attr('transform', d => `translate(${d.x},${d.y})`)
            .attr('class', d => d.members.length > 1 ? 'cluster' : 'pin ' + d.city.type);
        markers.select('circle').attr('r', d => d.members.length > 1 ? 12 : radius(d.city.visits.length));
        const occupied = groups.map(g => [g.x-12,g.y-12,g.x+12,g.y+12]);
        drawIslands(groups, width, height, transform.k, occupied);
        aviation.selectAll('g').attr('transform', d => {
            const [x,y] = transform.apply(projection(d.coordinates));
            const halfWidth = d.types.length * 10 + 3;
            const left = x - halfWidth;
            const top = y - 34;
            const overlapsInset = occupied.slice(groups.length).some(([l,t,r,b]) =>
                left < r && x + halfWidth > l && top < b && y - 10 > t);
            const cx = overlapsInset ? x - halfWidth : x;
            occupied.push([cx-halfWidth, top, cx+halfWidth, y-10]);
            return `translate(${cx},${y-22})`;
        });
        markers.select('text').attr('x', 0).text(d => {
            if (d.members.length > 1) return d.members.length;
            if (transform.k < 4 || d.x < 0 || d.x > width || d.y < 0 || d.y > height) return '';
            return d.city.city;
        }).each(function(d) {
            if (d.members.length > 1 || !this.textContent) return;
            const name = this.textContent;
            if (!labelWidths.has(name)) labelWidths.set(name, this.getComputedTextLength());
            const length = labelWidths.get(name);
            for (const x of [d.x + 13, d.x - 13 - length]) {
                if (x < 0 || x + length > width || occupied.some(([l,t,r,b]) =>
                    x < r && x + length > l && d.y - 9 < b && d.y + 9 > t)) continue;
                this.setAttribute('x', x - d.x);
                occupied.push([x-3,d.y-9,x+length+3,d.y+9]);
                return;
            }
            this.textContent = '';
        });
    }

    function update(next) {
        state = next;
        projected = state.cities.map(city => ({ city, key: city.key, xy: projection(city.coordinates) }));
        paint();
        const visible = document.querySelector('#aviation-toggle').checked;
        const badges = aviation.selectAll('g').data(visible ? state.flights : [], d => d.city)
            .join('g')
            .on('mouseover', (e,d) => showTooltip(e, d.city + ' — ' +
                d.types.map(t => (t.mode === 'heli' ? 'Helicopter ' : 'Plane ') + t.date).join(', ')))
            .on('mouseout', hideTooltip);
        badges.selectAll('rect').data(d => [d.types.length]).join('rect')
            .attr('x', n => -10*n-3).attr('width', n => 20*n+6)
            .attr('y', -12).attr('height', 24).attr('rx', 12);
        badges.selectAll('use').data(d => d.types).join('use')
            .attr('class', 'icon').attr('href', t => 'src/icons.svg#' + (t.mode === 'heli' ? 'heli' : 'plane'))
            .attr('width', 18).attr('height', 18).attr('y', -9)
            .attr('x', (t,i,nodes) => 20*i - 10*nodes.length + 1);
        if (!frame) frame = requestAnimationFrame(renderView);
    }

    function layout(reset = false) {
        const w = container.clientWidth, h = container.clientHeight;
        if (!reset && w === width && h === height) return;
        const center = !reset && projection && projection.invert(transform.invert([width/2,height/2]));
        zoom.translateExtent([[-100, -100], [w + 100, h + 100]]);
        width = w;
        height = h;
        const type = document.querySelector('#projection-select').value;
        if (type === 'mercator') projection = d3.geoMercator().scale(w/6.5).translate([w/2,h/1.5]);
        else if (type === 'flat') projection = d3.geoAzimuthalEquidistant()
            .rotate([0,-90]).scale(Math.min(w,h)/6.5).translate([w/2,h/2]);
        else projection = d3.geoNaturalEarth1().scale(w/5.5).translate([w/2,h/2]);
        paths.clear();
        requested = null;
        const [x,y] = center ? projection(center) : [w/2,h/2];
        svg.interrupt().call(zoom.transform, d3.zoomIdentity.translate(w/2,h/2)
            .scale(reset ? 1 : transform.k).translate(-x,-y));
        if (state) update(state);
    }
    layout(true);
    new ResizeObserver(() => layout()).observe(container);
    return { update, reset: () => layout(true) };
}
