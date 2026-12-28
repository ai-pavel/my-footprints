import { routeLayer } from './routes.js';
import { setupGallery } from './gallery.js';
import { makeView, initialRotation } from './projections.mjs';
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

export function createMap({ showTooltip, hideTooltip, countryClick, cityClick, getHome }) {
    const container = document.querySelector('#map-container');
    const svg = d3.select(container).append('svg').attr('width', '100%').attr('height', '100%');
    const shade = svg.append('defs').append('radialGradient').attr('id', 'sphere-light')
        .attr('cx', '39%').attr('cy', '32%').attr('r', '69%');
    shade.append('stop').attr('stop-color', '#fff').attr('stop-opacity', .12);
    shade.append('stop').attr('offset', '.65').attr('stop-color', '#092644').attr('stop-opacity', 0);
    shade.append('stop').attr('offset', '1').attr('stop-color', '#092644').attr('stop-opacity', .36);
    const world = svg.append('g');
    const oceans = world.append('g').attr('class', 'oceans');
    const land = world.append('g').attr('id', 'country-layer');
    const overlay = world.append('g').attr('pointer-events', 'none');
    const drawIslands = islandLayer(svg, countryClick, showTooltip, hideTooltip);
    const dots = svg.append('g').attr('id', 'dot-layer');
    const aviation = svg.append('g').attr('id', 'aviation-layer');
    const routes = routeLayer(world, svg);
    let savedView, scene, progress, flight, lastEvents;
    const radius = d3.scaleSqrt().domain([1, 10]).range([4, 9]).clamp(true);
    let width, height, view, state, transform = d3.zoomIdentity;
    let requested, frame, projected, groupsAtScale, groupScale, activeLand, touching = false;
    const layers = new Map();
    const projectedLevels = new Set();
    let rotation, dirty, previous, verticalSign, coarse, moving;
    let inertia, lastMove, velocity;
    function turn(dx,dy) {
        rotation[0] = (rotation[0] + dx) % 360;
        rotation[1] = Math.max(-89.9, Math.min(89.9, rotation[1] - dy));
        dirty = true;
        if (!frame) frame = requestAnimationFrame(renderView);
    }
    function stopRotation() {
        cancelAnimationFrame(inertia);
        if (moving) turn(0,0);
        moving = false;
    }
    function coast() {
        const [vx,vy] = velocity;
        const start = performance.now();
        let previousTime = start;
        function tick(time) {
            const decay = Math.exp(-(time-start)/140);
            const dt = Math.max(0, time-previousTime);
            previousTime = time;
            turn(vx * decay * dt, vy * decay * dt);
            if (decay > .04) inertia = requestAnimationFrame(tick);
            else moving = false;
        }
        inertia = requestAnimationFrame(tick);
    }

    const grid = d3.geoGraticule().step([30,30])();
    const gridToggle = document.querySelector('#grid-toggle');
    const gridPath = world.insert('path', '#country-layer').attr('class','graticule')
        .attr('pointer-events','none');
    function drawGrid() {
        gridPath.attr('d', gridToggle.checked ? view.gridPath(grid) : null);
    }
    gridToggle.addEventListener('change', drawGrid);
    const zoom = d3.zoom().scaleExtent([1, 15])
        .on('start', event => {
            stopRotation();
            velocity = null;
            lastMove = performance.now();
            previous = event.transform;
            verticalSign = 1;
            if (view.type === 'dual' && event.sourceEvent) {
                const pointer = d3.pointer(event.sourceEvent.touches?.[0] || event.sourceEvent, svg.node());
                const [x,y] = transform.invert(pointer);
                const [first,second] = view.circles;
                const distance = c => Math.hypot(x-c.x, y-c.y);
                if (distance(second) < distance(first)) verticalSign = -1;
            }
        })
        .on('zoom', event => {
            const source = event.sourceEvent;
            if (source?.type === 'touchmove') touching = true;
            const drag = source?.type === 'mousemove' ||
                (source?.type === 'touchmove' && source.touches.length === 1);
            if (view.globe && drag && !source.shiftKey) {
                const degrees = 180 / (Math.PI * view.radius * transform.k);
                const dx = (event.transform.x - previous.x) * degrees;
                const dy = (event.transform.y - previous.y) * degrees * verticalSign;
                const now = performance.now();
                const dt = Math.max(10, now - lastMove);
                lastMove = now;
                velocity = [dx/dt,dy/dt];
                moving = true;
                turn(dx,dy);
            } else {
                transform = event.transform;
            }
            previous = event.transform;
            hideTooltip();
            if (!frame) frame = requestAnimationFrame(renderView);
        }).on('end', event => {
            if (touching && !frame) frame = requestAnimationFrame(renderView);
            touching = false;
            // Rotation consumes drag deltas without translating the SVG.
            if (event.transform !== transform) {
                const spin = velocity && performance.now() - lastMove < 80 &&
                    Math.hypot(...velocity) > .025 && !matchMedia('(prefers-reduced-motion: reduce)').matches;
                const speed = velocity;
                svg.call(zoom.transform, transform);
                if (spin) {
                    moving = true;
                    velocity = speed;
                    coast();
                }
                return;
            }
            detail();
        });
    svg.call(zoom);

    function paint() {
        activeLand?.selectAll('path').attr('class', f => {
            const type = state.countries.get(f.code);
            return 'country ' + (type === 'trip' ? 'visited' : type || '');
        });
    }

    function drawLand(features, level) {
        // Keep parsed SVG paths so ending a gesture doesn't reparse the 10m map.
        if (!layers.has(level)) layers.set(level, land.append('g'));
        const layer = layers.get(level);
        if (!projectedLevels.has(level)) {
            layer.selectAll('path').data(features).join(enter =>
                enter.append('path')
                    .on('mouseover', (e, d) => showTooltip(e, d.properties.name))
                    .on('mouseout', hideTooltip)
                    .on('click', (e, d) => countryClick(e, d.code)))
                .attr('d', view.path);
            projectedLevels.add(level);
        }
        if (layer === activeLand) return;
        activeLand?.attr('display', 'none');
        activeLand = layer.attr('display', null);
        land.attr('data-detail', level);
        paint();
    }

    let currentFeatures, medium;
    function renderLand() {
        if (moving && coarse) return drawLand(coarse, 110);
        if (!currentFeatures) return;
        const { features, level } = currentFeatures;
        if (touching && level === 10) {
            if (medium) return drawLand(medium, 50);
            if (coarse) return drawLand(coarse, 110);
        }
        drawLand(features, level);
    }

    async function detail() {
        const level = transform.k >= 6 ? 10 : transform.k >= 2 ? 50 : 110;
        if (requested === level) return;
        requested = level;
        try {
            const features = await geography(level);
            if (requested !== level) return;
            if (level === 110) coarse = features;
            if (level === 50) medium = features;
            currentFeatures = {features, level};
            renderLand();
            // A single pinch can skip the intermediate zoom level.
            if (level === 10 && !medium && matchMedia('(any-pointer: coarse)').matches) {
                geography(50).then(f => { medium = f; }).catch(() => { /* Use 110m instead. */ });
            }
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
        world.attr('transform', transform);
        const rotated = dirty;
        if (dirty) {
            dirty = false;
            view.rotate(rotation);
            projectedLevels.clear();
            drawGrid();
            projectCities();
        }
        renderLand();
        routes.draw(view, transform, rotated, savedView ? progress : null);
        // Panning only translates cluster centers. Keep membership stable at the edges.
        const { k, x, y } = transform;
        if (groupScale !== k) {
            groupsAtScale = cluster(projected.map(p => ({ ...p, x: p.xy[0] * k, y: p.xy[1] * k })));
            groupScale = k;
        }
        const groups = groupsAtScale
            .filter(g => g.x + x >= -32 && g.x + x <= width + 32 && g.y + y >= -32 && g.y + y <= height + 32)
            .map(g => ({ ...g, x: g.x + x, y: g.y + y }));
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
        aviation.selectAll('g').attr('display', d => view.point(d.coordinates) ? null : 'none').attr('transform', d => {
            const point = view.point(d.coordinates);
            if (!point) return null;
            const [x,y] = transform.apply(point);
            const halfWidth = d.types.length * 10 + 3;
            const left = x - halfWidth;
            const top = y - 34;
            const overlapsInset = occupied.slice(groups.length).some(([l,t,r,b]) =>
                left < r && x + halfWidth > l && top < b && y - 10 > t);
            const cx = overlapsInset ? x - halfWidth : x;
            occupied.push([cx-halfWidth, top, cx+halfWidth, y-10]);
            return `translate(${cx},${y-22})`;
        });
        if (view.type === 'home') placeDistances(occupied);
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

    function projectCities() {
        groupScale = null;
        projected = state.cities.map(city => ({ city, key: city.key, xy: view.point(city.coordinates) }))
            .filter(p => p.xy);
    }

    function update(next) {
        const events = next.events;
        const enabled = savedView || document.querySelector('#routes-toggle').checked;
        const visibleEvents = enabled ? events : null;
        if (lastEvents !== visibleEvents) {
            routes.set(visibleEvents || [], !!savedView);
            lastEvents = visibleEvents;
        }
        state = next;
        gallery.refresh();
        projectCities();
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

    function placeDistances(occupied) {
        const {x,y,radius} = view.circles[0];
        const [cx,cy] = transform.apply([x,y]);
        overlay.select('.origin').attr('r', 4 / transform.k);
        overlay.selectAll('.range-label').attr('font-size', 11 / transform.k)
            .each(function(km) {
                const r = radius * km / (6371 * Math.PI);
                for (const a of [0, -.8, .8, -1.57, 1.57, -2.4, 2.4, Math.PI]) {
                    const dx = r * Math.sin(a), dy = r * Math.cos(a);
                    const px = cx + dx * transform.k, py = cy + dy * transform.k;
                    if (px < 34 || px > width-34 || py < 10 || py > height-10) continue;
                    if (occupied.some(([l,t,r,b]) => px+34 > l && px-34 < r && py+9 > t && py-9 < b)) continue;
                    occupied.push([px-34,py-9,px+34,py+9]);
                    d3.select(this).attr('display',null).attr('x',dx).attr('y',dy);
                    return;
                }
                this.setAttribute('display','none');
            });
    }

    function drawFrame() {
        oceans.selectAll('circle').data(view.circles).join('circle')
            .attr('cx', c => c.x).attr('cy', c => c.y).attr('r', c => c.radius);
        overlay.selectAll('*').remove();
        drawGrid();
        if (view.globe) {
            overlay.selectAll('circle').data(view.circles).join('circle')
                .attr('cx', c => c.x).attr('cy', c => c.y).attr('r', c => c.radius)
                .attr('fill','url(#sphere-light)');
        }
        if (view.type === 'home') {
            const { x, y, radius } = view.circles[0];
            const ranges = overlay.selectAll('g').data([1000,3000,5000,10000,15000]).join('g')
                .attr('transform', `translate(${x},${y})`);
            const distance = km => radius * km / (6371 * Math.PI);
            ranges.append('circle').attr('class', 'range-ring').attr('r', distance);
            ranges.append('text').attr('class', 'range-label').attr('text-anchor','middle')
                .attr('y', distance).attr('dy', '.32em').text(km => km.toLocaleString('en-GB') + ' km');
            overlay.append('circle').attr('class','origin').attr('cx',x).attr('cy',y).attr('r',4);
        }
    }

    function layout(reset = false) {
        const w = container.clientWidth, h = container.clientHeight;
        if (!reset && w === width && h === height) return;
        stopRotation();
        svg.interrupt();
        const center = !reset && view && transform.k > 1 &&
            view.invert(transform.invert([width/2,height/2]));
        width = w;
        height = h;
        const type = document.querySelector('#projection-select').value;
        if (reset) rotation = initialRotation(type);
        view = makeView(d3, type, w, h, rotation, getHome());
        dirty = false;
        const margin = view.globe ? Math.max(w,h)*4 : 100;
        zoom.translateExtent([[-margin, -margin], [w + margin, h + margin]]);
        document.querySelector('#home-row').hidden = type !== 'home';
        const tip = document.querySelector('#projection-tip');
        tip.hidden = !view.globe;
        tip.textContent = matchMedia('(pointer: coarse)').matches
            ? 'Drag to rotate · Pinch to zoom' : 'Drag to rotate · Shift + drag to pan';
        drawFrame();
        projectedLevels.clear();
        requested = null;
        const [x,y] = (center && view.point(center)) || [w/2,h/2];
        svg.call(zoom.transform, d3.zoomIdentity.translate(w/2,h/2)
            .scale(reset ? 1 : transform.k).translate(-x,-y));
        if (state) update(state);
        if (savedView && scene) storyFrame(scene, progress);
    }
    function beginStory() {
        svg.interrupt();
        stopRotation();
        savedView = { rotation: [...rotation], transform, width, height };
        lastEvents = null;
        hideTooltip();
    }

    function storyFrame(event, t) {
        if (event !== scene) {
            scene = event;
            flight = event.from ? d3.geoInterpolate(event.from,event.coordinates) : null;
        }
        progress = t;
        const coords = flight ? flight(t) : event.coordinates;
        const zoomAtStop = Math.min(5, Math.max(2.2, 1400/width));
        const k = 1 + (zoomAtStop-1) * (1-Math.sin(t*Math.PI));
        let x, y;
        if (view.globe) {
            rotation = [-coords[0],-coords[1]];
            moving = t < 1;
            dirty = true;
            ({x,y} = view.circles[0]);
        } else {
            [x,y] = view.point(coords);
        }
        const cardHeight = document.querySelector('#story').offsetHeight;
        transform = d3.zoomIdentity.translate(width/2, Math.max(55,(height-cardHeight-20)/2))
            .scale(k).translate(-x,-y);
        if (!frame) frame = requestAnimationFrame(renderView);
    }

    function endStory() {
        const saved = savedView;
        savedView = scene = null;
        lastEvents = undefined;
        moving = false;
        rotation = saved.rotation;
        dirty = view.globe;
        const sameSize = saved.width === width && saved.height === height;
        svg.call(zoom.transform, sameSize ? saved.transform : d3.zoomIdentity);
    }

    const gallery = setupGallery({
        grid, gridToggle, getHome, getCountries: () => state.countries, loadFeatures: () => geography(110),
        onChange: () => layout(true)
    });
    layout(true);
    new ResizeObserver(() => layout()).observe(container);
    return { update, beginStory, storyFrame, endStory, reset: () => layout(true) };
}
