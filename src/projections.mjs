export const initialRotation = type => type === 'dual' ? [120,0] : [-25,-27];

// The two hemispheres share a rotation. Their centers are antipodes.
export function makeView(d3, type, w, h, rotation, home) {
    const center = [w/2, h/2];
    const globe = type === 'globe' || type === 'dual';
    const dual = type === 'dual';
    const stacked = dual && h > w;
    const radius = dual
        ? Math.max(1, Math.min((w - 44) / (stacked ? 2 : 4), (h - 96) / (stacked ? 4 : 2)))
        : Math.max(1, Math.min(w - 36, h - 96) / 2);
    const circles = [];
    let projections;
    if (globe) {
        const offset = radius + 10;
        projections = (dual ? [-1, 1] : [0]).map(side => {
            const x = w/2 + (stacked ? 0 : side * offset);
            const y = h/2 - 24 + (stacked ? side * offset : 0);
            circles.push({ x, y, radius });
            return d3.geoOrthographic().scale(radius).translate([x,y]).clipAngle(90);
        });
    } else if (type === 'home') {
        circles.push({ x: w/2, y: h/2 - 24, radius });
        projections = [d3.geoAzimuthalEquidistant().rotate([-home[0], -home[1]])
            .scale(radius / Math.PI).translate([w/2,h/2-24])];
    } else if (type === 'mercator') {
        // Put the seam between the Diomede Islands, east of Chukotka.
        projections = [d3.geoMercator().rotate([-11.04,0])
            .scale(Math.min(w/6.5, h/3.1)).translate([w/2,h/1.5])];
    } else if (type === 'flat') {
        projections = [d3.geoAzimuthalEquidistant().rotate([0,-90]).scale(Math.min(w,h)/6.5).translate(center)];
    } else {
        projections = [d3.geoNaturalEarth1().scale(w/5.5).translate(center)];
    }

    function rotate([lon,lat]) {
        if (!globe) return;
        rotation = [lon, lat];
        projections[0].rotate(rotation);
        if (dual) projections[1].rotate([lon + 180,-lat]);
    }
    if (globe) rotate(rotation);
    const generators = projections.map(p => d3.geoPath(p));
    function path(feature) {
        return generators.map(generate => generate(feature)).join('') || null;
    }
    function gridPath(grid) {
        if (type !== 'home') return path(grid);
        // Local bearings radiate from the selected city. The existing distance
        // rings supply the concentric circles, so avoid a second set of rings.
        const {x, y, radius} = circles[0];
        const rays = d3.path();
        for (let degrees = 0; degrees < 360; degrees += 30) {
            const angle = degrees * Math.PI / 180;
            rays.moveTo(x, y);
            rays.lineTo(x + radius * Math.sin(angle), y - radius * Math.cos(angle));
        }
        return rays.toString();
    }
    function point(coords) {
        // Direct D3 point projection bypasses spherical clipping.
        if (globe && d3.geoDistance(coords, [-rotation[0], -rotation[1]]) > Math.PI/2) {
            return dual ? projections[1](coords) : null;
        }
        return projections[0](coords);
    }
    function invert(xy) {
        const p = projections[1] && d3.least(projections, p => {
            const [x,y] = p.translate();
            return Math.hypot(xy[0]-x, xy[1]-y);
        });
        return (p || projections[0]).invert(xy);
    }
    return { type, globe, circles, radius, path, gridPath, point, invert, rotate };
}
