export const kilometres = visit => visit.from
    ? d3.geoDistance(visit.from, visit.coordinates) * 6371 : 0;
export const formatKm = km => Math.round(km).toLocaleString('en-GB') + ' km';

function line(from, to) {
    return { type: 'LineString', coordinates: [from, to] };
}

// D3 streams these lines through the same spherical clipping as the land.
// The moving symbol stays in screen pixels across zoom levels.
export function routeLayer(world, svg) {
    const layer = world.append('g').attr('id','routes').attr('pointer-events','none');
    const history = layer.append('path').attr('class','route-history');
    const active = layer.append('path').attr('class','route-current');
    const fx = svg.append('g').attr('id','route-fx').attr('pointer-events','none');
    const plane = fx.append('g');
    plane.append('circle').attr('r',13);
    plane.append('use').attr('class','icon').attr('href','src/icons.svg#plane')
        .attr('x',-10).attr('y',-10).attr('width',20).attr('height',20);
    const transit = fx.append('circle').attr('class','transit-dot').attr('r',5);
    const arrival = fx.append('circle').attr('class','arrival');
    let visit, interpolate, timer, progress, geometry, lastView;

    function set(events, storyMode) {
        timer?.stop();
        visit = events.at(-1);
        interpolate = visit?.from ? d3.geoInterpolate(visit.from,visit.coordinates) : null;
        const legs = events.slice(0,-1).filter(e => e.from);
        geometry = { type:'MultiLineString', coordinates: legs.map(e => [e.from,e.coordinates]) };
        lastView = null;
        progress = 1;
        if (storyMode || !interpolate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        progress = 0;
        timer = d3.timer(ms => {
            progress = Math.min(1,ms / 550);
            if (lastView) draw(lastView.view,lastView.transform);
            if (progress === 1) timer.stop();
        });
    }

    function draw(view, transform, rotated = false, storyProgress) {
        if (storyProgress != null) progress = storyProgress;
        if (rotated || lastView?.view !== view) {
            history.attr('d', geometry?.coordinates.length ? view.path(geometry) : null);
        }
        lastView = {view,transform};
        plane.attr('display','none');
        arrival.attr('display','none');
        transit.attr('display','none');
        if (!visit) {
            active.attr('d', null);
            return;
        }
        const coords = interpolate ? interpolate(progress) : visit.coordinates;
        active.attr('d',interpolate && progress > 0 ? view.path(line(visit.from,coords)) : null);
        const xy = view.point(coords);
        if (!xy) return;
        const [x,y] = transform.apply(xy);
        if (interpolate && progress < 1) {
            const ahead = view.point(interpolate(Math.min(1,progress+.001)));
            if (!ahead) return;
            const angle = Math.atan2(ahead[1]-xy[1],ahead[0]-xy[0]) * 180 / Math.PI;
            plane.attr('display',null).attr('transform',`translate(${x},${y}) rotate(${angle+52})`);
        } else {
            if (visit.transit) transit.attr('display',null).attr('cx',x).attr('cy',y);
            arrival.attr('display',null).attr('cx',x).attr('cy',y).attr('r',15);
        }
    }
    return {set,draw};
}
